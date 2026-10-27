use pdf_toolkit_core::{document::*, model::*, pipeline::PdfOutputSettings};
fn group(id: &str) -> Group {
    Group {
        id: id.into(),
        name: id.into(),
        pages: vec![],
        pdf_settings: PdfOutputSettings::default(),
    }
}
#[test]
fn view_mode_rejects_mutations_but_allows_render() {
    let mut d = DocumentState::default();
    assert!(d.authorize("thumbnail").is_ok());
    assert!(d.authorize("rotate").is_err());
    d.mode = DocumentMode::Edit;
    assert!(d.authorize("rotate").is_ok());
    d.capabilities.modify_text = false;
    assert!(d.authorize("upsert_text_box").is_err());
    assert!(d.authorize("rotate").is_ok());
}
#[test]
fn undo_to_saved_content_clears_only_that_group() {
    let mut d = DocumentState::default();
    let mut a = group("a");
    let b = group("b");
    d.mark_saved(&a, None).unwrap();
    assert!(!d.is_dirty(&a));
    assert!(d.is_dirty(&b));
    a.pdf_settings.mode = pdf_toolkit_core::pipeline::CompressionMode::Balanced;
    assert!(d.is_dirty(&a));
    a.pdf_settings.mode = pdf_toolkit_core::pipeline::CompressionMode::Off;
    assert!(!d.is_dirty(&a));
}

#[test]
fn group_rename_is_project_only() {
    let mut d = DocumentState::default();
    let mut a = group("a");
    d.mark_saved(&a, None).unwrap();
    a.name = "New group name".into();
    assert!(!d.is_dirty(&a));
}
#[test]
fn project_save_does_not_mark_pdfs_saved() {
    let mut d = DocumentState::default();
    let p = Project {
        groups: vec![group("a")],
    };
    d.mark_project_saved(&p, "work.pdftk".into()).unwrap();
    assert!(d.is_dirty(&p.groups[0]));
    assert!(!d.project_dirty(&p));
}
#[test]
fn standalone_pdf_close_after_save_has_no_project_prompt() {
    let mut d = DocumentState::default();
    let p = Project {
        groups: vec![group("a")],
    };
    d.mark_saved(&p.groups[0], None).unwrap();
    assert!(!d.project_dirty(&p));
    assert!(!d.has_unsaved(&p));
}
