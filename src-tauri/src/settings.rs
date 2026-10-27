use pdf_toolkit_core::i18n::choose;
use serde::{Deserialize, Serialize};
use std::{fs, path::Path};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default, deny_unknown_fields)]
pub struct Settings {
    pub language: String,
    pub theme: String,
    pub autosave: bool,
    pub shell_enabled: bool,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            language: "auto".into(),
            theme: "system".into(),
            autosave: true,
            shell_enabled: true,
        }
    }
}
impl Settings {
    pub fn validate(&self) -> anyhow::Result<()> {
        anyhow::ensure!(
            ["auto", "ja", "en"].contains(&self.language.as_str()),
            choose("表示言語の設定が不正です", "Invalid language setting")
        );
        anyhow::ensure!(
            ["light", "dark", "system"].contains(&self.theme.as_str()),
            choose("テーマの設定が不正です", "Invalid theme setting")
        );
        Ok(())
    }
}
pub fn load(path: &Path) -> anyhow::Result<Settings> {
    if !path.exists() {
        return Ok(Settings::default());
    }
    anyhow::ensure!(
        fs::metadata(path)?.len() <= 8192,
        choose("設定ファイルが大きすぎます", "Settings file is too large")
    );
    let settings: Settings = serde_json::from_slice(&fs::read(path)?)?;
    settings.validate()?;
    Ok(settings)
}
pub fn save(path: &Path, settings: &Settings) -> anyhow::Result<()> {
    settings.validate()?;
    let bytes = serde_json::to_vec_pretty(settings)?;
    pdf_toolkit_core::storage::write_file(path, &bytes, true, &[])
}
pub fn update(
    path: &Path,
    current: &mut Settings,
    next: Settings,
    snapshot: impl FnOnce() -> anyhow::Result<()>,
) -> anyhow::Result<()> {
    next.validate()?;
    if !current.autosave && next.autosave {
        snapshot()?;
    }
    save(path, &next)?;
    *current = next;
    Ok(())
}
pub fn migrate_recovery(source: &Path, destination: &Path) -> anyhow::Result<()> {
    anyhow::ensure!(
        !destination.exists(),
        choose(
            "復旧データが既にあります。上書きはしません",
            "Recovery data already exists. It will not be overwritten"
        )
    );
    anyhow::ensure!(
        source.is_file(),
        choose(
            "旧版の復旧ファイルが見つかりません",
            "Previous recovery file was not found"
        )
    );
    anyhow::ensure!(
        fs::metadata(source)?.len() <= 1024 * 1024 * 1024,
        choose(
            "復旧ファイルが1 GBを超えています",
            "Recovery file exceeds 1 GB"
        )
    );
    let bytes = fs::read(source)?;
    // Validate the exact captured bytes, then atomically persist that same snapshot.
    let parent = destination
        .parent()
        .ok_or_else(|| anyhow::anyhow!("Missing destination directory"))?;
    let check = tempfile::NamedTempFile::new_in(parent)?;
    fs::write(check.path(), &bytes)?;
    pdf_toolkit_core::storage::load(check.path())?;
    pdf_toolkit_core::storage::write_file(destination, &bytes, false, &[])
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn enabling_autosave_requires_current_snapshot() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let mut current = Settings {
            autosave: false,
            ..Default::default()
        };
        save(&path, &current).unwrap();
        let next = Settings::default();
        assert!(update(&path, &mut current, next.clone(), || anyhow::bail!(
            "disk full"
        ))
        .is_err());
        assert!(!current.autosave);
        assert!(!load(&path).unwrap().autosave);
        let snapshot = dir.path().join("snapshot");
        update(&path, &mut current, next, || {
            fs::write(&snapshot, b"current work")?;
            Ok(())
        })
        .unwrap();
        assert!(current.autosave);
        assert!(snapshot.exists());
    }
    #[test]
    fn settings_roundtrip_and_invalid_changes_preserve_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let valid = Settings {
            language: "en".into(),
            autosave: false,
            ..Default::default()
        };
        save(&path, &valid).unwrap();
        assert_eq!(load(&path).unwrap(), valid);
        let invalid = Settings {
            language: "<script>".into(),
            ..valid.clone()
        };
        assert!(save(&path, &invalid).is_err());
        assert_eq!(load(&path).unwrap(), valid);
    }
    #[test]
    fn corrupt_settings_are_not_silently_overwritten() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        fs::write(&path, b"invalid").unwrap();
        assert!(load(&path).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"invalid");
    }
    #[test]
    fn migration_validates_and_never_overwrites_existing_recovery() {
        let dir = tempfile::tempdir().unwrap();
        let source = dir.path().join("old.pdftk");
        let destination = dir.path().join("new.pdftk");
        fs::write(&source, b"not a project").unwrap();
        assert!(migrate_recovery(&source, &destination).is_err());
        assert!(!destination.exists());
        pdf_toolkit_core::storage::save(&source, &Default::default(), &Default::default()).unwrap();
        let before = fs::read(&source).unwrap();
        migrate_recovery(&source, &destination).unwrap();
        assert_eq!(fs::read(&source).unwrap(), before);
        assert_eq!(fs::read(&destination).unwrap(), before);
        assert!(migrate_recovery(&source, &destination).is_err());
        assert_eq!(fs::read(&destination).unwrap(), before);
    }
}
