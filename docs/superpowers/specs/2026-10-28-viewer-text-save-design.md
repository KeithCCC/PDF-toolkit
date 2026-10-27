# Koharu PDF viewer, text editing and direct saving design

Date: 2026-10-28 (Asia/Tokyo)

Status: product direction approved in chat; engineering design for review. Implementation has not started.

Koharu PDF will open PDFs for reading by default, expose its existing editing tools on demand, support changing existing text and adding formatted text boxes, and save ordinary PDF changes without the export wizard.

## Agreed product direction

- Opening a PDF from Windows enters View mode; switching to Edit exposes the existing features.
- Text editing includes both existing PDF text and new formatted text boxes.
- Font family, font size, bold and italic are required. Underline, text color and alignment are proposed related controls.
- Ctrl+S updates the opened PDF. Save As creates a copy. A newly merged document chooses a destination on its first save.
- OCR is outside this release. Image-only scans remain viewable and accept new text boxes, but their photographed text cannot be changed as native text.
- The current request covers evaluation and planning; building the feature is a subsequent step.

## Baseline and constraints

`git pull --ff-only` on branch `link` reported Already up to date. HEAD is `8ff920b`; substantial later development remains uncommitted. Preserve that work. Do not reset, stash automatically, or commit it as part of this planning task.

The app uses Tauri 2, TypeScript, Rust, pdfium-render 0.9.4, the pinned PDFium DLL and lopdf 0.45. The current app version is 0.2.1. NSIS and MSIX packaging already exist. Keep processing local and support Japanese and English.

Current behavior relevant to this change:

- `src/main.ts` primarily renders a page-organizing workspace. Its page preview is a comment-editing dialog, rather than a document reader.
- `Engine::import_checked` in `crates/core/src/pdf.rs` requires assembly and annotation permissions and reconstructs the input by copying pages. A viewer must not use this as its read-only opening path.
- Startup and second-instance arguments currently go to `merge_queue::receive`, which only understands `--merge-request <id>`.
- `scripts/msix-common.ps1` declares the Explorer merge command but no PDF open association. NSIS hooks likewise focus on merging.
- Export is settings, prepare, comparison/confirmation, destination directory, and possibly conflict confirmation. `storage::write_file` rejects replacement of every input file.
- Project/Undo snapshots contain page order, rotation, comments and output settings, but no native text edits or new content text boxes. One dirty flag currently combines multiple concerns.

## Approaches

| Approach | Benefits | Costs and limitations | Decision |
|---|---|---|---|
| Extend the current engine with native text operations | Reuses the local Rust/Tauri stack, keeps actual searchable PDF text, and shares rendering/export logic | Text grouping, fonts, Japanese encoding and document preservation require a feasibility checkpoint | Recommended engineering approach |
| Add a commercial PDF editing SDK | Candidate for broader document and font support | Introduces licensing, distribution and integration decisions; requires a separate evaluation | Alternative if the native checkpoint fails agreed acceptance cases |
| Cover old text with shapes and place replacement text above it | Easier visual implementation | Can retain the original searchable text and obscure backgrounds; does not deliver true existing-text editing | Rejected as an automatic substitute |

The user approved both text-editing capabilities and conventional Save behavior. The native-engine choice is an engineering recommendation, not a confirmed feasibility result. If it cannot support the baseline below, report the failed cases and choices before broad implementation; do not silently replace native edits with white rectangles or an SDK purchase.

## Mode and document lifecycle

### View mode

PDF Open, drag onto an empty app, and Windows file activation default to View. Launch without a file shows a simple Open PDF entry point. Explicit Open Project and Explorer Merge enter the editing workspace.

The reader displays a scrollable document, optional thumbnail sidebar, page number/navigation, zoom, fit page, fit width and an Edit button. Render visible pages on demand, cap the raster cache, and cancel stale requests. Reading-mode text selection/copy, full-document search and printing are later features unless separately requested. Text inspection/hit geometry is required for Edit text, but selectable text over every reader page must not delay the viewer/direct-save milestone. This is an engineering scope choice because the user requested viewing, not these additional reader tools.

