use lopdf::{dictionary, Document, Object};
use pdf_toolkit_core::{
    document::{DocumentMode, DocumentState},
    highlight::{Color, Highlight},
    model::{self, Group, Project},
    pdf::Engine,
    storage,
};
use std::collections::HashMap;

#[test]
fn cropped_rotated_highlights_roundtrip_across_both_writers_and_workspace() {
    let engine = Engine::new(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../vendor/pdfium/bin/pdfium.dll"),
    )
    .unwrap();
    let mut doc = Document::load_mem(include_bytes!("fixtures/reader-interactions.pdf")).unwrap();
    let page = doc.get_pages()[&2];
    let foreign=doc.add_object(dictionary!{"Type"=>"Annot","Subtype"=>"Text","Rect"=>vec![Object::Integer(100),150.into(),115.into(),166.into()],"Contents"=>Object::string_literal("foreign")});
    doc.get_dictionary_mut(page)
        .unwrap()
        .set("Annots", vec![Object::Reference(foreign)]);
    let mut raw = vec![];
    doc.save_to(&mut raw).unwrap();
    let (source, mut pages) = engine.import(&raw, None, "s").unwrap();
    let glyphs =
        serde_json::to_value(engine.reader_glyphs(&source, None, &pages[1]).unwrap()).unwrap();
    let glyph = glyphs
        .as_array()
        .unwrap()
        .iter()
        .find(|g| g["text"] == "日")
        .unwrap();
    let [l, b, r, t]: [f32; 4] = serde_json::from_value(glyph["pdf_bounds"].clone()).unwrap();
    pages[1].highlights.push(Highlight {
        id: model::id(),
        color: Color::Yellow,
        quads: vec![[l, t, r, t, l, b, r, b]],
    });
    let sources = HashMap::from([("s".to_string(), source.clone())]);
    let folder = tempfile::tempdir().unwrap();
    let group = Group {
        id: "group".into(),
        name: "original".into(),
        pdf_settings: Default::default(),
        pages: pages.clone(),
    };
    let mut project = Project {
        groups: vec![group],
    };
    let path = folder.path().join("recovery.pdftk");
    storage::save(&path, &project, &sources).unwrap();
    assert_eq!(storage::load(&path).unwrap().0, project);
    model::transfer(&mut project, &[pages[1].id.clone()], "group", 3, true).unwrap();
    assert_ne!(
        project.groups[0].pages[3].highlights[0].id,
        pages[1].highlights[0].id
    );
    for rotation in [90, 270] {
        pages[1].rotation = rotation;
        for (kind, bytes) in [
            (
                "preserve",
                engine.export_preserving(&source, &pages).unwrap(),
            ),
            ("assemble", engine.export(&pages, &sources).unwrap()),
        ] {
            let twice = engine.export_preserving(&bytes, &pages).unwrap();
            assert_eq!(
                engine.inspect_document(&twice, None).unwrap().pages[1].highlights,
                pages[1].highlights
            );
            let parsed = Document::load_mem(&twice).unwrap();
            let annots = parsed
                .get_dictionary(parsed.get_pages()[&2])
                .unwrap()
                .get(b"Annots")
                .unwrap()
                .as_array()
                .unwrap();
            assert_eq!(annots.len(), 2);
            assert_eq!(
                parsed
                    .objects
                    .values()
                    .filter(|o| o.as_dict().is_ok_and(|d| d.has(b"KoharuColor")))
                    .count(),
                1
            );

            let own = annots
                .iter()
                .map(|a| parsed.dereference(a).unwrap().1.as_dict().unwrap())
                .find(|a| a.get(b"Subtype").unwrap().as_name().unwrap() == b"Highlight")
                .unwrap();
            assert!(own.has(b"QuadPoints") && own.has(b"AP"));
            assert_eq!(own.get(b"F").unwrap().as_i64().unwrap() & 4, 4);
            let (clean, mut reopened) = engine.import(&twice, None, "s").unwrap();
            assert_eq!(reopened[1].highlights, pages[1].highlights);
            let rect = engine
                .highlight_targets(&clean, None, &reopened[1])
                .unwrap()[0]
                .1[0];
            let glyphs =
                serde_json::to_value(engine.reader_glyphs(&clean, None, &reopened[1]).unwrap())
                    .unwrap();
            let glyph = glyphs
                .as_array()
                .unwrap()
                .iter()
                .find(|g| g["text"] == "日")
                .unwrap();
            let expected: [f32; 4] = serde_json::from_value(glyph["rect"].clone()).unwrap();
            for (a, b) in rect.into_iter().zip(expected) {
                assert!((a - b).abs() < 0.001);
            }
            let (_, _, bitmap) = engine.print_raster(&twice, None, 1, 600).unwrap();
            assert!(
                bitmap
                    .chunks_exact(4)
                    .filter(|bgra| bgra[2] > bgra[0].saturating_add(25)
                        && bgra[1] > bgra[0].saturating_add(20))
                    .count()
                    > 30,
                "Print raster lost yellow highlight"
            );
            if let Ok(dir) = std::env::var("KOHARU_HIGHLIGHT_TEST_OUTPUT") {
                std::fs::write(
                    std::path::Path::new(&dir).join(format!("{kind}-{rotation}.pdf")),
                    twice,
                )
                .unwrap();
            }
            reopened[1].highlights.clear();
            let deleted = engine.export_preserving(&clean, &reopened).unwrap();
            assert!(engine.inspect_document(&deleted, None).unwrap().pages[1]
                .highlights
                .is_empty());
        }
    }
}

#[test]
fn old_workspace_versions_keep_page_content_and_start_without_highlights() {
    use std::io::Write;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("legacy.pdftk");
    let page = serde_json::json!({
        "id":"page","source":"legacy","index":0,"width":100,"height":150,"rotation":90,
        "comments":[{"id":"memo","text":"legacy memo","x":1,"y":2,"width":30,"height":20,
                      "font_size":8,"color":"#000000","background":"#ffffff"}]
    });
    for version in 1..=4 {
        let manifest = serde_json::json!({"version":version,"project":{"groups":[{"id":"g","name":"Legacy","pages":[page]}]}});
        let mut zip = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
        let options = zip::write::SimpleFileOptions::default();
        zip.start_file("manifest.json", options).unwrap();
        zip.write_all(&serde_json::to_vec(&manifest).unwrap())
            .unwrap();
        zip.start_file("sources/legacy.pdf", options).unwrap();
        zip.write_all(b"original PDF bytes").unwrap();
        zip.finish().unwrap();
        let (project, bytes) = storage::load(&path).unwrap();
        let loaded = &project.groups[0].pages[0];
        assert!(loaded.highlights.is_empty());
        assert_eq!(loaded.comments[0].text, "legacy memo");
        assert_eq!(loaded.rotation, 90);
        assert_eq!(bytes["legacy"], b"original PDF bytes");
    }
}

#[test]
fn annotations_require_edit_and_selection_permissions() {
    let mut state = DocumentState::default();
    assert!(state.authorize("add_highlights").is_err());
    state.mode = DocumentMode::Edit;
    state.capabilities.assemble = false;
    state.capabilities.modify_text = false;
    assert!(state.authorize("add_highlights").is_ok());
    state.capabilities.copy_text = false;
    assert!(state.authorize("add_highlights").is_err());
    assert!(state.authorize("change_highlight").is_ok());
    state.capabilities.annotate = false;
    assert!(state.authorize("change_highlight").is_err());
}
