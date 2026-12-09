//! Independent in-memory PDF sessions and per-tab recovery copies.
use crate::{documents, model, snapshot, storage, Session};
use anyhow::{Context, Result};
use pdf_toolkit_core::pdf::Engine;
use serde::Serialize;
use std::{
    collections::HashMap,
    ops::{Deref, DerefMut},
    path::{Path, PathBuf},
};

pub(crate) struct Tabs {
    pub active: Session,
    pub active_id: String,
    inactive: HashMap<String, Session>,
    order: Vec<String>,
    recovery_root: Option<PathBuf>,
}
impl Default for Tabs {
    fn default() -> Self {
        let id = model::id();
        Self {
            active: Session::default(),
            active_id: id.clone(),
            inactive: HashMap::new(),
            order: vec![id],
            recovery_root: None,
        }
    }
}
impl Deref for Tabs {
    type Target = Session;
    fn deref(&self) -> &Session {
        &self.active
    }
}
impl DerefMut for Tabs {
    fn deref_mut(&mut self) -> &mut Session {
        &mut self.active
    }
}
#[derive(Serialize)]
pub struct TabSummary {
    pub id: String,
    pub name: String,
    pub dirty: bool,
    pub mode: pdf_toolkit_core::document::DocumentMode,
    pub path: Option<PathBuf>,
}
fn present(s: &Session) -> bool {
    s.opened_file.is_some()
        || !s.project.groups.is_empty()
        || s.document.project_path.is_some()
        || !s.undo.is_empty()
        || !s.sources.is_empty()
}
fn title(s: &Session) -> String {
    if let Some(path) = &s.document.project_path {
        return path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into();
    }
    if let Some(path) = s
        .document
        .outputs
        .get(&s.document.active_group)
        .and_then(|o| o.destination.as_ref())
        .map(|b| &b.canonical_path)
        .or(s.opened_file.as_ref())
    {
        return path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into();
    }
    let name = s
        .project
        .groups
        .iter()
        .find(|g| g.id == s.document.active_group)
        .or(s.project.groups.first())
        .map(|g| g.name.as_str())
        .unwrap_or("Koharu PDF");
    if name.to_ascii_lowercase().ends_with(".pdf") {
        name.into()
    } else {
        format!("{name}.pdf")
    }
}
fn bound_path(s: &Session) -> Option<PathBuf> {
    if let Some(path) = &s.document.project_path {
        return Some(path.clone());
    }
    s.document
        .outputs
        .get(&s.document.active_group)
        .and_then(|o| o.destination.as_ref())
        .map(|b| b.canonical_path.clone())
        .or_else(|| s.opened_file.clone())
        .or_else(|| s.inputs.first().map(PathBuf::from))
}
impl Tabs {
    pub fn new(recovery_root: PathBuf) -> Self {
        Self {
            recovery_root: Some(recovery_root),
            ..Default::default()
        }
    }
    pub fn session(&self, id: &str) -> Option<&Session> {
        if id == self.active_id {
            Some(&self.active)
        } else {
            self.inactive.get(id)
        }
    }
    pub fn session_mut(&mut self, id: &str) -> Result<&mut Session> {
        if id == self.active_id {
            Ok(&mut self.active)
        } else {
            self.inactive
                .get_mut(id)
                .context("The file tab is no longer open")
        }
    }
    pub fn summaries(&self) -> Vec<TabSummary> {
        self.order
            .iter()
            .filter_map(|id| {
                let s = self.session(id)?;
                if !present(s) {
                    return None;
                }
                Some(TabSummary {
                    id: id.clone(),
                    name: title(s),
                    dirty: crate::session_has_unsaved(s),
                    mode: s.document.mode,
                    path: bound_path(s),
                })
            })
            .collect()
    }
    pub fn has_unsaved(&self) -> bool {
        self.summaries().iter().any(|s| s.dirty)
    }
    pub fn open_pdf(
        &mut self,
        e: &Engine,
        path: &Path,
        password: Option<&str>,
        recovery: &Path,
    ) -> Result<()> {
        let canonical = path.canonicalize()?;
        let existing = self.order.iter().find_map(|id| {
            let session = self.session(id)?;
            let project = session
                .document
                .project_path
                .as_ref()
                .is_some_and(|p| p.canonicalize().ok().as_ref() == Some(&canonical));
            let group = session
                .document
                .outputs
                .iter()
                .find(|(_, o)| {
                    o.destination
                        .as_ref()
                        .is_some_and(|b| b.canonical_path == canonical)
                })
                .map(|(gid, _)| gid.clone())
                .or_else(|| {
                    session.reading_sources.iter()
                        .find(|(_, source)| source.canonical_path == canonical)
                        .map(|(gid, _)| gid.clone())
                });
            let opened = session
                .opened_file
                .as_ref()
                .is_some_and(|p| p.canonicalize().ok().as_ref() == Some(&canonical));
            if project || group.is_some() || opened {
                Some((id.clone(), group))
            } else {
                None
            }
        });
        if let Some((id, group)) = existing {
            self.switch(&id)?;
            if let Some(group) = group {
                self.document.active_group = group;
            }
            return Ok(());
        }
        anyhow::ensure!(
            self.summaries().len() < 32,
            "Close a file tab before opening more than 32 documents"
        );
        let mut next = Session::default();
        documents::open_document(&mut next, e, path, password, false)?;
        next.opened_file = Some(canonical);
        let id = model::id();
        next.recovery_path = Some(
            recovery
                .with_file_name("recovery-tabs")
                .join(format!("{id}.pdftk")),
        );
        self.recovery_root = Some(recovery.into());
        let old = std::mem::replace(&mut self.active, next);
        let old_id = std::mem::replace(&mut self.active_id, id.clone());
        if present(&old) {
            self.inactive.insert(old_id, old);
        } else {
            self.order.retain(|id| id != &old_id);
        }
        self.order.push(id);
        Ok(())
    }
    pub fn open_workspace(&mut self, path: &Path, recovery: &Path) -> Result<()> {
        let canonical = path.canonicalize()?;
        let existing = self
            .order
            .iter()
            .find(|id| {
                self.session(id)
                    .and_then(bound_path)
                    .and_then(|p| p.canonicalize().ok())
                    .as_ref()
                    == Some(&canonical)
            })
            .cloned();
        if let Some(id) = existing {
            return self.switch(&id);
        }
        anyhow::ensure!(
            self.summaries().len() < 32,
            "Close a file tab before opening more than 32 documents"
        );
        let mut next = documents::load_workspace(path, false)?;
        let id = model::id();
        next.recovery_path = Some(
            recovery
                .with_file_name("recovery-tabs")
                .join(format!("{id}.pdftk")),
        );
        next.opened_file = Some(canonical);
        self.recovery_root = Some(recovery.into());
        let old = std::mem::replace(&mut self.active, next);
        let old_id = std::mem::replace(&mut self.active_id, id.clone());
        if present(&old) {
            self.inactive.insert(old_id, old);
        } else {
            self.order.retain(|id| id != &old_id);
        }
        self.order.push(id);
        Ok(())
    }
    pub fn switch(&mut self, id: &str) -> Result<()> {
        if id == self.active_id {
            return Ok(());
        }
        let next = self
            .inactive
            .remove(id)
            .context("The file tab is no longer open")?;
        let old = std::mem::replace(&mut self.active, next);
        let old_id = std::mem::replace(&mut self.active_id, id.into());
        self.inactive.insert(old_id, old);
        Ok(())
    }
    pub fn close(&mut self, id: &str, discard: bool) -> Result<()> {
        let s = self.session(id).context("The file tab is no longer open")?;
        anyhow::ensure!(
            discard || !crate::session_has_unsaved(s),
            "Save or discard this file's changes before closing its tab"
        );
        if s.recovery_owned {
            if let Some(path) = s.recovery_path.as_ref().or(self.recovery_root.as_ref()) {
                match std::fs::remove_file(path) {
                    Ok(()) => {}
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                    Err(e) => return Err(e.into()),
                }
            }
        }
        if id == self.active_id {
            if let Some(next) = self
                .order
                .iter()
                .find(|other| other.as_str() != id)
                .cloned()
            {
                self.switch(&next)?;
                self.inactive.remove(id);
            } else {
                self.active = Session::default();
                self.active_id = model::id();
                self.order = vec![self.active_id.clone()];
                return Ok(());
            }
        } else {
            self.inactive.remove(id);
        }
        self.order.retain(|other| other != id);
        Ok(())
    }
    pub fn save_dirty_recoveries(&mut self, root: &Path) -> Result<()> {
        for session in std::iter::once(&mut self.active).chain(self.inactive.values_mut()) {
            if crate::session_has_unsaved(session) {
                let path = session.recovery_path.as_deref().unwrap_or(root);
                if let Some(parent) = path.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                storage::save_with_document(
                    path,
                    &session.project,
                    &session.sources,
                    Some(&session.document),
                    || Ok(()),
                )?;
                session.recovery_owned = true;
            }
        }
        Ok(())
    }
    pub fn clear_recovery_flags(&mut self) {
        for s in std::iter::once(&mut self.active).chain(self.inactive.values_mut()) {
            s.recovery_owned = false;
            s.recovery_error = None;
        }
    }
    pub fn recover(&mut self, root: &Path) -> Result<()> {
        let files = recovery_paths(root)?;
        anyhow::ensure!(!files.is_empty(), "No recovery documents are available");
        let mut next = Self::new(root.into());
        next.order.clear();
        for path in files {
            let mut session = documents::load_workspace(&path, true)?;
            session.recovery_path = Some(path.clone());
            let id = path
                .file_stem()
                .and_then(|s| s.to_str())
                .filter(|s| uuid::Uuid::parse_str(s).is_ok())
                .map(str::to_owned)
                .unwrap_or_else(model::id);
            next.order.push(id.clone());
            next.inactive.insert(id, session);
        }
        let first = next.order[0].clone();
        next.active = next.inactive.remove(&first).unwrap();
        next.active_id = first;
        *self = next;
        Ok(())
    }
    pub fn decorate(&self, value: &mut serde_json::Value) {
        if value.get("project").is_some() {
            value["activeTab"] = serde_json::json!(self.active_id);
            value["tabs"] = serde_json::json!(self.summaries());
            value["workspaceDirty"] = serde_json::json!(self.has_unsaved());
        }
        if let Some(snapshot) = value.get_mut("snapshot") {
            self.decorate(snapshot);
        }
    }
    pub fn snapshot(&self) -> serde_json::Value {
        let mut value = snapshot(&self.active);
        self.decorate(&mut value);
        value
    }
}
pub fn recovery_paths(root: &Path) -> Result<Vec<PathBuf>> {
    let mut paths = Vec::new();
    if root.is_file() {
        paths.push(root.into());
    }
    let directory = root.with_file_name("recovery-tabs");
    if directory.is_dir() {
        for entry in std::fs::read_dir(directory)? {
            let entry = entry?;
            let path = entry.path();
            if entry.file_type()?.is_file()
                && path.extension().is_some_and(|e| e == "pdftk")
                && path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .is_some_and(|s| uuid::Uuid::parse_str(s).is_ok())
            {
                paths.push(path);
            }
        }
    }
    paths.sort();
    Ok(paths)
}
pub fn clear_recovery(root: &Path) -> Result<()> {
    for path in recovery_paths(root)? {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{documents, save};
    use pdf_toolkit_core::document::DocumentMode;
    fn setup() -> (Engine, tempfile::TempDir, PathBuf, PathBuf, PathBuf) {
        let e = Engine::new(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let a = dir.path().join("A.pdf");
        let b = dir.path().join("B.pdf");
        std::fs::write(&a, e.sample().unwrap()).unwrap();
        std::fs::write(&b, e.sample().unwrap()).unwrap();
        let recovery = dir.path().join("recovery.pdftk");
        (e, dir, a, b, recovery)
    }
    #[test]
    fn passwords_permissions_failed_opens_and_legacy_recovery_remain_per_file() {
        let (e, dir, a, b, recovery) = setup();
        let protected = dir.path().join("protected.pdf");
        let raw =
            pdf_toolkit_core::output::encrypt_pdf(&e.sample().unwrap(), "tab-secret").unwrap();
        std::fs::write(&protected, &raw).unwrap();
        let mut tabs = Tabs::default();
        tabs.open_pdf(&e, &protected, Some("tab-secret"), &recovery)
            .unwrap();
        let pid = tabs.active_id.clone();
        let caps = tabs.document.capabilities.clone();
        assert!(!tabs.passwords.is_empty());
        tabs.open_pdf(&e, &a, None, &recovery).unwrap();
        let aid = tabs.active_id.clone();
        assert!(tabs.passwords.is_empty());
        assert!(tabs
            .open_pdf(&e, &b.with_file_name("missing.pdf"), None, &recovery)
            .is_err());
        assert_eq!(tabs.active_id, aid);
        tabs.switch(&pid).unwrap();
        assert_eq!(
            serde_json::to_value(&tabs.document.capabilities).unwrap(),
            serde_json::to_value(caps).unwrap()
        );
        assert!(!tabs.passwords.is_empty());
        tabs.switch(&aid).unwrap();
        documents::set_mode(&mut tabs, &e, DocumentMode::Edit).unwrap();
        tabs.project.groups[0].pages[0].rotation = 90;
        storage::save_with_document(
            &recovery,
            &tabs.project,
            &tabs.sources,
            Some(&tabs.document),
            || Ok(()),
        )
        .unwrap();
        let mut legacy = Tabs::default();
        legacy.recover(&recovery).unwrap();
        assert_eq!(legacy.project.groups[0].pages[0].rotation, 90);
        legacy.close(&legacy.active_id.clone(), true).unwrap();
        assert!(!recovery.exists());
    }
    #[test]
    fn an_emptied_pdf_keeps_recovery_until_its_empty_workspace_is_saved() {
        let (e, dir, a, _b, recovery) = setup();
        let mut tabs = Tabs::default();
        tabs.open_pdf(&e, &a, None, &recovery).unwrap();
        let before = tabs.project.clone();
        tabs.undo.push(before);
        tabs.project.groups.clear();
        assert!(tabs.has_unsaved());
        tabs.save_dirty_recoveries(&recovery).unwrap();
        let mut recovered = Tabs::default();
        recovered.recover(&recovery).unwrap();
        assert_eq!(recovered.summaries().len(), 1);
        assert!(recovered.has_unsaved());
        crate::save_workspace_file(&mut recovered, &e, &dir.path().join("empty.pdftk"), || {
            Ok(())
        })
        .unwrap();
        assert!(!recovered.has_unsaved());
    }
    #[test]
    fn empty_opened_files_keep_their_tab_and_undo_until_closed() {
        let (e, _dir, a, b, recovery) = setup();
        let mut tabs = Tabs::default();
        tabs.open_pdf(&e, &a, None, &recovery).unwrap();
        let aid = tabs.active_id.clone();
        let before = tabs.project.clone();
        tabs.undo.push(before);
        tabs.project.groups.clear();
        assert_eq!(tabs.summaries().len(), 1);
        tabs.open_pdf(&e, &b, None, &recovery).unwrap();
        tabs.switch(&aid).unwrap();
        assert_eq!(tabs.undo.len(), 1);
        assert!(tabs.project.groups.is_empty());
    }
    #[test]
    fn save_as_updates_the_tab_filename_and_workspace_save_targets_its_original_tab() {
        let (e, dir, a, b, recovery) = setup();
        let mut tabs = Tabs::default();
        tabs.open_pdf(&e, &a, None, &recovery).unwrap();
        let aid = tabs.active_id.clone();
        let candidate = save::prepare_cancellable(
            &mut tabs,
            &e,
            &serde_json::json!({"saveAs":true}),
            || Ok(()),
        )
        .unwrap();
        let copy = dir.path().join("renamed.pdf");
        save::commit_cancellable(
            &mut tabs,
            &e,
            &serde_json::json!({"token":candidate["token"],"path":copy}),
            || Ok(()),
        )
        .unwrap();
        assert_eq!(tabs.summaries()[0].name, "renamed.pdf");
        documents::set_mode(&mut tabs, &e, DocumentMode::Edit).unwrap();
        tabs.project.groups[0].pages[0].rotation = 90;
        tabs.open_pdf(&e, &b, None, &recovery).unwrap();
        let bid = tabs.active_id.clone();
        let path = dir.path().join("A.pdftk");
        crate::save_workspace_file(tabs.session_mut(&aid).unwrap(), &e, &path, || Ok(())).unwrap();
        let (project, _) = storage::load(&path).unwrap();
        assert_eq!(project.groups[0].pages[0].rotation, 90);
        assert_eq!(tabs.active_id, bid);
        assert!(tabs.document.project_path.is_none());
    }
    #[test]
    fn file_tabs_retain_independent_edits_undo_permissions_and_duplicate_identity() {
        let (e, _dir, a, b, recovery) = setup();
        let mut tabs = Tabs::default();
        tabs.open_pdf(&e, &a, None, &recovery).unwrap();
        let aid = tabs.active_id.clone();
        documents::set_mode(&mut tabs, &e, DocumentMode::Edit).unwrap();
        let old = tabs.project.clone();
        tabs.project.groups[0].pages[0].rotation = 90;
        tabs.undo.push(old);
        tabs.document.capabilities.annotate = false;
        tabs.open_pdf(&e, &b, None, &recovery).unwrap();
        let bid = tabs.active_id.clone();
        assert_ne!(aid, bid);
        assert_eq!(tabs.project.groups[0].pages[0].rotation, 0);
        assert!(tabs.undo.is_empty());
        assert!(tabs.document.capabilities.annotate);
        tabs.switch(&aid).unwrap();
        assert_eq!(tabs.project.groups[0].pages[0].rotation, 90);
        assert_eq!(tabs.undo.len(), 1);
        assert!(!tabs.document.capabilities.annotate);
        tabs.open_pdf(&e, &b, None, &recovery).unwrap();
        assert_eq!(tabs.active_id, bid);
        assert_eq!(tabs.summaries().len(), 2);
        let id = tabs.active_id.clone();
        assert!(tabs.open_pdf(&e, &a, Some("wrong"), &recovery).is_ok());
        assert_eq!(tabs.active_id, aid);
        assert_ne!(id, tabs.active_id);
    }
    #[test]
    fn dirty_tab_close_is_guarded_and_a_save_never_targets_another_tab() {
        let (e, _dir, a, b, recovery) = setup();
        let original_b = std::fs::read(&b).unwrap();
        let mut tabs = Tabs::default();
        tabs.open_pdf(&e, &a, None, &recovery).unwrap();
        let aid = tabs.active_id.clone();
        documents::set_mode(&mut tabs, &e, DocumentMode::Edit).unwrap();
        tabs.project.groups[0].pages[0].rotation = 90;
        assert!(tabs.close(&aid, false).is_err());
        let candidate =
            save::prepare_cancellable(&mut tabs, &e, &serde_json::json!({}), || Ok(())).unwrap();
        tabs.open_pdf(&e, &b, None, &recovery).unwrap();
        let bid = tabs.active_id.clone();
        let target = tabs.session_mut(&aid).unwrap();
        save::commit_cancellable(
            target,
            &e,
            &serde_json::json!({"token":candidate["token"]}),
            || Ok(()),
        )
        .unwrap();
        assert_eq!(tabs.active_id, bid);
        assert_eq!(std::fs::read(&b).unwrap(), original_b);
        assert_eq!(
            e.inspect_document(&std::fs::read(&a).unwrap(), None)
                .unwrap()
                .pages[0]
                .rotation,
            90
        );
        tabs.close(&aid, false).unwrap();
        assert_eq!(tabs.summaries().len(), 1);
        tabs.close(&bid, false).unwrap();
        assert!(tabs.summaries().is_empty());
    }
    #[test]
    fn all_dirty_tabs_recover_and_closing_one_removes_only_its_copy() {
        let (e, _dir, a, b, recovery) = setup();
        let mut tabs = Tabs::default();
        tabs.open_pdf(&e, &a, None, &recovery).unwrap();
        let aid = tabs.active_id.clone();
        documents::set_mode(&mut tabs, &e, DocumentMode::Edit).unwrap();
        tabs.project.groups[0].pages[0].rotation = 90;
        tabs.open_pdf(&e, &b, None, &recovery).unwrap();
        let bid = tabs.active_id.clone();
        documents::set_mode(&mut tabs, &e, DocumentMode::Edit).unwrap();
        tabs.project.groups[0].pages[0].rotation = 270;
        tabs.save_dirty_recoveries(&recovery).unwrap();
        assert_eq!(recovery_paths(&recovery).unwrap().len(), 2);
        let mut recovered = Tabs::default();
        recovered.recover(&recovery).unwrap();
        assert_eq!(recovered.summaries().len(), 2);
        recovered.switch(&aid).unwrap();
        assert_eq!(recovered.project.groups[0].pages[0].rotation, 90);
        recovered.switch(&bid).unwrap();
        assert_eq!(recovered.project.groups[0].pages[0].rotation, 270);
        recovered.close(&bid, true).unwrap();
        assert_eq!(recovery_paths(&recovery).unwrap().len(), 1);
        let mut again = Tabs::default();
        again.recover(&recovery).unwrap();
        assert_eq!(again.summaries().len(), 1);
        assert_eq!(again.active_id, aid);
        clear_recovery(&recovery).unwrap();
        assert!(recovery_paths(&recovery).unwrap().is_empty());
    }
}
