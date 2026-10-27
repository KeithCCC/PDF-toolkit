# Koharu PDF Viewer, Text Editing and Direct Save Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Execution method is an engineering proposal; no implementation is authorized by this planning document alone.

**Goal:** Open PDFs in View mode, switch into the existing editor, edit native text and add formatted text boxes, and save ordinary PDF changes directly.

**Architecture:** Retain Rust/Tauri, PDFium and lopdf. Introduce a backend-owned document lifecycle, per-output saved state, a read-only original-byte rendering path, and one shared content-operation pipeline for preview and save. Keep direct replacement separate from the existing batch exporter and gate production text editing on a limited technical checkpoint.

**Tech Stack:** Existing Tauri 2, TypeScript, Rust, pdfium-render 0.9.4, pinned PDFium DLL, lopdf 0.45, Node tests, Windows NSIS and MSIX. Font discovery dependencies are selected in Task 1.

**Spec:** [Viewer, text editing and direct saving design](../specs/2026-10-28-viewer-text-save-design.md)

**Status:** Implementation and testing authorized in conversation. Tasks 1–8 are implemented and locally verified, including the independent review's regression fixes. Task 9 is partially verified: final NSIS install/activation/repair/uninstall and unsigned MSIX packaging pass; installed MSIX, WACK and the manual release matrix remain pending. See [verification results and supported limits](../../verification/viewer-text-save.md). The detailed checkboxes below preserve the original engineering checklist; the verification report records the actual implemented tests and remaining gates.

## Global Constraints

- Opening a PDF from Windows enters View mode; switching to Edit exposes the existing features.
- Text editing includes both existing PDF text and new formatted text boxes.
- Font family, font size, bold and italic are required. Underline, text color and alignment are proposed related controls.
- Ctrl+S updates the opened PDF. Save As creates a copy. A newly merged document chooses a destination on its first save.
- OCR is outside this release. Image-only scans remain viewable and accept new text boxes, but their photographed text cannot be changed as native text.
- Keep processing local and support Japanese and English.
- Preserve all pre-existing uncommitted changes; do not reset, auto-stash, change user trust stores or publish packages during this work.
- No automatic SDK purchase, cloud document processing, white-rectangle replacement, lossy compression, signature-preservation claim, or plaintext replacement of a protected original.

## Review Focus

1. An open request arriving during startup, recovery prompts or another operation must be retained and must not replace unsaved work: Tasks 2 and 4.
2. Saving one group, Undo after saving, or saving a merged group must not bind or clear another document incorrectly: Tasks 2 and 5.
3. External file changes, aliased paths, locks or a failed replacement must not destroy the original: Task 5.
4. Subset Japanese fonts, unsupported style faces and ambiguous text objects must produce explicit supported/unsupported behavior without silent substitution or retained searchable originals: Tasks 1, 6 and 8.
5. Save As followed by Save, project recovery or PDF reopen must not apply a text operation twice or drop protection/document-level information: Tasks 1, 5, 7 and 9.

## Order and file responsibilities

Task 1 is the stop/go checkpoint. Tasks 2–5 deliver the viewer/direct-save milestone. Tasks 6–8 deliver both text capabilities. Task 9 completes installed-package validation.

| Files | Responsibility |
|---|---|
| `crates/core/src/document.rs`, `text.rs`, `fonts.rs` | Document capabilities and preservation; text inspection/application; eligible fonts and embedding |
| `crates/core/src/model.rs`, `pdf.rs`, `storage.rs` | Serializable per-page edit model, shared engine entry points, project v4 and atomic persistence |
| `src-tauri/src/documents.rs`, `activation.rs`, `save.rs` | Workspace mode/save state, open-request queue, narrow direct-save orchestration |
| `src-tauri/src/main.rs` | Delegate new IPC to focused modules; retain existing commands |
| `src/viewer.ts`, `document.ts`, `save.ts`, `text-editor.ts` | Reader, typed UI state, direct-save UI and text interaction |
| `src/main.ts`, `style.css`, `i18n/catalog.ts`, `settings.ts` | Integrate modes/actions, styles, bilingual help and shortcuts |
| `src-tauri/tauri.conf.json`, `windows/hooks.nsh`, `scripts/msix-common.ps1` | Install-time open associations alongside existing merge integration |
| `crates/core/tests/`, `scripts/test-*.mjs`, `scripts/verify-*.mjs` | Unit/integration, isolated WebView2 and installed Windows acceptance evidence |

