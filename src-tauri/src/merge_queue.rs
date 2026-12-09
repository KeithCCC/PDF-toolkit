use super::*;
use pdf_toolkit_core::merge_request::{MergeQueue, MergeRequest};
use std::io::Read;

#[derive(Default)]
pub struct Inbox {
    pub queue: MergeQueue,
    pub errors: Vec<String>,
}
pub fn directory() -> PathBuf {
    windows_context::merge_directory()
}
fn read_request(id: &str) -> Result<MergeRequest> {
    anyhow::ensure!(
        uuid::Uuid::parse_str(id).is_ok() && id.len() == 36,
        pdf_toolkit_core::ui_message!("r036")
    );
    let path = directory().join(format!("{id}.json"));
    let meta = std::fs::symlink_metadata(&path)?;
    anyhow::ensure!(
        meta.is_file() && !meta.file_type().is_symlink() && meta.len() <= 4 * 1024 * 1024,
        pdf_toolkit_core::ui_message!("r037")
    );
    let mut bytes = vec![];
    std::fs::File::open(path)?
        .take(4 * 1024 * 1024 + 1)
        .read_to_end(&mut bytes)?;
    anyhow::ensure!(
        bytes.len() <= 4 * 1024 * 1024,
        pdf_toolkit_core::ui_message!("r038")
    );
    let request: MergeRequest = serde_json::from_slice(&bytes)?;
    anyhow::ensure!(request.id == id, pdf_toolkit_core::ui_message!("r039"));
    request.validate()?;
    Ok(request)
}
pub fn receive(state: &State, args: &[String]) {
    let english = state
        .settings
        .lock()
        .map(|s| s.language == "en" || (s.language == "auto" && !windows_context::os_japanese()))
        .unwrap_or(false);
    pdf_toolkit_core::i18n::with_locale(english, || receive_localized(state, args));
}
fn receive_localized(state: &State, args: &[String]) {
    if args.len() == 1 {
        return;
    }
    let result = (|| -> Result<()> {
        anyhow::ensure!(
            args.len() == 3 && args[1] == "--merge-request",
            pdf_toolkit_core::ui_message!("r040")
        );
        let mut inbox = state
            .inbox
            .lock()
            .map_err(|_| anyhow::anyhow!(pdf_toolkit_core::ui_message!("r034")))?;
        // A consumed duplicate no longer has a spool file. The queue remembers its ID.
        if inbox.queue.contains(&args[2]) {
            return Ok(());
        }
        inbox.queue.enqueue(read_request(&args[2])?)?;
        Ok(())
    })();
    if let Err(error) = result {
        if let Ok(mut inbox) = state.inbox.lock() {
            if inbox.errors.len() < 20 {
                inbox
                    .errors
                    .push(pdf_toolkit_core::ui_message!("r041", error).to_string());
            }
        }
    }
}
pub fn resume(state: &State) {
    if let Ok(files) = std::fs::read_dir(directory()) {
        for file in files.flatten().take(10000) {
            if state
                .inbox
                .lock()
                .is_ok_and(|inbox| inbox.queue.pending().len() >= 100)
            {
                break;
            }
            let path = file.path();
            if path.extension().is_some_and(|s| s == "json") {
                if let Some(id) = path.file_stem().and_then(|s| s.to_str()) {
                    receive(
                        state,
                        &["pdf-toolkit".into(), "--merge-request".into(), id.into()],
                    );
                }
            }
        }
    }
}
pub fn request(state: &State, id: &str) -> Result<MergeRequest> {
    state
        .inbox
        .lock()
        .map_err(|_| anyhow::anyhow!(pdf_toolkit_core::ui_message!("r034")))?
        .queue
        .pending()
        .iter()
        .find(|r| r.id == id)
        .cloned()
        .context(pdf_toolkit_core::i18n::text("r042"))
}
pub fn complete(state: &State, id: &str) -> Result<()> {
    let mut inbox = state
        .inbox
        .lock()
        .map_err(|_| anyhow::anyhow!(pdf_toolkit_core::ui_message!("r034")))?;
    anyhow::ensure!(
        inbox.queue.pending().iter().any(|r| r.id == id),
        pdf_toolkit_core::ui_message!("r042")
    );
    match std::fs::remove_file(directory().join(format!("{id}.json"))) {
        Ok(()) => {}
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(error).context(pdf_toolkit_core::i18n::text("r043")),
    }
    inbox.queue.complete(id)?;
    drop(inbox);
    resume(state);
    Ok(())
}
pub fn inspect(state: &State, e: &Engine, v: &Value) -> Result<Value> {
    let request = request(state, field(v, "id")?)?;
    let mut rows = vec![];
    for path in request.paths {
        anyhow::ensure!(
            !state.cancel.load(Ordering::Relaxed),
            pdf_toolkit_core::ui_message!("r002")
        );
        let result = (|| -> Result<usize> {
            let meta = std::fs::metadata(&path)?;
            anyhow::ensure!(
                meta.is_file() && meta.len() <= 1024 * 1024 * 1024,
                pdf_toolkit_core::ui_message!("r044")
            );
            let (_, pages) = e.import(
                &std::fs::read(&path)?,
                v["passwords"][&path].as_str(),
                "inspection",
            )?;
            Ok(pages.len())
        })();
        rows.push(match result {
            Ok(count) => json!({"path":path,"pages":count,"error":null}),
            Err(error) => json!({"path":path,"pages":null,"error":format!("{error:#}")}),
        });
    }
    Ok(json!(rows))
}
pub fn accept(state: &State, s: &mut Session, e: &Engine, v: &Value) -> Result<()> {
    let id = field(v, "id")?;
    anyhow::ensure!(
        !s.project.groups.iter().any(|g| g.id == id),
        pdf_toolkit_core::ui_message!("r045")
    );
    let request = request(state, id)?;
    let paths = strings(v, "paths");
    anyhow::ensure!(
        paths.len() >= 2
            && paths.iter().all(|p| request.paths.contains(p))
            && paths.iter().collect::<std::collections::HashSet<_>>().len() == paths.len(),
        pdf_toolkit_core::ui_message!("r046")
    );
    anyhow::ensure!(
        paths.len() == request.paths.len() || v["allowExcluded"].as_bool() == Some(true),
        pdf_toolkit_core::ui_message!("r047")
    );
    let mut prepared = vec![];
    let mut all_pages = vec![];
    let mut total = 0u64;
    for path in &paths {
        anyhow::ensure!(
            !state.cancel.load(Ordering::Relaxed),
            pdf_toolkit_core::ui_message!("r002")
        );
        let meta = std::fs::metadata(path)?;
        total = total.saturating_add(meta.len());
        anyhow::ensure!(
            meta.is_file() && total <= 1024 * 1024 * 1024,
            pdf_toolkit_core::ui_message!("r048")
        );
        let source = model::id();
        let (bytes, mut pages) = e
            .import_checked(
                &std::fs::read(path)?,
                v["passwords"][path].as_str(),
                &source,
                |_, _| {
                    anyhow::ensure!(
                        !state.cancel.load(Ordering::Relaxed),
                        pdf_toolkit_core::ui_message!("r002")
                    );
                    Ok(())
                },
            )
            .with_context(|| pdf_toolkit_core::ui_message!("r049", path).to_string())?;
        for page in &mut pages {
            page.source_name = std::path::Path::new(path)
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into();
            page.source_path = path.clone();
        }
        all_pages.extend(pages);
        prepared.push((source, bytes, path.clone()));
    }
    anyhow::ensure!(
        !state.cancel.load(Ordering::Relaxed),
        pdf_toolkit_core::ui_message!("r002")
    );
    complete(state, id)?;
    // Nothing in the user's project changes before every input is successfully parsed.
    for (source, bytes, path) in prepared {
        s.sources.insert(source.clone(), bytes);
        s.names.insert(source, path.clone());
        s.inputs.push(path);
    }
    s.project.groups.push(Group {
        id: id.to_owned(),
        name: pdf_toolkit_core::ui_message!("r050", s.project.groups.len() + 1).to_string(),
        pages: all_pages,
        pdf_settings: Default::default(),
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::windows::fs::OpenOptionsExt;
    #[test]
    fn failed_spool_cleanup_keeps_request_pending() {
        let id = model::id();
        let mut inbox = Inbox::default();
        let request = MergeRequest {
            id: id.clone(),
            paths: vec!["C:/a.pdf".into(), "C:/b.pdf".into()],
        };
        inbox.queue.enqueue(request.clone()).unwrap();
        std::fs::create_dir_all(directory()).unwrap();
        let file = directory().join(format!("{id}.json"));
        std::fs::write(&file, serde_json::to_vec(&request).unwrap()).unwrap();
        let handle = std::fs::OpenOptions::new()
            .read(true)
            .share_mode(1)
            .open(&file)
            .unwrap();
        let state = State {
            print_setup: Mutex::new(None),
            activations: Mutex::new(Default::default()),
            inbox: Mutex::new(inbox),
            session: Mutex::new(crate::tabs::Tabs::default()),
            settings: Mutex::new(Default::default()),
            settings_error: None,
            busy: AtomicBool::new(false),
            cancel: AtomicBool::new(false),
            dll: PathBuf::new(),
            recovery: PathBuf::new(),
        };
        assert!(complete(&state, &id).is_err());
        assert_eq!(state.inbox.lock().unwrap().queue.pending().len(), 1);
        drop(handle);
        complete(&state, &id).unwrap();
        assert!(!file.exists());
    }
    #[test]
    fn failed_merge_is_atomic_and_success_preserves_existing_work() {
        let dir = tempfile::tempdir().unwrap();
        let dll = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../vendor/pdfium/bin/pdfium.dll");
        let engine = Engine::new(&dll).unwrap();
        let first = dir.path().join("first.pdf");
        let second = dir.path().join("second.pdf");
        std::fs::write(&first, engine.sample().unwrap()).unwrap();
        let paths = vec![
            first.to_string_lossy().to_string(),
            second.to_string_lossy().to_string(),
        ];
        let id = model::id();
        let mut inbox = Inbox::default();
        inbox
            .queue
            .enqueue(MergeRequest {
                id: id.clone(),
                paths: paths.clone(),
            })
            .unwrap();
        let state = State {
            print_setup: Mutex::new(None),
            activations: Mutex::new(Default::default()),
            inbox: Mutex::new(inbox),
            session: Mutex::new(crate::tabs::Tabs::default()),
            settings: Mutex::new(Default::default()),
            settings_error: None,
            busy: AtomicBool::new(false),
            cancel: AtomicBool::new(false),
            dll,
            recovery: dir.path().join("recovery.pdftk"),
        };
        let mut session = Session::default();
        session.project.groups.push(Group {
            id: "existing".into(),
            name: "unsaved".into(),
            pages: vec![],
            pdf_settings: Default::default(),
        });
        let before = session.project.clone();
        let request = json!({"id":id,"paths":paths});
        assert!(accept(&state, &mut session, &engine, &request).is_err());
        assert_eq!(session.project, before);
        assert!(session.sources.is_empty());
        assert_eq!(state.inbox.lock().unwrap().queue.pending().len(), 1);
        std::fs::write(&second, engine.sample().unwrap()).unwrap();
        accept(&state, &mut session, &engine, &request).unwrap();
        assert_eq!(session.project.groups.len(), 2);
        assert_eq!(session.project.groups[0], before.groups[0]);
        assert_eq!(session.project.groups[1].pages.len(), 4);
        assert!(state.inbox.lock().unwrap().queue.pending().is_empty());
        assert!(accept(&state, &mut session, &engine, &request).is_err());
    }
}
