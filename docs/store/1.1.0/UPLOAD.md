# Koharu PDF 1.1.0 — Store upload kit

Prepared on 2026-11-03. App version **1.1.0**; x64 MSIX version **1.1.0.0**, incremented from the latest locally available **1.0.0.0** package.

## Files to use

| File/folder | Purpose |
| --- | --- |
| `KoharuPDF_1.1.0.0_x64.msix` | Upload this file in Partner Center → Packages |
| `listing/en-US/` | English description, short description, features, What's new, announcement, keywords, requirements and screenshot captions |
| `listing/ja-JP/` | Corresponding Japanese copy |
| `screenshots/en-US/` | Four English 1920×1080 PNG screenshots, numbered in upload order |
| `screenshots/ja-JP/` | Four Japanese 1920×1080 PNG screenshots, numbered in upload order |
| `samples/` | Original fictional PDFs used for screenshots and reviewer testing |
| `certification-notes.en.txt`, `certification-notes.ja.txt` | Suggested reviewer instructions; review before pasting |
| `validation.json`, `verification.md`, `SHA256SUMS.txt` | Exact artifact checks and remaining certification work |

The accompanying `KoharuPDF_1.1.0_Store-Upload-Kit.zip` contains this handoff kit. **Upload the MSIX to Partner Center, not the handoff ZIP.** Text files are UTF-8; copy each file into the matching field. Features are one per line without prefixed bullets. Do not paste the announcement into the Description field; use `whats-new.txt` for the Store's update field. The announcement is separate optional publicity copy and does not claim the update is already published.

## Upload steps

1. Open the existing Koharu PDF product in Partner Center and create an update submission. Confirm the current package is older than 1.1.0.0; this kit was selected against the local 1.0.0.0 baseline, not a live Partner Center audit.
2. Keep the existing identity: `DailyAILab.KoharuPDF`, publisher `CN=A9AE2965-A388-477D-A02E-CE0058BE1D00`, display publisher `Daily AI Lab`. Upload `KoharuPDF_1.1.0.0_x64.msix` to Packages.
3. Open the English (United States) listing and paste the files from `listing/en-US`. Upload the four matching screenshots in numbered order and apply `screenshot-captions.txt`.
4. Repeat for Japanese using `listing/ja-JP` and `screenshots/ja-JP`. Images must be uploaded separately for each listing language.
5. Preserve the product's existing pricing, markets, age rating and valid public privacy/support links. This kit does not invent these details. Repository privacy/support documents remain drafts; if valid URLs are not already configured, provide them in the designated fields.
6. Complete installed-package acceptance and WACK for the final candidate, then review the submission before sending it for certification. This kit has not been uploaded, submitted or published.

The package is intentionally unsigned for Store upload. Microsoft signs accepted MSIX packages during publishing; a trusted local certificate is not needed for this upload artifact. It is not a sideload installer. Build/MakeAppx checks do not constitute Store certification. Installed upgrade/Explorer tests, WACK and clean-device acceptance remain outstanding for this exact release.

## 日本語の手順

アプリのバージョンは **1.1.0**、MSIXは **1.1.0.0** です。ローカルに保存されていた1.0.0.0から更新しています。Partner Centerに同じ、または新しい番号のパッケージが登録されていないことを確認してください。

1. Partner Centerで既存の「Koharu PDF」を開き、更新用の申請を作成します。「パッケージ」に `KoharuPDF_1.1.0.0_x64.msix` をアップロードします。資料一式のZIPではなく、MSIXを使用します。
2. 英語の掲載ページには `listing/en-US`、日本語には `listing/ja-JP` の原稿を貼り付けます。「新機能」欄には `whats-new.txt` を使います。`update-announcement.txt` は別途お知らせに使える文案です。
3. 各言語の `screenshots` フォルダーから、01～04の順に画像を登録します。キャプションは各言語の `screenshot-captions.txt` にあります。
4. 既存の価格、配信地域、年齢レーティング、公開済みのプライバシー・サポートURLを維持し、必要に応じて確認します。この資料では未確認の情報を補っていません。
5. この最終パッケージでのインストール・更新・Explorer連携の確認、WACK、クリーン環境での受入確認を行い、内容を確認してから認定に提出します。こちらからのアップロード・提出・公開は行っていません。

Store提出用MSIXは意図的に未署名です。認定後の公開処理でMicrosoftが署名します。通常のサイドロード用インストーラーではありません。各スクリーンショットは実アプリ画面で、文書はすべて架空のサンプルです。

## Official references checked on 2026-11-03

- [Store package/version and signing requirements](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/app-package-requirements)
- [Listing fields and character limits](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/add-and-edit-store-listing-info)
- [Screenshot size, caption and language requirements](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/screenshots-and-images)
