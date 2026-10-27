# Koharu PDF support draft

- Cannot launch: verify Microsoft Edge WebView2 Evergreen Runtime and reinstall from Store. PDF processing does not require Office.
- Word/Excel conversion unavailable: desktop Microsoft Office is required; web-only Office is insufficient. Complete Office's first-run setup.
- Cannot save: check folder permissions, free space, and file locks. Overwriting an input file may be rejected to protect the source.
- Passwords: opening an encrypted PDF requires its password. Protected export requires matching confirmation. Lost passwords cannot be recovered.
- Resume work: use Save project to create a .pdftk file, then Open project. Save explicitly as well as using recovery.
- Delete recovery: Settings provides Delete recovery data and disable autosave. This does not delete your current editing session or separately saved projects.
- Previous desktop app: Store Settings can copy its recovery data without overwriting existing recovery. Save old work to .pdftk first. The previous app is not automatically removed.
- Explorer merge: select multiple PDFs. Hide the menu in Settings if desired. Close the app and sign out/in if Explorer has stale registration after an update. Installed-MSIX acceptance remains a release gate.
- Updates: Store installations update through Microsoft Store. There is no independent in-app updater.

Public support contact is not configured. Reports should include app and Windows versions, reproduction steps, and errors with personal information removed. Do not send documents or passwords.
