# Compact reader and independent file tabs

Verified locally on 2026-11-02, branch `codex/viewer-text-save`, app version 0.2.1. Compact-reader checkpoints: `d6c8ee1` and `1d0c4f2`; the independent tab extension follows that checkpoint.

## Delivered behavior

- One compact reading toolbar and a short filename tab strip. Measured reading chrome is 79.94px including tabs, compared with the previous 200.74px. The wide document sidebar and footer are hidden in View; project/group and advanced commands remain in the overflow menu.
- A 44px page rail can be hidden, with its visibility remembered. Focus Reading hides the toolbar, tabs and rail; its exit control and Escape restore them.
- Ctrl+wheel zooms the PDF around the pointer without scaling the application UI. Ordinary wheel scrolling is unchanged. Fit, resizing, navigation changes and mixed page orientations retain the reading anchor. Raster work is debounced and the image cache is bounded.
- Separate opened PDF/project tabs preserve edits, undo, mode, reading position, save bindings and in-memory passwords. Open, file drop and Windows activation select/open independent files. Reopening an existing bound path selects its tab. Ctrl+Tab/Shift+Ctrl+Tab switch tabs; Ctrl+W closes the current tab.
- Each dirty tab has Save/Discard/Cancel and its own recovery archive. Window close resolves all dirty tabs. Cancelled close leaves previous discard decisions unapplied. A save remains tied to its originating tab even if the active file changes. Restart recovery restores every dirty file.
- The Default PDF app command opens Windows Default Apps settings and explains selecting `.pdf` and Koharu PDF. Existing installer registration supplies OpenWith support; Windows remains responsible for the user's default choice.

## Verification

| Check | Result |
| --- | --- |
| `cargo test --workspace` | 107 passed; one previously ignored compression benchmark remains ignored in this run |
| Shell-bridge tests | 3 passed, including application-channel isolation |
| `node --test scripts/test-*.mjs` | 21 passed |
| Frontend release build and isolated Tauri release executable | Passed |
| `cargo fmt --all -- --check`, Clippy with warnings denied, `git diff --check` | Passed |
| Existing four-script text/edit/save/font/recovery/100-page reader suite | Passed on the new reader channel |
| Compact reader and five edge regressions | Passed in the native desktop app |
| Independent tab switching, saving and close cancellation | Passed |
| Actual process restart with two edited files | Both recovered with independent edits; discarding one preserved the other |
| Drop while editing | Opened a new tab and left the first project's contents unchanged |
| Window close with Discard for both dirty tabs | Window closed and both recovery archives were removed |
| Windows Default Apps action | Launched actual settings action; `.pdf` UserChoice unchanged |

Desktop checks use the real WebView2 executable and synthetic PDFs only. They cover Japanese/English labels, accessible control names, emulated 100/150/200% scales, pointer anchors, mixed orientations, native render counts during wheel bursts, page deletion, text drafts, direct Save, Save As and second-instance activation. Native session tests also cover protected files, failed opens, stale save targeting, renamed destinations, empty-tab undo/recovery, and legacy recovery compatibility.

Two separate fresh reviews covered the compact reader and the later tab extension. All actionable findings were reproduced and fixed: stale page anchors, mixed-fit zoom direction, redundant raster work, compact labels/localization, saves targeting a changed active file, unsafe Save-and-close discard, Edit-mode drops merging, emptied tabs disappearing, stale Save As labels, and window-close discard leaving recovery data. Regression tests observed failure before the corresponding fixes.

## Reproduction and preview

Run `powershell -NoProfile -File scripts/test-reader-ui.ps1 -Build`. This creates synthetic inputs, builds the separate reader-test executable, runs the desktop suites, simulates process loss/recovery, and finishes with a real window-close check. It requires the existing Node/Rust environment, Python and PyMuPDF. Omit `-Build` to use the staged executable. The scripts check the isolated app identity before mutations.

The local preview is `output/verification/reader/app/pdf-toolkit.exe`. Its identity is `lab.dailyai.pdf-toolkit.reader.verification`; data is confined to `%LOCALAPPDATA%/KoharuPDF.ReaderVerification`. Reports and screenshots are under ignored `output/verification/reader`. Preview reset stops only that executable and removes only its owned recovery files; it does not touch the older viewer-test app or installed production app.

This is a local development build. No new installer/MSIX acceptance, certificate trust, Store submission or production default selection was performed for this UI change. The prior release gates in `viewer-text-save.md` still apply. Manual Narrator and physical high-DPI testing remain release checks; automated accessibility-tree and emulated-scale tests passed.
