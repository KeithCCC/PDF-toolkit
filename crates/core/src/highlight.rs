use anyhow::{ensure, Result};
use lopdf::{dictionary, Document, Object, ObjectId, Stream};
use serde::{Deserialize, Serialize};
use std::fmt::Write;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Color {
    Yellow,
    Green,
    Pink,
}

impl Color {
    fn rgb(self) -> [f32; 3] {
        match self {
            Self::Yellow => [1., 0.88, 0.05],
            Self::Green => [0.35, 0.9, 0.35],
            Self::Pink => [1., 0.45, 0.7],
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Highlight {
    pub id: String,
    pub color: Color,
    pub quads: Vec<[f32; 8]>,
}

pub(crate) fn bounds(quads: &[[f32; 8]]) -> [f32; 4] {
    let mut result = [
        f32::INFINITY,
        f32::INFINITY,
        f32::NEG_INFINITY,
        f32::NEG_INFINITY,
    ];
    for quad in quads {
        for xy in quad.chunks_exact(2) {
            result[0] = result[0].min(xy[0]);
            result[1] = result[1].min(xy[1]);
            result[2] = result[2].max(xy[0]);
            result[3] = result[3].max(xy[1]);
        }
    }
    result
}

impl Highlight {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            uuid::Uuid::parse_str(&self.id).is_ok(),
            "Invalid highlight ID"
        );
        ensure!(
            !self.quads.is_empty() && self.quads.len() <= 65536,
            "Invalid highlight geometry"
        );
        for q in &self.quads {
            ensure!(
                q.iter().all(|v| v.is_finite() && v.abs() < 1e8)
                    && ((q[2] - q[0]) * (q[5] - q[1]) - (q[3] - q[1]) * (q[4] - q[0])).abs() > 0.,
                "Invalid highlight quad"
            );
        }
        Ok(())
    }
}

pub(crate) fn read(doc: &Document, obj: &Object) -> Option<Highlight> {
    let d = doc.dereference(obj).ok()?.1.as_dict().ok()?;
    if d.get(b"Subtype").ok()?.as_name().ok()? != b"Highlight" {
        return None;
    }
    let id = std::str::from_utf8(d.get(b"NM").ok()?.as_str().ok()?)
        .ok()?
        .strip_prefix("Koharu-highlight-")?
        .to_owned();
    let color = match d.get(b"KoharuColor").ok()?.as_name().ok()? {
        b"Yellow" => Color::Yellow,
        b"Green" => Color::Green,
        b"Pink" => Color::Pink,
        _ => return None,
    };
    let points = doc
        .dereference(d.get(b"QuadPoints").ok()?)
        .ok()?
        .1
        .as_array()
        .ok()?;
    if points.len() % 8 != 0 || points.len() > 8 * 65536 {
        return None;
    }
    let mut quads = Vec::new();
    for chunk in points.chunks_exact(8) {
        let mut quad = [0.; 8];
        for (dst, v) in quad.iter_mut().zip(chunk) {
            *dst = v.as_float().ok()?;
        }
        quads.push(quad);
    }
    let h = Highlight { id, color, quads };
    h.validate().ok()?;
    Some(h)
}

// Retain any original object still referenced by another annotation or by
// document structure. Only discard the retired Koharu annotation and its form.
#[derive(Default)]
pub(crate) struct RetiredObjects(Vec<ObjectId>);

impl RetiredObjects {
    pub fn record(&mut self, doc: &Document, annotation: &Object) {
        if let Ok(id) = annotation.as_reference() {
            self.0.push(id);
        }
        let appearance = doc
            .dereference(annotation)
            .ok()
            .and_then(|(_, o)| o.as_dict().ok())
            .and_then(|d| d.get(b"AP").ok())
            .and_then(|o| doc.dereference(o).ok())
            .and_then(|(_, o)| o.as_dict().ok())
            .and_then(|d| d.get(b"N").ok())
            .and_then(|o| o.as_reference().ok());
        if let Some(id) = appearance {
            self.0.push(id);
        }
    }

    pub fn remove_unreferenced(self, doc: &mut Document) {
        if self.0.is_empty() {
            return;
        }
        let live: std::collections::HashSet<_> = doc.traverse_objects(|_| {}).into_iter().collect();
        for id in self.0 {
            if !live.contains(&id) {
                doc.objects.remove(&id);
            }
        }
    }
}

pub(crate) fn write(
    doc: &mut Document,
    page: ObjectId,
    highlights: &[Highlight],
    retired: &mut RetiredObjects,
) -> Result<()> {
    let mut annotations = crate::pdf::annotation_objects(doc, page);
    let count = annotations.len();
    annotations.retain(|a| {
        if read(doc, a).is_none() {
            true
        } else {
            retired.record(doc, a);
            false
        }
    });
    if highlights.is_empty() && annotations.len() == count {
        return Ok(());
    }
    for h in highlights {
        h.validate()?;
        let [r, g, b] = h.color.rgb();
        let mut path = format!("q /GS gs {r} {g} {b} rg\n");
        for q in &h.quads {
            writeln!(
                path,
                "{} {} m {} {} l {} {} l {} {} l h",
                q[0], q[1], q[2], q[3], q[6], q[7], q[4], q[5]
            )?;
        }
        path.push_str("f Q");
        let rect: Vec<Object> = bounds(&h.quads).into_iter().map(Object::Real).collect();
        let ap=doc.add_object(Stream::new(dictionary!{
            "Type"=>"XObject","Subtype"=>"Form","BBox"=>rect.clone(),
            "Resources"=>dictionary!{"ExtGState"=>dictionary!{"GS"=>dictionary!{"BM"=>"Multiply","ca"=>0.48_f32}}}
        },path.into_bytes()));
        let points: Vec<Object> = h
            .quads
            .iter()
            .flatten()
            .copied()
            .map(Object::Real)
            .collect();
        let ann=doc.add_object(dictionary!{
            "Type"=>"Annot","Subtype"=>"Highlight","F"=>4,"Rect"=>rect,"QuadPoints"=>points,
            "C"=>vec![Object::Real(r),Object::Real(g),Object::Real(b)], "CA"=>0.48_f32,
            "NM"=>Object::string_literal(format!("Koharu-highlight-{}",h.id)), "KoharuColor"=>format!("{:?}",h.color).as_str(),
            "AP"=>dictionary!{"N"=>ap}
        });
        annotations.push(ann.into());
    }
    doc.get_object_mut(page)?
        .as_dict_mut()?
        .set("Annots", annotations);
    Ok(())
}