The API names below are proposed project interfaces, not claims about upstream PDFium APIs. Task 1 must confirm the engine calls needed to implement them. Changes to the agreed supported cases require updating the spec before proceeding.

### Task 1: Resolve text and document-preservation feasibility

**Files:** Create `crates/core/examples/probe_text_editing.rs`, `crates/core/tests/fixtures/text-editing/README.md`, `docs/text-editing-feasibility.md`; store generated evidence under ignored `output/verification/text-editing/`.

**Interfaces:** Consumes the pinned `Engine` and DLL. Produces an evidence table, the supported-text classifier, font-loading/dependency choice, object-locator strategy and same-document output strategy used by later tasks.

- [ ] Record `git status`, `git rev-parse HEAD`, DLL hash, Rust/Node versions and baseline checks below. Establish a deliberate reproducible checkpoint including existing required work before creating an implementation branch. Never create a worktree from the old HEAD and assume it contains the uncommitted app.
- [ ] Prepare synthetic English, Japanese, multiline, mixed-style and cropped/rotated PDFs, plus image-only, subset-font, overlapping text and Form XObject cases. Include documents with bookmarks, internal links, metadata, AcroForm fields, permission restrictions and an open password. Record exact fixtures and expected visible/extracted text.
- [ ] Build a bounded probe that replaces existing content text, changes font/size/bold/italic, adds an actual multiline text box and saves/reopens through the pinned engine. Test normal/bold/italic faces, Japanese fallback and fonts missing a required glyph. No production UI or dependencies beyond the probe's needs.
- [ ] Verify in an independent reader/text extractor that old replaced strings are absent from extraction, new text is selectable, unaffected vector/image/background content is retained, and styles/geometry survive rotation and reopen. Compare before/after renders. Do not use glyph extraction alone as appearance verification.
- [ ] Test same-document saving for bookmarks, links, metadata and form field values/behavior. Establish which page operations preserve their targets. Verify encrypted output still requires a password and retains restrictions. Record unsupported cases rather than silently dropping information.
- [ ] Record versioned PDF metadata for complete saved-box identity, spans/style, bounds and wrapping, bound to content objects/fingerprints. Reopen the PDF alone to restore those properties; invalidate metadata after external content changes rather than replaying it. Also settle font-resource persistence and stable locators across edits/copies. Pin test assertions and upstream calls in the feasibility report.
- [ ] **Stop/go:** proceed only when horizontal English/Japanese replacement and additions, real style faces, round-trip editing and required preservation cases pass. If the checkpoint fails, show the failed cases and tradeoffs to the user; revise scope/engine together. Do not call partial results complete or switch SDKs silently.

Baseline verification: `cargo test --workspace --locked`; `cargo test --manifest-path crates/shell-bridge/Cargo.toml --locked`; `node --experimental-strip-types --test scripts/test-i18n.mjs scripts/test-output.mjs scripts/test-recovery.mjs`; `npm run build`; `powershell -NoProfile -File scripts/test-msix.ps1`. Record environmental failures separately from test failures. Build a probe with `cargo run -p pdf-toolkit-core --example probe_text_editing` once its source exists. No fixed delivery estimate until this task finishes.

### Task 2: Add mode, capability and independent save-state models

**Files:** Create `crates/core/src/document.rs`, `src-tauri/src/documents.rs`, `src/document.ts`, `crates/core/tests/document.rs`, `scripts/test-document.mjs`; modify `crates/core/src/lib.rs`, `src-tauri/src/main.rs`, `src/merge.ts` as needed.

