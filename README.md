# Koharu PDF

Rust＋Tauriで動くWindows向けPDF整理アプリ。GUIはKoharuの配色、文字、余白、角丸を参照しています。文書処理はローカルで完結し、APIキーやサーバーは不要です。

## 機能

- 複数PDFの読み込み、サムネイル、拡大、並べ替え、回転、削除、Undo/Redo。
- Ctrl/Shift選択、範囲指定、ページ移動・コピー、グループ結合・分割・抽出。
- 日本語テキストコメントの追加・移動・サイズ変更・編集・削除。PDFへ標準FreeText注釈として保存。
- PDF、画像配置方式のDOCX/XLSXへの書き出しと変換結果の確認。
- Word/ExcelからPDFへの変換、Excelのシート指定（デスクトップ版Officeが必要）。
- 元PDFを含む単一 `.pdftk` 作業ファイルと、編集直後の自動保存・復旧。
- Koharuに合わせたライト・ダーク・システムテーマ。

PDFは閲覧モードで開きます。上部左の「閲覧」「文字編集」「ページ整理」でモードを切り替え、右の「検索」で文書内を検索できます。本文をドラッグして「この文字を編集」を選ぶと、その箇所に直接入力できます。「文字編集」では余白をクリックして文字を追加できます。右のパネルでフォント・サイズ・色を変えると、紙面の下書きに反映されます。枠の縁で移動、右下のハンドルでサイズを調整します。「モード」の「？」を押すと、それぞれの操作を確認できます。

「ページ整理」では、選んだサムネイルのそばに「前へ移動」「後ろへ移動」「削除」が表示されます。ドラッグでも並べ替えられます。コメントの編集・回転・抽出などはサムネイルの「⋯」、右クリック、または Shift+F10 で開けます。「PDFからページを追加」は選択した最後のページの直後に別のPDFの全ページを挿入します。選択がなければ末尾に追加します。各出力グループが1つのPDFになり、サムネイルをダブルクリックするか、フォーカスして Enter を押すと、そのページを閲覧モードで開きます。

## 利用と配布

Windows x64向けインストーラーはビルド後の `target/release/bundle/nsis/` に生成されます。PDFium DLL、日本語フォント、ライセンス、WebView2オフラインインストーラーを含む構成です。インストール後はNode.js、Rust、開発サーバーは不要です。

BasicのPDF編集・PDF→DOCX/XLSX出力はOffice不要。DOCX→PDFにはWord、XLSX→PDFにはExcelが必要です。現環境ではOffice 16.xで検証しています。署名・Store申請は後続工程です。

作業ファイルと復旧データには取り込んだPDFの解除済みコピーが含まれます。元の入力PDF・Office文書は上書きしません。復旧データは `%LOCALAPPDATA%/lab.dailyai.pdf-toolkit/recovery.pdftk` に保存します。

## 開発

### 追加機能の試験版

追加開発の検証ビルドでは、「書き出す」→PDFから圧縮モード、目標MB、開くパスワードを設定できます。前後比較でPDF・ページ・倍率を切り替え、表示した最終サイズを確認して保存します。目標未達の場合は了承のチェックが必要です。

パスワードは出力するPDFだけを保護します。`.pdftk` と復旧データは暗号化されず、秘密値も保存しません。保護設定のある作業を再開した場合はパスワードを再入力します。作業形式はv3で、旧版では開けません。v1/v2作業の読み込みには対応しています。

通常版の実行ファイルは `target/release/pdf-toolkit.exe`、最新版は `Koharu PDF_0.2.1_x64-setup.exe` です。表示名をKoharu PDFへ変更し、Koharuのアイコン下部へPDFを重ねています。互換性のため、実行ファイル名・アプリID・作業データ保存先は継承します。

### ビルドと検証

前提：Windows x64、Rust/MSVC、Visual Studio C++ Build Tools、Node.js、WebView2。

```powershell
powershell -ExecutionPolicy Bypass -File scripts/bootstrap.ps1
npm ci
npm run tauri dev
```

PDFiumはchromium/7881をSHA-256検証付きで取得します。フォントと依存ライセンスはリポジトリ内の `assets/` にあります。依存バージョンはCargo.lockとpackage-lock.jsonで固定しています。

