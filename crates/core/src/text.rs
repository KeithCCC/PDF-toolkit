//! Native PDF text operations. Replacements remove original objects; new text is never rasterized.
use crate::{
    document::digest,
    fonts::{self, ResolvedFont},
    pdf::{operation_lock, Engine},
};
use anyhow::{ensure, Context, Result};
use lopdf::{
    content::{Content, Operation},
    dictionary, Dictionary, Document, Object, ObjectId, Stream,
};
use pdfium_render::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct TextStyle {
    pub font_family: String,
    pub font_size: f32,
    pub bold: bool,
    pub italic: bool,
    pub underline: bool,
    pub color: String,
    pub alignment: String,
}
impl Default for TextStyle {
    fn default() -> Self {
        Self {
            font_family: "noto-sans-jp".into(),
            font_size: 16.,
            bold: false,
            italic: false,
            underline: false,
            color: "#202020".into(),
            alignment: "left".into(),
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct TextBox {
    pub id: String,
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub style: TextStyle,
}
impl TextBox {
    pub fn validate_page_bounds(&self, width: f32, height: f32) -> Result<()> {
        ensure!(
            self.x + self.width <= width + 0.1 && self.y + self.height <= height + 0.1,
            crate::i18n::choose(
                "テキストボックスがページの範囲外です",
                "Text box extends beyond the page"
            )
        );
        Ok(())
    }
    pub fn validate(&self) -> Result<()> {
        ensure!(
            !self.id.is_empty()
                && self.id.len() <= 100
                && self
                    .id
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '-'),
            "Invalid text ID"
        );
        ensure!(
            [
                self.x,
                self.y,
                self.width,
                self.height,
                self.style.font_size
            ]
            .iter()
            .all(|v| v.is_finite())
                && self.x >= 0.
                && self.y >= 0.
                && (10. ..=3000.).contains(&self.width)
                && (10. ..=3000.).contains(&self.height)
                && (6. ..=144.).contains(&self.style.font_size),
            crate::i18n::choose(
                "文字の位置・サイズを確認してください",
                "Invalid text geometry or font size"
            )
        );
        ensure!(
            self.text.len() <= 32000
                && !self
                    .text
                    .chars()
                    .any(|c| c.is_control() && c != '\n' && c != '\r'),
            "Unsupported text characters"
        );
        ensure!(
            ["left", "center", "right"].contains(&self.style.alignment.as_str()),
            "Invalid alignment"
        );
        rgb(&self.style.color)?;
        Ok(())
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct TextLocator {
    pub object_index: usize,
    pub fingerprint: String,
    #[serde(default)]
    pub box_id: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct TextEdit {
    pub locator: TextLocator,
    pub replacement: TextBox,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct PageTextEdits {
    pub replacements: Vec<TextEdit>,
    pub boxes: Vec<TextBox>,
}
impl PageTextEdits {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            self.boxes.len() + self.replacements.len() <= 1000,
            "Too many text edits"
        );
        let mut ids = HashSet::new();
        for b in self
            .boxes
            .iter()
            .chain(self.replacements.iter().map(|r| &r.replacement))
        {
            b.validate()?;
            ensure!(ids.insert(&b.id), "Duplicate text box ID");
        }
        Ok(())
    }
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TextRegion {
    pub locator: TextLocator,
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub style: TextStyle,
    pub supported: bool,
    pub reason: Option<String>,
    pub text_box: Option<TextBox>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
struct SavedBox {
    version: u32,
    text_box: TextBox,
    resource: String,
    fingerprint: String,
}
fn rgb(s: &str) -> Result<[f32; 3]> {
    ensure!(
        s.len() == 7 && s.starts_with('#') && s.is_ascii(),
        "Invalid text color"
    );
    Ok([
        u8::from_str_radix(&s[1..3], 16)? as f32 / 255.,
        u8::from_str_radix(&s[3..5], 16)? as f32 / 255.,
        u8::from_str_radix(&s[5..7], 16)? as f32 / 255.,
    ])
}
fn num(v: f32) -> Object {
    Object::Real(v)
}
fn inherited(doc: &Document, mut page: ObjectId, key: &[u8]) -> Result<Object> {
    for _ in 0..100 {
        let d = doc.get_dictionary(page)?;
        if let Ok(v) = d.get(key) {
            return Ok(doc.dereference(v)?.1.clone());
        }
        page = d.get(b"Parent")?.as_reference()?;
    }
    anyhow::bail!("Missing page property")
}
fn crop(doc: &Document, page: ObjectId) -> Result<[f32; 4]> {
    let o = inherited(doc, page, b"CropBox").or_else(|_| inherited(doc, page, b"MediaBox"))?;
    let a = o.as_array()?;
    ensure!(a.len() == 4, "Invalid page bounds");
    let mut r = [0.; 4];
    for (i, v) in a.iter().enumerate() {
        r[i] = v.as_float()?;
    }
    Ok(r)
}
fn object_fingerprint(doc: &Document, object: &Object, depth: usize) -> Result<String> {
    ensure!(depth < 24, "Text resource nesting is unsupported");
    let mut data = vec![];
    match object {
        Object::Reference(id) => return object_fingerprint(doc, doc.get_object(*id)?, depth + 1),
        Object::Stream(stream) => {
            data.extend_from_slice(
                digest(
                    &stream
                        .decompressed_content()
                        .unwrap_or_else(|_| stream.content.clone()),
                )
                .as_bytes(),
            );
            let mut dict = stream.dict.clone();
            for key in [b"Length".as_slice(), b"Filter", b"DecodeParms"] {
                dict.remove(key);
            }
            data.extend_from_slice(
                object_fingerprint(doc, &Object::Dictionary(dict), depth + 1)?.as_bytes(),
            );
        }
        Object::Dictionary(dict) => {
            let mut entries: Vec<_> = dict.iter().collect();
            entries.sort_by(|a, b| a.0.cmp(b.0));
            for (key, value) in entries {
                data.extend_from_slice(&(key.len() as u32).to_be_bytes());
                data.extend_from_slice(key);
                data.extend_from_slice(object_fingerprint(doc, value, depth + 1)?.as_bytes());
            }
        }
        Object::Array(array) => {
            for value in array {
                data.extend_from_slice(object_fingerprint(doc, value, depth + 1)?.as_bytes());
            }
        }
        Object::Integer(value) => {
            data.extend_from_slice(format!("{:.6}", *value as f64).as_bytes())
        }
        Object::Real(value) => data.extend_from_slice(format!("{:.6}", *value as f64).as_bytes()),
        Object::String(bytes, _) | Object::Name(bytes) => data.extend_from_slice(bytes),
        _ => data.extend_from_slice(format!("{object:?}").as_bytes()),
    }
    Ok(digest(&data))
}
fn isolate_page_content(doc: &mut Document, page: ObjectId) -> Result<()> {
    let existing = doc.get_page_contents(page);
    let guarded = existing
        .first()
        .and_then(|id| doc.get_object(*id).ok())
        .and_then(|o| o.as_stream().ok())
        .is_some_and(|s| s.dict.has(b"KoharuTextGuard"));
    if guarded {
        return Ok(());
    }
    let begin = doc.add_object(Stream::new(
        dictionary! {"KoharuTextGuard"=>true},
        b"q\n".to_vec(),
    ));
    let end = doc.add_object(Stream::new(dictionary! {}, b"Q\n".to_vec()));
    let contents: Vec<Object> = std::iter::once(begin)
        .chain(existing)
        .chain(std::iter::once(end))
        .map(Object::Reference)
        .collect();
    doc.get_object_mut(page)?
        .as_dict_mut()?
        .set("Contents", contents);
    Ok(())
}
fn saved_boxes(doc: &Document, page: ObjectId) -> Vec<SavedBox> {
    let records = doc
        .get_dictionary(page)
        .ok()
        .and_then(|d| d.get(b"KoharuTextBoxes").ok())
        .and_then(|v| v.as_str().ok())
        .and_then(|b| serde_json::from_slice::<Vec<SavedBox>>(b).ok())
        .unwrap_or_default();
    let resources = inherited(doc, page, b"Resources").ok();
    let objects = resources
        .as_ref()
        .and_then(|r| r.as_dict().ok())
        .and_then(|d| d.get(b"XObject").ok())
        .and_then(|v| doc.dereference(v).ok())
        .and_then(|(_, o)| o.as_dict().ok());
    records
        .into_iter()
        .filter(|r| {
            r.text_box.validate().is_ok()
                && valid_box_placement(doc, page, r)
                && objects
                    .and_then(|d| d.get(r.resource.as_bytes()).ok())
                    .and_then(|v| doc.dereference(v).ok())
                    .and_then(|(_, o)| o.as_stream().ok())
                    .is_some_and(|s| {
                        r.version == 2
                            && object_fingerprint(doc, &Object::Stream(s.clone()), 0)
                                .is_ok_and(|hash| hash == r.fingerprint)
                    })
        })
        .collect()
}

// Match the page's Form invocations to PDFium's top-level Form objects in
// drawing order. Only validated Koharu boxes can become edit targets.
pub(crate) fn reader_form_boxes(bytes: &[u8], page_index: u16) -> Result<Vec<Option<String>>> {
    let doc = Document::load_mem(bytes)?;
    let page = *doc
        .get_pages()
        .get(&(u32::from(page_index) + 1))
        .context("Page missing")?;
    let boxes = saved_boxes(&doc, page);
    if boxes.is_empty() {
        return Ok(Vec::new());
    }
    let resources = inherited(&doc, page, b"Resources")?;
    let xobjects = doc
        .dereference(resources.as_dict()?.get(b"XObject")?)?
        .1
        .as_dict()?;
    let mut forms = Vec::new();
    for op in Content::decode(&doc.get_page_content(page))?.operations {
        if op.operator != "Do" {
            continue;
        }
        let name = op
            .operands
            .first()
            .context("Missing XObject name")?
            .as_name()?;
        let stream = doc.dereference(xobjects.get(name)?)?.1.as_stream()?;
        if stream.dict.get(b"Subtype")?.as_name()? == b"Form" {
            forms.push(
                boxes
                    .iter()
                    .find(|b| b.resource.as_bytes() == name)
                    .map(|b| b.text_box.id.clone()),
            );
        }
    }
    Ok(forms)
}

pub(crate) fn supports_native_text(obj: &PdfPageObject) -> Result<bool> {
    let t = obj.as_text_object().context("Not a text object")?;
    let m = obj.matrix()?;
    Ok(m.b().abs() < 0.001
        && m.c().abs() < 0.001
        && m.a() > 0.
        && m.d() > 0.
        && (m.a() - m.d()).abs() < 0.001
        && t.render_mode() == PdfPageTextRenderMode::FilledUnstroked
        && obj.fill_color()?.alpha() == 255
        && obj.get_clip_path().is_none_or(|c| c.is_empty()))
}
// The resource can survive an external deletion or move. Only restore metadata
// when exactly one invocation still has the geometry that Koharu wrote.
fn valid_box_placement(doc: &Document, page: ObjectId, record: &SavedBox) -> bool {
    let Ok(content) = Content::decode(&doc.get_page_content(page)) else {
        return false;
    };
    let Ok(c) = crop(doc, page) else {
        return false;
    };
    let mut matrix = [1f32, 0., 0., 1., 0., 0.];
    let mut stack = Vec::new();
    let mut count = 0;
    for op in content.operations {
        match op.operator.as_str() {
            "q" => stack.push(matrix),
            "Q" => {
                let Some(saved) = stack.pop() else {
                    return false;
                };
                matrix = saved;
            }
            "cm" => {
                let values: Result<Vec<f32>, _> =
                    op.operands.iter().map(Object::as_float).collect();
                let Ok(v) = values else {
                    return false;
                };
                if v.len() != 6 {
                    return false;
                }
                let m = matrix;
                matrix = [
                    v[0] * m[0] + v[1] * m[2],
                    v[0] * m[1] + v[1] * m[3],
                    v[2] * m[0] + v[3] * m[2],
                    v[2] * m[1] + v[3] * m[3],
                    v[4] * m[0] + v[5] * m[2] + m[4],
                    v[4] * m[1] + v[5] * m[3] + m[5],
                ];
            }
            "Do" if op.operands.first().and_then(|o| o.as_name().ok())
                == Some(record.resource.as_bytes()) =>
            {
                count += 1;
                let b = &record.text_box;
                let expected = [1., 0., 0., 1., c[0] + b.x, c[3] - b.y - b.height];
                if matrix
                    .iter()
                    .zip(expected)
                    .any(|(a, b)| !a.is_finite() || (*a - b).abs() > 0.01)
                {
                    return false;
                }
            }
            _ => {}
        }
    }
    count == 1 && stack.is_empty()
}
fn locator(obj: &PdfPageObject, index: usize) -> Result<TextLocator> {
    let m = obj.matrix()?;
    let s = obj.as_text_object().context("Not a text object")?.text();
    Ok(TextLocator {
        object_index: index,
        fingerprint: digest(
            format!(
                "{s}|{:.4},{:.4},{:.4},{:.4},{:.4},{:.4}",
                m.a(),
                m.b(),
                m.c(),
                m.d(),
                m.e(),
                m.f()
            )
            .as_bytes(),
        ),
        box_id: None,
    })
}
impl Engine {
    pub fn extract_text(&self, bytes: &[u8], page_index: u16) -> Result<String> {
        let _g = operation_lock()?;
        let doc = self.pdfium.load_pdf_from_byte_slice(bytes, None)?;
        let text = doc.pages().get(page_index as i32)?.text()?.all();
        Ok(text)
    }
    pub fn inspect_text(&self, bytes: &[u8], page_index: u16) -> Result<Vec<TextRegion>> {
        let _g = operation_lock()?;
        let doc = self.pdfium.load_pdf_from_byte_slice(bytes, None)?;
        let page = doc.pages().get(page_index as i32)?;
        let parsed = Document::load_mem(bytes)?;
        let page_id = *parsed
            .get_pages()
            .get(&(page_index as u32 + 1))
            .context("Page missing")?;
        let c = crop(&parsed, page_id)?;
        let mut regions = vec![];
        for (i, obj) in page.objects().iter().enumerate() {
            if let Some(t) = obj.as_text_object() {
                let bounds = obj.bounds()?.to_rect();
                let m = obj.matrix()?;
                let supported = supports_native_text(&obj)?;
                let color = obj.fill_color()?;
                let family = t.font().name();
                let style = TextStyle {
                    font_family: fonts::native_family(&family),
                    font_size: t.scaled_font_size().value,
                    bold: t.font().weight().is_ok_and(|w| {
                        matches!(
                            w,
                            PdfFontWeight::Weight700Bold
                                | PdfFontWeight::Weight800
                                | PdfFontWeight::Weight900
                        )
                    }),
                    italic: t.font().is_italic(),
                    color: format!(
                        "#{:02x}{:02x}{:02x}",
                        color.red(),
                        color.green(),
                        color.blue()
                    ),
                    ..Default::default()
                };
                regions.push(TextRegion {
                    locator: locator(&obj, i)?,
                    text: t.text(),
                    x: m.e() - c[0],
                    y: c[3] - m.f() - style.font_size,
                    width: bounds.width().value.max(20.),
                    height: (bounds.height().value + style.font_size * 0.5)
                        .max(style.font_size * 1.4),
                    style,
                    supported,
                    reason: if supported {
                        None
                    } else {
                        Some(
                            crate::i18n::choose(
                                "この文字は複雑な変換・クリップを使用しています",
                                "This text uses clipping or a complex transform",
                            )
                            .into(),
                        )
                    },
                    text_box: None,
                });
            }
        }
        for r in saved_boxes(&parsed, page_id) {
            let b = r.text_box;
            regions.push(TextRegion {
                locator: TextLocator {
                    object_index: 0,
                    fingerprint: r.fingerprint,
                    box_id: Some(b.id.clone()),
                },
                text: b.text.clone(),
                x: b.x,
                y: b.y,
                width: b.width,
                height: b.height,
                style: b.style.clone(),
                supported: true,
                reason: None,
                text_box: Some(b),
            });
        }
        Ok(regions)
    }
    pub fn apply_page_text_edits(
        &self,
        bytes: &[u8],
        page_index: u16,
        edits: &PageTextEdits,
    ) -> Result<Vec<u8>> {
        edits.validate()?;
        if edits.boxes.is_empty() && edits.replacements.is_empty() {
            return Ok(bytes.to_vec());
        }
        let regions = self.inspect_text(bytes, page_index)?;
        for r in &edits.replacements {
            ensure!(
                regions
                    .iter()
                    .any(|p| p.locator == r.locator && p.supported),
                crate::i18n::choose(
                    "文字が変更されたため編集画面を開き直してください",
                    "This text changed or is unsupported. Reopen the editor"
                )
            );
        }
        let native: Vec<_> = edits
            .replacements
            .iter()
            .filter(|r| r.locator.box_id.is_none())
            .collect();
        let mut working = if native.is_empty() {
            bytes.to_vec()
        } else {
            let _g = operation_lock()?;
            let doc = self.pdfium.load_pdf_from_byte_slice(bytes, None)?;
            {
                let mut page = doc.pages().get(page_index as i32)?;
                let mut indices: Vec<_> = native.iter().map(|r| r.locator.object_index).collect();
                indices.sort_unstable();
                indices.dedup();
                for index in indices.into_iter().rev() {
                    page.objects_mut().remove_object_at_index(index)?;
                }
            }
            doc.save_to_bytes()?
        };
        let mut parsed = Document::load_mem(&working)?;
        let id = *parsed
            .get_pages()
            .get(&(page_index as u32 + 1))
            .context("Page missing")?;
        let mut records = saved_boxes(&parsed, id);
        let removed: HashSet<_> = edits
            .replacements
            .iter()
            .filter_map(|r| r.locator.box_id.as_ref())
            .collect();
        let removed_names: HashSet<_> = records
            .iter()
            .filter(|r| removed.contains(&r.text_box.id))
            .map(|r| r.resource.clone())
            .collect();
        if !removed_names.is_empty() {
            let mut content = Content::decode(&parsed.get_page_content(id))?;
            content.operations.retain(|op| {
                !(op.operator == "Do"
                    && op
                        .operands
                        .first()
                        .and_then(|v| v.as_name().ok())
                        .is_some_and(|n| {
                            removed_names.contains(&String::from_utf8_lossy(n).to_string())
                        }))
            });
            let stream = parsed.add_object(Stream::new(dictionary! {}, content.encode()?));
            parsed
                .get_object_mut(id)?
                .as_dict_mut()?
                .set("Contents", stream);
            records.retain(|r| !removed.contains(&r.text_box.id));
        }
        isolate_page_content(&mut parsed, id)?;
        for b in edits
            .boxes
            .iter()
            .chain(edits.replacements.iter().map(|r| &r.replacement))
        {
            if !b.text.is_empty() {
                records.push(append_box(&mut parsed, id, b)?);
            }
        }
        parsed.get_object_mut(id)?.as_dict_mut()?.set(
            "KoharuTextBoxes",
            Object::string_literal(serde_json::to_vec(&records)?),
        );
        working.clear();
        parsed.compress();
        parsed.save_to(&mut working)?;
        Ok(working)
    }
}

fn text_widths(font: &ResolvedFont, text: &str) -> Result<BTreeMap<char, f32>> {
    let chars: std::collections::BTreeSet<char> =
        text.chars().filter(|c| !c.is_control()).collect();
    match font {
        ResolvedFont::Builtin(name) => Ok(chars
            .into_iter()
            .map(|c| (c, crate::font_metrics::builtin_width(name, c)))
            .collect()),
        ResolvedFont::TrueType(bytes) => {
            let face = ttf_parser::Face::parse(bytes, 0)?;
            chars
                .into_iter()
                .map(|c| {
                    let glyph = face.glyph_index(c).context("Font missing character")?;
                    let advance = face.glyph_hor_advance(glyph).unwrap_or(face.units_per_em());
                    Ok((
                        c,
                        f32::from(advance) * 1000. / f32::from(face.units_per_em()),
                    ))
                })
                .collect()
        }
    }
}

#[derive(Debug, Serialize)]
pub struct TextLine {
    pub text: String,
    pub start: usize,
    pub x: f32,
    pub baseline: f32,
    /// Caret positions at Unicode scalar boundaries, relative to the start of the line.
    pub advances: Vec<f32>,
}

pub fn layout_text_draft(b: &TextBox) -> Result<Vec<TextLine>> {
    b.validate()?;
    let font = fonts::resolve_font(&b.style, &b.text)?;
    layout_lines(b, &text_widths(&font, &b.text)?)
}

fn layout_lines(b: &TextBox, widths: &BTreeMap<char, f32>) -> Result<Vec<TextLine>> {
    let size = b.style.font_size;
    let step = size * 1.35;
    let new_line = |start, number: usize| TextLine {
        text: String::new(),
        start,
        x: 0.,
        baseline: size + number as f32 * step,
        advances: vec![0.],
    };
    let mut lines = Vec::new();
    let mut line = new_line(0, 0);
    let mut offset = 0;
    for ch in b.text.replace("\r\n", "\n").replace('\r', "\n").chars() {
        if ch == '\n' {
            offset += 1;
            lines.push(line);
            line = new_line(offset, lines.len());
            continue;
        }
        let advance = widths[&ch] * size / 1000.;
        ensure!(advance <= b.width, "A character is wider than the text box");
        if line.advances.last().unwrap() + advance > b.width {
            lines.push(line);
            line = new_line(offset, lines.len());
        }
        line.text.push(ch);
        line.advances.push(line.advances.last().unwrap() + advance);
        offset += ch.len_utf16();
    }
    lines.push(line);
    ensure!(
        lines.len() as f32 * step <= b.height + 0.1,
        crate::i18n::choose(
            "文字が収まりません。枠を広げるか文字サイズを小さくしてください",
            "Text overflows the box. Enlarge it or reduce the font size"
        )
    );
    for line in &mut lines {
        let space = b.width - line.advances.last().unwrap();
        line.x = match b.style.alignment.as_str() {
            "center" => space / 2.,
            "right" => space,
            _ => 0.,
        };
    }
    Ok(lines)
}

fn font_resource(
    doc: &mut Document,
    font: &ResolvedFont,
    text: &str,
    widths: &BTreeMap<char, f32>,
) -> Result<(ObjectId, BTreeMap<char, u16>)> {
    let chars: std::collections::BTreeSet<_> = text.chars().filter(|c| !c.is_control()).collect();
    let mut codes = BTreeMap::new();
    match font {
        ResolvedFont::Builtin(name) => {
            for c in chars {
                codes.insert(c, c as u16);
            }
            let id=doc.add_object(dictionary!{"Type"=>"Font","Subtype"=>"Type1","BaseFont"=>Object::Name(name.as_bytes().to_vec()),"Encoding"=>"WinAnsiEncoding"});
            Ok((id, codes))
        }
        ResolvedFont::TrueType(bytes) => {
            let face = ttf_parser::Face::parse(bytes, 0)?;
            let mut gids = vec![0u8, 0];
            let mut w = vec![];
            let mut cmap=String::from("/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> def /CMapName /KoharuUnicode def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange\n");
            let pairs: Vec<_> = chars.into_iter().enumerate().collect();
            for chunk in pairs.chunks(100) {
                cmap.push_str(&format!("{} beginbfchar\n", chunk.len()));
                for (i, c) in chunk {
                    let code = (*i + 1) as u16;
                    let glyph = face.glyph_index(*c).context("Font missing character")?;
                    gids.extend_from_slice(&glyph.0.to_be_bytes());
                    let width = widths[c];
                    codes.insert(*c, code);
                    w.push(Object::Integer(code as i64));
                    w.push(Object::Array(vec![num(width)]));
                    let mut buffer = [0u16; 2];
                    let unicode: String = c
                        .encode_utf16(&mut buffer)
                        .iter()
                        .map(|v| format!("{v:04X}"))
                        .collect();
                    cmap.push_str(&format!("<{code:04X}> <{unicode}>\n"));
                }
                cmap.push_str("endbfchar\n");
            }
            cmap.push_str("endcmap CMapName currentdict /CMap defineresource pop end end");
            let file_key = format!("KoharuFontFile{}", digest(bytes));
            let existing = doc
                .catalog()?
                .get(file_key.as_bytes())
                .ok()
                .and_then(|o| o.as_reference().ok());
            let file_id = if let Some(id) = existing {
                id
            } else {
                let id = doc.add_object(Stream::new(
                    dictionary! {"Length1"=>bytes.len() as i64},
                    bytes.clone(),
                ));
                let root = doc.trailer.get(b"Root")?.as_reference()?;
                doc.get_object_mut(root)?.as_dict_mut()?.set(file_key, id);
                id
            };
            let name = format!("Koharu{}", &digest(bytes)[..12]);
            let bbox = face.global_bounding_box();
            let unit = face.units_per_em() as f32;
            let scale = |v: i16| num(v as f32 * 1000. / unit);
            let desc=doc.add_object(dictionary!{"Type"=>"FontDescriptor","FontName"=>Object::Name(name.as_bytes().to_vec()),"Flags"=>32,"FontBBox"=>vec![scale(bbox.x_min),scale(bbox.y_min),scale(bbox.x_max),scale(bbox.y_max)],"ItalicAngle"=>0,"Ascent"=>scale(face.ascender()),"Descent"=>scale(face.descender()),"CapHeight"=>scale(face.ascender()),"StemV"=>80,"FontFile2"=>file_id});
            let gid_id = doc.add_object(Stream::new(dictionary! {}, gids));
            let unicode = doc.add_object(Stream::new(dictionary! {}, cmap.into_bytes()));
            let descendant=doc.add_object(dictionary!{"Type"=>"Font","Subtype"=>"CIDFontType2","BaseFont"=>Object::Name(name.as_bytes().to_vec()),"CIDSystemInfo"=>dictionary!{"Registry"=>Object::string_literal("Adobe"),"Ordering"=>Object::string_literal("Identity"),"Supplement"=>0},"FontDescriptor"=>desc,"CIDToGIDMap"=>gid_id,"W"=>w});
            let id=doc.add_object(dictionary!{"Type"=>"Font","Subtype"=>"Type0","BaseFont"=>Object::Name(name.into_bytes()),"Encoding"=>"Identity-H","DescendantFonts"=>vec![Object::Reference(descendant)],"ToUnicode"=>unicode});
            Ok((id, codes))
        }
    }
}
fn append_box(doc: &mut Document, page: ObjectId, b: &TextBox) -> Result<SavedBox> {
    b.validate()?;
    let c = crop(doc, page)?;
    b.validate_page_bounds(c[2] - c[0], c[3] - c[1])?;
    let font = fonts::resolve_font(&b.style, &b.text)?;
    let widths = text_widths(&font, &b.text)?;
    let lines = layout_lines(b, &widths)?;
    let (font_id, codes) = font_resource(doc, &font, &b.text, &widths)?;
    let two_bytes = matches!(font, ResolvedFont::TrueType(_));
    let size = b.style.font_size;
    let rgb = rgb(&b.style.color)?;
    let mut operations = vec![Operation::new("rg", rgb.map(num).to_vec())];
    for line in lines {
        let w = line.advances.last().unwrap();
        let x = line.x;
        let y = b.height - line.baseline;
        let encoded: Vec<u8> = line
            .text
            .chars()
            .flat_map(|c| {
                if two_bytes {
                    codes[&c].to_be_bytes().to_vec()
                } else {
                    vec![codes[&c] as u8]
                }
            })
            .collect();
        operations.extend([
            Operation::new("BT", vec![]),
            Operation::new("Tf", vec![Object::Name(b"F1".to_vec()), num(size)]),
            Operation::new(
                "Tm",
                vec![1.into(), 0.into(), 0.into(), 1.into(), num(x), num(y)],
            ),
            Operation::new(
                "Tj",
                vec![Object::String(encoded, lopdf::StringFormat::Hexadecimal)],
            ),
            Operation::new("ET", vec![]),
        ]);
        if b.style.underline {
            operations.extend([
                Operation::new("RG", rgb.map(num).to_vec()),
                Operation::new("w", vec![num((size / 18.).max(0.5))]),
                Operation::new("m", vec![num(x), num(y - size * 0.12)]),
                Operation::new("l", vec![num(x + w), num(y - size * 0.12)]),
                Operation::new("S", vec![]),
            ]);
        }
    }
    let content = Content { operations }.encode()?;
    let form=doc.add_object(Stream::new(dictionary!{"Type"=>"XObject","Subtype"=>"Form","BBox"=>vec![0.into(),0.into(),num(b.width),num(b.height)],"Resources"=>dictionary!{"Font"=>dictionary!{"F1"=>font_id}}},content));
    let fingerprint = object_fingerprint(doc, doc.get_object(form)?, 0)?;
    let resource = format!("KoharuBox{}", crate::model::id().replace('-', ""));
    let mut resources = inherited(doc, page, b"Resources")
        .ok()
        .and_then(|v| v.as_dict().ok().cloned())
        .unwrap_or_default();
    let mut objects = resources
        .get(b"XObject")
        .ok()
        .and_then(|v| doc.dereference(v).ok())
        .and_then(|(_, o)| o.as_dict().ok())
        .cloned()
        .unwrap_or_default();
    objects.set(resource.clone(), form);
    resources.set("XObject", objects);
    doc.get_object_mut(page)?
        .as_dict_mut()?
        .set("Resources", resources);
    let call = Content {
        operations: vec![
            Operation::new("q", vec![]),
            Operation::new(
                "cm",
                vec![
                    1.into(),
                    0.into(),
                    0.into(),
                    1.into(),
                    num(c[0] + b.x),
                    num(c[3] - b.y - b.height),
                ],
            ),
            Operation::new("Do", vec![Object::Name(resource.as_bytes().to_vec())]),
            Operation::new("Q", vec![]),
        ],
    }
    .encode()?;
    let stream = doc.add_object(Stream::new(Dictionary::new(), call));
    let original = doc.get_page_contents(page);
    let mut streams: Vec<Object> = original.into_iter().map(Object::Reference).collect();
    streams.push(Object::Reference(stream));
    doc.get_object_mut(page)?
        .as_dict_mut()?
        .set("Contents", streams);
    Ok(SavedBox {
        version: 2,
        text_box: b.clone(),
        resource,
        fingerprint,
    })
}
