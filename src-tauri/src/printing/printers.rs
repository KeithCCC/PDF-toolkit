//! Installed Windows printers and per-job driver settings for the app's print dialog.
use anyhow::{ensure, Context, Result};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    mem::size_of,
    ptr::{null, null_mut},
};
use windows_sys::Win32::{
    Foundation::HWND,
    Graphics::{Gdi::*, Printing::*},
    UI::WindowsAndMessaging::{IDCANCEL, IDOK},
};

fn buffer(bytes: usize) -> Vec<usize> {
    vec![0; bytes.div_ceil(size_of::<usize>())]
}

pub(super) fn installed() -> Result<(Vec<String>, Option<String>)> {
    let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
    let (mut bytes, mut count) = (0, 0);
    unsafe {
        let ok = EnumPrintersW(flags, null(), 4, null_mut(), 0, &mut bytes, &mut count);
        if bytes == 0 && ok == 0 {
            return Err(std::io::Error::last_os_error().into());
        }
        let mut storage = buffer(bytes as usize);
        let mut names = Vec::new();
        if bytes > 0 {
            if EnumPrintersW(
                flags,
                null(),
                4,
                storage.as_mut_ptr().cast(),
                bytes,
                &mut bytes,
                &mut count,
            ) == 0
            {
                return Err(std::io::Error::last_os_error().into());
            }
            let info = std::slice::from_raw_parts(
                storage.as_ptr().cast::<PRINTER_INFO_4W>(),
                count as usize,
            );
            for printer in info {
                let name = printer.pPrinterName;
                if !name.is_null() {
                    let mut n = 0;
                    while *name.add(n) != 0 {
                        n += 1;
                    }
                    names.push(String::from_utf16(std::slice::from_raw_parts(name, n))?);
                }
            }
        }
        names.sort();
        let mut length = 0;
        GetDefaultPrinterW(null_mut(), &mut length);
        let mut default = vec![0; length as usize];
        let current = if length > 0 && GetDefaultPrinterW(default.as_mut_ptr(), &mut length) != 0 {
            String::from_utf16(&default[..length.saturating_sub(1) as usize]).ok()
        } else {
            None
        };
        Ok((names, current))
    }
}

struct PrinterHandle(PRINTER_HANDLE);
impl Drop for PrinterHandle {
    fn drop(&mut self) {
        unsafe {
            ClosePrinter(self.0);
        }
    }
}

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Options {
    orientation: Option<i16>,
    copies: Option<i16>,
}

// Keep both the public DEVMODE and the driver's private bytes, aligned for the Win32 calls.
pub(super) struct DriverSettings(Vec<usize>);
impl DriverSettings {
    pub(super) fn info(&self) -> Value {
        let mode = unsafe { &*self.0.as_ptr().cast::<DEVMODEW>() };
        let fields = unsafe { mode.Anonymous1.Anonymous1 };
        json!({"orientation":(mode.dmFields & DM_ORIENTATION !=0).then_some(fields.dmOrientation),
            "copies":(mode.dmFields & DM_COPIES !=0).then_some(fields.dmCopies.max(1))})
    }
    pub(super) fn read(
        name: &str,
        previous: Option<&Self>,
        options: Options,
        prompt: Option<HWND>,
    ) -> Result<Option<Self>> {
        let name = super::wide(name);
        let mut handle = PRINTER_HANDLE::default();
        unsafe {
            if OpenPrinterW(name.as_ptr(), &mut handle, null()) == 0 {
                return Err(std::io::Error::last_os_error().into());
            }
            let handle = PrinterHandle(handle);
            let owner = prompt.unwrap_or(null_mut());
            let size =
                DocumentPropertiesW(owner, handle.0, name.as_ptr(), null_mut(), null_mut(), 0);
            ensure!(
                size >= size_of::<DEVMODEW>() as i32,
                "Printer settings unavailable"
            );
            let mut input = buffer(size as usize);
            let ptr = input.as_mut_ptr().cast::<DEVMODEW>();
            if let Some(previous) = previous.filter(|s| s.0.len() == input.len()) {
                input.copy_from_slice(&previous.0);
            } else {
                ensure!(
                    DocumentPropertiesW(
                        owner,
                        handle.0,
                        name.as_ptr(),
                        ptr,
                        null_mut(),
                        DM_OUT_BUFFER
                    ) == IDOK,
                    "Could not read printer settings"
                );
            }
            if let Some(orientation) = options.orientation {
                ensure!(
                    [1, 2].contains(&orientation) && (*ptr).dmFields & DM_ORIENTATION != 0,
                    "Invalid orientation"
                );
                (*ptr).Anonymous1.Anonymous1.dmOrientation = orientation;
            }
            if let Some(copies) = options.copies {
                ensure!(
                    (1..=9999).contains(&copies) && (*ptr).dmFields & DM_COPIES != 0,
                    "Invalid copy count"
                );
                (*ptr).Anonymous1.Anonymous1.dmCopies = copies;
            }
            if prompt.is_none() && options.orientation.is_none() && options.copies.is_none() {
                return Ok(Some(Self(input)));
            }
            let mut output = buffer(size as usize);
            let flags =
                DM_IN_BUFFER | DM_OUT_BUFFER | if prompt.is_some() { DM_IN_PROMPT } else { 0 };
            let result = DocumentPropertiesW(
                owner,
                handle.0,
                name.as_ptr(),
                output.as_mut_ptr().cast(),
                ptr,
                flags,
            );
            if result == IDCANCEL && prompt.is_some() {
                return Ok(None);
            }
            ensure!(result == IDOK, "Could not apply printer settings");
            Ok(Some(Self(output)))
        }
    }
    pub(super) fn context(&self, printer: &str) -> Result<DeviceContext> {
        let dc = unsafe {
            CreateDCW(
                super::wide("WINSPOOL").as_ptr(),
                super::wide(printer).as_ptr(),
                null(),
                self.0.as_ptr().cast(),
            )
        };
        (!dc.is_null())
            .then_some(DeviceContext(dc))
            .context("Printer unavailable")
    }
}

pub(super) struct DeviceContext(pub(super) HDC);
impl Drop for DeviceContext {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                DeleteDC(self.0);
            }
        }
    }
}
