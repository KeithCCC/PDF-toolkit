# Store 1.1.0 release preparation plan

**Goal:** Fulfil the user's request for an incremented Store-upload MSIX and bilingual screenshots, listing descriptions and update messages.
**Approach:** Reuse the confirmed Store identity and existing MSIX pipeline. Increment the latest locally available Store package 1.0.0.0 to 1.1.0.0; align the app's displayed version at 1.1.0. No feature changes, dependency upgrades, installation, certificate trust, submission or publishing.
**Delivery:** `output/releases/1.1.0`, with MSIX, four authentic 1920x1080 PNG screenshots per language, captions, copy-ready text, reviewer notes and hashes. Track copy and reproducible screenshot tooling in Git.

- [x] Inspect existing Store identity, versions, copy and official current requirements.
- [x] Synchronize application/package versions; run version/profile checks and production-channel MSIX build.
- [x] Create original sample PDFs, capture real reader/tabs/text/page-organizing screens in English and Japanese, and visually inspect all eight.
- [x] Write accurate bilingual descriptions, features, keywords, screenshot captions, What's new and update announcements.
- [x] Validate package contents/identity/version and screenshot/copy constraints; record exact release checks and outstanding installed-package certification checks.
- [x] Assemble release folder and local checkpoint; provide upload package and assets to the user.

The user's request specifies the deliverables and authorizes preparing them. Use the existing isolated worktree and run the exact Store executable with disposable screenshot data/WebView2 profiles; leave the user's running reader-test app untouched. Public URLs, pricing and existing Partner Center metadata are not invented. No suitable personal writing references were returned by the connected writing search; use clear product copy based on tested features.
