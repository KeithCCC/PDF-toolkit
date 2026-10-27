use pdf_toolkit_core::{
    decorations::{labels, view_matrix, Decorations, NumberFormat, Numbering},
    pdf::Engine,
};

#[test]
fn copied_selection_and_saved_project_keep_decorations() {
    use pdf_toolkit_core::{
        model::{transfer, Group, Project},
        storage,
    };
    let engine = Engine::new(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../vendor/pdfium/bin/pdfium.dll"),
    )
    .unwrap();
    let (source, pages) = engine
        .import(&engine.sample().unwrap(), None, "sample")
        .unwrap();
    let first = pages[0].id.clone();
    let mut settings = pdf_toolkit_core::pipeline::PdfOutputSettings::default();
    settings.decorations.numbering.enabled = true;
    settings.decorations.numbering.page_ids = Some(vec![first.clone()]);
    let mut project = Project {
        groups: vec![Group {
            id: "g".into(),
            name: "test".into(),
            pages,
            pdf_settings: settings,
        }],
    };
    transfer(&mut project, std::slice::from_ref(&first), "g", 2, true).unwrap();
    let group = &project.groups[0];
    let ids: Vec<_> = group.pages.iter().map(|p| p.id.as_str()).collect();
    assert_eq!(
        labels(&ids, &group.pdf_settings.decorations.numbering).unwrap(),
        vec![Some("1".into()), None, Some("2".into())]
    );
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("decorated.pdftk");
    storage::save(
        &file,
        &project,
        &std::collections::HashMap::from([("sample".into(), source)]),
    )
    .unwrap();
    assert_eq!(storage::load(&file).unwrap().0, project);
}

#[test]
fn invalid_decoration_values_are_rejected() {
    let mut settings = Decorations::default();
    settings.watermark.transparency = f32::NAN;
    assert!(settings.validate().is_err());
    settings.watermark.transparency = 101.;
    assert!(settings.validate().is_err());
    settings.watermark.transparency = 70.;
    settings.numbering.size = 0.;
    assert!(settings.validate().is_err());
}

#[test]
fn physical_margin_respects_user_unit() {
    let engine = Engine::new(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../vendor/pdfium/bin/pdfium.dll"),
    )
    .unwrap();
    let original = engine.sample().unwrap();
    let (_, pages) = engine.import(&original, None, "sample").unwrap();
    let mut doc = lopdf::Document::load_mem(&original).unwrap();
    let page = *doc.get_pages().get(&1).unwrap();
    doc.get_object_mut(page)
        .unwrap()
        .as_dict_mut()
        .unwrap()
        .set("UserUnit", 2);
    let mut bytes = vec![];
    doc.save_to(&mut bytes).unwrap();
    let mut settings = Decorations::default();
    settings.numbering.enabled = true;
    let result =
        pdf_toolkit_core::decorations::apply(&bytes, &pages, &settings, || Ok(())).unwrap();
    let doc = lopdf::Document::load_mem(&result).unwrap();
    let resources = doc
        .get_object(page)
        .unwrap()
        .as_dict()
        .unwrap()
        .get(b"Resources")
        .unwrap()
        .as_dict()
        .unwrap();
    let form = resources
        .get(b"XObject")
        .unwrap()
        .as_dict()
        .unwrap()
        .get(b"PDFToolkitDecoration")
        .unwrap()
        .as_reference()
        .unwrap();
    let stream = doc.get_object(form).unwrap().as_stream().unwrap();
    let content = String::from_utf8(stream.decompressed_content().unwrap()).unwrap();
    assert!(content.contains(" 12 cm /D0 Do"), "{content}");
}