Viewing opens original bytes without reconstructing the PDF, changing dirty state, or writing decrypted recovery data. Authentication is still required for password-protected viewing. Assembly, annotation or content-modification restrictions must not prevent permitted viewing. Detect permissions by operation when entering editing.

View mode cannot mutate content through hidden shortcuts, drag/drop, queued commands or direct IPC. The backend enforces the same rule as the UI. Returning to View after edits shows the current working document, not the old on-disk version. It retains the selected page and zoom.

### One active workspace

For this release retain one active workspace, with one active output group/document. Multiple-document tabs and multiple editing windows are outside scope. Opening another PDF offers Save / Discard / Cancel if needed; it does not silently append it or replace pending edits. An explicit Add PDF action retains the existing import/merge workflow in Edit mode.

Activation requests are queued until the UI is ready and the current operation finishes. Register the event listener before draining queued requests. Ordinary file activation and merge requests have separate types. Preserve paths containing spaces and Japanese characters as single arguments, reject unsupported arguments, and keep Test/Store/desktop channels isolated.

Closing or opening a different workspace checks unsaved PDF content and unsaved project-only state separately. Saving one group must not mark other groups saved. A cancelled or failed save keeps edits and Undo available.

A standalone PDF workspace does not acquire a mandatory Save Project obligation through ordinary PDF edits. After saving all changed PDF outputs, closing is prompt-free; an optional project save remains available. Project dirty prompts apply when the user explicitly opened or saved a `.pdftk` workspace and changed project state. A project save never implies its PDF outputs were written, and a PDF save never implies an explicitly opened project's layout was saved. This resolves the existing single-dirty-flag behavior without retaining extra prompts in ordinary use.

When multiple groups are unsaved, the transition dialog lists them and offers Save All / Discard All / Cancel. Save All saves each dirty output, requesting a filename only where needed, and resolves an explicitly bound project separately. Cancellation/failure partway through keeps the workspace and pending open request; completed saves stay completed, remaining groups stay dirty. The next attempt shows only remaining unsaved work. These are engineering defaults for the existing multi-group model.

## Edit mode and text tools

Edit has three clear tool choices: Organize pages (current tools), Edit text, and Add text. Existing comments remain a distinct annotation tool. Text controls appear for a selected text region or box.

### Existing text

Clicking a supported text region shows its bounds and editable text. The engine identifies actual page text objects and their transforms, not OCR results. It may group adjacent runs into a convenient editing region only when their order and layout can be reconstructed unambiguously. Preserve mixed-style spans when text is unchanged; formatting applies to the selected span or the entire selected region explicitly.

The initial baseline is horizontal English/Japanese text, common TrueType/OpenType fonts, and simple text regions on ordinary or rotated pages. A replacement removes/replaces the original content objects, preserves unaffected objects and backgrounds, remains selectable/searchable, and regenerates content. It must not leave the original string underneath a visual patch.

Position is preserved. New content wraps inside the selected region where supported; overflow is shown explicitly and can be resolved by resizing the region or reducing font size. Never silently clip, shrink text, or move surrounding paragraphs. Complex vertical writing, outlined letters, ambiguous overlapping fragments, clipping-heavy content and unsupported Form XObject transforms may be read-only with a specific explanation. Do not describe this as Word-style paragraph reflow.

### New text boxes

Click or drag to create a box; type text; move/resize it; apply styles; delete it. Use actual PDF text, not the existing rasterized comment appearance. Support multiple lines and left/center/right alignment. Saved boxes remain editable in Koharu, and other readers can display/select their text.

Reopening the PDF alone must recover each Koharu box's stable ID, text/spans, bounds, wrapping and styling from versioned PDF metadata tied to the actual content objects. Metadata is descriptive of already-applied content, never a command to reapply it. Validate referenced object content/geometry against a stored fingerprint; if another app changed or removed it, ignore the stale box metadata and inspect the remaining native text normally. Do not reconstruct or duplicate a box from stale metadata. The metadata encoding and object association are chosen in the checkpoint; this round-trip behavior is required.

