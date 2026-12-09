//! Local reading history. Callers serialize changes with the session lock.
use crate::{field, model, storage, tabs::Tabs, Session};
use anyhow::{Context, Result};
use pdf_toolkit_core::document::{digest, DestinationBinding};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub(crate) struct ReadingSource {
    pub(crate) canonical_path: PathBuf,
    fingerprint: String,
}

impl ReadingSource {
    pub(crate) fn opened(path: &Path, bytes: &[u8]) -> Result<Self> {
        Ok(Self {
            canonical_path: path.canonicalize()?,
            fingerprint: digest(bytes),
        })
    }
}

impl From<&DestinationBinding> for ReadingSource {
    fn from(binding: &DestinationBinding) -> Self {
        Self {
            canonical_path: binding.canonical_path.clone(),
            fingerprint: binding.fingerprint.clone(),
        }
    }
}

fn reading_source(session: &Session, gid: &str) -> Option<ReadingSource> {
    session.reading_sources.get(gid).cloned().or_else(|| {
        session
            .document
            .outputs
            .get(gid)?
            .destination
            .as_ref()
            .map(ReadingSource::from)
    })
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Anchor {
    index: usize,
    fx: f64,
    fy: f64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Position {
    page: usize,
    zoom: f64,
    fit: String,
    anchor: Option<Anchor>,
}

impl Position {
    fn valid(&self, pages: usize) -> bool {
        self.page < pages
            && self.zoom.is_finite()
            && self.zoom > 0.
            && matches!(self.fit.as_str(), "width" | "page" | "custom")
            && self
                .anchor
                .as_ref()
                .is_none_or(|a| a.index < pages && a.fx.is_finite() && a.fy.is_finite())
    }
}

#[derive(Serialize, Deserialize)]
struct Entry {
    id: String,
    binding: ReadingSource,
    position: Option<Position>,
}

#[derive(Serialize, Deserialize)]
struct History {
    enabled: bool,
    entries: Vec<Entry>,
}

impl Default for History {
    fn default() -> Self {
        Self {
            enabled: true,
            entries: Vec::new(),
        }
    }
}
impl History {
    fn load(path: &Path) -> Result<Self> {
        match fs::read(path) {
            Ok(bytes) => Ok(serde_json::from_slice(&bytes)?),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(e.into()),
        }
    }
    fn save(&self, path: &Path) -> Result<()> {
        storage::write_file(path, &serde_json::to_vec(self)?, true, &[])
    }
    fn register(&mut self, binding: &ReadingSource) -> Value {
        if !self.enabled {
            return Value::Null;
        }
        let existing = self
            .entries
            .iter()
            .position(|e| e.binding.canonical_path == binding.canonical_path)
            .map(|i| self.entries.remove(i));
        let entry = existing
            .filter(|e| &e.binding == binding)
            .unwrap_or_else(|| Entry {
                id: model::id(),
                binding: binding.clone(),
                position: None,
            });
        let result = json!({"id":entry.id, "position":entry.position});
        self.entries.insert(0, entry);
        self.entries.truncate(20);
        result
    }
}

pub fn remember(path: &Path, session: &Session, gid: &str) -> Result<Value> {
    let Some(binding) = reading_source(session, gid) else {
        return Ok(Value::Null);
    };
    let mut history = History::load(path)?;
    let mark = history.register(&binding);
    if !mark.is_null() {
        history.save(path)?;
    }
    Ok(mark)
}

pub fn command(path: &Path, bank: &Tabs, v: &Value) -> Result<Value> {
    let mut history = History::load(path)?;
    match field(v, "op")? {
        "recent_list" => {
            return Ok(
                json!({"enabled":history.enabled, "entries":history.entries.iter()
            .map(|e|json!({"id":e.id,"path":e.binding.canonical_path})).collect::<Vec<_>>()}),
            )
        }
        "recent_path" => {
            let id = field(v, "id")?;
            let path = &history
                .entries
                .iter()
                .find(|e| e.id == id)
                .context("Unknown history entry")?
                .binding
                .canonical_path;
            anyhow::ensure!(
                path.is_file(),
                pdf_toolkit_core::i18n::choose(
                    "ファイルが移動または削除されています。履歴から削除できます。",
                    "This file was moved or deleted. You can remove it from history."
                )
            );
            return Ok(json!(path));
        }
        "recent_remove" => {
            let id = field(v, "id")?;
            history.entries.retain(|e| e.id != id);
        }
        "recent_clear" => history.entries.clear(),
        "recent_enabled" => {
            history.enabled = v["enabled"]
                .as_bool()
                .context("Invalid history preference")?;
            if !history.enabled {
                history.entries.clear();
            }
        }
        "recent_position" => {
            let id = field(v, "id")?;
            let Some(entry) = history.entries.iter_mut().find(|e| e.id == id) else {
                return Ok(Value::Null);
            };
            let Some(s) = bank.session(field(v, "tabId")?) else {
                return Ok(Value::Null);
            };
            let gid = field(v, "groupId")?;
            let Some(g) = s.project.groups.iter().find(|g| g.id == gid) else {
                return Ok(Value::Null);
            };
            if reading_source(s, gid).as_ref() != Some(&entry.binding) || s.document.is_dirty(g) {
                return Ok(Value::Null);
            }
            let position: Position = serde_json::from_value(v["position"].clone())?;
            anyhow::ensure!(position.valid(g.pages.len()), "Invalid reader position");
            if entry.position.as_ref() == Some(&position) {
                return Ok(Value::Null);
            }
            entry.position = Some(position);
        }
        _ => anyhow::bail!("Unknown history operation"),
    }
    history.save(path)?;
    Ok(Value::Null)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn binding(name: &str, fingerprint: &str) -> ReadingSource {
        ReadingSource {
            canonical_path: name.into(),
            fingerprint: fingerprint.into(),
        }
    }
    #[test]
    fn hard_linked_pdfs_keep_history_without_a_save_binding() {
        let engine = pdf_toolkit_core::pdf::Engine::new(
            Path::new(env!("CARGO_MANIFEST_DIR")).join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("原本.pdf");
        let alias = dir.path().join("参照.pdf");
        fs::write(&input, engine.sample().unwrap()).unwrap();
        fs::hard_link(&input, &alias).unwrap();
        let history = dir.path().join("recent.json");
        let mut bank = Tabs::default();
        bank.open_pdf(&engine, &alias, None, &dir.path().join("recovery.pdftk"))
            .unwrap();
        let gid = bank.document.active_group.clone();
        assert!(bank.document.outputs[&gid].destination.is_none());
        let mark = remember(&history, &bank, &gid).unwrap();
        assert!(mark["id"].is_string());
        let update = json!({"op":"recent_position","id":mark["id"],"tabId":bank.active_id,"groupId":gid,
            "position":{"page":1,"zoom":1.75,"fit":"custom","anchor":null}});
        command(&history, &bank, &update).unwrap();
        let recorded = remember(&history, &bank, &gid).unwrap();
        assert_eq!(recorded["position"]["page"], 1);
        bank.project.groups[0].pages.swap(0, 1);
        let mut stale = update;
        stale["position"]["page"] = json!(0);
        command(&history, &bank, &stale).unwrap();
        assert_eq!(remember(&history, &bank, &gid).unwrap(), recorded);
        let open = || {
            let mut bank = Tabs::default();
            bank.open_pdf(&engine, &alias, None, &dir.path().join("recovery.pdftk"))
                .unwrap();
            bank
        };
        let reopened = open();
        assert_eq!(
            remember(&history, &reopened, &reopened.document.active_group).unwrap(),
            recorded
        );
        let mut replacement = engine.sample().unwrap();
        replacement.extend_from_slice(b"\n% externally changed");
        fs::write(&input, replacement).unwrap();
        let reopened = open();
        let fresh = remember(&history, &reopened, &reopened.document.active_group).unwrap();
        assert_ne!(fresh["id"], recorded["id"]);
        assert!(fresh["position"].is_null());
    }

    #[test]
    fn keeps_twenty_paths_and_discards_replaced_file_positions() {
        let mut h = History::default();
        for n in 0..21 {
            h.register(&binding(&format!("{n}/資料.pdf"), "one"));
        }
        assert_eq!(h.entries.len(), 20);
        let b = binding("1/資料.pdf", "one");
        let before = h.register(&b);
        assert_eq!(h.entries.len(), 20);
        assert_eq!(before, h.register(&b));
        h.entries[0].position = Some(Position {
            page: 1,
            zoom: 2.,
            fit: "custom".into(),
            anchor: None,
        });
        let replaced = h.register(&binding("1/資料.pdf", "two"));
        assert_ne!(replaced["id"], before["id"]);
        assert!(replaced["position"].is_null());
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("recent.json");
        h.save(&path).unwrap();
        let bank = Tabs::default();
        for op in [
            "recent_clear",
            "recent_position",
            "recent_enabled",
            "recent_position",
        ] {
            command(
                &path,
                &bank,
                &json!({"op":op,"id":replaced["id"],"enabled":false}),
            )
            .unwrap();
        }
        let mut reloaded = History::load(&path).unwrap();
        assert!(!reloaded.enabled && reloaded.entries.is_empty());
        assert!(reloaded.register(&b).is_null());
    }
}
