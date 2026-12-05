# Viewer, text editing and direct Save verification

Implementation branch: `codex/viewer-text-save`. Baseline checkpoint: `8896bee5cd72a0e52a0f1b9dc14e24fdaf9e9fb2`.

Final local verification: 100 Rust workspace tests, 3 shell-bridge tests, 10 Node tests, frontend release build, formatting, Clippy with warnings denied, and MSIX manifest validation passed. The normally ignored 100-page benchmark also passed when run explicitly. The four-script Windows UI suite and the final NSIS install/activation/repair/uninstall test passed after the review fixes.

Test artifacts (ignored build output):

| Artifact | SHA256 |
| --- | --- |
| `output/verification/viewer/Koharu-PDF-viewer-text-save-test.exe` | `7AD170AF6E1E0DCB6FA4620606AB77F130F74A34C52C7CAB9C46051A07BD8386` |
| `output/msix/Test/KoharuPDF_1.0.0.0_x64.msix` (unsigned) | `06088EF158E37F5948634FC13BDC39C4C01BD408649D115E8B4642C0EEB2FFFF` |

## Behavior

- PDFs opened from Windows or Open PDF start in View. Edit initializes the working representation only when needed. Existing page tools remain available in Edit.
- Edit Text replaces supported native text objects; Add Text creates searchable PDF text. Font family, size, real bold/italic faces, underline, color, alignment, multiline layout and box geometry are supported. Saved Koharu boxes can be edited after reopening the PDF alone.
- Save PDF / Ctrl+S replaces the bound PDF directly. Save As chooses and binds a copy. New and merged outputs request a destination once. PDF save state and optional project save state are independent.
- Save validates the exact candidate and checks destination identity/content. External changes, hard links, reparse points, unavailable fonts, unsupported styles, overflow and locked files produce explicit errors.
- Missing project fonts can be replaced explicitly using the text editor's replacement control. Replacement uses the selected regular face for all unavailable-font edits and validates the complete result before changing the project.

## Verified

Automated Rust tests exercise document capabilities and save state, real native English/Japanese text, original-text removal, box reopening, source transforms, real font metrics, storage compatibility, Windows file replacement/locking/conflicts, protected viewing and copies, legacy passwords, forms, links and bookmarks. Review regressions cover cancellation, signed-copy policy, stale box placement, project font recovery, protected-view project save and decoration parity.

WebView2 integration tests exercise the actual isolated Windows executable:

- Default View, mode switch, read-only mutation rejection, no recovery from merely viewing.
- Rotate and direct Save without export/settings/destination dialogs; Ctrl+S for text changes.
- Native English formatting and searchable Japanese additions; PDF-only reopen and subsequent editing.
- Save As binding, preserving the input; real second-instance activation queued behind a dialog.
- 100-page mixed portrait/landscape reader, image-cache bounds, keyboard page navigation and accessible controls at emulated 100%, 150% and 200% display scales.
- Valid text drafts retained across region selection and close; invalid input keeps the editor open; Escape cancels the draft.
- Missing-font project preview and explicit font replacement across multiple pages, including atomic rejection of a replacement without the required Japanese glyphs.

An isolated NSIS install test verifies owned OpenWith registration, correctly quoted Japanese/spaced paths, actual Windows ShellExecute activation, update/repair and uninstall, with the default PDF application unchanged. This is an OpenWith-handler test; it does not temporarily change the user's default to simulate default double-click.

MakeAppx successfully validates and builds the separate `KoharuPDF.Verification` MSIX package. Dependency notices were regenerated and confirmed unchanged because the new direct dependencies were already present at the same locked versions.

The explicit 100-page synthetic scan benchmark passed: 117,259,716 input bytes to 32,106,221 output bytes, three attempts, 167.04 seconds of preparation. This is a synthetic compression benchmark, not a performance guarantee for arbitrary PDFs.

## Limits and remaining release gates

- OCR, image-only scanned text editing, vertical text, clipping, transparent text and complex/nonuniform text transforms are outside the supported native-editing scope. Add Text remains available. Unavailable original fonts require explicit replacement.
- Protected-original edits and legacy normalization fallbacks require Advanced Export. Signed edits require a different filename. Unmodified View-mode copies preserve exact original bytes and their signature/protection safeguards.
- Full original document structures are preserved on the validated single-source path. Merging/splitting interactive forms requires a separate export review.
- There is a small optimistic-concurrency interval between releasing the Windows target lock and atomic replacement; Windows does not offer an identity-conditional ReplaceFile operation.
- Installed MSIX activation and WACK remain pending temporary certificate-trust approval. No certificate was trusted, no production package was installed, and nothing was submitted to the Store.
- Manual Narrator, physical high-DPI monitors, offline startup and Office-present/absent combinations still need release acceptance. Automated accessibility-tree and emulated-scale checks do not replace those checks.

Logs, screenshots, synthetic PDFs and JSON reports are under ignored `output/verification/`. Run `powershell -NoProfile -File scripts/test-viewer-ui.ps1 -Build` to create fixtures, build the dedicated preview and run all four UI scripts. It requires the existing Node/Rust build environment, Python and PyMuPDF. The scripts refuse a production app identity.

## Independent review

A fresh-context review identified nine issues: draft loss, ignored cancellation, stale saved-box placement, lost signed-copy safeguards, protected View project initialization, missing-font portability, silent font substitution, nonuniform text transforms and missing viewer decorations. All were accepted and fixed with regression tests. Retesting additionally found native replacement ID reuse; IDs are now unique across saved generations and the selection regression passes. The review's broader PDF-corpus and installed-MSIX/accessibility limitations remain covered by the release gates above.

## On-page text editing, December 2026

The Windows reader acceptance suite clicks the PDF surface and enters text through WebView2. It checks that selecting a printed heading on a colored image removes its old ink while preserving background pixels, that a nearby second line remains selectable, and that an existing heading plus two new Japanese/Latin lines survive Ctrl+S and reopening. The visible SVG line origins are transformed into page points and compared with text origins from PyMuPDF. The allowed difference is one PDF point on each axis. The document-modes test repeats the comparison on a page with a nonzero CropBox origin and 90° rotation.

Run the desktop checks with `powershell -NoProfile -File scripts/test-reader-ui.ps1 -Build`. The editing and applied views are captured in `output/verification/reader/02-inline-replacement.png`, `03-inline-japanese.png` and `03-japanese-addition.png`. The Chromium viewer-first checks exercise inline typing, Undo, native selection in an overflowing textarea, End/Home at a soft wrap, guide dismissal and suppression of late input during a pending commit. Native composition tests exercise uncommitted Japanese input and Ctrl+S; candidate-window placement requires observing the Windows IME.
