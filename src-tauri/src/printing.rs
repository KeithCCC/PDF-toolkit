use crate::*;
use pdf_toolkit_core::document::PrintPermission;
mod printers;
use printers::{DriverSettings, Options};
use windows_sys::Win32::{
    Graphics::Gdi::*,
    Storage::Xps::{AbortDoc, EndDoc, EndPage, StartDocW, StartPage, DOCINFOW},
};

struct PrintJob {
    group: Group,
    sources: HashMap<String, Vec<u8>>,
    passwords: HashMap<String, String>,
    edited: bool,
    current: Option<usize>,
}

impl PrintJob {
    fn capture(s: &Session, e: &Engine, v: &Value) -> Result<Self> {
        let id = field(v, "groupId")?;
        let group = s
            .project
            .groups
            .iter()
            .find(|g| g.id == id)
            .context("Document missing")?
            .clone();
        anyhow::ensure!(!group.pages.is_empty(), "No pages to print");
        let current = v["currentPageId"]
            .as_str()
            .map(|id| {
                group
                    .pages
                    .iter()
                    .position(|p| p.id == id)
                    .context("The selected page is no longer available")
            })
            .transpose()?;
        let mut copy = Session::default();
        copy.document = s.document.clone();
        for p in &group.pages {
            if !copy.sources.contains_key(&p.source) {
                copy.sources.insert(
                    p.source.clone(),
                    s.sources
                        .get(&p.source)
                        .context("Missing print source")?
                        .clone(),
                );
            }
        }
        copy.project.groups.push(group);
        if let Some(draft) = v.get("draft").filter(|d| !d.is_null()) {
            let index = current.context("Draft page missing")?;
            anyhow::ensure!(
                draft["pageId"] == copy.project.groups[0].pages[index].id
                    && matches!(
                        draft["op"].as_str(),
                        Some("upsert_text_box" | "apply_text_edit")
                    ),
                "Invalid print draft"
            );
            documents::edit_text(&mut copy, e, draft)?;
        }
        Ok(Self {
            group: copy.project.groups.remove(0),
            sources: copy.sources,
            passwords: s.passwords.clone(),
            edited: s.edit_initialized,
            current,
        })
    }

    fn permission(&self, e: &Engine, index: usize) -> Result<PrintPermission> {
        let page = &self.group.pages[index];
        if let Some(permission) = page.print_permission {
            return Ok(permission);
        }
        // Older workspaces contain decrypted working sources. Verify the original
        // against the stored source before using the original's permissions.
        let original = std::fs::read(&page.source_path)?;
        let password = self.passwords.get(&page.source).map(String::as_str);
        let stored = &self.sources[&page.source];
        if stored != &original {
            let (working, _) = e.prepare_editable(&original, password, &page.source)?;
            anyhow::ensure!(working == *stored, "Original PDF could not be verified");
        }
        Ok(e.inspect_document(&original, password)?
            .capabilities
            .print
            .unwrap_or(PrintPermission::Denied))
    }

    fn raster(&self, e: &Engine, index: usize, width: i32) -> Result<(u32, u32, Vec<u8>)> {
        if self.edited {
            let pdf = documents::working_page_pdf(e, &self.group, index, &self.sources)?;
            e.print_raster(&pdf, None, 0, width)
        } else {
            let p = &self.group.pages[index];
            e.print_raster(
                &self.sources[&p.source],
                self.passwords.get(&p.source).map(String::as_str),
                p.index,
                width,
            )
        }
    }
}

fn selected_pages(
    count: usize,
    current: Option<usize>,
    scope: &str,
    ranges: &str,
) -> Result<Vec<usize>> {
    match scope {
        "all" => return Ok((0..count).collect()),
        "current" => return Ok(vec![current.context("No current page")?]),
        "range" => (),
        _ => anyhow::bail!("Invalid page selection"),
    }
    let mut pages = std::collections::BTreeSet::new();
    for segment in ranges.split(',') {
        let (start, end) = segment.split_once('-').unwrap_or((segment, segment));
        let start: usize = start.trim().parse()?;
        let end: usize = end.trim().parse()?;
        anyhow::ensure!(
            start > 0 && start <= end && end <= count,
            "Invalid page range"
        );
        pages.extend((start - 1)..end);
    }
    Ok(pages.into_iter().collect())
}

