# MSIX implementation decisions — 2026-09-22

- Ruling: continue branch `link` and preserve existing uncommitted additions. HEAD-only isolation would omit required features. Cost: current diff includes earlier work; no commit/push was made.
- Ruling: use PowerShell/Windows SDK MakeAppx around the Tauri executable, with generated manifest source in `scripts/msix-common.ps1`. Test and Store build channels use separate target directories, data directories, COM CLSIDs and Tauri identifiers. Cost: custom packaging must be maintained and validated on Windows.
- Ruling: Store identity is exactly the three values supplied by the user. Candidate package version is 1.0.0.0; app version remains 0.2.1 pending release numbering. Local test identity is unrelated to Store identity.
- Ruling: use WebView2 Evergreen installed on the host; missing Runtime produces bilingual native guidance. No network bootstrapper is executed by MSIX. Cost: absent/offline Runtime is a release blocker until clean-environment deployment is accepted; do not advertise dependency-free startup.
- Ruling: deleting recovery also disables autosave. If deletion fails after settings save, frontend reloads actual preferences before displaying the failure. Enabling autosave first writes the current project and fails without enabling if that write fails.
- Ruling: local self-signed certificate creation/trust and installed-package tests remain pending the explicit permission question from Master Prompt section 4.1. Portable test-channel execution supplies UI/IPC evidence only. No trust store changes performed.
- Ruling: generated transformation helpers were one-time migration evidence, not supported build scripts; kept under ignored `output/verification/msix` after use. Normal builds consume committed source dictionaries.
- Ruling: unresolved installed-package behavior is a release gate: COM surrogate identity, app/Shell shared paths, WindowsApps writes, update/uninstall and Office COM. Author review and portable testing cannot replace those observations.

## Independent review and fix pass
Read-only reviewer found language-refresh interpolation failure, Store/desktop single-instance collision, missing recovery snapshot on enabling autosave, failed-delete settings mismatch, and Office/inbox localization gaps. All received code changes. UI regression verifies switching and recovery re-enable; unit tests verify failure synchronization and snapshot failure; Store build config shows the distinct identifier. Not all fixes had a newly written failing test before implementation; recorded as regression verification, not a strict TDD claim.

## Deferred minor findings
- About displays app version but not installed package version.
- Office availability tooltip and an initial busy label may retain the prior UI language until refreshed.
- Legacy recovery source assumes the conventional USERPROFILE/AppData/Local path; redirected LocalAppData migration remains unsupported.
- Some English count labels do not distinguish singular/plural.

The final UI and OS acceptance checks, public URLs and support details must be completed before submission.