### Fonts

Expose a bundled, licensed fallback family plus compatible installed families and actual available style faces. The font service identifies coverage, embedding restrictions and supported font-file formats. A family change embeds a suitable permitted font; do not assume an embedded subset contains newly typed glyphs.

Use real bold/italic faces where available. Disable unavailable styles with an explanation instead of silently faking them. Resolve a Japanese fallback explicitly and preview it before applying. Font family, face, size, color and baseline/transform must match between editing, thumbnail, viewer and saved PDF. Underline is a vector decoration attached to the text edit.

Fonts needed to restore a project are stored in its source/resource bundle only when redistribution rights allow it. Otherwise the project records the family and unresolved-font state and asks for a replacement. Passwords are never serialized. The feasibility checkpoint must settle the font implementation and retained-edit metadata before the production text model is locked.

### Persistence and history

Keep original source bytes immutable. Represent text changes as per-page operations against a source fingerprint plus stable object identifiers, and additions as stable box IDs. Preview and output use the same operation application code. Copying a page gives its text boxes independent IDs; moving preserves IDs; replacing a source invalidates locators explicitly.

Undo/Redo snapshots include operations and boxes. Bump project format from v3 to v4, read v1/v2/v3 with empty text edits, and reject unsupported future versions. Persist validated locators, text runs, geometry, resource references and output destinations/fingerprints. Recovery restores edits and dirty state but never blindly authorizes overwriting an on-disk source that changed since the recovery snapshot.

## Direct PDF saving

### Ordinary actions

| Action | Behavior | Destination steps |
|---|---|---|
| Save / Ctrl+S on an opened, writable PDF | Validate and atomically update its bound destination | None in the normal case |
| Save As / Ctrl+Shift+S | Native filename dialog, then validated save; new path becomes that group's destination | One dialog |
| Save on merged/new/extracted output | Native filename dialog, then validated save | One dialog on first save |
| Advanced Export | Existing settings, comparison, size targets, passwords, batch groups and Office formats | Explicit advanced workflow |
| Save Project | Preserve editable workspace as `.pdftk`, separately from PDF Save | Existing project workflow |

The active group receives Save. Multiple output groups remain independently saveable, and Advanced Export retains batch behavior. Every merge/extract/split output receives an unbound destination even if it inherits a group ID or a source name. Ordinary Save uses the group's saved PDF settings and includes comments, text changes and decorations; its default for a new group is no lossy compression and no new protection. Opening a protected original does not silently adopt an unprotected output default.

The comparison screen becomes optional for ordinary PDF saves. Necessary prompts remain for unavailable encryption credentials, an unmet target, a changed destination, explicit overwrite conflicts, a read-only path or a materially unsupported document feature. Reuse generated candidate bytes while resolving a prompt; the confirmed bytes must be the bytes written.

### Document preservation

Single-document saves should modify the original document structure where possible. Preserve document-level information and behavior such as outlines, metadata, links and supported forms; the current page-copy exporter is not adequate evidence of this. The checkpoint includes representative files and compares the saved result. For unsupported preservation cases, block in-place replacement and explain the specific issue; offer a clearly described Save As when meaningful. Do not silently flatten forms or discard outlines on Ctrl+S.

Signed PDFs remain viewable; editing invalidates existing signatures. Explain that when entering Edit and require Save As for the changed document in this first release. This is an engineering scope choice; digital-signature editing/preservation is not included.

For password-protected documents preserve protection and restrictions on an in-place save. Hold credentials only in memory. Request them again when required. If equivalent protection cannot be reproduced with the current engine, block in-place Save and offer Advanced Export with explicit protection choices; never silently write a decrypted replacement. Check content-modification permission for text independently from page assembly and annotations.

### Reliable replacement

Bind each destination to a workspace/group ID, canonical path, file identity and a cryptographic fingerprint captured at open or last successful save. Compare the file again before replacement; if it changed externally, offer Save As or explicit replacement rather than overwriting silently.

