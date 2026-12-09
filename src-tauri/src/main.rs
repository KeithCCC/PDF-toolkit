#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use anyhow::{Context, Result};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use pdf_toolkit_core::{
    convert,
    model::{self, Comment, Group, Project},
    office,
    pdf::Engine,
    pipeline::{self, OutputReport, PdfOutputSettings},
    storage,
};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
};
use tauri::{Emitter, Manager};
mod activation;
mod default_apps;
mod recent;
mod web_links;
mod documents;
mod merge_queue;
mod printing;
mod save;
mod settings;
mod tabs;
#[path = "../../shared/windows_context.rs"]
mod windows_context;
#[derive(Default)]
pub(crate) struct Session {
    document: pdf_toolkit_core::document::DocumentState,
    document_info: Option<(String, pdf_toolkit_core::document::DocumentInfo)>,
    edit_initialized: bool,
    protected: bool,
    signed: bool,
    passwords: HashMap<String, String>,
    save_passwords: HashMap<String, String>,
    single_save: Option<save::PendingSave>,
    recovery_owned: bool,
    recovery_path: Option<PathBuf>,
    opened_file: Option<PathBuf>,
    reading_sources: HashMap<String, recent::ReadingSource>,
    empty_recovered: bool,
    project: Project,
    sources: HashMap<String, Vec<u8>>,
    names: HashMap<String, String>,
    inputs: Vec<String>,
    undo: Vec<Project>,
    redo: Vec<Project>,
    pending: Vec<(String, Vec<u8>)>,
    export_groups: Vec<Group>,
    output_token: Option<String>,
    output_reports: Vec<OutputReport>,
    comparisons: Vec<(Vec<u8>, Vec<u8>, usize)>,
    pending_import: Option<(String, Vec<u8>)>,
    dirty: bool,
    recovery_error: Option<String>,
}
struct State {
    activations: Mutex<activation::ActivationQueue>,
    inbox: Mutex<merge_queue::Inbox>,
    print_setup: Mutex<Option<printing::Setup>>,
    session: Mutex<tabs::Tabs>,
    cancel: AtomicBool,
    busy: AtomicBool,
    dll: PathBuf,
    recovery: PathBuf,
    settings: Mutex<settings::Settings>,
    settings_error: Option<String>,
}
fn save_recovery(state: &State, session: &mut Session) -> Option<String> {
    match state.settings.lock() {
        Ok(settings) if settings.autosave => {
            let path = session.recovery_path.as_deref().unwrap_or(&state.recovery);
            let result = (|| {
                if let Some(parent) = path.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                storage::save_with_document(
                    path,
                    &session.project,
                    &session.sources,
                    Some(&session.document),
                    || Ok(()),
                )
            })();
            if result.is_ok() {
                session.recovery_owned = true;
            }
            result.err().map(|e| e.to_string())
        }
        Ok(_) => None,
        Err(_) => Some("Settings are unavailable".into()),
    }
}
fn update_recovery_after_save(state: &State, s: &mut Session) {
    if !s.recovery_owned {
        return;
    }
    if session_has_unsaved(s) {
        s.recovery_error = save_recovery(state, s);
    } else {
        let path = s.recovery_path.as_deref().unwrap_or(&state.recovery);
        s.recovery_error = if path.exists() {
            std::fs::remove_file(path).err().map(|e| e.to_string())
        } else {
            None
        };
        if s.recovery_error.is_none() {
            s.recovery_owned = false;
        }
    }
}
fn uri(b: Vec<u8>) -> String {
    format!("data:image/png;base64,{}", STANDARD.encode(b))
}
fn field<'a>(v: &'a Value, key: &str) -> Result<&'a str> {
    v[key]
        .as_str()
        .context(pdf_toolkit_core::ui_message!("r000", key).to_string())
}
fn strings(v: &Value, key: &str) -> Vec<String> {
    v[key]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|s| s.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}
fn snapshot(s: &Session) -> Value {
    json!({"project":s.project,"names":s.names,"canUndo":!s.undo.is_empty(),"canRedo":!s.redo.is_empty(),"dirty":session_has_unsaved(s),"recoveryError":s.recovery_error,"document":s.document,"dirtyGroups":s.project.groups.iter().filter(|g|!g.pages.is_empty() && s.document.is_dirty(g)).map(|g|g.id.clone()).collect::<Vec<_>>(),"projectDirty":s.document.project_dirty(&s.project)||empty_project_needs_save(s),"protected":s.protected,"signed":s.signed})
}
fn checkpoint(s: &mut Session, old: Project) {
    s.undo.push(old);
    if s.undo.len() > 60 {
        s.undo.remove(0);
    }
    s.redo.clear();
    s.dirty = true;
}
fn clear_output(s: &mut Session) {
    s.single_save = None;
    s.pending.clear();
    s.export_groups.clear();
    s.output_token = None;
    s.output_reports.clear();
    s.comparisons.clear();
}
fn record_pdf_export(s: &mut Session, index: usize, path: &std::path::Path) -> Result<()> {
    if let Some(group) = s.export_groups.get(index).cloned() {
        let binding = pdf_toolkit_core::document::DestinationBinding::capture(path)?;
        s.document.mark_saved(&group, Some(binding))?;
        s.reading_sources.remove(&group.id);
    }
    Ok(())
}
fn authorize_output(s: &Session, request: &Value) -> Result<()> {
    anyhow::ensure!(
        s.output_token
            .as_deref()
            .is_some_and(|token| Some(token) == request["token"].as_str())
            && !s.pending.is_empty(),
        pdf_toolkit_core::ui_message!("r001")
    );
    for report in &s.output_reports {
        report.authorize_save(request["acknowledgeUnmet"].as_bool().unwrap_or(false))?;
    }
    Ok(())
}

