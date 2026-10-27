//! Output-only decorations. Source PDF bytes are never changed.
use crate::model::Page;
use anyhow::{Context, Result};
use lopdf::{dictionary, Document, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Decorations {
    pub numbering: Numbering,
    pub watermark: Watermark,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NumberFormat {
    #[default]
    Plain,
    Fraction,
    PageOf,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Numbering {
    pub enabled: bool,
    pub start: u32,
    pub skip_first: bool,
    /// None means all pages; Some(empty) means no pages.
    pub page_ids: Option<Vec<String>>,
    pub format: NumberFormat,
    pub position: String,
    pub margin: f32,
    pub size: f32,
    pub color: String,
}
impl Default for Numbering {
    fn default() -> Self {
        Self {
            enabled: false,
            start: 1,
            skip_first: false,
            page_ids: None,
            format: NumberFormat::Plain,
            position: "bottom_center".into(),
            margin: 24.,
            size: 12.,
            color: "#202020".into(),
        }
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Watermark {
    pub enabled: bool,
    pub text: String,
    pub page_ids: Option<Vec<String>>,
    pub position: String,
    pub size: f32,
    pub color: String,
    pub transparency: f32,
    pub angle: f32,
}
impl Default for Watermark {
    fn default() -> Self {
        Self {
            enabled: false,
            text: crate::i18n::text("r077").into(),
            page_ids: None,
            position: "center".into(),
            size: 48.,
            color: "#808080".into(),
            transparency: 70.,
            angle: 45.,
        }
    }
}
fn selected(ids: &Option<Vec<String>>, id: &str) -> bool {
    ids.as_ref().is_none_or(|ids| ids.iter().any(|p| p == id))
}
fn rgb(color: &str) -> Result<[u8; 3]> {
    anyhow::ensure!(
        color.len() == 7 && color.starts_with('#') && color.is_ascii(),
        crate::ui_message!("r078")
    );
    Ok([
        u8::from_str_radix(&color[1..3], 16)?,
        u8::from_str_radix(&color[3..5], 16)?,
        u8::from_str_radix(&color[5..7], 16)?,
    ])
}
impl Decorations {
    pub fn validate(&self) -> Result<()> {
        let n = &self.numbering;
        let w = &self.watermark;
        anyhow::ensure!(
            n.start > 0
                && n.start <= 1_000_000
                && n.margin.is_finite()
                && (0. ..=1000.).contains(&n.margin)
                && (6. ..=144.).contains(&n.size),
            crate::ui_message!("r079")
        );
        anyhow::ensure!(
            [
                "top_left",
                "top_center",
                "top_right",
                "bottom_left",
                "bottom_center",
                "bottom_right"
            ]
            .contains(&n.position.as_str()),
            crate::ui_message!("r080")
        );
        anyhow::ensure!(
            [
                "center",
                "top_left",
                "top_center",
                "top_right",
                "bottom_left",
                "bottom_center",
                "bottom_right"
            ]
            .contains(&w.position.as_str()),
            crate::ui_message!("r081")
        );
        anyhow::ensure!(
            (6. ..=144.).contains(&w.size)
                && (0. ..=100.).contains(&w.transparency)
                && (-180. ..=180.).contains(&w.angle)
                && w.text.chars().count() <= 200
                && (!w.enabled || !w.text.trim().is_empty())
                && !w.text.chars().any(char::is_control),
            crate::ui_message!("r082")
        );
        rgb(&n.color)?;
        rgb(&w.color)?;
        Ok(())
    }
    pub fn copy_page_id(&mut self, old: &str, new: &str) {
        for ids in [&mut self.numbering.page_ids, &mut self.watermark.page_ids]
            .into_iter()
            .flatten()
        {
            if ids.iter().any(|id| id == old) {
                ids.push(new.into());
            }
        }
    }
}
pub fn labels(ids: &[&str], n: &Numbering) -> Result<Vec<Option<String>>> {
    let eligible: Vec<_> = ids
        .iter()
        .enumerate()
        .map(|(i, id)| n.enabled && !(n.skip_first && i == 0) && selected(&n.page_ids, id))
        .collect();
    let total = eligible.iter().filter(|v| **v).count();
    let mut offset = 0;
    eligible
        .into_iter()
        .map(|yes| {
            if !yes {
                return Ok(None);
            }
            let value = n
                .start
                .checked_add(offset)
                .context(crate::i18n::text("r083"))?;
            offset += 1;
            Ok(Some(match n.format {
                NumberFormat::Plain => value.to_string(),
                NumberFormat::Fraction => format!("{value} / {total}"),
                NumberFormat::PageOf => format!("Page {value} of {total}"),
            }))
        })
        .collect()
}
pub fn view_matrix(crop: [f32; 4], rotation: i32) -> Result<([f32; 6], f32, f32)> {
    let [x, y, r, t] = crop;
    let w = r - x;
    let h = t - y;
    anyhow::ensure!(
        crop.iter().all(|v| v.is_finite()) && w > 0. && h > 0.,
        crate::ui_message!("r084")
    );
    Ok(match rotation.rem_euclid(360) {
        0 => ([1., 0., 0., 1., x, y], w, h),
        90 => ([0., 1., -1., 0., r, y], h, w),
        180 => ([-1., 0., 0., -1., r, t], w, h),
        270 => ([0., -1., 1., 0., x, t], h, w),
        _ => anyhow::bail!(crate::ui_message!("r085")),
    })
}
fn inherited(doc: &Document, mut id: ObjectId, key: &[u8]) -> Result<Object> {
    for _ in 0..100 {
        let dict = doc.get_object(id)?.as_dict()?;
        if let Ok(obj) = dict.get(key) {
            return Ok(doc.dereference(obj)?.1.clone());
        }
        id = dict.get(b"Parent")?.as_reference()?;
    }
    anyhow::bail!(crate::ui_message!("r086"))
}
fn text_image(
    doc: &mut Document,
    text: &str,
    size: f32,
    color: &str,
    opacity: f32,
) -> Result<(ObjectId, f32, f32)> {
    static FONT: OnceLock<fontdue::Font> = OnceLock::new();
    let font = FONT.get_or_init(|| {
        fontdue::Font::from_bytes(
            include_bytes!("../../../assets/fonts/NotoSansJP.ttf") as &[u8],
            fontdue::FontSettings::default(),
        )
        .expect("bundled font")
    });
    let mut layout = fontdue::layout::Layout::new(fontdue::layout::CoordinateSystem::PositiveYDown);
    layout.reset(&fontdue::layout::LayoutSettings {
        x: 2.,
        y: 2.,
        ..Default::default()
    });
    layout.append(
        &[font],
        &fontdue::layout::TextStyle::new(text, size * 2., 0),
    );
    let width = layout
        .glyphs()
        .iter()
        .map(|g| (g.x + g.width as f32).ceil() as usize)
        .max()
        .unwrap_or(1)
        + 2;
    let height = layout
        .glyphs()
        .iter()
        .map(|g| (g.y + g.height as f32).ceil() as usize)
        .max()
        .unwrap_or(1)
        + 2;
    anyhow::ensure!(
        width.checked_mul(height).is_some_and(|n| n <= 32_000_000),
        crate::ui_message!("r087")
    );
    let mut alpha = vec![0u8; width * height];
    for g in layout.glyphs() {
        let (m, pixels) = font.rasterize_config(g.key);
        for y in 0..m.height {
            for x in 0..m.width {
                let px = g.x as i32 + x as i32;
                let py = g.y as i32 + y as i32;
                if px >= 0 && py >= 0 && (px as usize) < width && (py as usize) < height {
                    alpha[py as usize * width + px as usize] =
                        (pixels[y * m.width + x] as f32 * opacity).round() as u8;
                }
            }
        }
    }
    let mask=doc.add_object(Stream::new(dictionary!{"Type"=>"XObject","Subtype"=>"Image","Width"=>width as i64,"Height"=>height as i64,"ColorSpace"=>"DeviceGray","BitsPerComponent"=>8},alpha));
    let rgb = rgb(color)?;
    let image=doc.add_object(Stream::new(dictionary!{"Type"=>"XObject","Subtype"=>"Image","Width"=>width as i64,"Height"=>height as i64,"ColorSpace"=>"DeviceRGB","BitsPerComponent"=>8,"SMask"=>mask},rgb.repeat(width*height)));
    Ok((image, width as f32 / 2., height as f32 / 2.))
}
pub fn apply(
    bytes: &[u8],
    pages: &[Page],
    settings: &Decorations,
    check: impl Fn() -> Result<()>,
) -> Result<Vec<u8>> {
    let ids: Vec<_> = pages.iter().map(|p| p.id.as_str()).collect();
    apply_with_labels(
        bytes,
        pages,
        settings,
        labels(&ids, &settings.numbering)?,
        check,
    )
}
pub fn apply_single_page(
    bytes: &[u8],
    pages: &[Page],
    index: usize,
    settings: &Decorations,
    check: impl Fn() -> Result<()>,
) -> Result<Vec<u8>> {
    let ids: Vec<_> = pages.iter().map(|p| p.id.as_str()).collect();
    let labels = labels(&ids, &settings.numbering)?;
    let page = pages.get(index).context("Decoration page missing")?;
    apply_with_labels(
        bytes,
        std::slice::from_ref(page),
        settings,
        vec![labels[index].clone()],
        check,
    )
}
fn apply_with_labels(
    bytes: &[u8],
    pages: &[Page],
    settings: &Decorations,
    labels: Vec<Option<String>>,
    check: impl Fn() -> Result<()>,
) -> Result<Vec<u8>> {
    settings.validate()?;
    if !settings.numbering.enabled && !settings.watermark.enabled {
        return Ok(bytes.to_vec());
    }
    let mut doc = Document::load_mem(bytes)?;
    let pdf_pages = doc.get_pages();
    anyhow::ensure!(pdf_pages.len() == pages.len(), crate::ui_message!("r088"));
    for ((page_id, page), label) in pdf_pages.values().zip(pages).zip(labels) {
        check()?;
        let crop = inherited(&doc, *page_id, b"CropBox")
            .or_else(|_| inherited(&doc, *page_id, b"MediaBox"))?;
        let values = crop.as_array()?;
        anyhow::ensure!(values.len() == 4, crate::ui_message!("r084"));
        let crop = [
            values[0].as_float()?,
            values[1].as_float()?,
            values[2].as_float()?,
            values[3].as_float()?,
        ];
        let media = inherited(&doc, *page_id, b"MediaBox")?;
        let media = media.as_array()?;
        anyhow::ensure!(media.len() == 4, crate::ui_message!("r084"));
        let crop = [
            crop[0].max(media[0].as_float()?),
            crop[1].max(media[1].as_float()?),
            crop[2].min(media[2].as_float()?),
            crop[3].min(media[3].as_float()?),
        ];
        let unit = match doc.get_object(*page_id)?.as_dict()?.get(b"UserUnit") {
            Ok(value) => doc.dereference(value)?.1.as_float()?,
            Err(_) => 1.,
        };
        anyhow::ensure!(
            unit.is_finite() && unit > 0. && unit <= 75000.,
            crate::ui_message!("r089")
        );
        let (matrix, vw, vh) = view_matrix(crop, page.rotation)?;
        let mut xobjects = lopdf::Dictionary::new();
        let mut commands = String::new();
        let mut pieces = vec![];
        let w = &settings.watermark;
        let n = &settings.numbering;
        if w.enabled && selected(&w.page_ids, &page.id) {
            pieces.push((
                w.text.clone(),
                w.size,
                w.color.as_str(),
                1. - w.transparency / 100.,
                w.angle,
                w.position.as_str(),
                24.,
            ));
        }
        if let Some(label) = label {
            pieces.push((
                label,
                n.size,
                n.color.as_str(),
                1.,
                0.,
                n.position.as_str(),
                n.margin,
            ));
        }
        for (index, (text, size, color, opacity, angle, position, margin)) in
            pieces.into_iter().enumerate()
        {
            let (image, mut width, mut height) = text_image(&mut doc, &text, size, color, opacity)?;
            width /= unit;
            height /= unit;
            let margin = margin / unit;
            let a = angle.to_radians();
            let (sin, cos) = a.sin_cos();
            let bw = width * cos.abs() + height * sin.abs();
            let bh = width * sin.abs() + height * cos.abs();
            anyhow::ensure!(
                vw > 2. * margin && vh > 2. * margin,
                crate::ui_message!("r090")
            );
            let scale = ((vw - 2. * margin) / bw)
                .min((vh - 2. * margin) / bh)
                .min(1.);
            width *= scale;
            height *= scale;
            let bw = bw * scale;
            let bh = bh * scale;
            let cx = if position.ends_with("left") {
                margin + bw / 2.
            } else if position.ends_with("right") {
                vw - margin - bw / 2.
            } else {
                vw / 2.
            };
            let cy = if position.starts_with("top") {
                vh - margin - bh / 2.
            } else if position.starts_with("bottom") {
                margin + bh / 2.
            } else {
                vh / 2.
            };
            let tx = cx - (cos * width - sin * height) / 2.;
            let ty = cy - (sin * width + cos * height) / 2.;
            let name = format!("D{index}");
            xobjects.set(name.clone(), image);
            commands.push_str(&format!(
                "q {} {} {} {} {} {} cm /{} Do Q\n",
                cos * width,
                sin * width,
                -sin * height,
                cos * height,
                tx,
                ty,
                name
            ));
        }
        if commands.is_empty() {
            continue;
        }
        let form=doc.add_object(Stream::new(dictionary!{"Type"=>"XObject","Subtype"=>"Form","BBox"=>vec![0.into(),0.into(),vw.into(),vh.into()],"Resources"=>dictionary!{"XObject"=>xobjects}},commands.into_bytes()));
        let mut resources = inherited(&doc, *page_id, b"Resources")
            .ok()
            .and_then(|o| o.as_dict().ok().cloned())
            .unwrap_or_default();
        let mut existing = resources
            .get(b"XObject")
            .ok()
            .and_then(|o| doc.dereference(o).ok())
            .and_then(|(_, o)| o.as_dict().ok())
            .cloned()
            .unwrap_or_default();
        let mut name = "PDFToolkitDecoration".to_owned();
        while existing.has(name.as_bytes()) {
            name.push('_')
        }
        existing.set(name.clone(), form);
        resources.set("XObject", existing);
        doc.get_object_mut(*page_id)?
            .as_dict_mut()?
            .set("Resources", resources);
        // Isolate existing content graphics state from the decoration.
        let content = doc.get_page_content(*page_id);
        let mut composed = b"q\n".to_vec();
        composed.extend(content);
        composed.extend(b"\nQ\n");
        composed.extend(
            format!(
                "q {} {} {} {} {} {} cm /{} Do Q\n",
                matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5], name
            )
            .as_bytes(),
        );
        let stream = doc.add_object(Stream::new(dictionary! {}, composed));
        doc.get_object_mut(*page_id)?
            .as_dict_mut()?
            .set("Contents", stream);
    }
    check()?;
    doc.compress();
    let mut out = vec![];
    doc.save_to(&mut out)?;
    Ok(out)
}
