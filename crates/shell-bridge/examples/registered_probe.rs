//! Calls the installed COM bridge and launches the actual installed application.
//! Does not modify registration; run only with explicitly owned test inputs.
use std::{io, path::PathBuf};
use windows::{
    core::HSTRING,
    Win32::{System::Com::*, UI::Shell::*},
};

struct Apartment;
impl Drop for Apartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}
struct Pidls(Vec<*const Common::ITEMIDLIST>);
impl Drop for Pidls {
    fn drop(&mut self) {
        for pidl in &self.0 {
            unsafe { CoTaskMemFree(Some((*pidl).cast())) };
        }
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let paths: Vec<PathBuf> = std::env::args_os().skip(1).map(PathBuf::from).collect();
    if !(2..=1000).contains(&paths.len()) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "Pass 2 to 1000 existing PDF file paths",
        )
        .into());
    }
    for path in &paths {
        if !path.is_file()
            || !path
                .extension()
                .is_some_and(|ext| ext.eq_ignore_ascii_case("pdf"))
        {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                format!("Not an existing PDF file: {}", path.display()),
            )
            .into());
        }
    }
    unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()? };
    let _apartment = Apartment;
    let command: IExplorerCommand = unsafe {
        CoCreateInstance(
            &pdf_toolkit_shell::merge_clsid(),
            None,
            CLSCTX_INPROC_SERVER,
        )?
    };
    let mut pidls = Pidls(Vec::with_capacity(paths.len()));
    for path in &paths {
        let absolute = std::path::absolute(path)?;
        let mut pidl = std::ptr::null_mut();
        unsafe {
            SHParseDisplayName(
                &HSTRING::from(absolute.as_os_str()),
                None,
                &mut pidl,
                0,
                None,
            )?
        };
        pidls.0.push(pidl);
    }
    let items = unsafe { SHCreateShellItemArrayFromIDLists(&pidls.0)? };
    drop(pidls);
    let state = unsafe { command.GetState(&items, false)? };
    if state != ECS_ENABLED.0 as u32 {
        return Err(io::Error::other(format!("Registered command is not enabled: {state}")).into());
    }
    unsafe { command.Invoke(&items, None)? };
    println!("Registered IExplorerCommand::Invoke succeeded for {} files; verify the installed application's pending merge request separately.", paths.len());
    drop(items);
    drop(command);
    Ok(())
}