#[test]
fn crop_larger_than_media_uses_visible_intersection() {
    let engine = Engine::new(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../vendor/pdfium/bin/pdfium.dll"),
    )
    .unwrap();
    let original = engine.sample().unwrap();
    let (_, pages) = engine.import(&original, None, "sample").unwrap();
    let mut doc = lopdf::Document::load_mem(&original).unwrap();
    let page = *doc.get_pages().get(&1).unwrap();
    doc.get_object_mut(page)
        .unwrap()
        .as_dict_mut()
        .unwrap()
        .set(
            "CropBox",
            vec![(-100).into(), (-100).into(), 1000.into(), 1000.into()],
        );
    let mut bytes = vec![];
    doc.save_to(&mut bytes).unwrap();
    let mut settings = Decorations::default();
    settings.numbering.enabled = true;
    let result =
        pdf_toolkit_core::decorations::apply(&bytes, &pages, &settings, || Ok(())).unwrap();
    let doc = lopdf::Document::load_mem(&result).unwrap();
    let resources = doc
        .get_object(page)
        .unwrap()
        .as_dict()
        .unwrap()
        .get(b"Resources")
        .unwrap()
        .as_dict()
        .unwrap();
    let form = resources
        .get(b"XObject")
        .unwrap()
        .as_dict()
        .unwrap()
        .get(b"PDFToolkitDecoration")
        .unwrap()
        .as_reference()
        .unwrap();
    let bbox = doc
        .get_object(form)
        .unwrap()
        .as_stream()
        .unwrap()
        .dict
        .get(b"BBox")
        .unwrap()
        .as_array()
        .unwrap();
    assert_eq!(bbox[2].as_float().unwrap(), 595.);
    assert_eq!(bbox[3].as_float().unwrap(), 842.);
}

#[test]
fn numbering_follows_final_order_and_selected_ids() {
    let numbering = Numbering {
        enabled: true,
        start: 7,
        page_ids: Some(vec!["b".into(), "c".into()]),
        format: NumberFormat::Fraction,
        ..Default::default()
    };
    assert_eq!(
        labels(&["a", "c", "b"], &numbering).unwrap(),
        vec![None, Some("7 / 2".into()), Some("8 / 2".into())]
    );
    let cover = Numbering {
        enabled: true,
        skip_first: true,
        ..Default::default()
    };
    assert_eq!(
        labels(&["a", "b"], &cover).unwrap(),
        vec![None, Some("1".into())]
    );
}

#[test]
fn crop_and_rotation_map_visible_lower_left() {
    assert_eq!(
        view_matrix([10., 20., 610., 820.], 0).unwrap(),
        ([1., 0., 0., 1., 10., 20.], 600., 800.)
    );
    assert_eq!(
        view_matrix([10., 20., 610., 820.], 90).unwrap(),
        ([0., 1., -1., 0., 610., 20.], 800., 600.)
    );
    assert_eq!(
        view_matrix([10., 20., 610., 820.], 180).unwrap().0,
        [-1., 0., 0., -1., 610., 820.]
    );
    assert_eq!(
        view_matrix([10., 20., 610., 820.], 270).unwrap().0,
        [0., -1., 1., 0., 10., 820.]
    );
}

#[test]
fn japanese_watermark_and_numbering_render_without_mutating_original() {
    let engine = Engine::new(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../vendor/pdfium/bin/pdfium.dll"),
    )
    .unwrap();
    let original = engine.sample().unwrap();
    let (_, pages) = engine.import(&original, None, "sample").unwrap();
    let mut settings = Decorations::default();
    settings.numbering.enabled = true;
    settings.watermark.enabled = true;
    let result =
        pdf_toolkit_core::decorations::apply(&original, &pages, &settings, || Ok(())).unwrap();
    engine
        .verify_output(&result, None, 2, |_, _| Ok(()))
        .unwrap();
    assert_ne!(
        engine.render(&original, 0, 595, false).unwrap(),
        engine.render(&result, 0, 595, false).unwrap()
    );
    let repeated =
        pdf_toolkit_core::decorations::apply(&original, &pages, &settings, || Ok(())).unwrap();
    assert_eq!(
        engine.render(&result, 0, 595, false).unwrap(),
        engine.render(&repeated, 0, 595, false).unwrap()
    );
    std::fs::create_dir_all("../../output/verification").unwrap();
    std::fs::write("../../output/verification/decorations.pdf", result).unwrap();
}
