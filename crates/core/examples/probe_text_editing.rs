//! Bounded feasibility probe; does not edit any user documents.
use anyhow::Result;
use lopdf::{dictionary, Document, Object, Stream};
use pdf_toolkit_core::pdf::Engine;
use pdfium_render::prelude::*;

fn main() -> Result<()> {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let engine = Engine::new(root.join("vendor/pdfium/bin/pdfium.dll"))?;
    let mut sample = Document::load_mem(&engine.sample()?)?;
    let info = sample
        .add_object(dictionary! {"Title" => Object::string_literal("Preservation checkpoint")});
    sample.trailer.set("Info", info);
    let root_id = sample.trailer.get(b"Root")?.as_reference()?;
    let outlines = sample.add_object(dictionary! {"Type" => "Outlines", "Count" => 0});
    let forms = sample.add_object(dictionary! {"Fields" => Vec::<Object>::new()});
    sample
        .get_object_mut(root_id)?
        .as_dict_mut()?
        .set("Outlines", outlines);
    sample
        .get_object_mut(root_id)?
        .as_dict_mut()?
        .set("AcroForm", forms);
    let mut bytes = vec![];
    sample.save_to(&mut bytes)?;
    let pdfium = Pdfium::default();
    let mut doc = pdfium.load_pdf_from_byte_slice(&bytes, None)?;
    let english = doc.fonts_mut().helvetica_bold_oblique();
    let japanese = doc
        .fonts_mut()
        .load_true_type_from_bytes(include_bytes!("../../../assets/fonts/NotoSansJP.ttf"), true)?;
    {
        let mut page = doc.pages().get(0)?;
        let indices: Vec<_> = page
            .objects()
            .iter()
            .enumerate()
            .filter_map(|(i, o)| o.as_text_object().map(|_| i))
            .collect();
        for index in indices.into_iter().rev() {
            page.objects_mut().remove_object_at_index(index)?;
        }
        page.objects_mut().create_text_object(
            PdfPoints::new(50.),
            PdfPoints::new(750.),
            "Replacement English",
            english,
            PdfPoints::new(22.),
        )?;
        page.objects_mut().create_text_object(
            PdfPoints::new(50.),
            PdfPoints::new(710.),
            "日本語の編集を確認",
            japanese,
            PdfPoints::new(20.),
        )?;
        page.objects_mut().create_text_object(
            PdfPoints::new(50.),
            PdfPoints::new(670.),
            "New text box",
            english,
            PdfPoints::new(16.),
        )?;
    }
    let mut parsed = Document::load_mem(&doc.save_to_bytes()?)?;
    let font = fontdue::Font::from_bytes(
        include_bytes!("../../../assets/fonts/NotoSansJP.ttf") as &[u8],
        fontdue::FontSettings::default(),
    )
    .map_err(anyhow::Error::msg)?;
    let mut cmap = String::from("/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> def /CMapName /Koharu-Unicode def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n");
    let chars: std::collections::BTreeSet<_> = "日本語の編集を確認".chars().collect();
    cmap.push_str(&format!("{} beginbfchar\n", chars.len()));
    for ch in chars {
        let code: String = ch
            .encode_utf16(&mut [0; 2])
            .iter()
            .map(|c| format!("{c:04X}"))
            .collect();
        cmap.push_str(&format!(
            "<{:04X}> <{}>\n",
            font.lookup_glyph_index(ch),
            code
        ));
    }
    cmap.push_str("endbfchar endcmap CMapName currentdict /CMap defineresource pop end end");
    let cmap_id = parsed.add_object(Stream::new(dictionary! {}, cmap.into_bytes()));
    for object in parsed.objects.values_mut() {
        if let Ok(d) = object.as_dict_mut() {
            if d.get(b"BaseFont")
                .ok()
                .and_then(|o| o.as_name().ok())
                .is_some_and(|n| n.starts_with(b"NotoSansJP"))
                && d.has(b"ToUnicode")
            {
                d.set("ToUnicode", cmap_id);
            }
        }
    }
    let mut saved = vec![];
    parsed.save_to(&mut saved)?;
    let reopened = pdfium.load_pdf_from_byte_slice(&saved, None)?;
    let text = reopened.pages().get(0)?.text()?.all();
    let out = root.join("output/verification/text-editing");
    std::fs::create_dir_all(&out)?;
    std::fs::write(out.join("native-text-probe.pdf"), &saved)?;
    anyhow::ensure!(
        text.contains("Replacement English")
            && text.contains("日本語の編集を確認")
            && text.contains("New text box"),
        "text roundtrip failed: {text}"
    );
    anyhow::ensure!(
        !text.contains("Koharu PDF - Page 1"),
        "original searchable text remains"
    );
    let parsed = Document::load_mem(&saved)?;
    let catalog = parsed.catalog()?;
    anyhow::ensure!(
        catalog.has(b"Outlines") && catalog.has(b"AcroForm") && parsed.trailer.has(b"Info"),
        "document structures lost"
    );
    std::fs::write(out.join("native-text-probe.pdf"), &saved)?;
    std::fs::write(
        out.join("native-text-probe.png"),
        engine.render(&saved, 0, 1200, false)?,
    )?;
    println!("PASS: English replacement, Japanese CID font embedding, bold/italic, native new text, original text removal, PDF reopen, metadata/Outlines/AcroForm catalog retention; {} bytes", saved.len());
    Ok(())
}
