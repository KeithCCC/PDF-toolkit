# Store update 1.1.0 verification

Prepared 2026-11-03 in the existing isolated `codex/viewer-text-save` worktree, based on feature checkpoint `4d2ef34`. The only product changes for this release preparation synchronize version fields; no document-processing behavior or dependencies changed.

## Exact package

- `KoharuPDF_1.1.0.0_x64.msix`
- Identity: `DailyAILab.KoharuPDF`
- Publisher: `CN=A9AE2965-A388-477D-A02E-CE0058BE1D00`
- Version: `1.1.0.0`; displayed app version `1.1.0`
- Bytes: `16264812`
- SHA256: `9C5CE7941D8A8ABC3B3907BE7F10D28DCDD79E5C8D5CD7BBA92B709135E96064`
- Intentionally unsigned Store-upload artifact. No certificate was added or trusted.

## Checks performed

- Production `msix-store` frontend/native release build and shell DLL build passed through `scripts/build-msix.ps1 -Mode Store -ProfilePath packaging/msix/store-profile.json`.
- Windows SDK MakeAppx validated and packed the manifest and payload successfully. Independent MakeAppx unpacking also passed; the unpacked EXE reports file/product version 1.1.0. Profile/manifest tests passed, including quoted `.pdf` activation and COM declarations.
- `cargo test --workspace`: 107 passed; the existing opt-in compression benchmark remained ignored. `node --test scripts/test-*.mjs`: 21 passed. Formatting check passed.
- Release-kit validation checks version synchronization, package ZIP integrity, exact identity/publisher/x64/languages, EXE/DLL hashes against the stage, license inclusion, listing lengths and eight PNG dimensions/sizes. Exact machine-readable results are in `validation.json`.
- Screenshots use the exact executable and DLLs staged into the MSIX. It runs unpackaged with a disposable `LOCALAPPDATA` and WebView2 profile under `output/verification/store-1.1.0`, diagnostics port9245. The capture script checks the app identity, version, channel, unpackaged status and recovery path before changing any state.
- Captures use actual English/Japanese UI, independent tabs, Focus Reading, native text selection/formatting and page organization with imported sample pages. All document content is original and fictional; no personal files appear. The Japanese text-editing example explicitly selects an available font and adjusts the text box before applying the edit.
- Four 1920×1080 PNGs per language; no logos or marketing overlays were added. Text/captions stay within Microsoft's published field limits. Copy retains the supported-text, OCR, font, Office and recovery-storage limitations.

## Remaining checks

The Store package has not been installed, upgraded, WACK-tested or submitted. Store signing happens after certification. Installed PDF activation, packaged Explorer integration and clean-device/WebView2/Office combinations must be checked against this final package in the acceptance environment. Existing feature verification is recorded in `docs/verification/compact-reader-tabs.md` and `docs/verification/viewer-text-save.md`; this does not replace packaged-install acceptance.

The local prior Store artifact is 1.0.0.0. No live Partner Center version audit was performed. Existing account-owned fields (pricing, markets, age rating and public URLs) are retained for the owner to confirm rather than guessed.

## Reproduction

1. Build: `powershell -NoProfile -File scripts/build-msix.ps1 -Mode Store -ProfilePath packaging/msix/store-profile.json`.
2. Sample-generation dependencies: PyMuPDF and FontTools. A tooling-only install can use `python -m pip install --target output/verification/store-1.1.0/python-deps fonttools`. No app dependency is added.
3. Generate fictional samples: `python scripts/create-store-samples.py`.
4. Capture and stop only the disposable capture process: `powershell -NoProfile -File scripts/capture-store-screenshots.ps1`.
5. Validate/assemble: `python scripts/prepare-store-release.py`.

Build/test logs remain in ignored `output/store-1.1.0-*.log`. Original reader-test processes and their data are left untouched.
