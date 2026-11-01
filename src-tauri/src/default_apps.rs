//! Open Windows' user-controlled default-app selection. No association writes.
use anyhow::Result;

pub fn open() -> Result<()> {
    #[cfg(windows)]
    {
        #[link(name = "shell32")]
        extern "system" {
            fn ShellExecuteW(
                window: isize,
                verb: *const u16,
                file: *const u16,
                parameters: *const u16,
                directory: *const u16,
                show: i32,
            ) -> isize;
        }
        let verb: Vec<u16> = "open".encode_utf16().chain(Some(0)).collect();
        let uri: Vec<u16> = "ms-settings:defaultapps"
            .encode_utf16()
            .chain(Some(0))
            .collect();
        let result = unsafe {
            ShellExecuteW(
                0,
                verb.as_ptr(),
                uri.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                1,
            )
        };
        anyhow::ensure!(
            result > 32,
            pdf_toolkit_core::i18n::choose(
                "Windowsの既定のアプリ設定を開けませんでした",
                "Could not open Windows Default apps settings"
            )
        );
        Ok(())
    }
    #[cfg(not(windows))]
    anyhow::bail!("Default PDF app settings are available on Windows")
}
