use pdf_toolkit_core::{fonts, pdf::Engine, text::*};
fn engine() -> Engine {
    Engine::new(
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../vendor/pdfium/bin/pdfium.dll"),
    )
    .unwrap()
}
fn box_at(text: &str) -> TextBox {
    TextBox {
        id: "box1".into(),
        text: text.into(),
        x: 50.,
        y: 200.,
        width: 400.,
        height: 120.,
        style: TextStyle::default(),
    }
}
#[test]
fn stale_box_placement_is_not_restored_from_metadata() {
    use lopdf::{
        content::{Content, Operation},
        dictionary, Document, Stream,
    };
    let e = engine();
    let first = e
        .apply_page_text_edits(
            &e.sample().unwrap(),
            0,
            &PageTextEdits {
                boxes: vec![box_at("Owned box")],
                ..Default::default()
            },
        )
        .unwrap();
    for changed in ["removed", "moved", "duplicated"] {
        let mut doc = Document::load_mem(&first).unwrap();
        let page = *doc.get_pages().get(&1).unwrap();
        let mut content = Content::decode(&doc.get_page_content(page)).unwrap();
        let index = content
            .operations
            .iter()
            .position(|op| op.operator == "Do")
            .unwrap();
        if changed == "removed" {
            content.operations.remove(index);
        } else if changed == "moved" {
            content.operations.insert(
                index,
                Operation::new(
                    "cm",
                    vec![1.into(), 0.into(), 0.into(), 1.into(), 20.into(), 0.into()],
                ),
            );
        } else {
            let op = content.operations[index].clone();
            content.operations.insert(index, op);
        }
        let stream = doc.add_object(Stream::new(dictionary! {}, content.encode().unwrap()));
        doc.get_object_mut(page)
            .unwrap()
            .as_dict_mut()
            .unwrap()
            .set("Contents", stream);
        let mut bytes = vec![];
        doc.save_to(&mut bytes).unwrap();
        assert!(
            e.inspect_text(&bytes, 0)
                .unwrap()
                .iter()
                .all(|r| r.text_box.is_none()),
            "Stale {changed} metadata restored"
        );
    }
}
#[test]
fn stretched_text_is_read_only_and_unknown_family_stays_explicit() {
    use lopdf::{dictionary, Document, Stream};
    let e = engine();
    let source = e.sample().unwrap();
    let mut doc = Document::load_mem(&source).unwrap();
    let page = *doc.get_pages().get(&1).unwrap();
    let mut bytes = b"2 0 0 1 0 0 cm\n".to_vec();
    bytes.extend(doc.get_page_content(page));
    let id = doc.add_object(Stream::new(dictionary! {}, bytes));
    doc.get_object_mut(page)
        .unwrap()
        .as_dict_mut()
        .unwrap()
        .set("Contents", id);
    let mut stretched = vec![];
    doc.save_to(&mut stretched).unwrap();
    assert!(!e.inspect_text(&stretched, 0).unwrap()[0].supported);
    let (_, pages) = e.import(&stretched, None, "reader").unwrap();
    let glyphs =
        serde_json::to_value(e.reader_glyphs(&stretched, None, &pages[0]).unwrap()).unwrap();
    assert!(glyphs
        .as_array()
        .unwrap()
        .iter()
        .all(|g| g.get("source").is_none()));
    let mut doc = Document::load_mem(&source).unwrap();
    for obj in doc.objects.values_mut() {
        if let Ok(d) = obj.as_dict_mut() {
            if d.get(b"Type")
                .is_ok_and(|v| v.as_name().is_ok_and(|n| n == b"Font"))
            {
                d.set(
                    "BaseFont",
                    lopdf::Object::Name(b"FancyMissingFont".to_vec()),
                );
            }
        }
    }
    let mut unknown = vec![];
    doc.save_to(&mut unknown).unwrap();
    assert_eq!(
        e.inspect_text(&unknown, 0).unwrap()[0].style.font_family,
        "FancyMissingFont"
    );
}
#[test]
fn replace_english_and_add_japanese_searchable_text() {
    let e = engine();
    let source = e.sample().unwrap();
    let regions = e.inspect_text(&source, 0).unwrap();
    assert_eq!(regions.len(), 1);
    let region = &regions[0];
    assert!(region.supported, "{region:?}");
    let mut replacement = box_at("Replacement English");
    replacement.y = 50.;
    replacement.id = "replacement1".into();
    let edits = PageTextEdits {
        replacements: vec![TextEdit {
            locator: region.locator.clone(),
            replacement,
        }],
        boxes: vec![box_at("日本語の編集を確認\n二行目")],
    };
    let out = e.apply_page_text_edits(&source, 0, &edits).unwrap();
    let text = e.extract_text(&out, 0).unwrap();
    assert!(text.contains("Replacement English"), "{text}");
    assert!(text.contains("日本語の編集を確認"), "{text}");
    assert!(!text.contains("Koharu PDF - Page 1"));
    assert!(e
        .extract_text(&out, 1)
        .unwrap()
        .contains("Koharu PDF - Page 2"));
    assert!(e
        .inspect_text(&out, 0)
        .unwrap()
        .iter()
        .any(|r| r.text_box.as_ref().is_some_and(|b| b.id == "box1")));
    let (_, pages) = e.import(&source, None, "reader").unwrap();
    let glyphs = serde_json::to_value(e.reader_glyphs(&out, None, &pages[0]).unwrap()).unwrap();
    for (id, expected) in [
        ("b:replacement1", "Replacement English"),
        ("b:box1", "日本語の編集を確認二行目"),
    ] {
        let text: String = glyphs
            .as_array()
            .unwrap()
            .iter()
            .filter(|g| g["source"] == id)
            .filter_map(|g| g["text"].as_str())
            .collect();
        assert_eq!(text, expected);
    }
    let selectable: String = glyphs
        .as_array()
        .unwrap()
        .iter()
        .map(|glyph| glyph["text"].as_str().unwrap())
        .collect();
    assert!(selectable.contains("Replacement English"));
    assert!(selectable.contains("日本語の編集を確認"));
    assert!(!selectable.contains("Koharu PDF - Page 1"));
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../output/verification/text-editing");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::write(dir.join("native-engine.pdf"), &out).unwrap();
    std::fs::write(
        dir.join("native-engine.png"),
        e.render(&out, 0, 1200, false).unwrap(),
    )
    .unwrap();
}
#[test]
fn stale_locator_and_overflow_do_not_mutate_source() {
    let e = engine();
    let source = e.sample().unwrap();
    let mut loc = e.inspect_text(&source, 0).unwrap()[0].locator.clone();
    loc.fingerprint = "stale".into();
    let edits = PageTextEdits {
        replacements: vec![TextEdit {
            locator: loc,
            replacement: box_at("changed"),
        }],
        boxes: vec![],
    };
    assert!(e.apply_page_text_edits(&source, 0, &edits).is_err());
    let mut b = box_at("This will not fit");
    b.width = 3.;
    b.height = 3.;
    assert!(b.validate().is_err());
    assert!(e
        .extract_text(&source, 0)
        .unwrap()
        .contains("Koharu PDF - Page 1"));
}
#[test]
fn missing_glyph_and_unknown_font_are_explicit_errors() {
    let fonts = fonts::available_fonts().unwrap();
    assert!(fonts.iter().any(|f| f.id == "noto-sans-jp"));
    let style = TextStyle {
        font_family: "not-a-font".into(),
        ..Default::default()
    };
    assert!(fonts::resolve_font(&style, "text").is_err());
    assert!(fonts::resolve_font(&TextStyle::default(), "\u{10ffff}").is_err());
}

