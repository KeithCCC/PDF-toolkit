use crate::*;
use pdf_toolkit_core::document::{self, group_digest, DestinationBinding};

pub struct PendingSave {
    token: String,
    group_id: String,
    digest: String,
    bytes: Vec<u8>,
    report: OutputReport,
    requires_copy: bool,
    preserves_signature: bool,
}
#[cfg(test)]
fn prepare(s: &mut Session, e: &Engine, v: &Value) -> Result<Value> {
    prepare_cancellable(s, e, v, || Ok(()))
}
pub fn prepare_cancellable(
    s: &mut Session,
    e: &Engine,
    v: &Value,
    check: impl Fn() -> Result<()>,
) -> Result<Value> {
    s.single_save = None;
    check()?;
    let gid = v["groupId"]
        .as_str()
        .unwrap_or(&s.document.active_group)
        .to_string();
    let group = s
        .project
        .groups
        .iter()
        .find(|g| g.id == gid)
        .context("No active document")?
        .clone();
    anyhow::ensure!(!group.pages.is_empty(), "No pages to save");
    let binding = s
        .document
        .outputs
        .get(&gid)
        .and_then(|d| d.destination.clone());
    let flags = s.document.outputs.get(&gid);
    let signed = flags.is_some_and(|o| o.signed_original);
    let protected = flags.is_some_and(|o| o.protected_original);
    let copy = v["saveAs"].as_bool().unwrap_or(false) || signed;
    if !copy && !s.document.is_dirty(&group) {
        if let Some(b) = binding {
            anyhow::ensure!(
                DestinationBinding::capture(&b.canonical_path)? == b,
                pdf_toolkit_core::i18n::choose(
                    "PDFが外部で変更されました",
                    "The PDF changed outside Koharu. Use Save As"
                )
            );
            return Ok(json!({"unchanged":true,"path":b.canonical_path}));
        }
    }
    if !s.edit_initialized {
        let source = &group.pages[0].source;
        let bytes = s.sources.get(source).context("Missing source")?.clone();
        let report = OutputReport {
            original_bytes: bytes.len(),
            final_bytes: bytes.len(),
            target_bytes: None,
            met_target: None,
            attempts: 1,
            setting: "Original document copy".into(),
            warnings: vec![],
            protected,
        };
        check()?;
        let token = model::id();
        let response = json!({"token":token,"report":report,"needsPath":true,"defaultName":format!("{}.pdf",group.name),"destination":binding.as_ref().map(|b|&b.canonical_path),"unchanged":false});
        s.single_save = Some(PendingSave {
            token,
            group_id: gid,
            digest: group_digest(&group)?,
            bytes,
            report,
            requires_copy: signed,
            preserves_signature: signed,
        });
        return Ok(response);
    }
    if protected {
        return Ok(
            json!({"requiresAdvanced":true,"message":pdf_toolkit_core::i18n::choose("保護された元PDFの保存には詳細書き出しを使用してください","Protected originals require Advanced Export to preserve explicit protection choices")}),
        );
    }
    let source = &group.pages[0].source;
    let password = v["password"]
        .as_str()
        .map(str::to_owned)
        .or_else(|| s.save_passwords.get(&gid).cloned())
        .or_else(|| s.passwords.get(source).cloned());
    if group.pdf_settings.protect && password.is_none() {
        return Ok(json!({"needsPassword":true}));
    }
    let raw = s.sources.get(source).context("Missing source")?;
    if pdf_toolkit_core::pdf::was_page_copy_fallback(raw)? {
        return Ok(
            json!({"requiresAdvanced":true,"message":"This document requires Advanced Export because its original structure could not be preserved."}),
        );
    }
    let count = e
        .inspect_document(raw, None)
        .map(|d| d.pages.len())
        .unwrap_or(0);
    let indices: std::collections::HashSet<_> = group.pages.iter().map(|p| p.index).collect();
    let preserve = group.pages.len() == count
        && indices.len() == count
        && group.pages.iter().all(|p| &p.source == source);
    if !preserve {
        for p in &group.pages {
            let info = e.inspect_document(&s.sources[&p.source], None)?;
            anyhow::ensure!(
                !info.has_forms,
                pdf_toolkit_core::i18n::choose(
                    "フォームを含むPDFの結合・分割は詳細な確認が必要です",
                    "Merging or splitting interactive forms requires a separate export review"
                )
            );
        }
    }
    check()?;
    let pdf = if preserve {
        e.export_preserving(raw, &group.pages)?
    } else {
        e.export(&group.pages, &s.sources)?
    };
    let pdf = pdf_toolkit_core::decorations::apply(
        &pdf,
        &group.pages,
        &group.pdf_settings.decorations,
        &check,
    )?;
    let output = pipeline::prepare_pdf(&pdf, &group.pdf_settings, password.as_deref(), |_, _| {
        check()
    })?;
    e.verify_output(
        &output.bytes,
        if group.pdf_settings.protect {
            password.as_deref()
        } else {
            None
        },
        group.pages.len(),
        |_, _| check(),
    )?;
    check()?;
    let token = model::id();
    let response = json!({"token":token,"report":output.report,"needsPath":copy||binding.is_none(),"defaultName":format!("{}.pdf",group.name),"destination":binding.as_ref().map(|b|&b.canonical_path),"unchanged":false});
    if let Some(password) = password {
        s.save_passwords.insert(gid.clone(), password);
    }
    s.single_save = Some(PendingSave {
        token,
        group_id: gid,
        digest: group_digest(&group)?,
        bytes: output.bytes,
        report: output.report,
        requires_copy: copy,
        preserves_signature: false,
    });
    Ok(response)
}
#[cfg(test)]
fn commit(s: &mut Session, e: &Engine, v: &Value) -> Result<Value> {
    commit_cancellable(s, e, v, || Ok(()))
}
pub fn commit_cancellable(
    s: &mut Session,
    e: &Engine,
    v: &Value,
    check: impl Fn() -> Result<()>,
) -> Result<Value> {
    check()?;
    let candidate = s
        .single_save
        .as_ref()
        .context("Prepare the PDF again before saving")?;
    anyhow::ensure!(
        Some(candidate.token.as_str()) == v["token"].as_str(),
        "Stale PDF save token"
    );
    let group = s
        .project
        .groups
        .iter()
        .find(|g| g.id == candidate.group_id)
        .context("Document no longer exists")?
        .clone();
    anyhow::ensure!(
        group_digest(&group)? == candidate.digest,
        "The document changed while preparing the save"
    );
    candidate
        .report
        .authorize_save(v["acknowledgeUnmet"].as_bool().unwrap_or(false))?;
    let bound = s
        .document
        .outputs
        .get(&group.id)
        .and_then(|o| o.destination.clone());
    let path = v["path"]
        .as_str()
        .map(PathBuf::from)
        .or_else(|| bound.as_ref().map(|b| b.canonical_path.clone()))
        .context("Choose a PDF filename")?;
    anyhow::ensure!(
        path.extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("pdf")),
        "Choose a .pdf filename"
    );
    if candidate.requires_copy
        && s.document
            .outputs
            .get(&group.id)
            .is_some_and(|o| o.signed_original)
    {
        anyhow::ensure!(
            bound
                .as_ref()
                .is_none_or(|b| path.canonicalize().ok() != Some(b.canonical_path.clone())),
            "Save signed-document edits to a different filename"
        );
    }
    let preserves_signature = candidate.preserves_signature;
    check()?;
    let target = if path.exists() {
        let now = DestinationBinding::capture(&path)?;
        if bound
            .as_ref()
            .is_some_and(|b| b.canonical_path == now.canonical_path)
        {
            let expected = bound.as_ref().unwrap();
            document::replace_document(&path, &candidate.bytes, expected)?
        } else {
            anyhow::ensure!(
                v["overwrite"].as_bool() == Some(true),
                "The destination exists. Confirm overwrite first"
            );
            for input in &s.inputs {
                anyhow::ensure!(
                    std::path::Path::new(input).canonicalize().ok()
                        != Some(now.canonical_path.clone()),
                    pdf_toolkit_core::i18n::choose(
                        "別の入力PDFを上書きできません",
                        "A merged/copied document cannot replace another input PDF"
                    )
                );
            }
            document::replace_document(&path, &candidate.bytes, &now)?
        }
    } else {
        document::create_document(&path, &candidate.bytes)?
    };
    let _ = e;
    s.document.mark_saved(&group, Some(target.clone()))?;
    s.reading_sources.remove(&group.id);
    s.opened_file = Some(target.canonical_path.clone());
    s.single_save = None;
    if let Some(output) = s.document.outputs.get_mut(&group.id) {
        output.signed_original = preserves_signature;
    }
    s.signed = s.document.outputs.values().any(|o| o.signed_original);
    Ok(json!({"snapshot":snapshot(s),"path":target.canonical_path,"groupId":group.id}))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sample_session() -> (Engine, tempfile::TempDir, PathBuf, Session) {
        let e = Engine::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("input.pdf");
        std::fs::write(&path, e.sample().unwrap()).unwrap();
        let mut s = Session::default();
        documents::open_document(&mut s, &e, &path, None, false).unwrap();
        (e, dir, path, s)
    }
    #[test]
    fn highlight_recovers_then_saves_directly_and_as_a_copy() {
        use pdf_toolkit_core::highlight::{Color,Highlight};
        let (e,dir,path,mut s)=sample_session();
        documents::set_mode(&mut s,&e,document::DocumentMode::Edit).unwrap();
        let h=Highlight{id:model::id(),color:Color::Pink,quads:vec![[50.,100.,90.,100.,50.,82.,90.,82.]]};
        s.project.groups[0].pages[0].highlights.push(h.clone());
        let recovery=dir.path().join("recovery.pdftk");
        storage::save_with_document(&recovery,&s.project,&s.sources,Some(&s.document),||Ok(())).unwrap();
        let mut restored=documents::load_workspace(&recovery,true).unwrap();
        assert_eq!(restored.project.groups[0].pages[0].highlights,vec![h.clone()]);
        for copy in [false,true] {
            let candidate=prepare(&mut restored,&e,&json!({"saveAs":copy})).unwrap();
            let target=if copy {dir.path().join("highlight-copy.pdf")} else {path.clone()};
            let mut args=json!({"token":candidate["token"]});
            if copy {args["path"]=json!(target);}
            commit(&mut restored,&e,&args).unwrap();
            let mut reopened=Session::default();
            documents::open_document(&mut reopened,&e,&target,None,true).unwrap();
            assert_eq!(reopened.project.groups[0].pages[0].highlights,vec![h.clone()]);
            documents::set_mode(&mut reopened,&e,document::DocumentMode::Edit).unwrap();
            assert_eq!(reopened.project.groups[0].pages[0].highlights,vec![h.clone()]);
        }
    }

    #[test]
    fn cancelled_direct_save_never_publishes_or_writes_a_candidate() {
        let (e, _dir, path, mut s) = sample_session();
        documents::set_mode(&mut s, &e, document::DocumentMode::Edit).unwrap();
        s.project.groups[0].pages[0].rotation = 90;
        let original = std::fs::read(&path).unwrap();
        let checks = std::cell::Cell::new(0);
        let result = prepare_cancellable(&mut s, &e, &json!({}), || {
            checks.set(checks.get() + 1);
            anyhow::ensure!(checks.get() < 3, "Cancelled");
            Ok(())
        });
        assert!(result.is_err());
        assert!(s.single_save.is_none());
        let candidate = prepare(&mut s, &e, &json!({})).unwrap();
        assert!(commit_cancellable(
            &mut s,
            &e,
            &json!({"token":candidate["token"]}),
            || anyhow::bail!("Cancelled")
        )
        .is_err());
        assert_eq!(std::fs::read(&path).unwrap(), original);
    }
    #[test]
    fn untouched_signed_copy_keeps_its_signed_save_policy() {
        let (e, dir, _path, mut s) = sample_session();
        s.document
            .outputs
            .values_mut()
            .for_each(|o| o.signed_original = true);
        s.signed = true;
        let candidate = prepare(&mut s, &e, &json!({"saveAs":true})).unwrap();
        let copy = dir.path().join("signed-copy.pdf");
        commit(&mut s, &e, &json!({"token":candidate["token"],"path":copy})).unwrap();
        assert!(s.signed);
        assert!(s.document.outputs.values().all(|o| o.signed_original));
        documents::set_mode(&mut s, &e, document::DocumentMode::Edit).unwrap();
        s.project.groups[0].pages[0].rotation = 90;
        let candidate = prepare(&mut s, &e, &json!({})).unwrap();
        assert_eq!(candidate["needsPath"], true);
        assert!(commit(&mut s, &e, &json!({"token":candidate["token"],"path":copy})).is_err());
    }
    #[test]
    fn rotation_saves_directly_and_stale_candidates_cannot_commit() {
        let e = Engine::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("input.pdf");
        std::fs::write(&path, e.sample().unwrap()).unwrap();
        let mut s = Session::default();
        documents::open_document(&mut s, &e, &path, None, false).unwrap();
        documents::set_mode(&mut s, &e, document::DocumentMode::Edit).unwrap();
        s.project.groups[0].pages[0].rotation = 90;
        let result = prepare(&mut s, &e, &json!({})).unwrap();
        assert_eq!(result["needsPath"], false);
        let saved = commit(&mut s, &e, &json!({"token":result["token"]})).unwrap();
        assert!(saved["path"].is_string());
        assert!(!s.document.has_unsaved(&s.project));
        assert_eq!(
            e.inspect_document(&std::fs::read(&path).unwrap(), None)
                .unwrap()
                .pages[0]
                .rotation,
            90
        );
        s.project.groups[0].pages[0].rotation = 180;
        let result = prepare(&mut s, &e, &json!({})).unwrap();
        s.project.groups[0].pages[0].rotation = 270;
        assert!(commit(&mut s, &e, &json!({"token":result["token"]})).is_err());
    }
    #[test]
    fn save_as_rebinds_the_copy_and_leaves_input_untouched() {
        let e = Engine::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("input.pdf");
        let copy = dir.path().join("copy.pdf");
        let raw = e.sample().unwrap();
        std::fs::write(&input, &raw).unwrap();
        let mut s = Session::default();
        documents::open_document(&mut s, &e, &input, None, false).unwrap();
        let candidate = prepare(&mut s, &e, &json!({"saveAs":true})).unwrap();
        commit(&mut s, &e, &json!({"token":candidate["token"],"path":copy})).unwrap();
        assert_eq!(std::fs::read(&copy).unwrap(), raw);
        documents::set_mode(&mut s, &e, document::DocumentMode::Edit).unwrap();
        s.project.groups[0].pages[0].rotation = 90;
        let candidate = prepare(&mut s, &e, &json!({})).unwrap();
        assert_eq!(candidate["needsPath"], false);
        commit(&mut s, &e, &json!({"token":candidate["token"]})).unwrap();
        assert_eq!(std::fs::read(&input).unwrap(), raw);
        assert_eq!(
            e.inspect_document(&std::fs::read(copy).unwrap(), None)
                .unwrap()
                .pages[0]
                .rotation,
            90
        );
    }
    #[test]
    fn merged_output_selects_destination_and_cannot_replace_an_input() {
        let e = Engine::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("input.pdf");
        let raw = e.sample().unwrap();
        std::fs::write(&input, &raw).unwrap();
        let mut s = Session::default();
        documents::open_document(&mut s, &e, &input, None, false).unwrap();
        documents::set_mode(&mut s, &e, document::DocumentMode::Edit).unwrap();
        let before = s.project.clone();
        import_bytes(
            &mut s,
            &e,
            &raw,
            None,
            "second.pdf",
            &AtomicBool::new(false),
        )
        .unwrap();
        let extra = s.project.groups.pop().unwrap();
        s.project.groups[0].pages.extend(extra.pages);
        documents::after_change(&mut s, &before, "merge");
        let candidate = prepare(&mut s, &e, &json!({})).unwrap();
        assert_eq!(candidate["needsPath"], true);
        assert!(commit(
            &mut s,
            &e,
            &json!({"token":candidate["token"],"path":input,"overwrite":true})
        )
        .is_err());
        assert_eq!(std::fs::read(&input).unwrap(), raw);
        let output = dir.path().join("merged.pdf");
        commit(
            &mut s,
            &e,
            &json!({"token":candidate["token"],"path":output}),
        )
        .unwrap();
        assert_eq!(
            e.inspect_document(&std::fs::read(output).unwrap(), None)
                .unwrap()
                .pages
                .len(),
            4
        );
        assert!(!s.document.has_unsaved(&s.project));
    }
    #[test]
    fn copying_a_viewed_protected_pdf_preserves_exact_encrypted_bytes() {
        let e = Engine::new(
            std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../vendor/pdfium/bin/pdfium.dll"),
        )
        .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let input = dir.path().join("protected.pdf");
        let output = dir.path().join("copy.pdf");
        let raw =
            pdf_toolkit_core::output::encrypt_pdf(&e.sample().unwrap(), "secret-test").unwrap();
        std::fs::write(&input, &raw).unwrap();
        let mut s = Session::default();
        documents::open_document(&mut s, &e, &input, Some("secret-test"), false).unwrap();
        let candidate = prepare(&mut s, &e, &json!({"saveAs":true})).unwrap();
        commit(
            &mut s,
            &e,
            &json!({"token":candidate["token"],"path":output}),
        )
        .unwrap();
        assert_eq!(std::fs::read(output).unwrap(), raw);
    }
}