**Interfaces:** Produce Rust `DocumentMode::{View, Edit}`, `DocumentCapabilities { view, copy_text, assemble, annotate, modify_text }`, `DestinationBinding { canonical_path, file_identity, fingerprint }` and per-group `OutputDocumentState { group_id, destination, saved_content_digest }`. Produce `WorkspaceDocumentState` carrying mode, active group and per-group states. `documents::set_mode(session, mode)` validates transitions; `documents::can_mutate(session, operation)` classifies backend operations. JSON snapshot adds `document` while preserving existing fields. UI types mirror the JSON casing explicitly.

- [ ] Write failing tests `view_mode_rejects_mutations_but_allows_render`, `operation_permissions_are_independent`, `undo_to_saved_content_clears_only_that_group`, `merge_split_and_extract_clear_output_binding`, `project_save_does_not_mark_pdfs_saved`, and `standalone_pdf_close_after_save_has_no_project_prompt`. Assert comments/text/rotation/settings participate in the relevant digest, and mode/page/zoom do not.
- [ ] Run `cargo test -p pdf-toolkit-core --test document --locked` and `cargo test -p pdf-toolkit --locked`; confirm failures identify absent behavior.
- [ ] Implement capabilities, content digests and lifecycle rules, including standalone versus explicitly bound `.pdftk` workspace state. Standalone PDF edits do not create a mandatory project-save obligation. Retain the legacy dirty field only as compatibility data while switching close/open prompts to explicit PDF/project state. Keep saved content state independent of the 60-entry Undo buffer so history pruning does not make saved-state comparison incorrect.
- [ ] Route every mutating backend operation, including Undo/Redo and merge acceptance, through mode/capability validation. View-to-Edit creates a permitted working representation lazily. Failed transitions leave original bytes/state intact.
- [ ] Add UI-state tests `opening_another_document_requires_resolution` and `opening_same_path_does_not_reset_edits`; assert pending activation is not consumed on Cancel. Run `node --experimental-strip-types --test scripts/test-document.mjs` and the Rust checks above; all must pass.
- [ ] Review and commit only the intended implementation diff with a clear baseline distinction.

### Task 3: Deliver the reader and mode switch

**Files:** Create `src/viewer.ts`, `crates/core/tests/viewer.rs`, `scripts/test-viewer.mjs`; modify `crates/core/src/document.rs`, `crates/core/src/pdf.rs`, `src-tauri/src/documents.rs`, `src-tauri/src/main.rs`, `src/main.ts`, `src/style.css`, `src/i18n/catalog.ts`.

**Interfaces:** Add `Engine::inspect_document(bytes: &[u8], password: Option<&str>) -> Result<DocumentInfo>` and `Engine::render_document_page(bytes: &[u8], password: Option<&str>, index: u16, width: i32) -> Result<Vec<u8>>`. `DocumentInfo` includes page geometries, capabilities, protection/signature indicators and checkpoint-defined preservation status. Add IPC `open_document`, `set_mode` and `render_document_page`; open returns the complete snapshot. `viewer::mountViewer(host, context)` consumes document state and asynchronous page rendering and returns `{ update, dispose }`.

- [ ] Write tests `view_restricted_pdf_without_import`, `viewing_does_not_dirty_or_write_recovery`, `wrong_password_leaves_current_document_intact`, `mode_switch_preserves_page_zoom_and_edits`, and `stale_render_is_not_displayed_after_document_switch`.
- [ ] Confirm failure with `cargo test -p pdf-toolkit-core --test viewer --locked` and `node --experimental-strip-types --test scripts/test-viewer.mjs`.
- [ ] Implement original-byte reading/authentication without page reconstruction; render the working content after edits. Reuse the existing engine serialization lock. Cap concurrent rendering, raster dimensions and cache memory; dispose requests when documents/modes change.
- [ ] Build the reader's navigation, thumbnails, fit modes, zoom and mode button. Keep organize/comment tools under Edit. Open Project and explicit Merge enter Edit; merely viewing or changing language/theme creates no recovery copy.
- [ ] Keep reader text selection/copy, search and printing outside this milestone. Add text hit geometry for the editing tool in Tasks 6–8; do not make it a dependency of basic reading. Verify keyboard focus, page/zoom preservation and Japanese/English labels.
- [ ] Run the targeted checks and `npm run build`; record a 100-page scrolling/zoom check against the baseline rather than claiming a performance guarantee. Review and commit the reader milestone.

