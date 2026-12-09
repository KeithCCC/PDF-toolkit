use crate::model::{id, Comment, Page};
use anyhow::{Context, Result};
use image::{DynamicImage, ImageFormat, Rgb, RgbImage};
use lopdf::{dictionary, Document, Object, Stream};
use pdfium_render::prelude::*;
use std::{collections::HashMap, io::Cursor, path::Path, sync::OnceLock};

// pdfium-render serializes individual FFI calls, but error state and multi-call
// document operations must also stay together across separate Engine instances.
static PDF_OPERATIONS: std::sync::Mutex<()> = std::sync::Mutex::new(());
pub(crate) fn operation_lock() -> Result<std::sync::MutexGuard<'static, ()>> {
    PDF_OPERATIONS
        .lock()
        .map_err(|_| anyhow::anyhow!(crate::ui_message!("r128")))
}

pub struct Engine {
    pub(crate) pdfium: Pdfium,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextMatch {
    page_id: String,
    // Left, top, width and height as fractions of the rendered page.
    rectangles: Vec<[f32; 4]>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderLink {
    pub rect: [f32; 4],
    pub page_index: u16,
    pub x: f32,
    pub y: f32,
}

#[derive(Default)]
pub struct ReaderLinks {
    pub internal: Vec<ReaderLink>,
    pub web: Vec<ReaderWebLink>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderWebLink {
    pub rect: [f32; 4],
    pub link_id: usize,
    pub url: String,
}

pub fn web_url(value: &str) -> Option<String> {
    let (scheme, rest) = value.split_once("://")?;
    if !["http", "https"].iter().any(|s| scheme.eq_ignore_ascii_case(s))
        || rest.is_empty() || rest.starts_with('/') || value.len() > 8192
        || value.chars().any(|c| c.is_whitespace() || c.is_control() || c == '\\') {
        return None;
    }
    let url = url::Url::parse(value).ok()?;
    url.host_str()?;
    Some(url.into())
}

#[derive(serde::Serialize)]
pub struct ReaderGlyph {
    text: char,
    pdf_bounds: Option<[f32; 4]>,
    rect: Option<[f32; 4]>,
    angle: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    source: Option<String>,
}

#[derive(serde::Serialize)]
pub struct OutlineItem<T> {
    pub title: String,
    pub target: Option<T>,
    pub children: Vec<OutlineItem<T>>,
}

pub type ReaderOutlineItem = OutlineItem<ReaderOutlineTarget>;

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReaderOutlineTarget {
    pub page_id: String,
    pub point: Option<[f32; 2]>,
}

const READER_EXTENT: i32 = 10_000;

fn reader_point(page: &PdfPage, x: PdfPoints, y: PdfPoints) -> Result<(f32, f32)> {
    let config = PdfRenderConfig::new().set_fixed_size(READER_EXTENT, READER_EXTENT);
    let (x, y) = page.points_to_pixels(x, y, &config)?;
    Ok((
        x as f32 / READER_EXTENT as f32,
        y as f32 / READER_EXTENT as f32,
    ))
}

fn reader_rect(page: &PdfPage, bounds: PdfRect) -> Option<[f32; 4]> {
    let (x1, y1) = reader_point(page, bounds.left(), bounds.top()).ok()?;
    let (x2, y2) = reader_point(page, bounds.right(), bounds.bottom()).ok()?;
    let (left, top) = (x1.min(x2).max(0.), y1.min(y2).max(0.));
    let (right, bottom) = (x1.max(x2).min(1.), y1.max(y2).min(1.));
    (right > left && bottom > top).then_some([left, top, right - left, bottom - top])
}

fn print_permission(doc: &PdfDocument, bytes: &[u8]) -> crate::document::PrintPermission {
    use crate::document::PrintPermission::*;
    let p = doc.permissions();
    match (p.can_print_high_quality(), p.can_print_only_low_quality()) {
        (Ok(true), _) => Normal,
        (_, Ok(true)) => Low,
        (Ok(false), Ok(false)) => Denied,
        _ => match Document::load_mem(bytes).ok().and_then(|d| permission_bits(&d)) {
            Some(bits) if bits & 4 != 0 && bits & 2048 != 0 => Normal,
            Some(bits) if bits & 4 != 0 => Low,
            _ => Denied,
        },
    }
}

fn permission_bits(doc: &Document) -> Option<u32> {
    doc.trailer
        .get(b"Encrypt")
        .ok()
        .and_then(|v| doc.dereference(v).ok())
        .and_then(|(_, o)| o.as_dict().ok())
        .and_then(|d| d.get(b"P").ok())
        .and_then(|v| v.as_i64().ok())
        .map(|v| v as u32)
}

fn render_rotation(degrees: i32) -> PdfPageRenderRotation {
    match degrees {
        90 => PdfPageRenderRotation::Degrees90,
        180 => PdfPageRenderRotation::Degrees180,
        270 => PdfPageRenderRotation::Degrees270,
        _ => PdfPageRenderRotation::None,
    }
}

struct BookmarkDestination {
    index: u16,
    x: Option<PdfPoints>,
    y: Option<PdfPoints>,
}

fn bookmark_destination(bookmark: &PdfBookmark) -> Option<BookmarkDestination> {
    use PdfDestinationViewSettings::*;
    if bookmark
        .action()
        .is_some_and(|action| action.as_local_destination_action().is_none())
    {
        return None;
    }
    let destination = bookmark.destination()?;
    let index = u16::try_from(destination.page_index().ok()?).ok()?;
    let (x, y) = match destination.view_settings().unwrap_or(Unknown) {
        SpecificCoordinatesAndZoom(x, y, _) => (x, y),
        FitPageHorizontallyToWindow(y) | FitBoundsHorizontallyToWindow(y) => (None, y),
        FitPageVerticallyToWindow(x) | FitBoundsVerticallyToWindow(x) => (x, None),
        FitPageToRectangle(rect) => (Some(rect.left()), Some(rect.top())),
        _ => (None, None),
    };
    let finite = |value: &PdfPoints| value.value.is_finite();
    Some(BookmarkDestination {
        index,
        x: x.filter(finite),
        y: y.filter(finite),
    })
}

fn outline_target(
    document: &PdfDocument,
    bookmark: &PdfBookmark,
    pages: &HashMap<u16, &Page>,
) -> Option<ReaderOutlineTarget> {
    let BookmarkDestination { index, x, y } = bookmark_destination(bookmark)?;
    let item = pages.get(&index)?;
    let point = if x.is_none() && y.is_none() {
        None
    } else {
        let mut page = document.pages().get(index.into()).ok()?;
        let rotation = render_rotation(item.rotation);
        if page.rotation().ok()? != rotation {
            page.set_rotation(rotation);
        }
        let boxes = page.boundaries();
        let crop = boxes.crop().or_else(|_| boxes.media()).ok()?.bounds;
        let (x, y) = reader_point(&page, x.unwrap_or(crop.left()), y.unwrap_or(crop.top())).ok()?;
        Some([x.clamp(0., 1.), y.clamp(0., 1.)])
    };
    Some(ReaderOutlineTarget {
        page_id: item.id.clone(),
        point,
    })
}

fn outline_items<'a, T>(
    mut next: Option<PdfBookmark<'a>>,
    target: &impl Fn(&PdfBookmark<'a>) -> Option<T>,
    seen: &mut std::collections::HashSet<PdfBookmark<'a>>,
    depth: usize,
) -> Vec<OutlineItem<T>> {
    let mut items = Vec::new();
    // Bound tree depth for the JSON serializer and stop following corrupt cycles.
    while let Some(bookmark) = next {
        if depth == 48 || seen.len() == 10_000 || !seen.insert(bookmark.clone()) {
            break;
        }
        next = bookmark.next_sibling();
        items.push(OutlineItem {
            title: bookmark.title().unwrap_or_default(),
            target: target(&bookmark),
            children: outline_items(bookmark.first_child(), target, seen, depth + 1),
        });
    }
    items
}

fn attach_outline(
    document: &mut Document,
    parent: lopdf::ObjectId,
    parent_dict: &mut lopdf::Dictionary,
    entries: &[OutlineItem<BookmarkDestination>],
    page_ids: &[lopdf::ObjectId],
) {
    let ids: Vec<_> = entries.iter().map(|_| document.new_object_id()).collect();
    let (Some(first), Some(last)) = (ids.first(), ids.last()) else {
        return;
    };
    let mut count = ids.len() as i64;
    for (index, (id, entry)) in ids.iter().zip(entries).enumerate() {
        let mut node = dictionary! {"Title"=>lopdf::text_string(&entry.title), "Parent"=>parent};
        if index > 0 {
            node.set("Prev", ids[index - 1]);
        }
        if let Some(next) = ids.get(index + 1) {
            node.set("Next", *next);
        }
        if let Some(target) = &entry.target {
            if let Some(page) = page_ids.get(usize::from(target.index)) {
                let mut dest = vec![Object::Reference(*page)];
                if target.x.is_some() || target.y.is_some() {
                    let coordinate = |value: Option<PdfPoints>| {
                        value.map_or(Object::Null, |points| Object::Real(points.value))
                    };
                    dest.extend([
                        Object::Name(b"XYZ".to_vec()),
                        coordinate(target.x),
                        coordinate(target.y),
                        Object::Null,
                    ]);
                } else {
                    dest.push(Object::Name(b"Fit".to_vec()));
                }
                node.set("Dest", dest);
            }
        }
        attach_outline(document, *id, &mut node, &entry.children, page_ids);
        count += node.get(b"Count").and_then(Object::as_i64).unwrap_or(0);
        document.objects.insert(*id, node.into());
    }
    parent_dict.set("First", *first);
    parent_dict.set("Last", *last);
    parent_dict.set("Count", count);
}

impl Engine {
    pub fn reader_outline<'a>(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        working_pages: impl IntoIterator<Item = &'a Page>,
    ) -> Result<Vec<ReaderOutlineItem>> {
        let _guard = operation_lock()?;
        let document = self.pdfium.load_pdf_from_byte_slice(bytes, password)?;
        let mut pages = HashMap::new();
        for page in working_pages {
            pages.entry(page.index).or_insert(page);
        }
        Ok(outline_items(
            document.bookmarks().root(),
            &|bookmark| outline_target(&document, bookmark, &pages),
            &mut Default::default(),
            0,
        ))
    }

    pub fn highlight_targets(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        item: &Page,
    ) -> Result<Vec<(String, Vec<[f32; 4]>)>> {
        if item.highlights.is_empty() {
            return Ok(Vec::new());
        }
        let _guard = operation_lock()?;
        let document = self.pdfium.load_pdf_from_byte_slice(bytes, password)?;
        let mut page = document.pages().get(item.index as i32)?;
        page.set_rotation(render_rotation(item.rotation));
        Ok(item.highlights.iter().map(|highlight| {
            let rects = highlight.quads.iter().filter_map(|quad| {
                let [left, bottom, right, top] = crate::highlight::bounds(std::slice::from_ref(quad));
                reader_rect(&page, PdfRect::new_from_values(bottom, left, top, right))
            }).collect();
            (highlight.id.clone(), rects)
        }).collect())
    }

    pub fn reader_glyphs(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        item: &Page,
    ) -> Result<Vec<ReaderGlyph>> {
        self.reader_glyphs_for_page(bytes, password, item, true)
    }

    pub fn reader_glyphs_for_page(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        item: &Page,
        may_have_saved_text_boxes: bool,
    ) -> Result<Vec<ReaderGlyph>> {
        if item.copy_restricted {
            return Ok(Vec::new());
        }
        let _guard = operation_lock()?;
        let document = self.pdfium.load_pdf_from_byte_slice(bytes, password)?;
        let mut page = document.pages().get(item.index as i32)?;
        let rotation = render_rotation(item.rotation);
        if page.rotation()? != rotation {
            page.set_rotation(rotation);
        }
        // Group membership compares PDFium object handles. The origin only
        // narrows the lookup, so perfectly overlapping objects stay distinct.
        let origin = |obj: &PdfPageObject| {
            obj.matrix()
                .ok()
                .map(|m| (m.e().to_bits(), m.f().to_bits()))
        };
        let mut sources = Vec::new();
        let mut origins: HashMap<_, Vec<usize>> = HashMap::new();
        let mut add = |obj, id: String| {
            if let Some(key) = origin(&obj) {
                if let Ok(group) = PdfPageGroupObject::from_vec(&page, vec![obj]) {
                    origins.entry(key).or_default().push(sources.len());
                    sources.push((group, id));
                }
            }
        };
        let forms: Vec<_> = if may_have_saved_text_boxes {
            page.objects()
                .iter()
                .filter(|obj| obj.as_x_object_form_object().is_some())
                .collect()
        } else {
            Vec::new()
        };
        if !forms.is_empty() {
            let boxes = crate::text::reader_form_boxes(bytes, item.index).unwrap_or_default();
            if boxes.len() == forms.len() {
                for (form, id) in forms.iter().zip(boxes) {
                    let Some(id) = id else { continue };
                    for child in form.as_x_object_form_object().unwrap().iter() {
                        if child.as_text_object().is_some() {
                            add(child, format!("b:{id}"));
                        }
                    }
                }
            }
        }
        for (native_index, obj) in page
            .objects()
            .iter()
            .filter(|obj| obj.as_text_object().is_some())
            .enumerate()
        {
            if crate::text::supports_native_text(&obj).unwrap_or(false) {
                add(obj, format!("n:{native_index}"));
            }
        }
        let mut previous: Option<usize> = None;
        let text = page.text()?;
        let mut glyphs = Vec::new();
        for character in text.chars().iter() {
            let Some(value) = character.unicode_char() else {
                continue;
            };
            if value.is_control() && value != '\n' {
                continue;
            }
            let bounds = character
                .loose_bounds()
                .ok()
                .or_else(|| character.tight_bounds().ok());
            let rect = bounds.and_then(|bounds| reader_rect(&page, bounds));
            if rect.is_some()
                || value == '\n'
                || (value == ' ' && character.is_generated().unwrap_or(false))
            {
                glyphs.push(ReaderGlyph {
                    text: value,
                    pdf_bounds: bounds.map(|r| [r.left().value,r.bottom().value,r.right().value,r.top().value]),
                    rect,
                    angle: item.rotation as f32 - character.angle_degrees().unwrap_or(0.),
                    source: character.text_object().ok().and_then(|obj| {
                        let obj = obj.into();
                        if !previous.is_some_and(|i| sources[i].0.contains(&obj)) {
                            previous = origins
                                .get(&origin(&obj)?)?
                                .iter()
                                .copied()
                                .find(|&i| sources[i].0.contains(&obj));
                        }
                        previous.map(|i| sources[i].1.clone())
                    }),
                });
            }
        }
        Ok(glyphs)
    }

    pub fn reader_links(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        item: &Page,
        target_rotation: impl Fn(u16) -> Option<i32>,
    ) -> Result<ReaderLinks> {
        use PdfDestinationViewSettings::*;
        let _guard = operation_lock()?;
        let document = self.pdfium.load_pdf_from_byte_slice(bytes, password)?;
        let mut page = document.pages().get(item.index as i32)?;
        let rotation = render_rotation(item.rotation);
        if page.rotation()? != rotation {
            page.set_rotation(rotation);
        }
        let mut links = ReaderLinks::default();
        for (link_id, link) in page.links().iter().enumerate() {
            if let Some(action) = link.action().and_then(|a|a.as_uri_action()?.uri().ok()) {
                if let (Some(url), Some(rect)) = (web_url(&action), link.rect().ok().and_then(|r|reader_rect(&page,r))) {
                    links.web.push(ReaderWebLink {rect, link_id, url});
                }
                continue;
            }
            let Some(destination) = link.destination() else {
                continue;
            };
            let (Ok(bounds), Ok(index)) = (link.rect(), destination.page_index()) else {
                continue;
            };
            let Ok(index) = u16::try_from(index) else {
                continue;
            };
            let (Some(rect), Some(degrees)) = (reader_rect(&page, bounds), target_rotation(index))
            else {
                continue;
            };
            let mut target = document.pages().get(index as i32)?;
            let rotation = render_rotation(degrees);
            if target.rotation()? != rotation {
                target.set_rotation(rotation);
            }
            let boxes = target.boundaries();
            let crop = boxes.crop().or_else(|_| boxes.media())?.bounds;
            let (x, y) = match destination.view_settings().unwrap_or(Unknown) {
                SpecificCoordinatesAndZoom(x, y, _) => (x, y),
                FitPageHorizontallyToWindow(y) | FitBoundsHorizontallyToWindow(y) => (None, y),
                FitPageVerticallyToWindow(x) | FitBoundsVerticallyToWindow(x) => (x, None),
                FitPageToRectangle(rect) => (Some(rect.left()), Some(rect.top())),
                _ => {
                    links.internal.push(ReaderLink {
                        rect,
                        page_index: index,
                        x: 0.,
                        y: 0.,
                    });
                    continue;
                }
            };
            let (x, y) = reader_point(&target, x.unwrap_or(crop.left()), y.unwrap_or(crop.top()))?;
            links.internal.push(ReaderLink {
                rect,
                page_index: index,
                x: x.clamp(0., 1.),
                y: y.clamp(0., 1.),
            });
        }
        Ok(links)
    }

    pub fn search_document_pages(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        pages: &[Page],
        query: &str,
        limit: usize,
    ) -> Result<Vec<TextMatch>> {
        let _guard = operation_lock()?;
        let document = self.pdfium.load_pdf_from_byte_slice(bytes, password)?;
        let mut matches = Vec::new();
        for item in pages {
            let mut page = document.pages().get(item.index as i32)?;
            let rotation = render_rotation(item.rotation);
            if page.rotation()? != rotation {
                page.set_rotation(rotation);
            }
            let text = page.text()?;
            let search = text.search(query, &PdfSearchOptions::new())?;
            while let Some(result) = search.find_next() {
                let rectangles: Vec<_> = result
                    .iter()
                    .filter_map(|segment| reader_rect(&page, segment.bounds()))
                    .collect();
                if !rectangles.is_empty() {
                    matches.push(TextMatch {
                        page_id: item.id.clone(),
                        rectangles,
                    });
                    if matches.len() >= limit {
                        return Ok(matches);
                    }
                }
            }
        }
        Ok(matches)
    }

    pub fn inspect_document(
        &self,
        bytes: &[u8],
        password: Option<&str>,
    ) -> Result<crate::document::DocumentInfo> {
        use crate::document::*;
        let _guard = operation_lock()?;
        let doc = self.pdfium.load_pdf_from_byte_slice(bytes, password)?;
        anyhow::ensure!(!doc.pages().is_empty(), "The PDF contains no pages");
        let mut parsed = Document::load_mem(bytes)?;
        let protected = !matches!(
            doc.permissions().security_handler_revision(),
            Ok(PdfSecurityHandlerRevision::Unprotected)
        );
        let p = doc.permissions();
        let permission_bits = permission_bits(&parsed);
        let allowed = |result: std::result::Result<bool, PdfiumError>, bit: u32| {
            result.unwrap_or_else(|_| permission_bits.is_some_and(|p| p & bit != 0))
        };
        let capabilities = DocumentCapabilities {
            view: true,
            print: Some(print_permission(&doc, bytes)),
            copy_text: allowed(p.can_extract_text_and_graphics(), 16),
            assemble: allowed(p.can_assemble_document(), 1024),
            annotate: allowed(p.can_add_or_modify_text_annotations(), 32),
            modify_text: allowed(p.can_modify_document_content(), 8),
        };
        if parsed.is_encrypted() {
            // PDFium has already authenticated. A legacy handler unsupported by
            // lopdf can still be displayed and imported through PDFium.
            let _ = parsed.decrypt(password.unwrap_or(""));
        }
        let page_ids = parsed.get_pages();
        let pages = doc
            .pages()
            .iter()
            .enumerate()
            .map(|(index, p)| {
                Ok(DocumentPageInfo {
                    width: p.width().value,
                    height: p.height().value,
                    rotation: p.rotation()?.as_degrees() as i32,
                    highlights: page_ids.get(&(index as u32 + 1)).into_iter().flat_map(|id| annotation_objects(&parsed,*id)).filter_map(|ann| crate::highlight::read(&parsed,&ann)).collect(),
                    has_saved_text_boxes: page_ids
                        .get(&(index as u32 + 1))
                        .and_then(|id| parsed.get_dictionary(*id).ok())
                        .is_none_or(|d| d.has(b"KoharuTextBoxes")),
                })
            })
            .collect::<Result<Vec<_>>>()?;
        let signed = parsed.objects.values().any(|o| {
            o.as_dict().is_ok_and(|d| {
                [b"FT".as_slice(), b"Type".as_slice()]
                    .iter()
                    .any(|k| d.get(k).ok().and_then(|o| o.as_name().ok()) == Some(b"Sig"))
            })
        });
        let has_forms = parsed.catalog().is_ok_and(|d| d.has(b"AcroForm"));
        Ok(DocumentInfo {
            pages,
            capabilities,
            protected,
            signed,
            has_forms,
        })
    }
    pub fn print_raster(&self, bytes: &[u8], password: Option<&str>, index: u16, width: i32) -> Result<(u32, u32, Vec<u8>)> {
        let _guard = operation_lock()?;
        let doc = self.pdfium.load_pdf_from_byte_slice(bytes, password)?;
        let page = doc.pages().get(index as i32)?;
        let bitmap = page.render_with_config(&PdfRenderConfig::new()
            .set_target_width(width.clamp(1, 5000)).set_maximum_height(6000)
            .render_annotations(true).use_print_quality(true))?;
        let mut image = bitmap.as_image()?.into_rgba8();
        for pixel in image.pixels_mut() { pixel.0.swap(0, 2); }
        Ok((image.width(), image.height(), image.into_raw()))
    }

    pub fn render_document_page(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        index: u16,
        width: i32,
    ) -> Result<Vec<u8>> {
        let _guard = operation_lock()?;
        let doc = self.pdfium.load_pdf_from_byte_slice(bytes, password)?;
        let page = doc.pages().get(index as i32)?;
        let image = page
            .render_with_config(
                &PdfRenderConfig::new()
                    .set_target_width(width.clamp(100, 5000))
                    .set_maximum_height(6000)
                    .render_annotations(true),
            )?
            .as_image();
        let mut out = Cursor::new(Vec::new());
        image?.write_to(&mut out, ImageFormat::Png)?;
        Ok(out.into_inner())
    }
    pub fn new(path: impl AsRef<Path>) -> Result<Self> {
        static INIT: OnceLock<Result<(), String>> = OnceLock::new();
        INIT.get_or_init(|| {
            Pdfium::bind_to_library(path)
                .map(|bindings| {
                    let _engine = Pdfium::new(bindings);
                })
                .map_err(|e| e.to_string())
        })
        .as_ref()
        .map_err(|e| anyhow::anyhow!(e.clone()))?;
        Ok(Self {
            pdfium: Pdfium::default(),
        })
    }
    pub fn import(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        source: &str,
    ) -> Result<(Vec<u8>, Vec<Page>)> {
        self.import_checked(bytes, password, source, |_, _| Ok(()))
    }
    pub fn import_checked(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        source: &str,
        check: impl Fn(usize, usize) -> Result<()>,
    ) -> Result<(Vec<u8>, Vec<Page>)> {
        self.import_inner(bytes, password, source, check, true)
    }
    pub fn prepare_editable(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        source: &str,
    ) -> Result<(Vec<u8>, Vec<Page>)> {
        self.import_inner(bytes, password, source, |_, _| Ok(()), false)
    }

    fn copy_source_pages(
        &self,
        input: &PdfDocument,
        check: &impl Fn(usize, usize) -> Result<()>,
    ) -> Result<Document> {
        let mut clean = self.pdfium.create_new_pdf()?;
        let count = input.pages().len();
        for n in 0..count {
            check(n as usize, count as usize)?;
            clean.pages_mut().copy_page_from_document(input, n, n)?;
        }
        let mut copied = Document::load_mem(&clean.save_to_bytes()?)?;
        let outline = outline_items(
            input.bookmarks().root(),
            &bookmark_destination,
            &mut Default::default(),
            0,
        );
        if !outline.is_empty() {
            // PDFium copies pages, while bookmarks belong to the original catalog.
            // Recreate local destinations against the new references in source order.
            let page_ids: Vec<_> = copied.get_pages().into_values().collect();
            let root = copied.trailer.get(b"Root")?.as_reference()?;
            let outline_id = copied.new_object_id();
            let mut outline_root = dictionary! {"Type"=>"Outlines"};
            attach_outline(
                &mut copied,
                outline_id,
                &mut outline_root,
                &outline,
                &page_ids,
            );
            copied.objects.insert(outline_id, outline_root.into());
            copied.get_dictionary_mut(root)?.set("Outlines", outline_id);
        }
        Ok(copied)
    }

    fn import_inner(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        source: &str,
        check: impl Fn(usize, usize) -> Result<()>,
        require_all: bool,
    ) -> Result<(Vec<u8>, Vec<Page>)> {
        let _operation = operation_lock()?;
        let input = self
            .pdfium
            .load_pdf_from_byte_slice(bytes, password)
            .context(crate::i18n::text("r129"))?;
        let print_permission = Some(print_permission(&input, bytes));
        let copy_restricted = !input
            .permissions()
            .can_extract_text_and_graphics()
            .unwrap_or_else(|_| {
                Document::load_mem(bytes)
                    .ok()
                    .and_then(|document| permission_bits(&document))
                    .is_some_and(|bits| bits & 16 != 0)
            });
        let editable = !require_all
            || match input.permissions().can_assemble_document() {
                Ok(assemble) => {
                    assemble && input.permissions().can_add_or_modify_text_annotations()?
                }
                Err(PdfiumError::UnknownPdfSecurityHandlerRevision) => {
                    // PDFium has authenticated the password. The wrapper currently only
                    // recognizes revisions 2–4; AES-256 revisions 5–6 retain these bits.
                    let encrypted = Document::load_mem(bytes)?;
                    let encryption = resolve(&encrypted, encrypted.trailer.get(b"Encrypt")?)
                        .context(crate::i18n::text("r130"))?
                        .as_dict()?;
                    let revision = encryption.get(b"R")?.as_i64()?;
                    anyhow::ensure!(matches!(revision, 5 | 6), crate::ui_message!("r131"));
                    let permissions = encryption.get(b"P")?.as_i64()? as u32;
                    permissions & 1024 != 0 && permissions & 32 != 0
                }
                Err(error) => return Err(error.into()),
            };
        anyhow::ensure!(editable, crate::ui_message!("r132"));
        anyhow::ensure!(!input.pages().is_empty(), crate::ui_message!("r133"));
        let mut page_copy_fallback = false;
        let mut parsed = match Document::load_mem_with_options(
            bytes,
            lopdf::LoadOptions::with_password(password.unwrap_or("")),
        ) {
            Ok(doc) => doc,
            Err(_error) => {
                page_copy_fallback = true;
                // PDFium authenticates legacy security handlers not decoded by lopdf.
                // Keep viewing/import compatibility; direct in-place protected saves
                // are gated separately when document preservation is unproven.
                self.copy_source_pages(&input, &check)?
            }
        };
        if parsed.is_encrypted() && parsed.decrypt(password.unwrap_or("")).is_err() {
            page_copy_fallback = true;
            parsed = self.copy_source_pages(&input, &check)?;
        }
        if page_copy_fallback {
            let root = parsed.trailer.get(b"Root")?.as_reference()?;
            parsed
                .get_object_mut(root)?
                .as_dict_mut()?
                .set("KoharuPageCopyFallback", true);
        }
        let page_ids: Vec<_> = parsed.get_pages().values().copied().collect();
        anyhow::ensure!(
            page_ids.len() == input.pages().len() as usize,
            "This PDF can be viewed, but its editable structure could not be preserved"
        );
        let mut pages = vec![];
        let mut retired = crate::highlight::RetiredObjects::default();
        for (i, page_id) in page_ids.iter().enumerate() {
            check(i, page_ids.len())?;
            let mut page = input.pages().get(i as i32)?;
            let rotation = page.rotation()?.as_degrees() as i32;
            page.set_rotation(PdfPageRenderRotation::None);
            let mut comments = vec![];
            let mut highlights = vec![];
            let anns = annotation_objects(&parsed, *page_id);
            let mut keep = vec![];
            for ann in anns {
                if let Some(h) = crate::highlight::read(&parsed, &ann) {
                    retired.record(&parsed, &ann);
                    highlights.push(h);
                    continue;
                }
                let dict = resolve(&parsed, &ann).and_then(|o| o.as_dict().ok());
                if let Some(raw) = dict
                    .and_then(|d| d.get(b"PDFToolkit").ok())
                    .and_then(|o| o.as_str().ok())
                {
                    if let Ok(mut c) = serde_json::from_slice::<Comment>(raw) {
                        c.id = id();
                        comments.push(c);
                        continue;
                    }
                }
                keep.push(ann);
            }
            parsed
                .get_object_mut(*page_id)?
                .as_dict_mut()?
                .set("Annots", keep);
            pages.push(Page {
                id: id(),
                source: source.into(),
                source_name: String::new(),
                source_path: String::new(),
                index: i as u16,
                width: page.width().value,
                height: page.height().value,
                rotation,
                highlights,
                copy_restricted,
                print_permission,
                comments,
                text_edits: Default::default(),
            });
        }
        let mut output = vec![];
        retired.remove_unreferenced(&mut parsed);
        parsed.save_to(&mut output)?;
        Ok((output, pages))
    }
    pub fn export(&self, pages: &[Page], sources: &HashMap<String, Vec<u8>>) -> Result<Vec<u8>> {
        self.export_checked(pages, sources, |_, _| Ok(()))
    }
    pub fn export_preserving(&self, source: &[u8], pages: &[Page]) -> Result<Vec<u8>> {
        anyhow::ensure!(!pages.is_empty(), "No pages");
        let mut working = source.to_vec();
        for p in pages {
            if !p.text_edits.boxes.is_empty() || !p.text_edits.replacements.is_empty() {
                working = self.apply_page_text_edits(&working, p.index, &p.text_edits)?;
            }
        }
        let mut doc = Document::load_mem(&working)?;
        let original = doc.get_pages();
        let indices: std::collections::HashSet<_> = pages.iter().map(|p| p.index).collect();
        anyhow::ensure!(
            pages.len() == original.len()
                && indices.len() == pages.len()
                && pages.iter().all(|p| p.source == pages[0].source),
            "Use Save As for a merged or split document"
        );
        let root = doc.catalog()?.get(b"Pages")?.as_reference()?;
        let mut kids = vec![];
        let mut retired = crate::highlight::RetiredObjects::default();
        for p in pages {
            let id = *original
                .get(&(p.index as u32 + 1))
                .context("Page missing")?;
            for key in [b"Resources".as_slice(), b"MediaBox", b"CropBox"] {
                let mut parent = id;
                let mut found = None;
                for _ in 0..100 {
                    let dict = doc.get_dictionary(parent)?;
                    if let Ok(v) = dict.get(key) {
                        found = Some(doc.dereference(v)?.1.clone());
                        break;
                    }
                    if let Ok(next) = dict.get(b"Parent").and_then(Object::as_reference) {
                        parent = next;
                    } else {
                        break;
                    }
                }
                if let Some(value) = found {
                    doc.get_object_mut(id)?.as_dict_mut()?.set(key, value);
                }
            }
            let page = doc.get_object_mut(id)?.as_dict_mut()?;
            page.set("Parent", root);
            page.set("Rotate", p.rotation);
            crate::highlight::write(&mut doc, id, &p.highlights, &mut retired)?;
            for comment in &p.comments {
                add_comment(&mut doc, id, p, comment)?;
            }
            kids.push(Object::Reference(id));
        }
        doc.objects.insert(
            root,
            Object::Dictionary(
                dictionary! {"Type"=>"Pages","Count"=>pages.len() as i64,"Kids"=>kids},
            ),
        );
        retired.remove_unreferenced(&mut doc);
        let mut output = vec![];
        doc.compress();
        doc.save_to(&mut output)?;
        Ok(output)
    }
    pub fn export_checked(
        &self,
        pages: &[Page],
        sources: &HashMap<String, Vec<u8>>,
        check: impl Fn(usize, usize) -> Result<()>,
    ) -> Result<Vec<u8>> {
        let mut operation = Some(operation_lock()?);
        anyhow::ensure!(!pages.is_empty(), crate::ui_message!("r134"));
        anyhow::ensure!(pages.len() <= u16::MAX as usize, crate::ui_message!("r135"));
        let mut out = self.pdfium.create_new_pdf()?;
        for (n, p) in pages.iter().enumerate() {
            check(n, pages.len())?;
            let edited = if p.text_edits.boxes.is_empty() && p.text_edits.replacements.is_empty() {
                None
            } else {
                // Keep only this page's edited source alive. Do not clone a large
                // source once per page and retain every copy until export ends.
                drop(operation.take());
                let result = self.apply_page_text_edits(
                    sources.get(&p.source).context("Missing source")?,
                    p.index,
                    &p.text_edits,
                );
                operation = Some(operation_lock()?);
                Some(result?)
            };
            let bytes = edited
                .as_deref()
                .unwrap_or(sources.get(&p.source).context("Missing source")?);
            let source = self.pdfium.load_pdf_from_byte_slice(bytes, None)?;
            out.pages_mut()
                .copy_page_from_document(&source, p.index as i32, n as i32)?;
            out.pages()
                .get(n as i32)?
                .set_rotation(render_rotation(p.rotation));
        }
        let mut doc = Document::load_mem(&out.save_to_bytes()?)?;
        let page_ids: Vec<_> = doc.get_pages().values().copied().collect();
        let mut retired = crate::highlight::RetiredObjects::default();
        for (i, (p, page_id)) in pages.iter().zip(page_ids).enumerate() {
            check(i, pages.len())?;
            crate::highlight::write(&mut doc, page_id, &p.highlights, &mut retired)?;
            for c in &p.comments {
                add_comment(&mut doc, page_id, p, c)?;
            }
        }
        retired.remove_unreferenced(&mut doc);
        doc.compress();
        let mut output = vec![];
        doc.save_to(&mut output)?;
        Ok(output)
    }
    pub fn render(&self, bytes: &[u8], index: u16, width: i32, unrotated: bool) -> Result<Vec<u8>> {
        let _operation = operation_lock()?;
        let document = self.pdfium.load_pdf_from_byte_slice(bytes, None)?;
        let mut page = document.pages().get(index as i32)?;
        if unrotated {
            page.set_rotation(PdfPageRenderRotation::None);
        }
        let img = page
            .render_with_config(
                &PdfRenderConfig::new()
                    .set_target_width(width.clamp(64, 5000))
                    .set_maximum_height(6000)
                    .render_annotations(true),
            )?
            .as_image()?;
        let mut out = Cursor::new(vec![]);
        img.write_to(&mut out, ImageFormat::Png)?;
        Ok(out.into_inner())
    }
    pub fn verify_output(
        &self,
        bytes: &[u8],
        password: Option<&str>,
        expected_pages: usize,
        check: impl Fn(usize, usize) -> Result<()>,
    ) -> Result<()> {
        let _operation = operation_lock()?;
        let document = self
            .pdfium
            .load_pdf_from_byte_slice(bytes, password)
            .context(crate::i18n::text("r137"))?;
        let count = document.pages().len() as usize;
        anyhow::ensure!(
            count == expected_pages && count > 0,
            crate::ui_message!("r138")
        );
        for index in 0..count {
            check(index, count)?;
            document.pages().get(index as i32)?.render_with_config(
                &PdfRenderConfig::new()
                    .set_target_width(64)
                    .set_maximum_height(128)
                    .render_annotations(true),
            )?;
        }
        check(count, count)?;
        Ok(())
    }
    pub fn sample(&self) -> Result<Vec<u8>> {
        let mut doc = Document::with_version("1.7");
        let pages_id = doc.new_object_id();
        let font =
            doc.add_object(dictionary! {"Type"=>"Font","Subtype"=>"Type1","BaseFont"=>"Helvetica"});
        let mut kids = vec![];
        for (i, (w, h)) in [(595, 842), (420, 595)].iter().enumerate() {
            let content=format!("0.9 0.95 1 rg 30 30 {} {} re f 0.1 0.3 0.6 rg BT /F1 28 Tf 50 {} Td (Koharu PDF - Page {}) Tj ET",w-60,h-60,h-90,i+1);
            let stream = doc.add_object(Stream::new(dictionary! {}, content.into_bytes()));
            let p=doc.add_object(dictionary!{"Type"=>"Page","Parent"=>pages_id,"MediaBox"=>vec![0.into(),0.into(),(*w).into(),(*h).into()],"Resources"=>dictionary!{"Font"=>dictionary!{"F1"=>font}},"Contents"=>stream});
            kids.push(p.into());
        }
        doc.objects.insert(
            pages_id,
            Object::Dictionary(dictionary! {"Type"=>"Pages","Kids"=>kids,"Count"=>2}),
        );
        let catalog = doc.add_object(dictionary! {"Type"=>"Catalog","Pages"=>pages_id});
        doc.trailer.set("Root", catalog);
        let mut b = vec![];
        doc.save_to(&mut b)?;
        Ok(b)
    }
}
fn resolve<'a>(doc: &'a Document, o: &'a Object) -> Option<&'a Object> {
    if let Ok(id) = o.as_reference() {
        doc.get_object(id).ok()
    } else {
        Some(o)
    }
}
pub(crate) fn annotation_objects(doc: &Document, page: lopdf::ObjectId) -> Vec<Object> {
    doc.get_object(page)
        .ok()
        .and_then(|o| o.as_dict().ok())
        .and_then(|d| d.get(b"Annots").ok())
        .and_then(|o| resolve(doc, o))
        .and_then(|o| o.as_array().ok())
        .cloned()
        .unwrap_or_default()
}
fn color(s: &str) -> Result<[u8; 3]> {
    anyhow::ensure!(
        s.len() == 7 && s.starts_with('#') && s.is_ascii(),
        crate::ui_message!("r139")
    );
    Ok([
        u8::from_str_radix(&s[1..3], 16)?,
        u8::from_str_radix(&s[3..5], 16)?,
        u8::from_str_radix(&s[5..7], 16)?,
    ])
}
pub fn comment_image(c: &Comment) -> Result<RgbImage> {
    anyhow::ensure!(
        [c.x, c.y, c.width, c.height, c.font_size]
            .iter()
            .all(|v| v.is_finite())
            && c.width >= 10.
            && c.height >= 10.
            && c.width <= 3000.
            && c.height <= 3000.
            && c.font_size >= 6.
            && c.font_size <= 144.
            && c.text.len() <= 32000,
        crate::ui_message!("r140")
    );
    let bg = color(&c.background)?;
    let fg = color(&c.color)?;
    let scale = 2.;
    let w = (c.width * scale).ceil() as u32;
    let h = (c.height * scale).ceil() as u32;
    let mut img = RgbImage::from_pixel(w, h, Rgb(bg));
    static FONT: OnceLock<Result<fontdue::Font, String>> = OnceLock::new();
    let font = FONT
        .get_or_init(|| {
            fontdue::Font::from_bytes(
                include_bytes!("../../../assets/fonts/NotoSansJP.ttf") as &[u8],
                fontdue::FontSettings::default(),
            )
            .map_err(str::to_owned)
        })
        .as_ref()
        .map_err(|e| anyhow::anyhow!(e.clone()))?;
    let mut layout = fontdue::layout::Layout::new(fontdue::layout::CoordinateSystem::PositiveYDown);
    layout.reset(&fontdue::layout::LayoutSettings {
        x: 8.,
        y: 8.,
        max_width: Some(w as f32 - 16.),
        line_height: 1.2,
        ..Default::default()
    });
    layout.append(
        &[font],
        &fontdue::layout::TextStyle::new(&c.text, c.font_size * scale, 0),
    );
    for g in layout.glyphs() {
        if g.parent.is_control() {
            continue;
        }
        let (m, bitmap) = font.rasterize_config(g.key);
        for y in 0..m.height {
            for x in 0..m.width {
                let px = g.x as i32 + x as i32;
                let py = g.y as i32 + y as i32;
                if px >= 0 && py >= 0 && px < w as i32 && py < h as i32 {
                    let a = bitmap[y * m.width + x] as u32;
                    img.put_pixel(
                        px as u32,
                        py as u32,
                        Rgb(std::array::from_fn(|i| {
                            ((fg[i] as u32 * a + bg[i] as u32 * (255 - a)) / 255) as u8
                        })),
                    );
                }
            }
        }
    }
    Ok(img)
}
pub fn comment_png(c: &Comment) -> Result<Vec<u8>> {
    let mut out = Cursor::new(vec![]);
    DynamicImage::ImageRgb8(comment_image(c)?).write_to(&mut out, ImageFormat::Png)?;
    Ok(out.into_inner())
}
fn add_comment(doc: &mut Document, page_id: lopdf::ObjectId, p: &Page, c: &Comment) -> Result<()> {
    let img = comment_image(c)?;
    let image_id=doc.add_object(Stream::new(dictionary!{"Type"=>"XObject","Subtype"=>"Image","Width"=>img.width() as i64,"Height"=>img.height() as i64,"ColorSpace"=>"DeviceRGB","BitsPerComponent"=>8},img.into_raw()));
    let appearance=doc.add_object(Stream::new(dictionary!{"Type"=>"XObject","Subtype"=>"Form","BBox"=>vec![0.into(),0.into(),c.width.into(),c.height.into()],"Resources"=>dictionary!{"XObject"=>dictionary!{"Im0"=>image_id}}},format!("q {} 0 0 {} 0 0 cm /Im0 Do Q",c.width,c.height).into_bytes()));
    let dict = doc.get_object(page_id)?.as_dict()?;
    let crop = dict
        .get(b"CropBox")
        .or_else(|_| dict.get(b"MediaBox"))
        .ok()
        .and_then(|o| o.as_array().ok());
    let number = |o: &Object| o.as_float().unwrap_or(0.);
    let ox = crop.and_then(|a| a.first()).map(number).unwrap_or(0.);
    let oy = crop.and_then(|a| a.get(1)).map(number).unwrap_or(0.);
    let rect = vec![
        (ox + c.x).into(),
        (oy + p.height - c.y - c.height).into(),
        (ox + c.x + c.width).into(),
        (oy + p.height - c.y).into(),
    ];
    let mut unicode = vec![0xFE, 0xFF];
    for u in c.text.encode_utf16() {
        unicode.extend(u.to_be_bytes());
    }
    let ann=doc.add_object(dictionary!{"Type"=>"Annot","Subtype"=>"FreeText","Rect"=>rect,"Contents"=>Object::String(unicode,lopdf::StringFormat::Hexadecimal),"F"=>4,"DA"=>Object::string_literal(format!("/Helv {} Tf 0 g",c.font_size)),"NM"=>Object::string_literal(c.id.clone()),"PDFToolkit"=>Object::string_literal(serde_json::to_vec(c)?),"AP"=>dictionary!{"N"=>appearance}});
    let mut anns = annotation_objects(doc, page_id);
    anns.push(ann.into());
    doc.get_object_mut(page_id)?
        .as_dict_mut()?
        .set("Annots", anns);
    Ok(())
}

pub fn was_page_copy_fallback(bytes: &[u8]) -> Result<bool> {
    Ok(Document::load_mem(bytes)?
        .catalog()?
        .get(b"KoharuPageCopyFallback")
        .ok()
        .and_then(|v| v.as_bool().ok())
        .unwrap_or(false))
}

#[cfg(test)]
mod outline_tests {
    use super::*;

    #[test]
    fn editable_page_copy_preserves_local_bookmark_positions() {
        let e = Engine::new(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let mut source =
            Document::load_mem(include_bytes!("../tests/fixtures/form-links.pdf")).unwrap();
        let root = source
            .catalog()
            .unwrap()
            .get(b"Outlines")
            .unwrap()
            .as_reference()
            .unwrap();
        let leaf = source.get_dictionary(root).unwrap();
        let parent = leaf.get(b"First").unwrap().as_reference().unwrap();
        let child = leaf.get(b"Last").unwrap().as_reference().unwrap();
        source.get_dictionary_mut(root).unwrap().set("Last", parent);
        let first = source.get_dictionary_mut(parent).unwrap();
        first.remove(b"Next");
        first.set("First", child);
        first.set("Last", child);
        first.set("Count", 1);
        let second = source.get_dictionary_mut(child).unwrap();
        second.remove(b"Prev");
        second.set("Parent", parent);
        let page_id = source.get_pages()[&2];
        let page = source.get_dictionary_mut(page_id).unwrap();
        page.set(
            "CropBox",
            vec![Object::Integer(25), 30.into(), 570.into(), 800.into()],
        );
        page.set("Rotate", 90);
        let mut original = Vec::new();
        source.save_to(&mut original).unwrap();

        let (_, pages) = e.prepare_editable(&original, None, "synthetic").unwrap();
        let mut copied = {
            let _guard = operation_lock().unwrap();
            let input = e.pdfium.load_pdf_from_byte_slice(&original, None).unwrap();
            e.copy_source_pages(&input, &|_, _| Ok(())).unwrap()
        };
        let mut bytes = Vec::new();
        copied.save_to(&mut bytes).unwrap();
        let view = |source: &[u8]| {
            serde_json::to_value(e.reader_outline(source, None, &pages).unwrap()).unwrap()
        };
        let expected = view(&original);
        assert_eq!(expected[0]["children"][0]["title"], "Second page");
        assert_eq!(expected[0]["children"][0]["target"]["pageId"], pages[1].id);
        assert_eq!(view(&bytes), expected);
    }
}
