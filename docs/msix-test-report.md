# MSIX local verification — 2026-09-22

## Scope
Host Windows x64, current development account. Tests used an isolated unpackaged `msix-test` executable from the staged MSIX contents. This is NOT proof of installation, package identity, Explorer registration, minimum OS compatibility, or certification.

## Commands and evidence

| Check | Result / evidence |
|---|---|
| `cargo test --workspace --locked` | 60 passed, 1 performance test ignored; `output/verification/msix/final-rust.log` |
| `cargo test --manifest-path crates/shell-bridge/Cargo.toml --locked` | 3 passed; `final-shell.log` |
| `node --test scripts/test-i18n.mjs scripts/test-output.mjs scripts/test-recovery.mjs` | 7 passed; `final-node.log` |
| `powershell -NoProfile -File scripts/test-msix.ps1` | profile, version and COM GUID format validation; `final-manifest.log` |
| Test/Store `scripts/build-msix.ps1` | frontend compile + release Rust + Shell + MakeAppx; `build-test-final.log`, `build-store-final.log` |
| `node scripts/verify-msix-ui.mjs` | language switch, retained project, keyboard multi-select, full license text, English structured error, disabled/re-enabled autosave; `ui-report.json` |
| actual UI screenshots | `output/verification/msix/app-ja.png`, `app-en.png`; actual WebView2, synthetic PDF |

The first language-switch UI test exposed a missing interpolation argument and was corrected. A script fixture initially used a forbidden slash in an output group name; rejection was expected and the fixture was corrected. Repeatable keyboard test now normalizes selection before checking toggles. Shell examples initially referenced the removed fixed CLSID; changed to the channel-aware accessor and tests passed.

## Artifact identity
Final Store candidate: `C:/Development/projects/PDF-toolkit/output/msix/Store/KoharuPDF_1.0.0.0_x64.msix`, 15,892,101 bytes, version 1.0.0.0, unsigned. SHA256: `EFA05B0F7CBD35A73540FC05206A403488B6237C32E80402653E8E181E67C4A3`.

Final Test package: `C:/Development/projects/PDF-toolkit/output/msix/Test/KoharuPDF_1.0.0.0_x64.msix`, 15,876,436 bytes, unsigned. SHA256: `C58C78063C8314D0CEB0A79B2F6E08DE88D29406BCD11127D3838CBBBFD1877C`.

See `output/msix/Test/artifact.json` and `output/msix/Store/artifact.json` for the exact path, size, version, channel and SHA256. Test uses KoharuPDF.Verification, Store uses DailyAILab.KoharuPDF. Both currently unsigned. Store signing has not been performed locally; no certificate trust changes made.

Run the independent local preview with `powershell -NoProfile -File scripts/start-msix-test.ps1`. It starts the staged executable without installing MSIX, using `KoharuPDF.Verification` user data. This is suitable for local feature review, not package lifecycle certification.

## Release blockers / not tested
Signed installation/activation, actual packaged COM/spool access, Explorer 2/20/100 selection, package updates while Shell is loaded, uninstall/reinstall, NSIS coexistence and live migration, clean Windows/Office absence, WebView2 absent/offline boot, Narrator and 100/150/200% display settings, WACK. SDK presence and MakeAppx success do not substitute for these results.

No Store upload, submission or publication. Public support/privacy URLs and pricing/markets remain owner inputs.