pub(crate) struct Setup {
    token: String,
    job: PrintJob,
    printers: Vec<String>,
    settings: HashMap<String, DriverSettings>,
}

pub fn command(state: &State, app: &tauri::AppHandle, v: &Value) -> Result<Value> {
    let op = field(v, "op")?;
    let mut pending = state
        .print_setup
        .lock()
        .map_err(|_| anyhow::anyhow!("Print settings unavailable"))?;
    if op == "begin_print" {
        let engine = Engine::new(&state.dll)?;
        let job = {
            let bank = state
                .session
                .lock()
                .map_err(|_| anyhow::anyhow!("Documents unavailable"))?;
            let session = bank
                .session(field(v, "tabId")?)
                .context("The file tab is no longer open")?;
            PrintJob::capture(session, &engine, v)?
        };
        let (printers, default) = printers::installed()?;
        let token = model::id();
        let response = json!({"token":token,"printers":printers,"defaultPrinter":default,
            "document":job.group.name,"pageCount":job.group.pages.len(),"currentPage":job.current.map(|i|i+1)});
        *pending = Some(Setup {
            job,
            printers,
            token,
            settings: HashMap::new(),
        });
        return Ok(response);
    }
    let token = field(v, "token")?;
    if op == "end_print" {
        if pending.as_ref().is_some_and(|s| s.token == token) {
            *pending = None;
        }
        return Ok(Value::Null);
    }
    let setup = pending
        .as_mut()
        .filter(|s| s.token == token)
        .context("Print dialog expired")?;
    if op == "open_printer_settings" {
        crate::default_apps::shell_open("ms-settings:printers")?;
        return Ok(Value::Null);
    }
    if op == "refresh_printers" {
        let (printers, default) = printers::installed()?;
        setup.printers = printers;
        return Ok(json!({"printers":setup.printers,"defaultPrinter":default}));
    }
    let printer = field(v, "printer")?;
    anyhow::ensure!(
        setup.printers.iter().any(|p| p == printer),
        "Unknown printer"
    );
    let options: Options = serde_json::from_value(v["options"].clone())?;
    let prompt = if op == "printer_preferences" {
        Some(
            app.get_webview_window("main")
                .context("Window missing")?
                .hwnd()?
                .0,
        )
    } else {
        None
    };
    let Some(settings) =
        DriverSettings::read(printer, setup.settings.get(printer), options, prompt)?
    else {
        return Ok(Value::Null);
    };
    if op != "print_document" {
        let info = settings.info();
        setup.settings.insert(printer.into(), settings);
        return Ok(info);
    }
    let pages = selected_pages(
        setup.job.group.pages.len(),
        setup.job.current,
        field(v, "scope")?,
        v["ranges"].as_str().unwrap_or(""),
    )?;
    let dc = settings.context(printer)?;
    let job = pending.take().unwrap().job;
    drop(pending);
    let engine = Engine::new(&state.dll)?;
    let submitted = spool(dc.0, &engine, &job, &pages, None)?;
    Ok(json!({"status":if submitted{"submitted"}else{"cancelled"}}))
}

fn wide(value: &str) -> Vec<u16> {
    value.encode_utf16().chain(Some(0)).collect()
}

