#![allow(non_snake_case)]
use std::os::windows::{ffi::OsStringExt, process::CommandExt};
use std::{
    ffi::c_void,
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::{AtomicUsize, Ordering},
};
use windows::{
    core::*,
    Win32::{
        Foundation::*,
        System::{Com::*, LibraryLoader::GetModuleFileNameW},
        UI::Shell::*,
    },
};
#[path = "../../../shared/windows_context.rs"]
mod windows_context;
pub fn merge_clsid() -> GUID {
    GUID::from_u128(match windows_context::CHANNEL {
        "msix-test" => 0x2177cafd_a7d2_4ed5_8e73_9127655f620c,
        "msix-store" => 0xbf653c08_9321_4f4a_b832_058f6ed9a4c1,
        _ => 0x7aa9bc30_c4f8_4b98_a3b4_0ef874813c18,
    })
}
static MODULE: AtomicUsize = AtomicUsize::new(0);
static LIVE_OBJECTS: AtomicUsize = AtomicUsize::new(0);
static SERVER_LOCKS: AtomicUsize = AtomicUsize::new(0);
fn shell_enabled() -> bool {
    use std::sync::{Mutex, OnceLock};
    use std::time::{Duration, Instant};
    static CACHE: OnceLock<Mutex<(Instant, bool)>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| Mutex::new((Instant::now() - Duration::from_secs(2), true)));
    let Ok(mut cached) = cache.lock() else {
        return true;
    };
    if cached.0.elapsed() > Duration::from_secs(1) {
        let path = windows_context::data_directory().join("settings.json");
        let enabled = std::fs::metadata(&path)
            .ok()
            .filter(|m| m.len() <= 8192)
            .and_then(|_| std::fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
            .and_then(|v| v["shell_enabled"].as_bool())
            .unwrap_or(true);
        *cached = (Instant::now(), enabled);
    }
    cached.1
}
struct ObjectLease;
impl ObjectLease {
    fn new() -> Self {
        LIVE_OBJECTS.fetch_add(1, Ordering::SeqCst);
        Self
    }
}
impl Drop for ObjectLease {
    fn drop(&mut self) {
        LIVE_OBJECTS.fetch_sub(1, Ordering::SeqCst);
    }
}
const MAX_BYTES: usize = 4_000_000;

fn request(paths: Vec<String>) -> std::result::Result<Vec<u8>, String> {
    if !(2..=1000).contains(&paths.len()) {
        return Err("Select 2 to 1000 PDFs".into());
    }
    for path in &paths {
        if !Path::new(path).is_absolute()
            || path.contains(['\0', '"', '\n', '\r'])
            || path.split(['\\', '/']).any(|p| p == "..")
            || !Path::new(path)
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("pdf"))
        {
            return Err("Selection contains an invalid absolute PDF path".into());
        }
    }
    let bytes = serde_json::to_vec(
        &serde_json::json!({"id": uuid::Uuid::new_v4().to_string(), "paths": paths}),
    )
    .map_err(|e| e.to_string())?;
    if bytes.len() > MAX_BYTES {
        return Err("Selection exceeds 4 MB request limit".into());
    }
    Ok(bytes)
}
fn fail(message: impl AsRef<str>) -> Error {
    Error::new(E_FAIL, message.as_ref())
}

