# Windows Explorer merge bridge

The standalone Windows x64 crate `crates/shell-bridge` implements `IExplorerCommand`
and `IClassFactory`. It does no PDF parsing or merging inside Explorer.

- CLSID: `{7AA9BC30-C4F8-4B98-A3B4-0EF874813C18}`
- Output: `crates/shell-bridge/target/release/pdf_toolkit_shell.dll`
- Exports: `DllGetClassObject`, `DllCanUnloadNow`, `DllMain`
- Title: `PDF Toolkitで結合`
- Dependencies are pinned by its independent `Cargo.lock`; Windows bindings are
  `windows = 0.61.3`, `windows-core = 0.61.2`.

Build from the repository root:

```powershell
cargo build --manifest-path crates/shell-bridge/Cargo.toml --offline --locked --release --lib
cargo test --manifest-path crates/shell-bridge/Cargo.toml --offline --locked
cargo clippy --manifest-path crates/shell-bridge/Cargo.toml --offline --locked --all-targets -- -D warnings
```

## Handoff contract

`Invoke` consumes the complete `IShellItemArray`, allowing 2–1000 items. Every
item must have an absolute filesystem path with a PDF extension (case insensitive).
Invalid paths, parent traversal, quote/control characters and requests above
4,000,000 UTF-8 bytes fail as a whole. No selection is truncated or silently filtered.
The application performs existence, readability, PDF integrity and protection checks.
`GetState` only checks the count; no filesystem reads or PDF work occur while displaying
the menu.

One UUID v4 identifies each invocation. The bridge writes a new file exclusively
to `%LOCALAPPDATA%/PDFToolkit/merge-requests/{id}.json`, containing
`{"id":"UUID","paths":["absolute PDF paths"]}`. It flushes and closes the file
before launching the adjacent `pdf-toolkit.exe --merge-request UUID`. The executable
location comes from the loaded module handle, not the current working directory or
PATH. Rust `Command` launches the executable directly with `CREATE_NO_WINDOW`; no
shell or PDF path enters the command line. Failed writes or launches remove the
new request. The application owns consumption, duplicate-ID handling, queueing and
cleanup of accepted requests. The UUID command line remains short for large selections.

## Installer registration contract

The installer places a versioned copy of the DLL beside `pdf-toolkit.exe` and writes
these per-user keys (the example is a recipe, not a script executed by this task):

```text
HKCU\Software\Classes\CLSID\{7AA9BC30-C4F8-4B98-A3B4-0EF874813C18}\InprocServer32
  (Default) = absolute path to installed versioned DLL
  ThreadingModel = Apartment
HKCU\Software\Classes\SystemFileAssociations\.pdf\shell\PDFToolkit.Merge
  MUIVerb = PDF Toolkitで結合
  ExplorerCommandHandler = {7AA9BC30-C4F8-4B98-A3B4-0EF874813C18}
  MultiSelectModel = Player
```

No `%1` command registration, default PDF association change or `regsvr32` is needed.
This registration targets the classic context menu / Windows 11 “Show more options”;
it does not promise Windows 11's top-level menu. Uninstall removes only owned keys.
Updating the existing verb avoids duplicate menu entries.

Each factory and command object owns a lifetime counter. `LockServer` maintains a
separate atomic counter; unbalanced unlocks return an error. `DllCanUnloadNow` returns
`S_OK` only when both counters are zero. There are no background DLL threads or
callbacks. Explorer may nevertheless retain cached references: use versioned DLL
filenames and defer locked old-file cleanup rather than killing Explorer. Do not
overwrite a loaded DLL during an update.

## Reproducible isolated COM verification

```powershell
cargo build --manifest-path crates/shell-bridge/Cargo.toml --offline --locked --release --examples --lib
& crates/shell-bridge/target/release/examples/com_probe.exe "$PWD/crates/shell-bridge/target/release/pdf_toolkit_shell.dll"
```

The probe copies the DLL and its own child receiver to a unique temporary directory,
sets LOCALAPPDATA only in that process, loads the real DLL, resolves its exports,
creates the actual COM class, and invokes it using real Windows shell item arrays.
The spawned receiver asserts that the only arguments are `--merge-request UUID`,
then acknowledges the complete JSON. Fixture PDFs are minimal placeholder files;
this verifies selection handoff, not PDF parsing. No COM registration, Explorer
interaction, process termination or user application launch occurs. Evidence is
retained in the printed temporary directory.

On 2026-09-21 the x64 release build, two unit tests, and all-target clippy passed.
The real COM probe passed consecutive selections of 2, 20, 100 and 2 files with
Japanese characters, spaces and 317 UTF-16-code-unit filesystem paths. Each invocation
created a separate request and child receipt; every canonical file identity matched.
Windows Shell returned short (8.3) aliases for these paths beyond MAX_PATH on this
machine, so the probe checks canonical identity rather than spelling. Pure tests
also assert exact JSON preservation of long Unicode path strings, independent of
Shell's aliases, invalid selections, count bounds and oversized requests.
The probe additionally verifies the title's COM allocation, null-selection error,
enabled state, factory/command references, explicit server locks and eventual
`DllCanUnloadNow = S_OK`.

Evidence: `C:\Users\chien\AppData\Local\Temp\pdf-toolkit-shell-probe-a32ff98a-a16e-4be1-905f-b43c5fef1d00`.
This isolated test does not prove installer registration, menu appearance, real
Explorer interaction, updates while Explorer holds references, or the app's merge
confirmation flow. Those remain separate distribution acceptance checks.