### Task 4: Route startup and second-instance PDF opening

**Files:** Create `src-tauri/src/activation.rs`, `scripts/test-activation.mjs`; modify `src-tauri/src/main.rs`, `src-tauri/src/merge_queue.rs`, `src/main.ts`, `src/document.ts`.

**Interfaces:** Produce `ActivationRequest::{OpenPdf { paths }, MergeRequest { id }}` and `activation::parse(args: &[String]) -> Result<Option<ActivationRequest>>`. Backend retains requests with monotonically increasing IDs; IPC `pending_activations` returns unacknowledged requests and `complete_activation { id }` consumes one after success or an explicit Discard decision. Emit `activation-available` only as a wakeup; the queue is authoritative.

- [ ] Test `quoted_japanese_path_remains_one_path`, `startup_open_waits_for_frontend_ready`, `second_instance_queues_while_busy`, `recovery_cancel_retains_request`, `save_all_cancel_preserves_remaining_groups_and_request`, and `merge_request_is_not_pdf_open`. Reject unknown switches, unsupported extensions and unreadable paths without disturbing current work.
- [ ] Run `cargo test -p pdf-toolkit activation --locked` and `node --experimental-strip-types --test scripts/test-activation.mjs`; confirm intended failures.
- [ ] Implement parser/queue at both startup and single-instance callback. Register the frontend listener before fetching pending requests; deduplicate acknowledgements without dropping deliberate repeated Open actions.
- [ ] Resolve Save/Discard/Cancel before opening another document, serialized with recovery and merge dialogs. With multiple dirty groups, list them and offer Save All / Discard All / Cancel; save each dirty group and, if explicitly bound, the project. Save failure or Cancel keeps both current work and the request; completed group saves stay saved and remaining groups stay dirty. Never auto-merge ordinary file activation.
- [ ] Run tests and exercise actual process launch while closed/running with spaces, Japanese paths, an active edit, a modal and busy rendering. Review and commit before association registration in Task 9.

### Task 5: Deliver direct Save and Save As

**Files:** Create `src-tauri/src/save.rs`, `src/save.ts`, `crates/core/tests/direct_save.rs`, `scripts/test-save.mjs`; modify `crates/core/src/document.rs`, `crates/core/src/storage.rs`, `src-tauri/src/documents.rs`, `src-tauri/src/main.rs`, `src/main.ts`, `src/output.ts`, `src/i18n/catalog.ts`.

**Interfaces:** Add `storage::replace_document(path: &Path, bytes: &[u8], expected: &DestinationBinding) -> Result<DestinationBinding>` and `storage::create_document(path: &Path, bytes: &[u8], overwrite: bool) -> Result<DestinationBinding>`. Direct-save IPC consists of `prepare_document_save { groupId }` returning `{ token, report, actionRequired }` and `commit_document_save { token, path?, acknowledgeUnmet, replaceChanged? }` returning `{ snapshot, path }`. Tokens bind group, content digest and generated bytes. `saveDocument(kind: 'save' | 'saveAs')` owns the native filename dialog and necessary prompts.

