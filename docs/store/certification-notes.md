# Certification notes — not submitted

Identity: DailyAILab.KoharuPDF. Publisher: CN=A9AE2965-A388-477D-A02E-CE0058BE1D00. Display publisher: Daily AI Lab.

1. Install the signed final Store-channel MSIX in the acceptance environment. Record package identity, version, hash and OS.
2. Launch Koharu PDF. Choose Try a sample / サンプルで試す. No sign-in or Office is needed for the sample PDF workflow.
3. Select pages, rotate, reorder, undo/redo, and export PDF to a user-writable folder. Reopen it and compare page count/order.
4. Check page numbers/watermarks, compression, target-size warnings, and protected export using a disposable password.
5. Save/reopen .pdftk; restart and verify recovery. Disable autosave, edit, enable it, restart and verify the latest work.
6. Switch English/Japanese, restart, and verify preference persistence. Inspect Privacy, Help and bundled licenses in Settings.
7. Explorer: select 2, 20 and 100 synthetic PDFs, invoke Koharu PDF merge, inspect the ordered list, and merge. Repeat while the app runs. Test paths with Japanese characters and spaces.
8. Test update while Explorer has loaded the extension, then uninstall. Check registration removal and separately saved documents remaining intact.

runFullTrust supports the desktop Tauri app, local document dialogs, PDFium and optional Office COM conversion. Explorer integration uses a packaged COM surrogate; no global registry script is used for MSIX registration. No administrator privilege is requested by the application.

Limitations: x64 only; no OCR or editable-text reconstruction; Office import requires desktop Office; compression targets may not be met; project/recovery files are unencrypted. WebView2 Evergreen is required. This MSIX does not include a WebView2 installer and shows installation guidance when Runtime is missing. Clean offline first-start acceptance is therefore still a release gate.

Pending: actual signed package installation/Explorer tests, clean OS/Office absence tests, Narrator/high DPI, WACK and public support/privacy URLs. MakeAppx validation alone does not satisfy these checks.