```powershell
cargo test --workspace
node --experimental-strip-types --test scripts/test-output.mjs
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
npm run build
npm run tauri build
```

Officeがある開発PCでの統合試験：

```powershell
cargo run -p pdf-toolkit-core --example verify_office
```

依存更新後は `python scripts/collect-licenses.py` で同梱ライセンスを更新します。PythonおよびPyMuPDFは開発検証用で、製品の実行依存ではありません。

## 構成と資料

- `crates/core/`：ページモデル、PDF編集・描画、作業保存、OOXML生成、Officeアダプター。
- `src-tauri/`：Rustコマンド、Undo/Redo、進捗・キャンセル、自動保存、配布設定。
- `src/`：TypeScriptによるUI。
- [要件](01_Requirements.md)、[開発プロンプト](02_Development_Prompt.md)。
- [追加開発プロンプト：圧縮・ページ番号・透かし・パスワード・Explorer結合](03_Additional_Development_Prompt.md)（v0.2.0へ実装。検証範囲は [追加開発進捗](docs/additional-progress.md)）。
- [MSIX / Microsoft Store公開準備 Master Prompt](04_MSIX_Store_Master_Prompt.md)（日英UI、選定アイコン、MSIX配布・更新・移行、受入検証、掲載資料。実行指示書）。
- [実装計画](docs/implementation-plan.md)、[要件対応](docs/requirements-matrix.md)、[進捗](docs/progress.md)。
- [技術判断](docs/technical-decisions.md)、[検証結果と制限](docs/test-report.md)、[依存ライセンス](assets/licenses/THIRD_PARTY.md)。

`refinement.md` は未入手です。既存要件で実装を進める旨のユーザー指示を記録して着手しています。将来のBYOK・AI機能とWindows Store公開は今回の実装範囲に含めません。


## v0.2.0 追加機能

「書き出す」で、ページ番号（開始番号・表紙除外・対象ページ・位置）と日本語の文字透かしを設定できます。通常は各グループの保存済み設定を維持します。設定を変えると「以下の装飾設定を選択グループすべてに適用」が選択されます。対象ページは画面で先に選択し、「現在選択中のページ」を指定してください。装飾は出力確認画面で確認でき、PDF・Word・Excelに反映されます。作業形式v3には設定とページIDを保存し、v1/v2を読み込めます。旧アプリではv3を開けません。

PDF圧縮の目標は1 MB＝1,000,000 bytes、暗号化後の実サイズで判定します。目標未達では実サイズの了承が必要です。パスワードが保護するのは出力PDFだけで、作業・復旧ファイルは暗号化されません。

インストール時にExplorerメニューを追加するか選べます。Windows 11では複数PDFを選び、「その他のオプションを確認」→「Koharu PDFで結合」を使用します。アプリの「結合依頼」で順序とページ数を確認し、必要なパスワードを入力して結合してください。依頼ごとに新しいグループを作り、既存作業は保持します。読み込み失敗は一覧に表示し、除外する場合はチェックを外します。入力合計は1 GBまでです。

Shellブリッジは選択一覧を1件の依頼として渡します。登録済みWindows COMから配布アプリへの配送は検証済みです。実Explorerでの右クリック操作、別PC、読み込み中DLLを伴うOS再起動は追加の受入確認が必要です。アンインストールは自分の登録だけを解除し、Explorerを強制終了しません。読み込み中の旧DLLは残る場合があります。
# MSIX / Koharu PDF local preview

MSIX Store preparation is tracked in [docs/msix-progress.md](docs/msix-progress.md). Build the isolated test package with `powershell -NoProfile -File scripts/build-msix.ps1`, then start the local preview with `powershell -NoProfile -File scripts/start-msix-test.ps1`. The preview is an unpackaged executable with separate test data; it does not install or register Explorer integration.

Build the Store candidate with `powershell -NoProfile -File scripts/build-msix.ps1 -Mode Store -ProfilePath packaging/msix/store-profile.json`. Store identity is supplied by the owner. Artifact metadata is written to `output/msix/Store/artifact.json`. Avoid `-SkipBuild` for release candidates: it reuses previous binaries without checking source freshness.

See [verification](docs/msix-test-report.md), [decisions and remaining details](docs/msix-decisions.md), and [submission checklist](docs/store/submission-checklist.md). Installed-package testing, certification and public listing URLs are still pending.