- [ ] Write failing tests `rotate_save_replaces_only_bound_original`, `merged_document_requires_first_destination`, `save_as_rebinds_only_active_group`, `stale_token_is_rejected`, `external_change_rejected`, `locked_or_cancelled_save_preserves_original`, `input_alias_is_not_generic_overwrite_permission`, and `undo_after_save_keeps_history`. Add protected and signed-document cases from the spec and Task 1 results.
- [ ] Confirm failure using `cargo test -p pdf-toolkit-core --test direct_save --locked`, `cargo test -p pdf-toolkit --locked`, and `node --experimental-strip-types --test scripts/test-save.mjs`.
- [ ] Generate ordinary PDF output through the shared validated pipeline using current settings. Preserve original document structures for bound single-document saves according to Task 1. Keep batch export's input-file rejection unchanged. Do not route direct Save through a directory-based batch export pretending it is a filename save.
- [ ] Implement canonical path/file-identity/fingerprint checks, same-directory temporary generation, final-byte verification, flush and atomic Windows replacement. Recheck expected identity/content under the chosen Windows replacement/locking strategy immediately before commit; record unsupported alias/volume cases explicitly. On disk full, lock, cancellation or failure, retain original bytes and dirty edits.
- [ ] Preserve encryption/restrictions for in-place replacement; request credentials in memory when needed. Require Save As for modified signed documents. If equivalent protection or required document structures cannot be preserved, return a specific `actionRequired` result and retain edits instead of writing a downgraded original.
- [ ] Wire Save/Ctrl+S, Save As/Ctrl+Shift+S, Save Project and Advanced Export as distinct actions. No-op Save of unchanged content avoids regeneration. A normal bound save has zero destination/settings/preview prompts; first Save of merged/new output and Save As have one filename dialog, plus necessary conflict/security/error prompts.
- [ ] Update the destination and saved digest only after successful commit. Do not reset Undo, reimport the saved file or mark unrelated groups/projects saved. Save/Discard/Cancel handles PDF and project-only changes explicitly. Run targeted checks, current exporter tests and `npm run build`; review and commit the usable viewer/direct-save milestone.

### Task 6: Implement fonts and shared native-text operations

**Files:** Create `crates/core/src/fonts.rs`, `crates/core/src/text.rs`, `crates/core/tests/text.rs`, `crates/core/tests/fonts.rs`; modify `crates/core/src/lib.rs`, `crates/core/src/pdf.rs`, `crates/core/src/document.rs`, `crates/core/Cargo.toml`, `scripts/collect-licenses.py` only if dependencies change.

**Interfaces:** Define serde types `TextStyle`, `TextSpan`, `TextRegion`, `TextLocator`, `TextEdit`, `TextBox` and `PageTextEdits` using the checkpoint's locator/resource strategy. `TextStyle` carries family/face ID, point size, bold, italic, underline, RGB color and alignment. `fonts::available_fonts() -> Result<Vec<FontDescriptor>>`; `fonts::resolve_font(request: &FontRequest, text: &str) -> Result<ResolvedFont>` returns explicit coverage/embedding errors. `Engine::inspect_text(bytes: &[u8], page_index: u16) -> Result<Vec<TextRegion>>`; `Engine::apply_page_text_edits(bytes: &[u8], page_index: u16, edits: &PageTextEdits) -> Result<Vec<u8>>` modifies the selected page in a document copy while retaining the document catalog. Preserve actual rotation/crop/UserUnit transforms in its inputs.

- [ ] Add tests `replace_english_and_japanese_text_removes_original`, `family_size_bold_italic_survive_reopen`, `mixed_spans_preserve_unmodified_style`, `multiline_box_alignment_is_searchable`, `unsupported_subset_glyph_fails_without_mutation`, `font_embedding_restrictions_are_enforced`, and `cropped_rotated_hit_bounds_match_saved_text` against exact Task 1 fixtures.
- [ ] Confirm failures with `cargo test -p pdf-toolkit-core --test text --test fonts --locked`.
- [ ] Implement font discovery/resolution, supported face selection, licensed fallback, glyph coverage and embedding. Cache immutable font resources under bounded ownership. Treat missing styles or non-embeddable fonts as explicit choices/errors.
- [ ] Implement supported object inspection/grouping and real removal/replacement, additions and underlines. Regenerate PDF content while retaining unaffected objects. Preserve span styles, detect overflow and refuse ambiguous/unsupported objects without partial mutation. Do not produce a visual cover-up.
- [ ] Use the same operation application for preview, thumbnail, direct save and Advanced Export. Verify selected region geometry after crop/rotation and font changes. Run tests, compare renders and independent text extraction, update license inventory if necessary, then review and commit.