#[test]
fn builtin_metrics_fit_narrow_letters_without_false_overflow() {
    let e = engine();
    let source = e.sample().unwrap();
    let mut b = box_at("iiiiiiiiii");
    b.style.font_family = "Helvetica".into();
    b.style.font_size = 20.;
    b.width = 60.;
    b.height = 30.;
    assert!(e
        .apply_page_text_edits(
            &source,
            0,
            &PageTextEdits {
                boxes: vec![b],
                ..Default::default()
            }
        )
        .is_ok());
}

#[test]
fn replacing_text_preserves_its_baseline_and_horizontal_origin() {
    let e = engine();
    let source = e.sample().unwrap();
    let r = e.inspect_text(&source, 0).unwrap().remove(0);
    let b = TextBox {
        id: "replacement".into(),
        text: "Koharu changed".into(),
        x: r.x,
        y: r.y,
        width: 400.,
        height: 80.,
        style: r.style,
    };
    let out = e
        .apply_page_text_edits(
            &source,
            0,
            &PageTextEdits {
                replacements: vec![TextEdit {
                    locator: r.locator,
                    replacement: b,
                }],
                ..Default::default()
            },
        )
        .unwrap();
    let engine = pdfium_render::prelude::Pdfium::default();
    let before = engine.load_pdf_from_byte_slice(&source, None).unwrap();
    let after = engine.load_pdf_from_byte_slice(&out, None).unwrap();
    let before_page = before.pages().get(0).unwrap();
    let after_page = after.pages().get(0).unwrap();
    let before_text = before_page.text().unwrap();
    let after_text = after_page.text().unwrap();
    let a = before_text
        .chars()
        .iter()
        .find(|c| c.unicode_char() == Some('K'))
        .unwrap()
        .tight_bounds()
        .unwrap();
    let b = after_text
        .chars()
        .iter()
        .find(|c| c.unicode_char() == Some('K'))
        .unwrap()
        .tight_bounds()
        .unwrap();
    assert!((a.left().value - b.left().value).abs() < 0.1);
    assert!((a.bottom().value - b.bottom().value).abs() < 0.1);
}