Generate to a same-directory temporary file, verify the exact final bytes with the engine, flush, and perform Windows atomic replacement. Handle locks, permission failures, disk-full and cancellation without truncating the destination. Alias handling includes hard links/reparse points and path case; unsupported replacement configurations must fail clearly. Keep legacy batch export's prohibition on overwriting input files. Introduce a separate narrowly authorized direct-save API instead of globally bypassing `write_file` checks.

After success update the bound destination fingerprint and saved-content digest. Keep the in-memory source/operation model and Undo history intact; reopening the PDF is not required to continue editing. Undo back to the saved state clears the PDF dirty marker. PDF saving does not clear unsaved project-only settings or other output groups. Save As must not introduce duplicated text when saving again.

## Delivery order and evaluation gates

1. Establish a reproducible baseline from the complete working tree, with a deliberate source checkpoint at implementation time.
2. Run a limited technical checkpoint: native English/Japanese replacement and formatted additions, font embedding, direct-save preservation/encryption, reopen and undo. Record evidence against the pinned DLL. A failed baseline case triggers a scoped decision, not a claim of complete text editing.
3. Implement document lifecycle, permissions and destination/save-state model.
4. Deliver View mode and safe mode transitions, then ordinary startup/second-instance PDF opening.
5. Deliver direct Save and Save As independently of text editing, including merge destinations.
6. Deliver fonts, native edits and new boxes, project v4 and history; connect the editing UI.
7. Register and verify Windows file associations in installed NSIS and MSIX builds. Finalize bilingual help and listing claims.

Viewer and saving can be evaluated as a useful intermediate milestone. Release of both text features depends on the native checkpoint; neither is silently dropped if the other passes.

## Acceptance examples

- Double-click a 100-page PDF with Koharu closed, then another with Koharu running. Both use View mode, preserve path characters, and respect unsaved changes. Viewing alone creates no edits/recovery copy.
- Open a viewable PDF that disallows editing; read it normally; Edit tools explain their individual restrictions.
- Rotate a page, press Ctrl+S, and reopen: orientation is retained without settings/comparison/destination prompts in the normal case.
- Merge two PDFs, press Ctrl+S, choose `combined.pdf` once, edit again and save directly. Neither input is overwritten.
- Change English and Japanese existing text and add formatted multiline boxes; save, reopen in Koharu and an independent reader, verify text extraction and appearance. Original replacement strings are absent from extraction.
- Repeat edits with a rotated/cropped page, font substitution, unavailable glyph/style and multiple output groups. Unsupported cases remain unchanged and report why.
- Save As, then Save, Undo and Redo, close/recover, and save again without doubling text or clearing another group's dirty state. Reopen the PDF alone and recover the complete new-box layout/style; stale metadata after external editing does not restore old content.
- Rotate and save a standalone PDF, then close it without a Save Project prompt. Open another file with several dirty groups, cancel midway through Save All and retain the workspace, unsaved groups and pending request.
- Simulate externally modified, locked and unwritable destinations and cancelled generation; original bytes remain intact and edits remain unsaved.
- Protected PDF saving retains encryption, and signed-document changes require Save As. Open Project v1/v2/v3 and round-trip v4.

## Sources

- Existing implementation: `src/main.ts`, `src-tauri/src/main.rs`, `src-tauri/src/merge_queue.rs`, `crates/core/src/pdf.rs`, `crates/core/src/storage.rs`, `crates/core/src/model.rs`, `scripts/msix-common.ps1`, `src-tauri/windows/hooks.nsh`.
- [PDFium text editing and font APIs](https://pdfium.googlesource.com/pdfium/+/refs/heads/main/public/fpdf_edit.h). API availability in current upstream is not proof of behavior in the pinned DLL.
- [Microsoft packaged desktop file associations](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/desktop-to-uwp-extensions#associate-your-packaged-application-with-a-set-of-file-types).

Detailed task interfaces and verification commands belong in the linked implementation plan. Exact font-service dependencies, content-object grouping rules and document-preservation coverage are outputs of the first technical checkpoint. No dependable completion estimate is assigned before those results exist.
