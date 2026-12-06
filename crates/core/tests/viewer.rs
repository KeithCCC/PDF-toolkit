use pdf_toolkit_core::pdf::Engine;
fn engine() -> Engine {
    Engine::new(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../vendor/pdfium/bin/pdfium.dll"),
    )
    .unwrap()
}
#[test]
fn viewing_keeps_original_structure_and_does_not_require_edit_import() {
    let e = engine();
    let bytes = e.sample().unwrap();
    let before = bytes.clone();
    let info = e.inspect_document(&bytes, None).unwrap();
    assert_eq!(info.pages.len(), 2);
    assert!(!info.protected);
    assert!(!e
        .render_document_page(&bytes, None, 0, 700)
        .unwrap()
        .is_empty());
    assert_eq!(bytes, before);
}
#[test]
fn wrong_password_does_not_open_a_protected_document() {
    let e = engine();
    let bytes = pdf_toolkit_core::output::encrypt_pdf(&e.sample().unwrap(), "password").unwrap();
    assert!(e.inspect_document(&bytes, Some("wrong")).is_err());
    let info = e.inspect_document(&bytes, Some("password")).unwrap();
    assert!(info.protected);
    assert_eq!(info.pages.len(), 2);
    assert!(!e
        .render_document_page(&bytes, Some("password"), 1, 500)
        .unwrap()
        .is_empty());
}

#[test]
fn legacy_password_pdf_is_viewable_with_its_valid_password() {
    let e = engine();
    let raw = include_bytes!("fixtures/password.pdf");
    let info = e.inspect_document(raw, Some("open-test")).unwrap();
    assert!(info.protected);
    assert_eq!(info.pages.len(), 1);
}

#[test]
fn direct_document_export_preserves_catalog_and_rotation() {
    use lopdf::{dictionary, Document, Object};
    let e = engine();
    let mut doc = Document::load_mem(&e.sample().unwrap()).unwrap();
    let info = doc.add_object(dictionary! {"Title"=>Object::string_literal("Keep metadata")});
    doc.trailer.set("Info", info);
    let outline = doc.add_object(dictionary! {"Type"=>"Outlines","Count"=>0});
    let root = doc.trailer.get(b"Root").unwrap().as_reference().unwrap();
    doc.get_object_mut(root)
        .unwrap()
        .as_dict_mut()
        .unwrap()
        .set("Outlines", outline);
    let mut raw = vec![];
    doc.save_to(&mut raw).unwrap();
    let (source, mut pages) = e.import(&raw, None, "s").unwrap();
    pages[0].rotation = 90;
    pages.swap(0, 1);
    let out = e.export_preserving(&source, &pages).unwrap();
    let parsed = Document::load_mem(&out).unwrap();
    assert!(parsed.catalog().unwrap().has(b"Outlines"));
    assert!(parsed.trailer.has(b"Info"));
    let info = e.inspect_document(&out, None).unwrap();
    assert_eq!(info.pages[1].rotation, 90);
}

#[test]
fn direct_save_keeps_form_values_bookmarks_and_links() {
    let e = engine();
    let (source, mut pages) = e
        .import(include_bytes!("fixtures/form-links.pdf"), None, "s")
        .unwrap();
    pages[0].rotation = 90;
    pages.swap(0, 1);
    let bytes = e.export_preserving(&source, &pages).unwrap();
    let doc = lopdf::Document::load_mem(&bytes).unwrap();
    assert!(doc.catalog().unwrap().has(b"AcroForm"));
    assert!(doc.catalog().unwrap().has(b"Outlines"));
    assert!(doc.objects.values().any(|o| o.as_dict().is_ok_and(|d| d
        .get(b"V")
        .ok()
        .and_then(|o| o.as_str().ok())
        == Some(b"Preserved value"))));
    let out = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../output/verification/viewer/preserved-form-links.pdf");
    std::fs::create_dir_all(out.parent().unwrap()).unwrap();
    std::fs::write(out, bytes).unwrap();
}

#[test]
fn reading_interactions_use_real_text_and_pdf_destinations() {
    let e = engine();
    let raw = include_bytes!("fixtures/reader-interactions.pdf");
    let (_, pages) = e.import(raw, None, "synthetic").unwrap();
    let links = e
        .reader_links(raw, None, &pages[0], |index| {
            pages.get(index as usize).map(|page| page.rotation)
        })
        .unwrap();
    assert_eq!(links.len(), 1);
    assert_eq!(links[0].page_index, 1);
    assert!((0.1..0.9).contains(&links[0].x));
    assert!((0.1..0.9).contains(&links[0].y));
    let glyphs = serde_json::to_value(e.reader_glyphs(raw, None, &pages[1]).unwrap()).unwrap();
    let glyphs = glyphs.as_array().unwrap();
    let text: String = glyphs
        .iter()
        .map(|glyph| glyph["text"].as_str().unwrap())
        .collect();
    assert_eq!(text.trim(), "日本語の文書");
    for glyph in glyphs.iter().filter(|glyph| glyph["rect"].is_array()) {
        assert_eq!(glyph["angle"], 90.0);
        assert_eq!(glyph["source"], "n:0");
        assert!(glyph["rect"]
            .as_array()
            .unwrap()
            .iter()
            .all(|v| { (0.0..=1.0).contains(&v.as_f64().unwrap()) }));
    }
    assert!(e.reader_glyphs(raw, None, &pages[2]).unwrap().is_empty());
}

#[test]
fn editing_does_not_lift_the_source_copy_restriction() {
    let e = engine();
    let source = include_bytes!("fixtures/text-only-permissions.pdf");
    let password = Some("view-test");
    assert!(
        !e.inspect_document(source, password)
            .unwrap()
            .capabilities
            .copy_text
    );
    let (working, pages) = e.prepare_editable(source, password, "restricted").unwrap();
    assert!(pages[0].copy_restricted);
    assert!(e
        .reader_glyphs(source, password, &pages[0])
        .unwrap()
        .is_empty());
    let persisted = serde_json::to_vec(&pages[0]).unwrap();
    let restored = serde_json::from_slice(&persisted).unwrap();
    assert!(e
        .reader_glyphs(&working, None, &restored)
        .unwrap()
        .is_empty());
}