#[test]
fn adding_text_is_independent_of_an_unrestored_source_transform() {
    use lopdf::{dictionary, Document, Stream};
    let e = engine();
    let mut doc = Document::load_mem(&e.sample().unwrap()).unwrap();
    let page = *doc.get_pages().get(&1).unwrap();
    let id = doc.add_object(Stream::new(dictionary! {}, b"2 0 0 2 0 0 cm".to_vec()));
    let mut contents: Vec<lopdf::Object> = doc
        .get_page_contents(page)
        .into_iter()
        .map(lopdf::Object::Reference)
        .collect();
    contents.push(id.into());
    doc.get_object_mut(page)
        .unwrap()
        .as_dict_mut()
        .unwrap()
        .set("Contents", contents);
    let mut source = vec![];
    doc.save_to(&mut source).unwrap();
    let mut b = box_at("Position");
    b.style.font_family = "Helvetica".into();
    let out = e
        .apply_page_text_edits(
            &source,
            0,
            &PageTextEdits {
                boxes: vec![b],
                ..Default::default()
            },
        )
        .unwrap();
    let bindings = pdfium_render::prelude::Pdfium::default();
    let loaded = bindings.load_pdf_from_byte_slice(&out, None).unwrap();
    let page = loaded.pages().get(0).unwrap();
    let text = page.text().unwrap();
    let rect = text
        .chars()
        .iter()
        .find(|c| c.unicode_char() == Some('P') && c.tight_bounds().unwrap().bottom().value < 700.)
        .unwrap()
        .tight_bounds()
        .unwrap();
    assert!(
        rect.left().value >= 49. && rect.left().value <= 53.,
        "Unexpected X: {}",
        rect.left().value
    );
}

#[test]
fn pdf_alone_restores_boxes_and_replacement_does_not_duplicate() {
    let e = engine();
    let source = e.sample().unwrap();
    let b = box_at("First version");
    let first = e
        .apply_page_text_edits(
            &source,
            0,
            &PageTextEdits {
                boxes: vec![b],
                ..Default::default()
            },
        )
        .unwrap();
    let region = e
        .inspect_text(&first, 0)
        .unwrap()
        .into_iter()
        .find(|r| r.text_box.is_some())
        .unwrap();
    let mut b = region.text_box.unwrap();
    assert_eq!(b.width, 400.);
    b.text = "Second version".into();
    let second = e
        .apply_page_text_edits(
            &first,
            0,
            &PageTextEdits {
                replacements: vec![TextEdit {
                    locator: region.locator,
                    replacement: b,
                }],
                boxes: vec![],
            },
        )
        .unwrap();
    let text = e.extract_text(&second, 0).unwrap();
    assert!(text.contains("Second version"));
    assert!(!text.contains("First version"));
    assert_eq!(
        e.inspect_text(&second, 0)
            .unwrap()
            .iter()
            .filter(|r| r.text_box.is_some())
            .count(),
        1
    );
}

#[test]
fn draft_lines_share_pdf_widths_alignment_and_baselines() {
    let mut b = box_at("iiWW\nA");
    b.width = 27.;
    b.style.font_family = "Helvetica".into();
    b.style.font_size = 12.;
    b.style.alignment = "right".into();
    let lines = layout_text_draft(&b).unwrap();
    assert_eq!(
        lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>(),
        ["iiW", "W", "A"]
    );
    assert_eq!(lines.iter().map(|l| l.start).collect::<Vec<_>>(), [0, 3, 5]);
    for (i, line) in lines.iter().enumerate() {
        assert!((line.x + line.advances.last().unwrap() - b.width).abs() < 0.01);
        assert!((line.baseline - (12. + i as f32 * 16.2)).abs() < 0.01);
    }
    b.text = "日本A\n次".into();
    b.style.font_family = "noto-sans-jp".into();
    b.style.alignment = "center".into();
    let lines = layout_text_draft(&b).unwrap();
    assert_eq!(
        lines.iter().map(|l| l.text.as_str()).collect::<Vec<_>>(),
        ["日本", "A", "次"]
    );
    assert!((2. * lines[0].x + lines[0].advances.last().unwrap() - b.width).abs() < 0.01);
}
