# Compact reader design

Approved in conversation on 2026-11-02. Goal: maximize PDF display area, with a cleaner display rather than text selection/search/link features.

Use one compact, always-visible toolbar for Open, Save, filename, page navigation, zoom/fit, Focus Reading, Edit and an overflow menu. Move project commands, Save As, import/export, theme, help and settings into that menu. Keep contextual editing tools in Edit. Reading hides the document-group sidebar and footer. Group selection for multi-output work remains accessible in the menu. Normal notices become temporary floating status messages; errors remain dismissible and accessible.

Keep one narrow page-navigation rail with a toggle and locally remembered visibility. Focus Reading hides the toolbar and navigation without entering OS fullscreen; a small accessible exit control and Escape restore the ordinary layout. Dialog Escape retains its normal behavior. Focus does not persist across mode switches.

Ctrl+wheel over the PDF changes document zoom around the pointer, not browser UI scale. Ordinary wheel scrolling remains unchanged. Manual zoom, fit changes, sidebar/focus changes and viewport resizing retain page/relative position. Use lazy rendering with bounded image cache, debounce expensive rerenders and cancel stale renders. No new rendering library or selectable text layer.

Windows already has installer-owned PDF association registration. Add a menu/settings action opening the supported Windows Default Apps settings page and explaining selection of .pdf/Koharu PDF. Do not write UserChoice or force the default. Preserve PDF startup and second-instance activation.

Approaches: selected compact visible toolbar with optional Focus Reading; permanently auto-hidden controls were not chosen because discoverability matters. Continue existing Tauri/TypeScript/PDFium architecture. No version bump, trust changes, install, push or merge is needed for this UI work.

Verification: real WebView2 desktop acceptance checks compact content area, multi-output access, sidebar preference, focus/Escape, pointer-anchored Ctrl+wheel, unchanged ordinary scroll/browser scale, fit resizing, edit/save and Japanese/English UI. Run existing Node/core/backend tests. Build a new isolated reader-test executable so the user's open viewer-test process and unsaved state are untouched.

## Approved extension: independent file tabs
User explicitly requested browser-like tabs and confirmed that every opened PDF retains its own edits and reading position. This extends the compact layout with a short filename tab strip. Tabs use separate native sessions, undo histories, permissions, passwords in memory, save bindings and recovery copies. Opening another PDF does not discard the current one. Closing dirty tabs prompts for that tab; closing the window resolves all dirty tabs. Reopening an already-open path selects its tab. Focus Reading hides the tab strip as well. Tab recovery must restore all dirty files, never overwrite another tab's snapshot. This extension will follow the compact reader regression-fix checkpoint as a separate implementation unit.
