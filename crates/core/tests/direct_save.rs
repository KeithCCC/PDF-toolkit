use pdf_toolkit_core::document::*;
#[test]
fn external_change_rejected_and_original_not_destroyed() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("input.pdf");
    std::fs::write(&path, b"original").unwrap();
    let bound = DestinationBinding::capture(&path).unwrap();
    std::fs::write(&path, b"externally changed").unwrap();
    assert!(replace_document(&path, b"output", &bound).is_err());
    assert_eq!(std::fs::read(&path).unwrap(), b"externally changed");
}
#[test]
fn atomic_save_rebinds_to_the_written_content() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("input.pdf");
    std::fs::write(&path, b"original").unwrap();
    let bound = DestinationBinding::capture(&path).unwrap();
    let next = replace_document(&path, b"updated", &bound).unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), b"updated");
    assert_ne!(bound.fingerprint, next.fingerprint);
    assert!(replace_document(&path, b"stale", &bound).is_err());
}
#[test]
fn create_does_not_overwrite_without_explicit_binding() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("output.pdf");
    create_document(&path, b"first").unwrap();
    assert!(create_document(&path, b"second").is_err());
    assert_eq!(std::fs::read(&path).unwrap(), b"first");
}

#[test]
fn hard_link_aliases_are_rejected() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("input.pdf");
    let alias = dir.path().join("alias.pdf");
    std::fs::write(&path, b"original").unwrap();
    let binding = DestinationBinding::capture(&path).unwrap();
    std::fs::hard_link(&path, &alias).unwrap();
    assert!(replace_document(&path, b"changed", &binding).is_err());
    assert_eq!(std::fs::read(alias).unwrap(), b"original");
}
#[cfg(windows)]
#[test]
fn locked_destination_retains_original_bytes() {
    use std::os::windows::fs::OpenOptionsExt;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("input.pdf");
    std::fs::write(&path, b"original").unwrap();
    let binding = DestinationBinding::capture(&path).unwrap();
    let _lock = std::fs::OpenOptions::new()
        .read(true)
        .share_mode(0)
        .open(&path)
        .unwrap();
    assert!(replace_document(&path, b"changed", &binding).is_err());
    drop(_lock);
    assert_eq!(std::fs::read(path).unwrap(), b"original");
}