fn spool(
    dc: HDC,
    engine: &Engine,
    job: &PrintJob,
    indices: &[usize],
    output: Option<&str>,
) -> Result<bool> {
    anyhow::ensure!(!dc.is_null(), "Printer unavailable");
    let mut limits = Vec::new();
    let mut legacy_permissions = HashMap::new();
    for &index in indices {
        let page = &job.group.pages[index];
        let permission = if let Some(p) = page.print_permission {
            p
        } else if let Some(&p) = legacy_permissions.get(&page.source) {
            p
        } else {
            let p = job.permission(engine, index).with_context(|| {
                format!(
                    "{} {}",
                    pdf_toolkit_core::i18n::choose(
                        "印刷権限を確認できないページ",
                        "Unable to verify print permission for page"
                    ),
                    index + 1
                )
            })?;
            legacy_permissions.insert(&page.source, p);
            p
        };
        anyhow::ensure!(
            permission != PrintPermission::Denied,
            "{} {}",
            pdf_toolkit_core::i18n::choose(
                "印刷が禁止されているページ",
                "Printing is prohibited for page"
            ),
            index + 1
        );
        limits.push(permission);
    }
    let name = wide(&job.group.name);
    let output = output.map(wide);
    let info = DOCINFOW {
        cbSize: std::mem::size_of::<DOCINFOW>() as i32,
        lpszDocName: name.as_ptr(),
        lpszOutput: output.as_ref().map_or(std::ptr::null(), |s| s.as_ptr()),
        ..Default::default()
    };
    unsafe {
        let w = GetDeviceCaps(dc, HORZRES as i32);
        let h = GetDeviceCaps(dc, VERTRES as i32);
        let dx = GetDeviceCaps(dc, LOGPIXELSX as i32);
        let dy = GetDeviceCaps(dc, LOGPIXELSY as i32);
        anyhow::ensure!(
            w > 0 && h > 0 && dx > 0 && dy > 0,
            "Printer has no printable area"
        );
        let started = StartDocW(dc, &info);
        if started <= 0 {
            let error = std::io::Error::last_os_error();
            if started == SP_USERABORT || matches!(error.raw_os_error(), Some(63 | 1223)) {
                return Ok(false);
            }
            anyhow::bail!("Printer could not start the job ({started}): {error}");
        }
        let result = (|| {
            for (&index, permission) in indices.iter().zip(limits) {
                let p = &job.group.pages[index];
                let points = if p.rotation % 180 == 0 {
                    p.width
                } else {
                    p.height
                };
                let dpi = if permission == PrintPermission::Low {
                    72
                } else {
                    300
                };
                let width = w.min((points * dpi as f32 / 72.).floor() as i32).max(1);
                let (rw, rh, pixels) = job.raster(engine, index, width)?;
                let scale =
                    (w as f64 / dx as f64 / rw as f64).min(h as f64 / dy as f64 / rh as f64);
                let dw = (rw as f64 * scale * dx as f64).round() as i32;
                let dh = (rh as f64 * scale * dy as f64).round() as i32;
                let mut bitmap = BITMAPINFO::default();
                bitmap.bmiHeader = BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: rw as i32,
                    biHeight: -(rh as i32),
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB,
                    ..Default::default()
                };
                anyhow::ensure!(StartPage(dc) > 0, "Printer could not start a page");
                SetStretchBltMode(dc, HALFTONE);
                let copied = StretchDIBits(
                    dc,
                    (w - dw) / 2,
                    (h - dh) / 2,
                    dw,
                    dh,
                    0,
                    0,
                    rw as i32,
                    rh as i32,
                    pixels.as_ptr().cast(),
                    &bitmap,
                    DIB_RGB_COLORS,
                    SRCCOPY,
                );
                anyhow::ensure!(
                    copied > 0 && EndPage(dc) > 0,
                    "Printer rejected page {}",
                    index + 1
                );
            }
            anyhow::ensure!(EndDoc(dc) > 0, "Printer could not finish the job");
            Ok(true)
        })();
        if result.is_err() {
            AbortDoc(dc);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn print_ranges_validate_current_all_and_disjoint_choices() {
        assert_eq!(selected_pages(4, Some(1), "current", "").unwrap(), [1]);
        assert_eq!(selected_pages(4, None, "all", "").unwrap(), [0, 1, 2, 3]);
        assert!(selected_pages(4, None, "current", "").is_err());
        assert_eq!(
            selected_pages(4, None, "range", "3-4, 1, 4").unwrap(),
            [0, 2, 3]
        );
        for bad in ["", "0", "2-1", "1-5", "1,", "two", "1--2"] {
            assert!(selected_pages(4, None, "range", bad).is_err());
        }
    }

    #[test]
    #[ignore = "uses the Microsoft Print to PDF virtual printer and generated fixtures"]
    fn virtual_pdf_spool() -> Result<()> {
        let dir = PathBuf::from(std::env::var("KOHARU_PRINT_VERIFICATION")?);
        let e = Engine::new(
            PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../vendor/pdfium/bin/pdfium.dll"),
        )?;
        let printer = "Microsoft Print to PDF";
        assert!(printers::installed()?.0.iter().any(|p| p == printer));
        let settings = DriverSettings::read(printer, None, Options::default(), None)?.unwrap();
        let guard = settings.context(printer)?;
        let dc = guard.0;
        let mut s = Session::default();
        for (file, permission) in [
            ("denied", PrintPermission::Denied),
            ("low", PrintPermission::Low),
            ("input", PrintPermission::Normal),
        ] {
            let path = dir.join(format!("{file}.pdf"));
            documents::open_document(&mut s, &e, &path, None, true)?;
            let group = &s.project.groups[0];
            let request = json!({"groupId": group.id, "currentPageId":group.pages[1].id});
            let job = PrintJob::capture(&s, &e, &request)?;
            assert_eq!(job.permission(&e, 0)?, permission);
            if permission == PrintPermission::Denied {
                assert!(spool(
                    dc,
                    &e,
                    &job,
                    &[0],
                    Some(dir.join("blocked.pdf").to_str().unwrap())
                )
                .is_err());
                assert!(!dir.join("blocked.pdf").exists());
            } else if permission == PrintPermission::Low {
                spool(
                    dc,
                    &e,
                    &job,
                    &[0],
                    Some(dir.join("low-output.pdf").to_str().unwrap()),
                )?;
            } else {
                let before = serde_json::to_vec(&snapshot(&s))?;
                assert!(spool(std::ptr::null_mut(), &e, &job, &[0], None).is_err());
                for (name, indices) in [
                    ("all", vec![0, 1, 2, 3]),
                    ("current", vec![1]),
                    ("range", vec![0, 2, 3]),
                ] {
                    spool(
                        dc,
                        &e,
                        &job,
                        &indices,
                        Some(dir.join(format!("{name}.pdf")).to_str().unwrap()),
                    )?;
                }
                let mut edited = job;
                edited.edited = true;
                edited.group.pages[1].rotation = 90;
                spool(
                    dc,
                    &e,
                    &edited,
                    &[1],
                    Some(dir.join("rotated.pdf").to_str().unwrap()),
                )?;
                assert_eq!(before, serde_json::to_vec(&snapshot(&s))?);
                documents::set_mode(&mut s, &e, pdf_toolkit_core::document::DocumentMode::Edit)?;
                let before = serde_json::to_vec(&snapshot(&s))?;
                let mut draft = request;
                draft["draft"] = json!({"op":"upsert_text_box","pageId":s.project.groups[0].pages[1].id,"box":{
                    "id":"print-draft","text":"Print draft","x":40,"y":130,"width":200,"height":45,
                    "style":pdf_toolkit_core::text::TextStyle::default()}});
                let preview = PrintJob::capture(&s, &e, &draft)?;
                assert_eq!(preview.group.pages[1].text_edits.boxes.len(), 1);
                spool(
                    dc,
                    &e,
                    &preview,
                    &[1],
                    Some(dir.join("draft.pdf").to_str().unwrap()),
                )?;
                assert_eq!(before, serde_json::to_vec(&snapshot(&s))?);
                let mut print_highlight = preview;
                print_highlight.group.pages[1].highlights.push(
                    pdf_toolkit_core::highlight::Highlight {
                        id: model::id(),
                        color: pdf_toolkit_core::highlight::Color::Yellow,
                        quads: vec![[42., 257., 180., 257., 42., 229., 180., 229.]],
                    },
                );
                spool(
                    dc,
                    &e,
                    &print_highlight,
                    &[1],
                    Some(dir.join("highlight.pdf").to_str().unwrap()),
                )?;
                // Restore an older workspace's unknown print permission from the original.
                let mut legacy =
                    PrintJob::capture(&s, &e, &json!({"groupId":s.project.groups[0].id}))?;
                legacy.group.pages[0].print_permission = None;
                assert_eq!(legacy.permission(&e, 0)?, PrintPermission::Normal);
                legacy.group.pages[0].source_path =
                    dir.join("denied.pdf").to_string_lossy().into_owned();
                assert!(
                    legacy.permission(&e, 0).is_err()
                        || legacy.permission(&e, 0)? == PrintPermission::Denied
                );
                // Inject a render failure after a page has reached the printer.
                edited.group.pages[1].index = u16::MAX;
                assert!(spool(
                    dc,
                    &e,
                    &edited,
                    &[0, 1],
                    Some(dir.join("aborted.pdf").to_str().unwrap())
                )
                .is_err());
            }
        }
        Ok(())
    }
}