fn executable() -> Result<PathBuf> {
    let module = MODULE.load(Ordering::Acquire);
    if module == 0 {
        return Err(fail("Shell module location is unavailable"));
    }
    let mut buffer = vec![0u16; 32768];
    let len =
        unsafe { GetModuleFileNameW(Some(HMODULE(module as *mut c_void)), &mut buffer) } as usize;
    if len == 0 || len >= buffer.len() {
        return Err(Error::from_win32());
    }
    let path = PathBuf::from(std::ffi::OsString::from_wide(&buffer[..len]));
    Ok(path
        .parent()
        .ok_or_else(|| fail("Missing module parent"))?
        .join("pdf-toolkit.exe"))
}
fn selection_paths(items: &IShellItemArray) -> Result<Vec<String>> {
    let count = unsafe { items.GetCount()? };
    if !(2..=1000).contains(&count) {
        return Err(Error::new(E_INVALIDARG, "Select 2 to 1000 PDFs"));
    }
    let mut paths = Vec::with_capacity(count as usize);
    for index in 0..count {
        let item = unsafe { items.GetItemAt(index)? };
        let raw = unsafe { item.GetDisplayName(SIGDN_FILESYSPATH)? };
        let text = unsafe { raw.to_string() };
        unsafe { CoTaskMemFree(Some(raw.0.cast())) };
        paths.push(text.map_err(|_| fail("PDF path is not valid Unicode"))?);
    }
    Ok(paths)
}
fn deliver(paths: Vec<String>, exe: &Path, directory: &Path) -> Result<()> {
    let bytes = request(paths).map_err(fail)?;
    let value: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|e| fail(e.to_string()))?;
    let id = value["id"]
        .as_str()
        .ok_or_else(|| fail("Missing request ID"))?;
    fs::create_dir_all(directory).map_err(|e| fail(e.to_string()))?;
    let target = directory.join(format!("{id}.json"));
    let mut file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&target)
        .map_err(|e| fail(e.to_string()))?;
    let written = file.write_all(&bytes).and_then(|()| file.sync_all());
    drop(file);
    if let Err(error) = written {
        let _ = fs::remove_file(&target);
        return Err(fail(error.to_string()));
    }
    if let Err(error) = Command::new(exe)
        .arg("--merge-request")
        .arg(id)
        .creation_flags(0x08000000)
        .spawn()
    {
        let _ = fs::remove_file(&target);
        return Err(fail(error.to_string()));
    }
    Ok(())
}
#[implement(IExplorerCommand)]
struct MergeCommand {
    _lease: ObjectLease,
}
impl IExplorerCommand_Impl for MergeCommand_Impl {
    fn GetTitle(&self, _: Ref<'_, IShellItemArray>) -> Result<PWSTR> {
        let title: Vec<u16> = if windows_context::os_japanese() {
            "Koharu PDFで結合\0"
        } else {
            "Merge with Koharu PDF\0"
        }
        .encode_utf16()
        .collect();
        let allocation = unsafe { CoTaskMemAlloc(title.len() * 2) }.cast::<u16>();
        if allocation.is_null() {
            return Err(E_OUTOFMEMORY.into());
        }
        unsafe { std::ptr::copy_nonoverlapping(title.as_ptr(), allocation, title.len()) };
        Ok(PWSTR(allocation))
    }
    fn GetIcon(&self, _: Ref<'_, IShellItemArray>) -> Result<PWSTR> {
        let icon = format!("{},0", executable()?.display())
            .encode_utf16()
            .chain(Some(0))
            .collect::<Vec<_>>();
        let allocation = unsafe { CoTaskMemAlloc(icon.len() * 2) } as *mut u16;
        if allocation.is_null() {
            return Err(E_OUTOFMEMORY.into());
        }
        unsafe {
            std::ptr::copy_nonoverlapping(icon.as_ptr(), allocation, icon.len());
        }
        Ok(PWSTR(allocation))
    }
    fn GetToolTip(&self, _: Ref<'_, IShellItemArray>) -> Result<PWSTR> {
        Err(E_NOTIMPL.into())
    }
    fn GetCanonicalName(&self) -> Result<GUID> {
        Ok(merge_clsid())
    }
    fn GetState(&self, items: Ref<'_, IShellItemArray>, _: BOOL) -> Result<u32> {
        let count = items
            .as_ref()
            .and_then(|a| unsafe { a.GetCount().ok() })
            .unwrap_or(0);
        Ok(if shell_enabled() && (2..=1000).contains(&count) {
            ECS_ENABLED.0 as u32
        } else {
            ECS_HIDDEN.0 as u32
        })
    }
    fn Invoke(&self, items: Ref<'_, IShellItemArray>, _: Ref<'_, IBindCtx>) -> Result<()> {
        let paths = selection_paths(items.as_ref().ok_or_else(|| Error::from(E_INVALIDARG))?)?;
        let directory = windows_context::merge_directory();
        deliver(paths, &executable()?, &directory)
    }
    fn GetFlags(&self) -> Result<u32> {
        Ok(ECF_DEFAULT.0 as u32)
    }
    fn EnumSubCommands(&self) -> Result<IEnumExplorerCommand> {
        Err(E_NOTIMPL.into())
    }
}
#[implement(IClassFactory)]
struct Factory {
    _lease: ObjectLease,
}
impl IClassFactory_Impl for Factory_Impl {
    fn CreateInstance(
        &self,
        outer: Ref<'_, IUnknown>,
        iid: *const GUID,
        out: *mut *mut c_void,
    ) -> Result<()> {
        if iid.is_null() || out.is_null() {
            return Err(E_POINTER.into());
        }
        unsafe { *out = std::ptr::null_mut() };
        if outer.is_some() {
            return Err(CLASS_E_NOAGGREGATION.into());
        }
        let command: IExplorerCommand = MergeCommand {
            _lease: ObjectLease::new(),
        }
        .into();
        unsafe { command.query(iid, out).ok() }
    }
    fn LockServer(&self, lock: BOOL) -> Result<()> {
        if lock.as_bool() {
            SERVER_LOCKS.fetch_add(1, Ordering::SeqCst);
        } else {
            SERVER_LOCKS
                .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1))
                .map_err(|_| Error::from(E_UNEXPECTED))?;
        }
        Ok(())
    }
}
/// COM may unload after every object and explicit server lock is released.
#[no_mangle]
pub extern "system" fn DllCanUnloadNow() -> HRESULT {
    if LIVE_OBJECTS.load(Ordering::SeqCst) == 0 && SERVER_LOCKS.load(Ordering::SeqCst) == 0 {
        S_OK
    } else {
        S_FALSE
    }
}
/// # Safety
/// COM supplies readable GUID pointers and a writable interface output pointer.
#[no_mangle]
pub unsafe extern "system" fn DllGetClassObject(
    clsid: *const GUID,
    iid: *const GUID,
    out: *mut *mut c_void,
) -> HRESULT {
    if clsid.is_null() || iid.is_null() || out.is_null() {
        return E_POINTER;
    }
    *out = std::ptr::null_mut();
    if *clsid != merge_clsid() {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    let factory: IClassFactory = Factory {
        _lease: ObjectLease::new(),
    }
    .into();
    factory.query(iid, out)
}
#[no_mangle]
pub extern "system" fn DllMain(module: HINSTANCE, reason: u32, _: *mut c_void) -> BOOL {
    if reason == 1 {
        MODULE.store(module.0 as usize, Ordering::Release);
    }
    BOOL(1)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn paths(n: usize) -> Vec<String> {
        (0..n)
            .map(|i| {
                format!(
                    "C:\\{}\\日本語 文書 {i}.PDF",
                    "長い フォルダー\\".repeat(30)
                )
            })
            .collect()
    }
    #[test]
    fn preserves_entire_selection_and_distinct_request_ids() {
        for n in [2, 20, 100] {
            let expected = paths(n);
            let first: serde_json::Value =
                serde_json::from_slice(&request(expected.clone()).unwrap()).unwrap();
            let second: serde_json::Value =
                serde_json::from_slice(&request(expected.clone()).unwrap()).unwrap();
            assert_eq!(first["paths"], serde_json::json!(expected));
            assert_ne!(first["id"], second["id"]);
        }
    }
    #[test]
    fn rejects_invalid_selection_without_truncation() {
        for p in [
            vec![],
            paths(1),
            paths(1001),
            vec!["relative.pdf".into(); 2],
            vec!["C:\\a.txt".into(); 2],
            vec!["C:\\bad\".pdf".into(); 2],
            vec!["C:\\bad\0.pdf".into(); 2],
            vec!["C:\\a\\..\\b.pdf".into(); 2],
            vec![format!("C:\\{}.pdf", "a".repeat(2_100_000)); 2],
        ] {
            assert!(request(p).is_err());
        }
    }
}
