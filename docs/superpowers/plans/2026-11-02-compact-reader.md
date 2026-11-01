# Compact Reader Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans inline, followed by one fresh-context whole-change review. Steps use checkbox syntax.

**Goal:** Implement the approved compact reader, navigation, focus and zoom refinements and default PDF viewer settings action.
**Architecture:** Reuse document/session and rendering backend. Put zoom geometry in document.ts; reader layout/render lifecycle in viewer.ts; app commands/menu/focus in main.ts; a fixed Windows settings launcher in Tauri. No PDF processing changes.
**Tech Stack:** Existing TypeScript, Tauri 2, Rust, Node tests and dedicated WebView2 integration.
**Spec:** ../specs/2026-11-02-compact-reader-design.md

## Global Constraints
- One compact toolbar while reading, one narrow hideable navigation rail, no document group sidebar/footer in View.
- Preserve native editing, Save/Save As, project workflows, dialogs, activation and JA/EN labels.
- Ctrl+wheel changes only PDF zoom and retains pointer anchor; ordinary wheel scrolls.
- Focus Reading is optional and reversible with visible exit/Escape; dialogs get Escape first.
- Use supported Windows settings launch; never force default or change trust.
- Dedicated reader-test preview/data/port; leave the user's existing viewer-test window untouched.

## Review Focus
1. Fast Ctrl+wheel bursts, zoom at page gaps and mixed orientations must not jump pages or apply stale renders (Task 1/2).
2. Resize/sidebar/focus while fit is active must retain reading position and correctly fit landscape pages (Task 2).
3. Overflowed project/import/export/settings commands and multiple groups remain reachable without hidden duplicate command elements (Task 2).
4. Dialogs and text drafts must keep their Escape/save behavior; Focus exit must remain keyboard accessible (Task 2/4).
5. Missing/portable Windows registration must still open Default Apps with clear instructions, never alter defaults (Task 3/4).

### Task 1: Zoom and anchor geometry
Files: src/document.ts; scripts/test-document.mjs.
Interfaces: wheelZoom(scale:number,delta:number,mode:number):number; zoomScrollOffset(pageOffset:number,pageFraction:number,newExtent:number,viewportFraction:number,viewportExtent:number):number. Bounds 10–500%; exponential wheel response, deltaMode normalization and finite input safety.
- [x] Add failing geometry tests for anchor invariance, scale bounds and line/pixel wheel inputs; run node --test scripts/test-document.mjs (RED).
- [x] Implement helpers and run the same tests (GREEN).

### Task 2: Compact reader and position-preserving interactions
Files: src/viewer.ts; src/main.ts; src/style.css; src/feature-text.ts; scripts/verify-compact-reader.mjs.
Interfaces: mountViewer context includes controlsHost, navigationVisible; returned handle dispose(), setNavigationVisible(visible:boolean), refreshLayout(). The app owns Focus state and overflow commands; viewer owns figures, scroll anchors and rendering. Persistent navigation visibility is UI-only localStorage.
- [x] Add failing desktop acceptance assertions against baseline for one <=52px toolbar, no wide document sidebar, hideable 44px rail, focus, Ctrl+wheel anchor, resize fit and menu access; record baseline failure.
- [x] Rehome actual command DOM nodes into the shared toolbar/menu, preserve IDs and callbacks. Add filename ellipsis, multi-group selector and JA/EN labels. Make notices floating/dismissible. Keep contextual tools only in Edit.
- [x] Replace full viewer remount on zoom with stable figures/controls and anchor-based layout updates; debounce raster refresh and reject stale results. Add ResizeObserver and cleanup.
- [x] Implement sidebar and focus toggles, Escape/dialog guards, restore visibility and keyboard focus. Verify desktop acceptance (GREEN) and frontend build.

### Task 3: Supported Windows default-app action
Files: src-tauri/src/default_apps.rs; src-tauri/src/main.rs; src/settings.ts; shared/windows_context.rs; scripts/start-reader-test.ps1.
Interfaces: default_apps::open() -> Result<()> launches fixed ms-settings:defaultapps using ShellExecuteW, no caller-controlled URLs; dispatch op open_default_apps. UI explains .pdf selection and uses existing installer registration.
- [x] Add isolated reader-test identity/data and launcher without stopping viewer-test. Test channel path isolation.
- [x] Add action in menu/settings and supported native launcher with structured errors. Test the actual action once in the isolated app, preserving default association before/after.

### Task 4: Acceptance, fresh review and local checkpoint
- [x] Run frontend build; Node tests; cargo fmt --check; cargo test --workspace; cargo clippy --workspace --all-targets -- -D warnings; compact reader desktop acceptance and existing edit/save regression on the new isolated channel.
- [x] Dispatch one fresh read-only reviewer against baseline 013e8fa + current change. Address important findings with reproducing tests and rerun relevant/full checks.
- [x] Record verification and limitations; commit local changes; leave test executable ready for user testing. Do not stop/restart the user's existing app without authorization.