#[cfg(test)]
mod output_tests {
    use super::*;
    #[test]
    fn pdf_export_marks_only_written_groups_saved() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("export.pdf");
        std::fs::write(&path, b"exported PDF candidate").unwrap();
        let mut s = Session::default();
        let mut group = Group {
            id: "exported".into(),
            name: "exported".into(),
            pages: vec![],
            pdf_settings: Default::default(),
        };
        group.pages.push(model::Page {
            id: "page".into(),
            source: "source".into(),
            source_name: String::new(),
            source_path: String::new(),
            index: 0,
            width: 100.,
            height: 100.,
            rotation: 0,
            copy_restricted: false,
            print_permission: None,
            highlights: vec![],
            comments: vec![],
            text_edits: Default::default(),
        });
        s.project.groups = vec![group.clone()];
        s.export_groups = vec![group.clone()];
        assert!(s.document.is_dirty(&group));
        record_pdf_export(&mut s, 0, &path).unwrap();
        assert!(!s.document.is_dirty(&group));
        assert_eq!(
            s.document.outputs[&group.id]
                .destination
                .as_ref()
                .unwrap()
                .canonical_path,
            path.canonicalize().unwrap()
        );
        // Office output has no PDF group mapping and must not acknowledge PDF edits.
        s.export_groups.clear();
        s.project.groups[0].pages[0].rotation = 90;
        record_pdf_export(&mut s, 0, &path).unwrap();
        assert!(s.document.is_dirty(&s.project.groups[0]));
    }
    #[test]
    fn stale_output_token_and_unacknowledged_target_are_rejected() {
        let mut session = Session {
            output_token: Some("current".into()),
            ..Default::default()
        };
        session.pending.push(("test.pdf".into(), vec![1]));
        session
            .output_reports
            .push(pdf_toolkit_core::pipeline::OutputReport {
                original_bytes: 10,
                final_bytes: 10,
                target_bytes: Some(1),
                met_target: Some(false),
                attempts: 1,
                setting: "test".into(),
                warnings: vec![],
                protected: false,
            });
        assert!(
            authorize_output(&session, &json!({"token":"old","acknowledgeUnmet":true})).is_err()
        );
        assert!(authorize_output(&session, &json!({"token":"current"})).is_err());
        assert!(authorize_output(
            &session,
            &json!({"token":"current","acknowledgeUnmet":true})
        )
        .is_ok());
        clear_output(&mut session);
        assert!(session.pending.is_empty());
        assert!(authorize_output(
            &session,
            &json!({"token":"current","acknowledgeUnmet":true})
        )
        .is_err());
    }
}
fn import_bytes(
    s: &mut Session,
    e: &Engine,
    bytes: &[u8],
    password: Option<&str>,
    name: &str,
    cancel: &AtomicBool,
) -> Result<()> {
    let source = model::id();
    let (data, mut pages) = e.import_checked(bytes, password, &source, |_, _| {
        anyhow::ensure!(
            !cancel.load(Ordering::Relaxed),
            pdf_toolkit_core::ui_message!("r002")
        );
        Ok(())
    })?;
    for page in &mut pages {
        page.source_name = name.into();
    }
    s.sources.insert(source.clone(), data);
    s.names.insert(source, name.into());
    s.project.groups.push(Group {
        pdf_settings: PdfOutputSettings::default(),
        id: model::id(),
        name: std::path::Path::new(name)
            .file_stem()
            .unwrap_or_default()
            .to_string_lossy()
            .into(),
        pages,
    });
    Ok(())
}
fn save_workspace_file(
    s: &mut Session,
    e: &Engine,
    path: &std::path::Path,
    check: impl Fn() -> Result<()>,
) -> Result<()> {
    anyhow::ensure!(
        path.extension().is_some_and(|ext| ext == "pdftk"),
        pdf_toolkit_core::ui_message!("r022")
    );
    documents::prepare_project(s, e)?;
    let mut document = s.document.clone();
    document.mark_project_saved(&s.project, path.into())?;
    storage::save_with_document(path, &s.project, &s.sources, Some(&document), check)?;
    s.document = document;
    s.dirty = false;
    s.empty_recovered = false;
    Ok(())
}
fn empty_project_needs_save(s: &Session) -> bool {
    s.empty_recovered
        || (s.project.groups.is_empty() && !s.undo.is_empty() && s.document.project_path.is_none())
}
fn session_has_unsaved(s: &Session) -> bool {
    s.document.has_unsaved(&s.project) || empty_project_needs_save(s)
}
fn execute(state: &State, app: &tauri::AppHandle, v: Value) -> Result<Value> {
    let op = field(&v, "op")?;
    let mut result = match op {
        "begin_print" | "open_printer_settings" | "refresh_printers" | "printer_options" | "printer_preferences" | "end_print" | "print_document" => return printing::command(state, app, &v),
        "recent_list" | "recent_path" | "recent_remove" | "recent_clear" | "recent_enabled" | "recent_position" => {
            let bank = state.session.lock().map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            return recent::command(&state.recovery.with_file_name("recent.json"), &bank, &v);
        }
        "open_web_link" => {
            let bank = state.session.lock().map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            let engine = Engine::new(&state.dll)?;
            web_links::activate(&bank, &engine, &v, web_links::open)?;
            return Ok(Value::Null);
        }
        "open_document" => {
            let mut bank = state
                .session
                .lock()
                .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            let e = Engine::new(&state.dll)?;
            bank.open_pdf(
                &e,
                std::path::Path::new(field(&v, "path")?),
                v["password"].as_str(),
                &state.recovery,
            )?;
            let mut result = bank.snapshot();
            match recent::remember(&state.recovery.with_file_name("recent.json"), &bank, &bank.document.active_group) {
                Ok(mark) => result["recent"] = mark,
                Err(error) => result["historyError"] = json!(error.to_string()),
            }
            result
        }
        "open_project" => {
            let mut bank = state
                .session
                .lock()
                .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            bank.open_workspace(std::path::Path::new(field(&v, "path")?), &state.recovery)?;
            bank.snapshot()
        }
        "switch_tab" => {
            let mut bank = state
                .session
                .lock()
                .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            bank.switch(field(&v, "tabId")?)?;
            bank.snapshot()
        }
        "close_tab" => {
            let mut bank = state
                .session
                .lock()
                .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            bank.close(field(&v, "tabId")?, v["discard"] == true)?;
            bank.snapshot()
        }
        "recover" => {
            let mut bank = state
                .session
                .lock()
                .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            bank.recover(&state.recovery)?;
            bank.snapshot()
        }
        "prepare_document_save" => {
            let mut bank = state
                .session
                .lock()
                .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            let id = v["tabId"].as_str().unwrap_or(&bank.active_id).to_string();
            let e = Engine::new(&state.dll)?;
            let mut result = save::prepare_cancellable(bank.session_mut(&id)?, &e, &v, || {
                anyhow::ensure!(!state.cancel.load(Ordering::Relaxed), "Cancelled");
                Ok(())
            })?;
            result["tabId"] = json!(id);
            result
        }
        "save_project" => {
            let mut bank = state
                .session
                .lock()
                .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            let id = v["tabId"].as_str().unwrap_or(&bank.active_id).to_string();
            let e = Engine::new(&state.dll)?;
            let session = bank.session_mut(&id)?;
            save_workspace_file(session, &e, &PathBuf::from(field(&v, "path")?), || {
                anyhow::ensure!(!state.cancel.load(Ordering::Relaxed), "Cancelled");
                Ok(())
            })?;
            update_recovery_after_save(state, session);
            bank.snapshot()
        }
        "document_outline" | "render_document_page" | "reader_page_content" if v["tabId"].is_string() => {
            let mut bank = state
                .session
                .lock()
                .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            let e = Engine::new(&state.dll)?;
            documents::handle(bank.session_mut(field(&v, "tabId")?)?, &e, &v)?
                .context("Unknown document request")?
        }
        "tab_state" => {
            let bank = state
                .session
                .lock()
                .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            json!({"fileState":snapshot(bank.session(field(&v,"tabId")?).context("The file tab is no longer open")?)})
        }
        "commit_document_save" => {
            let mut bank = state
                .session
                .lock()
                .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            let id = v["tabId"].as_str().unwrap_or(&bank.active_id).to_string();
            let e = Engine::new(&state.dll)?;
            let session = bank.session_mut(&id)?;
            let result = save::commit_cancellable(session, &e, &v, || {
                anyhow::ensure!(!state.cancel.load(Ordering::Relaxed), "Cancelled");
                Ok(())
            })?;
            update_recovery_after_save(state, session);
            let gid = field(&result,"groupId").or_else(|_|field(&v,"groupId")).unwrap_or(&session.document.active_group);
            let mark = recent::remember(&state.recovery.with_file_name("recent.json"),session,gid);
            let mut response=json!({"snapshot":bank.snapshot(),"path":result["path"]});
            match mark { Ok(mark)=>response["recent"]=mark, Err(error)=>response["historyError"]=json!(error.to_string()) }
            response
        }
        _ => execute_active(state, app, v.clone())?,
    };
    let bank = state
        .session
        .lock()
        .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
    bank.decorate(&mut result);
    Ok(result)
}
fn execute_active(state: &State, app: &tauri::AppHandle, v: Value) -> Result<Value> {
    let op = field(&v, "op")?;
    let mut s = state
        .session
        .lock()
        .map_err(|_| anyhow::anyhow!(pdf_toolkit_core::ui_message!("r003")))?;
    let progress = |message: &str, percent: u32| {
        let _ = app.emit("job-progress", json!({"message":message,"percent":percent}));
    };
    let check = || -> Result<()> {
        anyhow::ensure!(
            !state.cancel.load(Ordering::Relaxed),
            pdf_toolkit_core::ui_message!("r002")
        );
        Ok(())
    };
    if op == "open_default_apps" {
        default_apps::open()?;
        return Ok(Value::Null);
    }
    if op == "state" {
        return Ok(snapshot(&s));
    }
    if op == "pending_activations" {
        let queue = state
            .activations
            .lock()
            .map_err(|_| anyhow::anyhow!("Open queue unavailable"))?;
        return Ok(json!({"requests":queue.pending(),"errors":queue.errors}));
    }
    if op == "complete_activation" {
        state
            .activations
            .lock()
            .map_err(|_| anyhow::anyhow!("Open queue unavailable"))?
            .complete(v["id"].as_u64().context("Missing open request ID")?)?;
        return Ok(Value::Null);
    }
    if op == "settings" {
        return Ok(json!({
            "settings": state.settings.lock().map_err(|_| anyhow::anyhow!("Settings unavailable"))?.clone(),
            "warning":state.settings_error,
            "version":env!("CARGO_PKG_VERSION"),
            "packageFamily":windows_context::package_family(),
            "channel":windows_context::CHANNEL,
            "osLocale":if windows_context::os_japanese(){"ja-JP"}else{"en-US"},
            "recoveryPath":state.recovery,
            "recoveryBytes":tabs::recovery_paths(&state.recovery)?.iter().filter_map(|p|std::fs::metadata(p).ok()).map(|m|m.len()).sum::<u64>()
        }));
    }
    if op == "licenses" {
        fn collect(path: &std::path::Path, text: &mut String) -> Result<()> {
            let mut entries = std::fs::read_dir(path)?.collect::<std::io::Result<Vec<_>>>()?;
            entries.sort_by_key(|e| e.file_name());
            for entry in entries {
                let kind = entry.file_type()?;
                if kind.is_dir() {
                    collect(&entry.path(), text)?;
                } else if kind.is_file() {
                    text.push_str(&format!(
                        "\n\n--- {} ---\n",
                        entry.file_name().to_string_lossy()
                    ));
                    text.push_str(&String::from_utf8_lossy(&std::fs::read(entry.path())?));
                }
            }
            Ok(())
        }
        let mut text = String::new();
        collect(&app.path().resource_dir()?.join("licenses"), &mut text)?;
        return Ok(json!(text));
    }
    if op == "migrate_recovery" {
        anyhow::ensure!(
            windows_context::CHANNEL == "msix-store",
            "Migration is only available in the Store channel"
        );
        let source =
            PathBuf::from(std::env::var_os("USERPROFILE").context("User profile is unavailable")?)
                .join("AppData/Local/lab.dailyai.pdf-toolkit/recovery.pdftk");
        settings::migrate_recovery(&source, &state.recovery)?;
        return Ok(Value::Null);
    }
    if op == "save_settings" {
        let next: settings::Settings = serde_json::from_value(v["settings"].clone())?;
        let mut current = state
            .settings
            .lock()
            .map_err(|_| anyhow::anyhow!("Settings unavailable"))?;
        let write_snapshot = next.autosave && !current.autosave && s.has_unsaved();
        settings::update(
            &state.recovery.with_file_name("settings.json"),
            &mut current,
            next,
            || {
                if write_snapshot {
                    s.save_dirty_recoveries(&state.recovery)
                } else {
                    Ok(())
                }
            },
        )?;
        if current.autosave {
            s.recovery_error = None;
        }
        return Ok(json!(*current));
    }
    if op == "clear_recovery" {
        anyhow::ensure!(
            v["confirmed"] == true,
            "Recovery deletion requires confirmation"
        );
        let mut current = state
            .settings
            .lock()
            .map_err(|_| anyhow::anyhow!("Settings unavailable"))?;
        let next = settings::Settings {
            autosave: false,
            ..current.clone()
        };
        settings::save(&state.recovery.with_file_name("settings.json"), &next)?;
        *current = next;
        tabs::clear_recovery(&state.recovery)?;
        s.clear_recovery_flags();
        return Ok(Value::Null);
    }
    if op == "detect" {
        return Ok(serde_json::from_str(&office::run(
            json!({"action":"detect"}),
        )?)?);
    }
    if op == "recovery_exists" {
        return Ok(json!(!tabs::recovery_paths(&state.recovery)?.is_empty()));
    }
    if op == "discard_office" {
        s.pending_import = None;
        return Ok(Value::Null);
    }
    if op == "discard_export" {
        clear_output(&mut s);
        return Ok(Value::Null);
    }
    let e = Engine::new(&state.dll)?;
    if let Some(result) = documents::handle(&mut s, &e, &v)? {
        return Ok(result);
    }
    if op == "merge_inspect" {
        return merge_queue::inspect(state, &e, &v);
    }
    if op == "merge_dismiss" {
        merge_queue::complete(state, field(&v, "id")?)?;
        return Ok(Value::Null);
    }
    if op == "thumbnail" {
        let pid = field(&v, "id")?;
        let p = s
            .project
            .groups
            .iter()
            .flat_map(|g| &g.pages)
            .find(|p| p.id == pid)
            .context(pdf_toolkit_core::i18n::text("r004"))?;
        let width = v["width"].as_i64().unwrap_or(250) as i32;
        let original_edits = Default::default();
        let edits = if v["originalText"] == true {
            &original_edits
        } else {
            &p.text_edits
        };
        let edited = e.apply_page_text_edits(
            s.sources
                .get(&p.source)
                .context(pdf_toolkit_core::i18n::text("r005"))?,
            p.index,
            edits,
        )?;
        return Ok(json!(uri(e.render(&edited, p.index, width, true)?)));
    }
    if op == "comment_image" {
        let c: Comment = serde_json::from_value(v["comment"].clone())?;
        return Ok(json!(uri(pdf_toolkit_core::pdf::comment_png(&c)?)));
    }
    if op == "sheets" {
        return Ok(serde_json::from_str(&office::run_with_cancel(
            json!({"action":"sheets","input":field(&v,"path")?}),
            &state.cancel,
        )?)?);
    }
    if op == "prepare_office" {
        progress(pdf_toolkit_core::i18n::text("r006"), 10);
        let path = field(&v, "path")?;
        let dir = std::env::temp_dir().join(format!("pdftk-{}.pdf", model::id()));
        let result = office::run_with_cancel(
            json!({"action":"convert","input":path,"output":dir,"sheets":strings(&v,"sheets")}),
            &state.cancel,
        );
        if let Err(err) = result {
            let _ = std::fs::remove_file(&dir);
            return Err(err);
        }
        let bytes = std::fs::read(&dir);
        let _ = std::fs::remove_file(&dir);
        let bytes = bytes?;
        check()?;
        let (_, pages) = e.import(&bytes, None, "preview")?;
        let preview = uri(e.render(&bytes, 0, 1000, false)?);
        s.pending_import = Some((path.to_owned(), bytes));
        return Ok(json!({"preview":preview,"pages":pages.len()}));
    }
    if op == "office_preview" {
        let (_, bytes) = s
            .pending_import
            .as_ref()
            .context(pdf_toolkit_core::i18n::text("r007"))?;
        return Ok(json!(uri(e.render(
            bytes,
            v["index"].as_u64().unwrap_or(0) as u16,
            1000,
            false
        )?)));
    }
    if op == "prepare_export" {
        clear_output(&mut s);
        let format = field(&v, "format")?;
        anyhow::ensure!(
            ["pdf", "docx", "xlsx"].contains(&format),
            pdf_toolkit_core::ui_message!("r008")
        );
        let gids = strings(&v, "groups");
        let groups: Vec<_> = s
            .project
            .groups
            .iter()
            .filter(|g| !g.pages.is_empty() && (gids.is_empty() || gids.contains(&g.id)))
            .cloned()
            .collect();
        anyhow::ensure!(!groups.is_empty(), pdf_toolkit_core::ui_message!("r009"));
        let mut pending = vec![];
        let mut previews = vec![];
        let mut reports = vec![];
        let mut comparisons = vec![];
        let mut used = std::collections::HashSet::new();
        for (i, g) in groups.iter().enumerate() {
            let settings = &g.pdf_settings;
            check()?;
            model::validate_name(&g.name)?;
            let filename = format!("{}.{format}", g.name.trim_end_matches(".pdf"));
            anyhow::ensure!(
                used.insert(filename.to_lowercase()),
                pdf_toolkit_core::ui_message!("r010")
            );
            progress(
                &pdf_toolkit_core::ui_message!("r011", g.name).to_string(),
                (i * 100 / groups.len()) as u32,
            );
            let pdf = e.export_checked(&g.pages, &s.sources, |n, total| {
                check()?;
                progress(
                    &pdf_toolkit_core::ui_message!("r012", g.name, n + 1, total).to_string(),
                    (n * 100 / total) as u32,
                );
                Ok(())
            })?;
            let pdf =
                pdf_toolkit_core::decorations::apply(&pdf, &g.pages, &settings.decorations, check)?;
            let bytes = if format == "pdf" {
                let output =
                    pipeline::prepare_pdf(&pdf, settings, v["password"].as_str(), |n, total| {
                        check()?;
                        progress(
                            &pdf_toolkit_core::ui_message!("r013", g.name, n, total).to_string(),
                            (n * 100 / total) as u32,
                        );
                        Ok(())
                    })?;
                // Verify actual final file with PDFium, then preview the decrypted final PDF.
                e.verify_output(
                    &output.bytes,
                    if settings.protect {
                        v["password"].as_str()
                    } else {
                        None
                    },
                    g.pages.len(),
                    |n, total| {
                        check()?;
                        progress(
                            &pdf_toolkit_core::ui_message!("r014", g.name, n, total).to_string(),
                            (n * 100 / total) as u32,
                        );
                        Ok(())
                    },
                )?;
                previews.push(uri(e.render(&output.preview, 0, 700, false)?));
                comparisons.push((pdf, output.preview, g.pages.len()));
                reports.push(output.report);
                output.bytes
            } else {
                let mut images = vec![];
                for (n, p) in g.pages.iter().enumerate() {
                    check()?;
                    let (w, h) = if p.rotation % 180 == 0 {
                        (p.width, p.height)
                    } else {
                        (p.height, p.width)
                    };
                    let dpi = if v["quality"] == "high" { 300. } else { 150. };
                    images.push((
                        e.render(&pdf, n as u16, (w * dpi / 72.) as i32, false)?,
                        w,
                        h,
                    ));
                }
                let bytes = convert::office_document(format, &images)?;
                previews.extend(
                    convert::preview_images(&bytes, format)?
                        .into_iter()
                        .map(uri),
                );
                bytes
            };
            pending.push((filename, bytes));
        }
        check()?;
        let names: Vec<_> = pending.iter().map(|(n, _)| n.clone()).collect();
        s.pending = pending;
        s.export_groups = if format == "pdf" { groups } else { vec![] };
        s.output_reports = reports;
        s.comparisons = comparisons;
        let token = model::id();
        s.output_token = Some(token.clone());
        return Ok(
            json!({"token":token,"names":names,"previews":previews,"reports":s.output_reports,"pageCounts":s.comparisons.iter().map(|(_,_,n)|*n).collect::<Vec<_>>()}),
        );
    }
    if op == "output_preview" {
        anyhow::ensure!(
            s.output_token
                .as_deref()
                .is_some_and(|t| Some(t) == v["token"].as_str()),
            pdf_toolkit_core::ui_message!("r015")
        );
        let group = v["group"]
            .as_u64()
            .context(pdf_toolkit_core::i18n::text("r016"))? as usize;
        let index = v["index"]
            .as_u64()
            .context(pdf_toolkit_core::i18n::text("r017"))? as usize;
        let (before, after, count) = s
            .comparisons
            .get(group)
            .context(pdf_toolkit_core::i18n::text("r018"))?;
        anyhow::ensure!(
            index < *count && index <= u16::MAX as usize,
            pdf_toolkit_core::ui_message!("r019")
        );
        let width = v["width"].as_i64().unwrap_or(700).clamp(200, 2000) as i32;
        let before = uri(e.render(before, index as u16, width, false)?);
        check()?;
        let after = uri(e.render(after, index as u16, width, false)?);
        return Ok(json!({"before":before,"after":after}));
    }
    if op == "export_conflicts" {
        let dir = PathBuf::from(field(&v, "path")?);
        return Ok(json!(s
            .pending
            .iter()
            .filter(|(n, _)| dir.join(n).exists())
            .map(|(n, _)| n.clone())
            .collect::<Vec<_>>()));
    }
    if op == "finish_export" {
        authorize_output(&s, &v)?;
        let dir = PathBuf::from(field(&v, "path")?);
        anyhow::ensure!(dir.is_dir(), pdf_toolkit_core::ui_message!("r020"));
        let overwrite = v["overwrite"].as_bool().unwrap_or(false);
        let mut written = vec![];
        for index in 0..s.pending.len() {
            check()?;
            let (n, b) = &s.pending[index];
            let path = dir.join(n);
            storage::write_file(&path, b, overwrite, &s.inputs).with_context(|| {
                pdf_toolkit_core::ui_message!(
                    "r021",
                    written
                        .iter()
                        .map(|p: &PathBuf| p.display().to_string())
                        .collect::<Vec<_>>()
                        .join("、"),
                    path.display()
                )
                .to_string()
            })?;
            record_pdf_export(&mut s, index, &path)?;
            update_recovery_after_save(state, &mut s);
            written.push(path);
        }
        clear_output(&mut s);
        return Ok(json!(written));
    }
    if op == "discard_recovery" {
        tabs::clear_recovery(&state.recovery)?;
        s.clear_recovery_flags();
        return Ok(Value::Null);
    }
    let before = s.project.clone();
    if !matches!(op, "open_project" | "recover") {
        s.document.authorize(op)?;
    }
    clear_output(&mut s);
    match op {
        "replace_unavailable_fonts" => {
            documents::replace_unavailable_fonts(&mut s, &e, field(&v, "family")?)?
        }
        "upsert_text_box" | "delete_text_box" | "apply_text_edit" => {
            documents::edit_text(&mut s, &e, &v)?
        }
        "merge_accept" => merge_queue::accept(state, &mut s, &e, &v)?,
        "set_output_settings" => {
            let settings: PdfOutputSettings = serde_json::from_value(v["settings"].clone())?;
            settings.decorations.validate()?;
            if settings.mode == pipeline::CompressionMode::Target {
                pdf_toolkit_core::output::TargetSize::from_mb(&settings.target_mb)?;
            }
            let ids = strings(&v, "groups");
            anyhow::ensure!(
                !ids.is_empty()
                    && ids
                        .iter()
                        .all(|id| s.project.groups.iter().any(|g| &g.id == id)),
                pdf_toolkit_core::ui_message!("r023")
            );
            for group in &mut s.project.groups {
                if ids.contains(&group.id) {
                    let decorations = group.pdf_settings.decorations.clone();
                    group.pdf_settings = settings.clone();
                    if v["preserveDecorations"].as_bool().unwrap_or(false) {
                        group.pdf_settings.decorations = decorations;
                    }
                }
            }
        }
        "set_decorations" => {
            let settings: pdf_toolkit_core::decorations::Decorations =
                serde_json::from_value(v["settings"].clone())?;
            settings.validate()?;
            let ids = strings(&v, "groups");
            anyhow::ensure!(
                !ids.is_empty()
                    && ids
                        .iter()
                        .all(|id| s.project.groups.iter().any(|g| &g.id == id)),
                pdf_toolkit_core::ui_message!("r024")
            );
            for group in &mut s.project.groups {
                if ids.contains(&group.id) {
                    group.pdf_settings.decorations = settings.clone();
                }
            }
        }
        "sample" => {
            let b = e.sample()?;
            import_bytes(
                &mut s,
                &e,
                &b,
                None,
                pdf_toolkit_core::i18n::text("r025"),
                &state.cancel,
            )?;
        }
        "import" => {
            let path = field(&v, "path")?;
            let insertion = if let Some(target) = v["target"].as_str() {
                let group = s
                    .project
                    .groups
                    .iter()
                    .position(|group| group.id == target)
                    .context(pdf_toolkit_core::i18n::text("r030"))?;
                let at = v["at"]
                    .as_u64()
                    .and_then(|n| usize::try_from(n).ok())
                    .filter(|&at| at <= s.project.groups[group].pages.len())
                    .context(pdf_toolkit_core::i18n::text("r109"))?;
                Some((group, at))
            } else {
                None
            };
            let b = std::fs::read(path)?;
            check()?;
            import_bytes(
                &mut s,
                &e,
                &b,
                v["password"].as_str(),
                std::path::Path::new(path)
                    .file_name()
                    .unwrap_or_default()
                    .to_str()
                    .unwrap_or("PDF"),
                &state.cancel,
            )?;
            s.inputs.push(path.into());
            if let Some(group) = s.project.groups.last_mut() {
                for page in &mut group.pages {
                    page.source_path = path.into();
                }
            }
            if let Some((group, at)) = insertion {
                // import_bytes creates the source group only after the entire PDF succeeds.
                let imported = s.project.groups.pop().expect("imported source group");
                s.project.groups[group].pages.splice(at..at, imported.pages);
            }
        }
        "accept_office" => {
            let (path, b) = s
                .pending_import
                .take()
                .context(pdf_toolkit_core::i18n::text("r007"))?;
            import_bytes(
                &mut s,
                &e,
                &b,
                None,
                std::path::Path::new(&path)
                    .file_name()
                    .unwrap_or_default()
                    .to_str()
                    .unwrap_or("Office"),
                &state.cancel,
            )?;
            if let Some(group) = s.project.groups.last_mut() {
                for page in &mut group.pages {
                    page.source_path = path.clone();
                }
            }
            s.inputs.push(path);
        }
        "rotate" => model::rotate(
            &mut s.project,
            &strings(&v, "ids"),
            v["delta"].as_i64().unwrap_or(90) as i32,
        )?,
        "delete" => {
            let ids = strings(&v, "ids");
            for g in &mut s.project.groups {
                g.pages.retain(|p| !ids.contains(&p.id));
            }
        }
        "transfer" => model::transfer(
            &mut s.project,
            &strings(&v, "ids"),
            field(&v, "target")?,
            v["at"].as_u64().unwrap_or(0) as usize,
            v["copy"].as_bool().unwrap_or(false),
        )?,
        "extract" => {
            let target = model::id();
            let name =
                pdf_toolkit_core::ui_message!("r026", s.project.groups.len() + 1).to_string();
            let ids = strings(&v, "ids");
            let pdf_settings = s
                .project
                .groups
                .iter()
                .find(|g| g.pages.iter().any(|p| ids.contains(&p.id)))
                .map(|g| g.pdf_settings.clone())
                .unwrap_or_default();
            s.project.groups.push(Group {
                pdf_settings,
                id: target.clone(),
                name,
                pages: vec![],
            });
            if let Err(err) = model::transfer(
                &mut s.project,
                &strings(&v, "ids"),
                &target,
                0,
                v["copy"].as_bool().unwrap_or(false),
            ) {
                s.project = before;
                return Err(err);
            }
        }
        "split" => {
            let gid = field(&v, "group")?;
            let g = s
                .project
                .groups
                .iter_mut()
                .find(|g| g.id == gid)
                .context(pdf_toolkit_core::i18n::text("r009"))?;
            let at = v["at"].as_u64().unwrap_or(0) as usize;
            anyhow::ensure!(
                at > 0 && at < g.pages.len(),
                pdf_toolkit_core::ui_message!("r027")
            );
            let pages = g.pages.split_off(at);
            let name = pdf_toolkit_core::ui_message!("r028", g.name).to_string();
            let pdf_settings = g.pdf_settings.clone();
            s.project.groups.push(Group {
                pdf_settings,
                id: model::id(),
                name,
                pages,
            });
        }
        "merge" => {
            let source = field(&v, "source")?;
            let target = field(&v, "target")?;
            anyhow::ensure!(source != target, pdf_toolkit_core::ui_message!("r029"));
            let ids = s
                .project
                .groups
                .iter()
                .find(|g| g.id == source)
                .context(pdf_toolkit_core::i18n::text("r009"))?
                .pages
                .iter()
                .map(|p| p.id.clone())
                .collect::<Vec<_>>();
            let at = s
                .project
                .groups
                .iter()
                .find(|g| g.id == target)
                .context(pdf_toolkit_core::i18n::text("r030"))?
                .pages
                .len();
            model::transfer(&mut s.project, &ids, target, at, false)?;
            s.project.groups.retain(|g| g.id != source);
        }
        "rename" => {
            let name = field(&v, "name")?;
            model::validate_name(name)?;
            s.project
                .groups
                .iter_mut()
                .find(|g| Some(g.id.as_str()) == v["id"].as_str())
                .context(pdf_toolkit_core::i18n::text("r009"))?
                .name = name.into();
        }
        "remove_group" => {
            let gid = field(&v, "id")?;
            s.project.groups.retain(|g| g.id != gid);
        }
        "add_highlights" => {
            use pdf_toolkit_core::highlight::{Color, Highlight};
            #[derive(serde::Deserialize)]
            struct Selection {page:String, quads:Vec<[f32;8]>}
            let selections:Vec<Selection>=serde_json::from_value(v["selections"].clone())?;
            let group=s.project.groups.iter_mut().find(|g|Some(g.id.as_str())==v["group"].as_str()).context("Missing highlight group")?;
            anyhow::ensure!(!selections.is_empty() && selections.len()<=group.pages.len(),"Invalid highlight selection");
            // Validate every page before recording this multi-page operation.
            let mut additions=Vec::new();
            for selection in selections {
                let index=group.pages.iter().position(|p|p.id==selection.page && !p.copy_restricted).context("Text selection is unavailable")?;
                let highlight=Highlight{id:model::id(),color:Color::Yellow,quads:selection.quads};
                highlight.validate()?;
                additions.push((index,highlight));
            }
            for (index,highlight) in additions {group.pages[index].highlights.push(highlight);}
        }
        "change_highlight" => {
            let color:Option<pdf_toolkit_core::highlight::Color>=serde_json::from_value(v["color"].clone())?;
            let page=s.project.groups.iter_mut().flat_map(|g| &mut g.pages).find(|p|Some(p.id.as_str())==v["page"].as_str()).context("Missing page")?;
            let index=page.highlights.iter().position(|h|Some(h.id.as_str())==v["id"].as_str()).context("Missing highlight")?;
            if let Some(color)=color {page.highlights[index].color=color;} else {page.highlights.remove(index);}
        }
        "comment" => {
            let mut c: Comment = serde_json::from_value(v["comment"].clone())?;
            pdf_toolkit_core::pdf::comment_image(&c)?;
            let p = s
                .project
                .groups
                .iter_mut()
                .flat_map(|g| &mut g.pages)
                .find(|p| Some(p.id.as_str()) == v["page"].as_str())
                .context(pdf_toolkit_core::i18n::text("r004"))?;
            anyhow::ensure!(
                c.x >= 0.
                    && c.y >= 0.
                    && c.x + c.width <= p.width + 0.1
                    && c.y + c.height <= p.height + 0.1,
                pdf_toolkit_core::ui_message!("r031")
            );
            if c.id.is_empty() {
                c.id = model::id();
            }
            p.comments.retain(|old| old.id != c.id);
            p.comments.push(c);
        }
        "delete_comment" => {
            let p = s
                .project
                .groups
                .iter_mut()
                .flat_map(|g| &mut g.pages)
                .find(|p| Some(p.id.as_str()) == v["page"].as_str())
                .context(pdf_toolkit_core::i18n::text("r004"))?;
            p.comments
                .retain(|c| Some(c.id.as_str()) != v["id"].as_str());
        }
        "undo" => {
            if let Some(p) = s.undo.pop() {
                s.redo.push(before);
                s.project = p;
            }
            s.dirty = true;
            s.recovery_error = save_recovery(state, &mut s);
            return Ok(snapshot(&s));
        }
        "redo" => {
            if let Some(p) = s.redo.pop() {
                s.undo.push(before);
                s.project = p;
            }
            s.dirty = true;
            s.recovery_error = save_recovery(state, &mut s);
            return Ok(snapshot(&s));
        }
        _ => anyhow::bail!(pdf_toolkit_core::ui_message!("r032", op)),
    }
    documents::after_change(&mut s, &before, op);
    checkpoint(&mut s, before);
    s.recovery_error = save_recovery(state, &mut s);
    Ok(snapshot(&s))
}
#[tauri::command]
async fn dispatch(
    app: tauri::AppHandle,
    state: tauri::State<'_, Arc<State>>,
    request: Value,
) -> std::result::Result<Value, ApiError> {
    let state = state.inner().clone();
    static PRINT_BUSY: AtomicBool = AtomicBool::new(false);
    let printing = request["op"] == "print_document";
    let busy = if printing { &PRINT_BUSY } else { &state.busy };
    if busy.swap(true, Ordering::SeqCst) {
        return Err(ApiError {
            code: "busy".into(),
            message: if request["locale"] == "en" {
                "Another operation is in progress"
            } else {
                "別の処理が実行中です"
            }
            .into(),
        });
    }
    if !printing { state.cancel.store(false, Ordering::SeqCst); }
    let inner = state.clone();
    let english = request["locale"] == "en";
    let result = tauri::async_runtime::spawn_blocking(move || {
        pdf_toolkit_core::i18n::with_locale(english, || execute(&inner, &app, request))
    })
    .await;
    busy.store(false, Ordering::SeqCst);
    result
        .map_err(|_| ApiError {
            code: "worker_failed".into(),
            message: if english {
                "The operation could not finish"
            } else {
                "処理を完了できませんでした"
            }
            .into(),
        })?
        .map_err(|e| ApiError {
            code: e
                .chain()
                .find_map(|cause| {
                    cause
                        .downcast_ref::<pdf_toolkit_core::i18n::Message>()
                        .map(|m| m.code)
                })
                .unwrap_or("operation_failed")
                .into(),
            message: format!("{e:#}"),
        })
}
#[derive(serde::Serialize)]
struct ApiError {
    code: String,
    message: String,
}
#[tauri::command]
fn cancel(state: tauri::State<'_, Arc<State>>) {
    state.cancel.store(true, Ordering::Relaxed);
}
#[tauri::command]
fn merge_inbox(state: tauri::State<'_, Arc<State>>) -> std::result::Result<Value, String> {
    let mut inbox = state
        .inbox
        .lock()
        .map_err(|_| pdf_toolkit_core::i18n::text("r034"))?;
    let result = json!({"requests":inbox.queue.pending(),"errors":inbox.errors});
    inbox.errors.clear();
    Ok(result)
}
fn main() {
    if tauri::webview_version().is_err() {
        #[link(name = "user32")]
        extern "system" {
            fn MessageBoxW(window: isize, text: *const u16, caption: *const u16, kind: u32) -> i32;
        }
        let text="Koharu PDF requires Microsoft Edge WebView2 Runtime.\nInstall the Evergreen Runtime from https://developer.microsoft.com/microsoft-edge/webview2/ and try again.\n\nKoharu PDFにはMicrosoft Edge WebView2 Runtimeが必要です。\n上記Microsoft公式サイトからEvergreen Runtimeをインストールしてください。".encode_utf16().chain(Some(0)).collect::<Vec<_>>();
        let title = "Koharu PDF"
            .encode_utf16()
            .chain(Some(0))
            .collect::<Vec<_>>();
        unsafe {
            MessageBoxW(0, text.as_ptr(), title.as_ptr(), 0x10);
        }
        return;
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if let Some(state) = app.try_state::<Arc<State>>() {
                activation::receive(&state, &args);
                let _=app.emit("activation-available",());
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let resource = app.path().resource_dir()?;
            let dll = if resource.join("pdfium.dll").exists() {
                resource.join("pdfium.dll")
            } else if cfg!(debug_assertions) {
                PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../vendor/pdfium/bin/pdfium.dll")
            } else {
                return Err("Koharu PDF: pdfium.dll is missing. Reinstall the application. / アプリを再インストールしてください。".into());
            };
            let data = if windows_context::CHANNEL == "desktop" {
                app.path().app_local_data_dir()?
            } else {
                windows_context::data_directory()
            };
            std::fs::create_dir_all(&data)?;
            let loaded_settings = settings::load(&data.join("settings.json"));
            let settings_error = loaded_settings.as_ref().err().map(ToString::to_string);
            let state = Arc::new(State {
                activations:Mutex::new(Default::default()),
                inbox: Mutex::new(Default::default()),
                print_setup: Mutex::new(None),
                session: Mutex::new(tabs::Tabs::new(data.join("recovery.pdftk"))),
                cancel: AtomicBool::new(false),
                busy: AtomicBool::new(false),
                dll,
                recovery: data.join("recovery.pdftk"),
                settings: Mutex::new(loaded_settings.unwrap_or_default()),
                settings_error,
            });
            app.manage(state.clone());
            merge_queue::resume(&state);
            activation::receive(&state, &std::env::args().collect::<Vec<_>>());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![dispatch, cancel, merge_inbox])
        .run(tauri::generate_context!())
        .unwrap_or_else(|error|panic!("{}: {error}",pdf_toolkit_core::i18n::text("r035")));
}