### Task 7: Persist text edits and preserve Undo across document operations

**Files:** Modify `crates/core/src/model.rs`, `crates/core/src/storage.rs`, `crates/core/src/pdf.rs`, `src-tauri/src/main.rs`, `src-tauri/src/documents.rs`; extend `crates/core/tests/model.rs`, `storage.rs`, `text.rs`; update relevant example constructors.

**Interfaces:** Add `Page.text_edits: PageTextEdits` with an empty serde default. v4 manifest adds validated font-resource references, operation locators and per-group destination restore information. `text::clone_edits_for_page(edits: &PageTextEdits) -> PageTextEdits` assigns independent addition IDs. Snapshot/history serializes logical edit state; credentials and live handles are excluded.

- [ ] Add failing tests `v1_v2_v3_load_empty_text_edits`, `v4_roundtrips_text_resources_without_secrets`, `copy_page_edits_are_independent`, `move_and_undo_preserve_locators`, `save_reopen_save_does_not_duplicate_text`, `pdf_alone_restores_box_identity_geometry_and_style`, `external_content_change_invalidates_box_metadata`, and `recovery_changed_destination_cannot_auto_overwrite`. Reject malformed geometry, missing resources, stale locators and unsupported future formats.
- [ ] Run the `model`, `storage` and `text` integration-test targets; confirm the tests exercise missing behavior.
- [ ] Implement v4 serialization/migration and validated resource bundling. Preserve legacy v1–v3 loading. Include text operations in snapshot/digest logic, clone/move/delete/extract/merge behavior, recovery and export invalidation.
- [ ] Reopen a saved PDF as a fresh baseline: existing saved text is never reapplied as a pending operation. Restore Koharu box metadata from the checkpoint's representation for later editing. Recovered projects revalidate bound-file identities before saving.
- [ ] Run `cargo test -p pdf-toolkit-core --test model --test storage --test text --locked`; test v4 round-trip after Undo/Redo, Save As and recovery. Review and commit.

### Task 8: Connect both text tools to the editing screen

**Files:** Create `src/text-editor.ts`, `scripts/test-text-editor.mjs`, `scripts/verify-viewer-text-save.mjs`; modify `src/main.ts`, `src/document.ts`, `src/viewer.ts`, `src/style.css`, `src/i18n/catalog.ts`, `src-tauri/src/main.rs` and `src-tauri/src/documents.rs`.

**Interfaces:** Add IPC `inspect_text { pageId }`, `available_fonts`, `apply_text_edit { pageId, locator, replacement }`, `upsert_text_box { pageId, box }`, `delete_text_box { pageId, boxId }`. Each mutation validates edit mode, the required capability, locator version and data. `mountTextEditor(host, context)` returns `{ update, dispose }`, mapping viewport positions to page coordinates through the shared transform model.

