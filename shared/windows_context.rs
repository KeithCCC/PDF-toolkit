//! Shared app/Shell channel paths. No writes happen while resolving a path.
use std::path::{Path, PathBuf};

pub const CHANNEL: &str = match option_env!("PDFTK_CHANNEL") {
    Some(value) => value,
    None => "desktop",
};

pub fn data_path(local: &Path, family: Option<&str>, channel: &str) -> PathBuf {
    match family {
        Some(family) => local
            .join("Packages")
            .join(family)
            .join("LocalState")
            .join("KoharuPDF"),
        None => local.join(match channel {
            "msix-test" => "KoharuPDF.Verification",
            "viewer-test" => "KoharuPDF.ViewerVerification",
            "reader-test" => "KoharuPDF.ReaderVerification",
            "viewer-nsis-test" => "KoharuPDF.ViewerNsisVerification",
            "msix-store" => "KoharuPDF.Store",
            _ => "lab.dailyai.pdf-toolkit",
        }),
    }
}

#[cfg(windows)]
pub fn package_family() -> Option<String> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentPackageFamilyName(length: *mut u32, name: *mut u16) -> i32;
    }
    let mut length = 0;
    if unsafe { GetCurrentPackageFamilyName(&mut length, std::ptr::null_mut()) } != 122 {
        return None;
    }
    let mut buffer = vec![0; length as usize];
    if unsafe { GetCurrentPackageFamilyName(&mut length, buffer.as_mut_ptr()) } != 0 {
        return None;
    }
    String::from_utf16(&buffer[..length.saturating_sub(1) as usize]).ok()
}

#[cfg(not(windows))]
pub fn package_family() -> Option<String> {
    None
}

pub fn data_directory() -> PathBuf {
    let local = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    data_path(&local, package_family().as_deref(), CHANNEL)
}

pub fn merge_directory() -> PathBuf {
    if CHANNEL == "desktop" && package_family().is_none() {
        std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir)
            .join("PDFToolkit/merge-requests")
    } else {
        data_directory().join("merge-requests")
    }
}

#[cfg(windows)]
pub fn os_japanese() -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetUserDefaultUILanguage() -> u16;
    }
    unsafe { GetUserDefaultUILanguage() & 0x03ff == 0x11 }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn channels_and_packages_are_isolated() {
        let local = Path::new("C:/Local");
        assert_ne!(
            data_path(local, None, "reader-test"),
            data_path(local, None, "viewer-test")
        );
        assert_ne!(
            data_path(local, None, "reader-test"),
            data_path(local, None, "desktop")
        );
        assert_ne!(
            data_path(local, None, "desktop"),
            data_path(local, None, "msix-test")
        );
        assert_ne!(
            data_path(local, Some("Test_123"), "msix-test"),
            data_path(local, Some("Store_123"), "msix-store")
        );
        assert!(data_path(local, Some("Test_123"), "msix-test")
            .ends_with("Test_123/LocalState/KoharuPDF"));
    }
}
