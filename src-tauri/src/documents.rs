use crate::*;
use pdf_toolkit_core::document::{DestinationBinding, DocumentMode};
use pdf_toolkit_core::text::{PageTextEdits, TextBox, TextEdit};
use std::path::Path;

pub fn open_document(
    s: &mut Session,
    e: &Engine,
    path: &Path,
    password: Option<&str>,
    discard: bool,
) -> Result<()> {
    anyhow::ensure!(
        discard || !s.document.has_unsaved(&s.project),
        "Save or discard current changes before opening another PDF"
    );
    let meta = std::fs::metadata(path)?;
    anyhow::ensure!(
        meta.is_file() && meta.len() <= 1024 * 1024 * 1024,
        "PDF exceeds the 1 GB input limit"
    );
    anyhow::ensure!(
        path.extension()
            .is_some_and(|p| p.eq_ignore_ascii_case("pdf")),
        "Expected a PDF file"
    );
    let bytes = std::fs::read(path)?;
    let info = e.inspect_document(&bytes, password)?;
    let binding = DestinationBinding::capture(path).ok();
    let source = model::id();
    let name = path
        .file_name()
        .context("Missing filename")?
        .to_string_lossy()
        .to_string();
    let pages = info
        .pages
        .iter()
        .enumerate()
        .map(|(i, p)| model::Page {
            id: model::id(),
            source: source.clone(),
            source_name: name.clone(),
            source_path: path.to_string_lossy().into(),
            index: i as u16,
            width: if p.rotation % 180 == 0 {
                p.width
            } else {
                p.height
            },
            height: if p.rotation % 180 == 0 {
                p.height
            } else {
                p.width
            },
            rotation: p.rotation,
            copy_restricted: !info.capabilities.copy_text,
            print_permission: info.capabilities.print,
            highlights: p.highlights.clone(),
            comments: vec![],
            text_edits: PageTextEdits::default(),
        })
        .collect();
    let group = Group {
        id: model::id(),
        name: path
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .into(),
        pages,
        pdf_settings: PdfOutputSettings {
            protect: info.protected,
            ..Default::default()
        },
    };
    let mut next = Session::default();
    if let Ok(reading_source) = recent::ReadingSource::opened(path, &bytes) {
        next.reading_sources.insert(group.id.clone(), reading_source);
    }
    next.document.capabilities = info.capabilities.clone();
    next.document.active_group = group.id.clone();
    next.document.mark_saved(&group, binding)?;
    let output = next.document.outputs.get_mut(&group.id).unwrap();
    output.protected_original = info.protected;
    output.signed_original = info.signed;
    next.protected = info.protected;
    next.signed = info.signed;
    next.document_info = Some((source.clone(), info.clone()));
    if let Some(pwd) = password {
        next.passwords.insert(source.clone(), pwd.into());
    }
    next.sources.insert(source.clone(), bytes);
    next.names.insert(source, name);
    next.inputs.push(path.to_string_lossy().into());
    next.project.groups.push(group);
    *s = next;
    Ok(())
}
pub fn set_mode(s: &mut Session, e: &Engine, mode: DocumentMode) -> Result<()> {
    if mode == DocumentMode::Edit && !s.edit_initialized && !s.project.groups.is_empty() {
        anyhow::ensure!(
            s.document.capabilities.assemble
                || s.document.capabilities.annotate
                || s.document.capabilities.modify_text,
            pdf_toolkit_core::i18n::choose(
                "このPDFは表示専用です",
                "This PDF can be viewed but cannot enter the organizing editor"
            )
        );
        let group = &s.project.groups[0];
        let old = group.clone();
        let source = group.pages[0].source.clone();
        let raw = s.sources.get(&source).context("Missing original")?;
        let (bytes, mut pages) =
            e.prepare_editable(raw, s.passwords.get(&source).map(String::as_str), &source)?;
        for (p, previous) in pages.iter_mut().zip(&old.pages) {
            p.id = previous.id.clone();
            p.source_name = previous.source_name.clone();
            p.source_path = previous.source_path.clone();
        }
        s.sources.insert(source, bytes);
        s.project.groups[0].pages = pages;
        let binding = s
            .document
            .outputs
            .get(&old.id)
            .and_then(|o| o.destination.clone());
        s.document.mark_saved(&s.project.groups[0], binding)?;
    }
    if mode == DocumentMode::Edit {
        s.edit_initialized = true;
    }
    s.document.mode = mode;
    Ok(())
}
pub(crate) fn working_page_pdf(e: &Engine, group: &Group, index: usize, sources: &HashMap<String, Vec<u8>>) -> Result<Vec<u8>> {
    let page = group.pages.get(index).context("Page out of range")?;
    let pdf = e.export(std::slice::from_ref(page), sources)?;
    pdf_toolkit_core::decorations::apply_single_page(&pdf, &group.pages, index, &group.pdf_settings.decorations, || Ok(()))
}
pub fn handle(s: &mut Session, e: &Engine, v: &Value) -> Result<Option<Value>> {
    let op = field(v, "op")?;
    match op {
        "open_document" => {
            open_document(
                s,
                e,
                Path::new(field(v, "path")?),
                v["password"].as_str(),
                v["discard"].as_bool().unwrap_or(false),
            )?;
            Ok(Some(snapshot(s)))
        }
        "set_mode" => {
            let mode: DocumentMode = serde_json::from_value(v["mode"].clone())?;
            let group_id = v["groupId"].as_str();
            if let Some(id) = group_id {
                anyhow::ensure!(
                    s.project.groups.iter().any(|group| group.id == id),
                    "No such document"
                );
            }
            set_mode(s, e, mode)?;
            if let Some(id) = group_id {
                s.document.active_group = id.into();
            }
            Ok(Some(snapshot(s)))
        }
        "active_document" => {
            let gid = field(v, "groupId")?;
            anyhow::ensure!(
                s.project.groups.iter().any(|g| g.id == gid),
                "No such document"
            );
            s.document.active_group = gid.into();
            Ok(Some(snapshot(s)))
        }
        "document_outline" => {
            let gid = field(v, "groupId")?;
            let group = s
                .project
                .groups
                .iter()
                .find(|g| g.id == gid)
                .context("No such document")?;
            let mut source_indices = std::collections::HashMap::new();
            let mut sources: Vec<Vec<&model::Page>> = Vec::new();
            for page in &group.pages {
                let index = *source_indices.entry(&page.source).or_insert(sources.len());
                if index == sources.len() {
                    sources.push(Vec::new());
                }
                sources[index].push(page);
            }
            let multi_source = sources.len() > 1;
            let mut sections = Vec::new();
            for pages in sources {
                let first = pages[0];
                let bytes = s.sources.get(&first.source).context("Missing source")?;
                let password = s.passwords.get(&first.source).map(String::as_str);
                let name = multi_source.then(|| {
                    s.names.get(&first.source).unwrap_or(&first.source_name).clone()
                });
                let items = e.reader_outline(bytes, password, pages)?;
                if !items.is_empty() {
                    sections.push(json!({"name": name, "items": items}));
                }
            }
            Ok(Some(json!(sections)))
        }
        "render_document_page" => {
            let gid = v["groupId"].as_str().unwrap_or(&s.document.active_group);
            let group = s
                .project
                .groups
                .iter()
                .find(|g| g.id == gid)
                .context("No active document")?;
            let index = v["index"].as_u64().unwrap_or(0) as usize;
            let p = group.pages.get(index).context("Page out of range")?;
            anyhow::ensure!(
                v["pageId"].as_str().is_none_or(|id| id == p.id),
                "Page changed"
            );
            let width = v["width"].as_i64().unwrap_or(1000) as i32;
            let png = if !s.edit_initialized {
                e.render_document_page(
                    &s.sources[&p.source],
                    s.passwords.get(&p.source).map(String::as_str),
                    p.index,
                    width,
                )?
            } else {
                let pdf = working_page_pdf(e, group, index, &s.sources)?;
                e.render(&pdf, 0, width, false)?
            };
            Ok(Some(json!(uri(png))))
        }
        "reader_page_content" => {
            let gid = v["groupId"].as_str().unwrap_or(&s.document.active_group);
            let group = s
                .project
                .groups
                .iter()
                .find(|g| g.id == gid)
                .context("No active document")?;
            let index = v["index"].as_u64().unwrap_or(0) as usize;
            let page = group.pages.get(index).context("Page out of range")?;
            let source = s.sources.get(&page.source).context("Missing source")?;
            let password = s.passwords.get(&page.source).map(String::as_str);
            let target = |index| {
                group
                    .pages
                    .iter()
                    .find(|p| p.source == page.source && p.index == index)
            };
            let links = e
                .reader_links(source, password, page, |index| {
                    target(index).map(|p| p.rotation)
                })?;
            let web_links = links.web;
            let links = links.internal.into_iter()
                .filter_map(|link| {
                    let page = target(link.page_index)?;
                    Some(json!({"rect":link.rect,"pageId":page.id,"x":link.x,"y":link.y}))
                })
                .collect::<Vec<_>>();
            // Edit initialization may decrypt the working copy. Keep the original
            // document's permission in force when returning selectable text.
            let glyphs = if s.document.capabilities.copy_text && !page.copy_restricted {
                if page.text_edits.boxes.is_empty() && page.text_edits.replacements.is_empty() {
                    let may_have_boxes = s
                        .document_info
                        .as_ref()
                        .filter(|(id, _)| id == &page.source)
                        .and_then(|(_, info)| info.pages.get(usize::from(page.index)))
                        .is_none_or(|p| p.has_saved_text_boxes);
                    e.reader_glyphs_for_page(source, password, page, may_have_boxes)?
                } else {
                    let bytes = e.apply_page_text_edits(source, page.index, &page.text_edits)?;
                    e.reader_glyphs(&bytes, password, page)?
                }
            } else {
                Vec::new()
            };
            let highlights = if s.document.capabilities.annotate { e.highlight_targets(source,password,page)? } else { vec![] };
            Ok(Some(json!({"links":links,"webLinks":web_links,"glyphs":glyphs,"highlights":highlights})))
        }
        "search_document_pages" => {
            let gid = field(v, "groupId")?;
            let group = s
                .project
                .groups
                .iter()
                .find(|g| g.id == gid)
                .context("No active document")?;
            let query = field(v, "query")?.trim();
            anyhow::ensure!(
                !query.is_empty() && query.encode_utf16().count() <= 256 && !query.contains('\0'),
                "Invalid search query"
            );
            let start = v["start"].as_u64().unwrap_or(0) as usize;
            let stop = v["end"].as_u64().map_or(group.pages.len(), |end| {
                (end as usize).min(group.pages.len())
            });
            let end = start.saturating_add(16).min(stop);
            let pages = group.pages.get(start..end).context("Page out of range")?;
            let mut matches = Vec::new();
            let has_edits = |p: &model::Page| {
                !p.text_edits.boxes.is_empty() || !p.text_edits.replacements.is_empty()
            };
            for batch in
                pages.chunk_by(|a, b| a.source == b.source && !has_edits(a) && !has_edits(b))
            {
                let page = &batch[0];
                let source = s.sources.get(&page.source).context("Missing source")?;
                let edited = if has_edits(page) {
                    Some(e.apply_page_text_edits(source, page.index, &page.text_edits)?)
                } else {
                    None
                };
                let limit = 2001 - matches.len();
                matches.extend(e.search_document_pages(
                    edited.as_deref().unwrap_or(source),
                    s.passwords.get(&page.source).map(String::as_str),
                    batch,
                    query,
                    limit,
                )?);
                if matches.len() == 2001 {
                    break;
                }
            }
            Ok(Some(json!({
                "matches": matches,
                "nextPage": (end < stop).then_some(end),
            })))
        }
        "available_fonts" => Ok(Some(json!(pdf_toolkit_core::fonts::available_fonts()?))),
        "inspect_text" | "render_text_edit_background" | "layout_text_draft" => {
            let p = s
                .project
                .groups
                .iter()
                .flat_map(|g| &g.pages)
                .find(|p| Some(p.id.as_str()) == v["pageId"].as_str())
                .context("Page missing")?;
            anyhow::ensure!(
                s.edit_initialized
                    && s.document.mode == DocumentMode::Edit
                    && s.document.capabilities.modify_text,
                "Switch to permitted Edit mode"
            );
            if op == "layout_text_draft" {
                let b: TextBox = serde_json::from_value(v["box"].clone())?;
                b.validate_page_bounds(p.width, p.height)?;
                return Ok(Some(json!(pdf_toolkit_core::text::layout_text_draft(&b)?)));
            }
            if op == "render_text_edit_background" {
                let target = &v["target"];
                let mut edits = if v["originalText"] == true {
                    PageTextEdits::default()
                } else {
                    p.text_edits.clone()
                };
                if let Some(id) = target["boxId"].as_str() {
                    anyhow::ensure!(edits.boxes.iter().any(|b| b.id == id), "Text box missing");
                    edits.boxes.retain(|b| b.id != id);
                } else {
                    let mut edit: TextEdit = serde_json::from_value(target.clone())?;
                    edit.replacement.text.clear();
                    edits.replacements.retain(|old| old.locator != edit.locator);
                    edits.replacements.push(edit);
                }
                let bytes = e.apply_page_text_edits(&s.sources[&p.source], p.index, &edits)?;
                let width = v["width"].as_i64().unwrap_or(1400).clamp(64, 4096) as i32;
                return Ok(Some(json!(uri(e.render(&bytes, p.index, width, true)?))));
            }
            let regions = e.inspect_text(&s.sources[&p.source], p.index)?;
            Ok(Some(
                json!({"regions":regions,"edits":p.text_edits,"unresolvedFonts":unresolved_fonts(&s.project)}),
            ))
        }
        _ => Ok(None),
    }
}
pub fn edit_text(s: &mut Session, e: &Engine, v: &Value) -> Result<()> {
    let op = field(v, "op")?;
    s.document.authorize(op)?;
    let p = s
        .project
        .groups
        .iter_mut()
        .flat_map(|g| &mut g.pages)
        .find(|p| Some(p.id.as_str()) == v["pageId"].as_str())
        .context("Page missing")?;
    let mut edits = p.text_edits.clone();
    match op {
        "upsert_text_box" => {
            let b: TextBox = serde_json::from_value(v["box"].clone())?;
            b.validate()?;
            edits.boxes.retain(|old| old.id != b.id);
            edits.boxes.push(b);
        }
        "delete_text_box" => edits
            .boxes
            .retain(|b| Some(b.id.as_str()) != v["boxId"].as_str()),
        "apply_text_edit" => {
            let edit: TextEdit = serde_json::from_value(v["edit"].clone())?;
            edits.replacements.retain(|old| old.locator != edit.locator);
            edits.replacements.push(edit);
        }
        _ => anyhow::bail!("Unknown text operation"),
    }
    e.apply_page_text_edits(&s.sources[&p.source], p.index, &edits)?;
    p.text_edits = edits;
    Ok(())
}
pub fn prepare_project(s: &mut Session, e: &Engine) -> Result<()> {
    if !s.edit_initialized {
        let mode = s.document.mode;
        set_mode(s, e, DocumentMode::Edit)?;
        s.document.mode = mode;
    }
    Ok(())
}
fn unresolved_fonts(project: &Project) -> Vec<String> {
    let mut result = std::collections::BTreeSet::new();
    for p in project.groups.iter().flat_map(|g| &g.pages) {
        for b in p
            .text_edits
            .boxes
            .iter()
            .chain(p.text_edits.replacements.iter().map(|r| &r.replacement))
        {
            if !b.text.is_empty()
                && pdf_toolkit_core::fonts::resolve_font(&b.style, &b.text).is_err()
            {
                result.insert(b.style.font_family.clone());
            }
        }
    }
    result.into_iter().collect()
}
pub fn replace_unavailable_fonts(s: &mut Session, e: &Engine, family: &str) -> Result<()> {
    s.document.authorize("replace_unavailable_fonts")?;
    let missing = unresolved_fonts(&s.project);
    anyhow::ensure!(!missing.is_empty(), "No unavailable fonts to replace");
    let mut project = s.project.clone();
    for p in project.groups.iter_mut().flat_map(|g| &mut g.pages) {
        for b in p.text_edits.boxes.iter_mut().chain(
            p.text_edits
                .replacements
                .iter_mut()
                .map(|r| &mut r.replacement),
        ) {
            if missing.contains(&b.style.font_family) {
                b.style.font_family = family.into();
                b.style.bold = false;
                b.style.italic = false;
            }
        }
        if p.text_edits != Default::default() {
            e.apply_page_text_edits(&s.sources[&p.source], p.index, &p.text_edits)?;
        }
    }
    s.project = project;
    Ok(())
}
pub fn after_change(s: &mut Session, before: &Project, op: &str) {
    if matches!(
        op,
        "import" | "merge" | "extract" | "split" | "merge_accept" | "delete" | "transfer"
    ) {
        for g in &s.project.groups {
            let old = before.groups.iter().find(|o| o.id == g.id);
            let changed = old.is_none_or(|old| {
                old.pages.len() != g.pages.len()
                    || old
                        .pages
                        .iter()
                        .map(|p| (&p.source, p.index))
                        .collect::<Vec<_>>()
                        != g.pages
                            .iter()
                            .map(|p| (&p.source, p.index))
                            .collect::<Vec<_>>()
            });
            if op == "import" && old.is_none() {
                continue;
            }
            if changed && (op != "transfer" || old.is_none_or(|o| o.pages.len() != g.pages.len())) {
                s.document.unbind(&g.id);
            }
        }
    }
    if !s
        .project
        .groups
        .iter()
        .any(|g| g.id == s.document.active_group)
    {
        s.document.active_group = s
            .project
            .groups
            .first()
            .map(|g| g.id.clone())
            .unwrap_or_default();
    }
    s.edit_initialized = true;
}
/// Restore a normalized working project without persisting any passwords.
pub fn load_workspace(path: &Path, recovered: bool) -> Result<Session> {
    let (project, sources, mut document) = storage::load_with_document(path)?;
    document.mode = DocumentMode::Edit;
    if !recovered {
        document.mark_project_saved(&project, path.into())?;
    }
    let protected = document.outputs.values().any(|o| o.protected_original);
    let signed = document.outputs.values().any(|o| o.signed_original);
    let names = project
        .groups
        .iter()
        .flat_map(|g| {
            g.pages
                .iter()
                .map(|p| (p.source.clone(), p.source_name.clone()))
        })
        .collect();
    let inputs = project
        .groups
        .iter()
        .flat_map(|g| g.pages.iter().map(|p| p.source_path.clone()))
        .filter(|s| !s.is_empty())
        .collect();
    let opened_file = document
        .project_path
        .clone()
        .or_else(|| {
            document
                .outputs
                .values()
                .find_map(|o| o.destination.as_ref().map(|b| b.canonical_path.clone()))
        })
        .or_else(|| Some(path.into()));
    let empty_recovered = recovered && project.groups.is_empty();
    Ok(Session {
        opened_file,
        empty_recovered,
        document,
        project,
        sources,
        names,
        inputs,
        protected,
        signed,
        edit_initialized: true,
        recovery_owned: recovered,
        dirty: recovered,
        ..Default::default()
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_portable_project_can_explicitly_replace_missing_fonts_atomically() {
        let e = Engine::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("source.pdf");
        std::fs::write(&input, e.sample().unwrap()).unwrap();
        let mut s = Session::default();
        open_document(&mut s, &e, &input, None, false).unwrap();
        set_mode(&mut s, &e, DocumentMode::Edit).unwrap();
        for page in &mut s.project.groups[0].pages {
            page.text_edits.boxes.push(TextBox {
                id: page.id.clone(),
                text: "移動した文字".into(),
                x: 50.,
                y: 150.,
                width: 300.,
                height: 100.,
                style: pdf_toolkit_core::text::TextStyle {
                    font_family: "MissingOnThisMachine".into(),
                    ..Default::default()
                },
            });
        }
        let path = dir.path().join("portable.pdftk");
        storage::save_with_document(&path, &s.project, &s.sources, Some(&s.document), || Ok(()))
            .unwrap();
        let (project, sources, document) = storage::load_with_document(&path).unwrap();
        s.project = project;
        s.sources = sources;
        s.document = document;
        let before = s.project.clone();
        assert!(replace_unavailable_fonts(&mut s, &e, "Helvetica").is_err());
        assert_eq!(s.project, before);
        replace_unavailable_fonts(&mut s, &e, "noto-sans-jp").unwrap();
        assert!(e.export(&s.project.groups[0].pages, &s.sources).is_ok());
    }
    #[test]
    fn protected_view_project_contains_a_passwordless_working_source() {
        let e = Engine::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("protected.pdf");
        let raw = pdf_toolkit_core::output::encrypt_pdf(&e.sample().unwrap(), "secret").unwrap();
        std::fs::write(&input, raw).unwrap();
        let mut s = Session::default();
        open_document(&mut s, &e, &input, Some("secret"), false).unwrap();
        prepare_project(&mut s, &e).unwrap();
        assert_eq!(s.document.mode, DocumentMode::View);
        for bytes in s.sources.values() {
            assert!(e.inspect_document(bytes, None).is_ok());
        }
        let path = dir.path().join("saved.pdftk");
        storage::save_with_document(&path, &s.project, &s.sources, Some(&s.document), || Ok(()))
            .unwrap();
        let (p, sources, document) = storage::load_with_document(&path).unwrap();
        assert!(document.outputs.values().all(|o| o.protected_original));
        assert!(e.export(&p.groups[0].pages, &sources).is_ok());
    }
    #[test]
    fn working_view_matches_saved_decorations_at_the_group_page_index() {
        let e = Engine::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("source.pdf");
        std::fs::write(&input, e.sample().unwrap()).unwrap();
        let mut s = Session::default();
        open_document(&mut s, &e, &input, None, false).unwrap();
        set_mode(&mut s, &e, DocumentMode::Edit).unwrap();
        let g = &mut s.project.groups[0];
        g.pdf_settings.decorations.numbering.enabled = true;
        g.pdf_settings.decorations.numbering.start = 7;
        g.pdf_settings.decorations.numbering.format =
            pdf_toolkit_core::decorations::NumberFormat::Fraction;
        g.pdf_settings.decorations.watermark.enabled = true;
        g.pdf_settings.decorations.watermark.text = "VIEW MATCH".into();
        let pdf = e.export(&g.pages, &s.sources).unwrap();
        let pdf = pdf_toolkit_core::decorations::apply(
            &pdf,
            &g.pages,
            &g.pdf_settings.decorations,
            || Ok(()),
        )
        .unwrap();
        let expected = uri(e.render(&pdf, 1, 500, false).unwrap());
        set_mode(&mut s, &e, DocumentMode::View).unwrap();
        let rendered = handle(
            &mut s,
            &e,
            &json!({"op":"render_document_page","index":1,"width":500}),
        )
        .unwrap()
        .unwrap();
        assert!(
            rendered == json!(expected),
            "Viewer decorations differ from saved PDF"
        );
    }
    #[test]
    fn a_hard_linked_pdf_can_be_viewed_without_an_overwrite_binding() {
        let e = crate::Engine::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("input.pdf");
        let alias = dir.path().join("alias.pdf");
        std::fs::write(&path, e.sample().unwrap()).unwrap();
        std::fs::hard_link(&path, alias).unwrap();
        let mut s = Session::default();
        open_document(&mut s, &e, &path, None, false).unwrap();
        assert_eq!(s.document.mode, DocumentMode::View);
        assert!(s.document.outputs.values().all(|o| o.destination.is_none()));
        assert!(!s.document.has_unsaved(&s.project));
    }
    #[test]
    fn text_permission_does_not_require_page_assembly_or_annotations() {
        let e = crate::Engine::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("restricted.pdf");
        std::fs::write(
            &path,
            include_bytes!("../../crates/core/tests/fixtures/text-only-permissions.pdf"),
        )
        .unwrap();
        let mut s = Session::default();
        open_document(&mut s, &e, &path, Some("view-test"), false).unwrap();
        assert!(s.document.capabilities.modify_text);
        assert!(!s.document.capabilities.assemble);
        assert!(!s.document.capabilities.annotate);
        set_mode(&mut s, &e, DocumentMode::Edit).unwrap();
        assert!(s.document.authorize("apply_text_edit").is_ok());
        assert!(s.document.authorize("rotate").is_err());
        set_mode(&mut s, &e, DocumentMode::View).unwrap();
        let content = handle(&mut s, &e, &json!({"op":"reader_page_content","index":0}))
            .unwrap()
            .unwrap();
        assert_eq!(content["glyphs"], json!([]));
    }
    #[test]
    fn opening_in_view_then_editing_keeps_clean_saved_state() {
        let e = crate::Engine::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("日本語 sample.pdf");
        std::fs::write(&path, e.sample().unwrap()).unwrap();
        let mut session = crate::Session::default();
        open_document(&mut session, &e, &path, None, false).unwrap();
        assert_eq!(
            session.document.mode,
            pdf_toolkit_core::document::DocumentMode::View
        );
        assert!(!session.document.has_unsaved(&session.project));
        set_mode(
            &mut session,
            &e,
            pdf_toolkit_core::document::DocumentMode::Edit,
        )
        .unwrap();
        assert!(!session.document.has_unsaved(&session.project));
        assert_eq!(session.project.groups[0].pages.len(), 2);
        assert!(session.document.authorize("rotate").is_ok());
    }
}