- [ ] Write tests `click_region_edits_existing_text`, `new_box_moves_resizes_and_formats`, `overflow_requires_resolution`, `unsupported_region_explains_reason`, `ctrl_z_while_typing_does_not_rotate_document_history`, `font_controls_show_real_faces`, and `switch_mode_or_language_retains_uncommitted_input`. Test IME composition: Japanese input must not create per-keystroke checkpoints or lose composition on rerender.
- [ ] Confirm failures with `node --experimental-strip-types --test scripts/test-text-editor.mjs` and `cargo test -p pdf-toolkit --locked`.
- [ ] Add Organize / Edit text / Add text tools and contextual font/size/bold/italic/underline/color/alignment controls. Select supported text by geometry; keep annotations visibly distinct. New boxes use the same page coordinates, wrapping and typography as the engine.
- [ ] Commit a text edit as one undoable operation on explicit apply or completed editing; Escape cancels the pending editor. Save/mode switch/close commits valid pending input or explains a validation failure before continuing. Keep text-entry shortcuts and IME separate from document shortcuts.
- [ ] Extend the isolated UI harness to open a synthetic PDF, switch modes, replace English/Japanese text, add/style a box, rotate, save, Save As, reopen, Undo and check state. Assert the test-channel identity before modifying data; preserve existing recovery/settings as current verification scripts do.
- [ ] Run unit tests, `npm run build`, the new UI harness against a freshly built isolated app, and independent PDF appearance/extraction checks. Review and commit.

### Task 9: Register Windows opening and complete release acceptance

**Files:** Modify `src-tauri/tauri.conf.json`, `src-tauri/windows/hooks.nsh`, `scripts/msix-common.ps1`, `scripts/test-msix.ps1`, `README.md`, `docs/store/listing.ja.md`, `docs/store/listing.en.md`; create `docs/viewer-text-save-test-report.md`, `scripts/test-file-associations.ps1`.

**Interfaces:** Register PDF Open with the normal activation path from Task 4; retain the separate Merge command. NSIS uses an application-owned ProgID/OpenWith registration with a quoted executable/file argument. MSIX uses a fileTypeAssociation declaration appropriate to the existing full-trust executable. Users choose their PDF default through Windows; installation does not force it. Test identities must not take ownership of production registrations.

- [ ] Write manifest/registration tests checking `.pdf`, correct command quoting, channel identity, retained merge declarations and ownership-scoped uninstall. Run `powershell -NoProfile -File scripts/test-msix.ps1` and the new association test; confirm intended pre-implementation failures.
- [ ] Implement registration with the packaging mechanism validated for this app; verify OS-delivered argument syntax on actual installed packages rather than relying on direct executable launches alone. Keep repair/update/uninstall ownership checks.
- [ ] Run final regression: `cargo test --workspace --locked`; Shell tests; `cargo fmt --all -- --check`; `cargo clippy --workspace --all-targets --locked -- -D warnings`; Node tests with PowerShell argument expansion (`$taskTestFiles = (Get-ChildItem -Path scripts/test-*.mjs -File).FullName` then `node --experimental-strip-types --test @taskTestFiles`); `npm run build`; manifest/association tests. Run the isolated actual-WebView2 harness after building the matching executable.
- [ ] Build fresh isolated NSIS/MSIX test artifacts and test install, Open With/default double-click, closed/running activation, Japanese/spaced paths, View/Edit, permitted/restricted PDFs, rotation-save, merge-first-save, both text tools, protected save, Save As/reopen/recovery, updates and uninstall. Preserve normal user data/defaults. Test certificate/trust operations need the applicable authorization at execution time.
- [ ] Check 100/150/200% scale, keyboard/Narrator, offline startup and Office-present/absent behavior. Rerun WACK against the exact MSIX release candidate and archive its report. Make no Store-readiness claim from the unpackaged preview alone.
- [ ] Update bilingual help/listing text and screenshots to match verified support. Record exact versions, artifact hashes, supported/unsupported PDF cases and evidence in the test report. Review the full diff; obtain the user's separate release/submission direction before publishing.

## Completion criteria

All three requested improvements are complete only when viewer opening works from installed Windows integration, both native text replacement and formatted additions meet the supported baseline, and ordinary rotation/merge saving meets the prompt-count acceptance criteria. Passing a subset of text cases does not justify an arbitrary-PDF editing claim. A useful viewer/direct-save milestone may be delivered first with its text checkpoint status explicit.

At this planning stage, no source changes, build/test runs, new dependencies, commits, pushes, certificate changes, installation or Store actions have been performed for these features.
