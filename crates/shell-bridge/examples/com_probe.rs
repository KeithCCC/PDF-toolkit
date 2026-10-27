//! Isolated real COM harness. Does not register the DLL or touch Explorer.
use std::{
    ffi::c_void,
    fs,
    path::PathBuf,
    time::{Duration, Instant},
};
use windows::{
    core::*,
    Win32::{
        Foundation::{S_FALSE, S_OK},
        System::{Com::*, LibraryLoader::*},
        UI::Shell::*,
    },
};
fn main() -> std::result::Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).is_some_and(|s| s == "--merge-request") {
        assert_eq!(args.len(), 3);
        let id = uuid::Uuid::parse_str(&args[2])?;
        let dir = PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap())
            .join("PDFToolkit/merge-requests");
        let value: serde_json::Value =
            serde_json::from_slice(&fs::read(dir.join(format!("{id}.json")))?)?;
        assert_eq!(value["id"], id.to_string());
        fs::write(
            dir.join(format!("{id}.receipt")),
            serde_json::to_vec(&value)?,
        )?;
        return Ok(());
    }
    let dll = PathBuf::from(args.get(1).expect("Pass built DLL absolute path"));
    let root =
        std::env::temp_dir().join(format!("pdf-toolkit-shell-probe-{}", uuid::Uuid::new_v4()));
    fs::create_dir_all(&root)?;
    fs::copy(dll, root.join("pdf_toolkit_shell.dll"))?;
    fs::copy(std::env::current_exe()?, root.join("pdf-toolkit.exe"))?;
    std::env::set_var("LOCALAPPDATA", root.join("local"));
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let module = LoadLibraryW(&HSTRING::from(
            root.join("pdf_toolkit_shell.dll").as_os_str(),
        ))?;
        type GetClass =
            unsafe extern "system" fn(*const GUID, *const GUID, *mut *mut c_void) -> HRESULT;
        let get: GetClass =
            std::mem::transmute(GetProcAddress(module, s!("DllGetClassObject")).unwrap());
        let unload: unsafe extern "system" fn() -> HRESULT =
            std::mem::transmute(GetProcAddress(module, s!("DllCanUnloadNow")).unwrap());
        assert_eq!(unload(), S_OK);
        let mut raw = std::ptr::null_mut();
        get(
            &pdf_toolkit_shell::merge_clsid(),
            &IClassFactory::IID,
            &mut raw,
        )
        .ok()?;
        let factory = IClassFactory::from_raw(raw);
        assert_eq!(unload(), S_FALSE);
        factory.LockServer(true)?;
        factory.LockServer(false)?;
        let command: IExplorerCommand = factory.CreateInstance(None)?;
        let title = command.GetTitle(None)?;
        assert_eq!(title.to_string()?, "PDF Toolkitで結合");
        CoTaskMemFree(Some(title.0.cast()));
        assert!(command.Invoke(None, None).is_err());
        let request_dir = root.join("local/PDFToolkit/merge-requests");
        let mut ids = std::collections::HashSet::new();
        for count in [2, 20, 100, 2] {
            let folder = root
                .join("日本語 資料".repeat(15))
                .join("長い ファイル名".repeat(15));
            fs::create_dir_all(&folder)?;
            let mut pidls = Vec::new();
            let mut expected = Vec::new();
            for i in 0..count {
                let file = folder.join(format!("文書 {i:03}.pdf"));
                fs::write(&file, b"%PDF-1.4\n%%EOF\n")?;
                let mut pidl = std::ptr::null_mut();
                SHParseDisplayName(&HSTRING::from(file.as_os_str()), None, &mut pidl, 0, None)?;
                pidls.push(pidl as *const Common::ITEMIDLIST);
                expected.push(file.to_string_lossy().to_string());
            }
            let items = SHCreateShellItemArrayFromIDLists(&pidls)?;
            for pidl in pidls {
                CoTaskMemFree(Some(pidl.cast()));
            }
            assert_eq!(command.GetState(&items, false)?, ECS_ENABLED.0 as u32);
            command.Invoke(&items, None)?;
            let start = Instant::now();
            let received = loop {
                let next = fs::read_dir(&request_dir)?
                    .filter_map(|e| e.ok())
                    .map(|e| e.path())
                    .find(|p| p.extension().is_some_and(|e| e == "receipt") && !ids.contains(p));
                if let Some(path) = next {
                    break path;
                }
                assert!(
                    start.elapsed() < Duration::from_secs(10),
                    "Child process did not acknowledge request"
                );
                std::thread::sleep(Duration::from_millis(20));
            };
            let value: serde_json::Value = serde_json::from_slice(&fs::read(&received)?)?;
            let actual = value["paths"].as_array().unwrap();
            assert_eq!(actual.len(), expected.len());
            for (actual, expected) in actual.iter().zip(&expected) {
                // Shell can return 8.3 aliases for paths exceeding MAX_PATH.
                assert_eq!(
                    fs::canonicalize(actual.as_str().unwrap())?,
                    fs::canonicalize(expected)?
                );
            }
            ids.insert(received);
            println!("PASS real IExplorerCommand::Invoke: {count} paths, max path {} characters, one distinct request and child receipt", expected.iter().map(|p| p.encode_utf16().count()).max().unwrap());
        }
        assert_eq!(ids.len(), 4);
        drop(command);
        assert_eq!(unload(), S_FALSE);
        factory.LockServer(true)?;
        drop(factory);
        assert_eq!(unload(), S_FALSE);
        get(
            &pdf_toolkit_shell::merge_clsid(),
            &IClassFactory::IID,
            &mut raw,
        )
        .ok()?;
        let factory = IClassFactory::from_raw(raw);
        factory.LockServer(false)?;
        drop(factory);
        assert_eq!(unload(), S_OK);
        CoUninitialize();
    }
    println!("Evidence retained: {}", root.display());
    Ok(())
}
