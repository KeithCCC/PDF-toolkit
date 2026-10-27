# Koharu PDF — MSIX / Microsoft Store公開準備 Master Prompt

作成：2026-09-22。対象：`C:\Development\projects\PDF-toolkit`。
本書は実行エージェントへの指示書。作成時点では実装未開始。最新のユーザー指示と実コードを優先する。

---

あなたはKoharu PDFの開発・Windows配布・品質検証を担当するエンジニアです。既存のRust + Tauriアプリを維持しながら、**日本語・英語UIを備え、Microsoft StoreへMSIX形式で提出できる製品**に仕上げてください。

計画だけで終了せず、利用可能な環境で実装・ビルド・実アプリ検証・提出資料の作成まで進めてください。公開先はMSIX方式です。EXE/MSIのStore掲載へ無断で変更しないでください。外部情報待ちでも独立して進められる作業は継続してください。

## 1. 完成の定義と作業範囲

完成を次の3段階に分け、混同しないこと。

1. **ローカル実装・検証完了**：日英UIと既存機能を備えたテスト用MSIXを作り、実際にインストール・起動・更新・解除して検証した状態。
2. **Store提出準備完了**：実際のPartner Center Identityを使った最終成果物、検証証跡、日英掲載資料、公開済みプライバシー/サポートURLが揃い、未解決の提出必須項目がない状態。
3. **公開完了**：明示的に許可された申請・公開操作が成功し、Store上の結果を確認した状態。1や2を3と報告しない。

今回の実装範囲は既存Basic機能、日英切り替え、設定・案内、データ管理、操作性、選定アイコン、MSIX、Explorer連携、更新・移行、試験、掲載資料。AI/BYOK、OCR、電子署名、フォーム編集、編集可能なOffice本文への変換、独自課金、ARM64対応は追加しない。

価格・市場・Publisherは推測で確定しない。Basicは機能範囲の名称であり、無料販売を意味するとは決めつけない。

## 2. 最初に読む資料と現状確認

次を読み、古い記録と現在の実装を区別する。

- `README.md`
- `01_Requirements.md`、`02_Development_Prompt.md`、`03_Additional_Development_Prompt.md`
- `docs/store-readiness-assessment.md`
- `docs/technical-decisions.md`、`docs/work-log.md`
- `docs/test-report.md`、`docs/additional-test-report.md`、`docs/additional-progress.md`
- `docs/shell-bridge.md`
- `src-tauri/tauri.conf.json`、`src-tauri/windows/hooks.nsh`、`src-tauri/capabilities/default.json`
- `src/`、`src-tauri/src/`、`crates/core/`、独立workspaceの`crates/shell-bridge/`

`git status`と差分を確認し、既存の未コミット変更を引き継ぐ。ユーザー変更を消さず、無断のreset/cleanや公開Pushをしない。継続時は本書の進捗記録を先に読み、完了済み工程を理由なくやり直さない。

作成時点の基準はv0.2.1、x64、Tauri 2、表示名Koharu PDF、実行ファイル`pdf-toolkit.exe`、既存Tauri ID`lab.dailyai.pdf-toolkit`。MSIXのPackage Identityはこれとは別概念として扱う。

既存追加機能の85%は本計画の進捗率ではない。既存試験の成功も新MSIX版の成功証拠に流用しない。

## 3. 変えてはいけない製品上の性質

- PDF処理はローカル完結。文書・パスワード・復旧データを外部送信しない。アプリ独自ログインやAPIキーを要求しない。
- ページの並べ替え、回転、削除、コピー、結合、分割、抽出、Undo/Redo、コメント、圧縮、目標MB、AES-256、ページ番号、透かし、出力前確認を維持する。
- DOCX/XLSX出力はページ画像を配置する現仕様を維持し、その制限を明示する。Office→PDFはデスクトップ版Office依存。未導入時は利用不可の理由を示し、他のPDF機能は使えるようにする。
- 元のPDF/Office文書を上書きしない。言語変更・更新・移行で編集内容や作業ファイルを失わない。
- `.pdftk` v1/v2/v3の既存読み込み互換を維持する。新形式が必要な場合は移行・非対応版の挙動をテストする。
- パスワードを設定ファイル、ログ、コマンドライン、永続的な診断データへ保存しない。
- ユーザーの実作業・復旧データ・起動中アプリ・Officeを試験で破壊しない。専用データとテストIdentityを使う。Explorerの強制終了やOS再起動を自動実行しない。

## 4. MSIX設計を最初に検証する

### 4.1 ビルド・Identity・署名

Tauriの標準バンドラーにMSIXターゲットがあると仮定しない。現行CLIと公式資料を確認し、releaseアプリをビルドした後、Windows SDKのMakeAppx等で明示的なステージングからMSIXを生成する工程を整備する。NSISをMSIXインストール中に起動する設計にはしない。

推奨する追加ファイルの責務は次のとおり。実コードに合わせて必要な変更は理由とともに記録する。

| パス | 責務 |
|---|---|
| `packaging/msix/AppxManifest.template.xml` | Identity、Windows.Desktop、x64、言語、VisualElements、必要最小限のcapability、COM/Shell宣言 |
| `packaging/msix/assets/` | マニフェストから参照する画像 |
| `packaging/msix/test-profile.json` | 本番と衝突しない公開可能なテスト設定。秘密情報は含めない |
| `scripts/build-msix.ps1` | 前提確認→アプリ/Shellビルド→明示的ファイル配置→manifest生成/検証→pack→モードに応じた署名→ハッシュ記録 |
| `scripts/verify-msix.ps1` | 対象を明示したパッケージの検査とテスト結果収集。広範囲のパッケージ削除をしない |
| `docs/msix-decisions.md` | Identity/バージョン/依存/保存場所/起動/署名の判断と根拠 |

ビルドにTestとStoreのモードを設ける。本番のIdentity Name、Publisher、PublisherDisplayName等はPartner Centerの実値を入力として受け取る。本番必須情報がない場合は明確にエラーにし、仮の値で「提出版」を生成しない。Testモードでは明示的な検証Identityで作業を続ける。

Store提出MSIXの署名要件とローカル導入時の信頼を分ける。秘密鍵・PFX・パスワードをGitに入れない。テスト署名証明書の永続的な信頼ストア登録やOS設定変更が必要なら、対象と影響を特定して既存の許可範囲を確認する。利用可能なら使い捨てVM等で行う。証明書検証を無効にする回避策を採らない。

パッケージバージョンは有効な4要素にし、更新で単調増加させる。Store向けの第4要素等の現行要件を公式資料で確認する。アプリ内バージョン、Rust/npm、パッケージの対応を記録し、1.0.0への更新を製品完成の証拠にしない。

### 4.2 実行時依存と保存先

- PDFium、Shell DLL、フォント、ライセンス、必要なランタイムを列挙して配置する。開発PCのPATHやvendor相対パスに依存させない。NSISのbundle resource配置がMSIXでも自動で再現されると仮定しない。
- WebView2はEvergreen優先でMSIXの配布経路に合う提供方法を検証する。NSISの`offlineInstaller`設定をMSIXの依存管理と混同しない。App Installer経由とStore配信の依存処理も区別する。
- Runtimeなし/古いRuntime/起動失敗の場合をテストする。固定版同梱が必要なら容量・ライセンス・セキュリティ更新の運用を記録する。利用者へ未対応の追加EXEを黙って実行しない。
- インストール先WindowsAppsを読み取り専用として設計し、設定・WebView2プロファイル・復旧・一時ファイル・結合依頼は書き込み可能な適切な場所へ置く。
- パッケージ化に伴うファイル/レジストリ仮想化、Office COM、PowerShell実行、単一起動、引数受け渡しを実インストールで検証する。

**初期検証の完了条件**：テストMSIXを導入して起動し、PDF読込→編集→PDF出力、作業保存/再開、Officeあり/なしの経路、Shell配送の最小ケースが成立する。実行できない環境項目は未検証として記録し、独立したUI作業は進める。重大なMSIX不適合を隠してNSIS成功で代替しない。

## 5. 日英UI切り替え

`自動 / 日本語 / English`を設定に追加する。自動はWindowsの利用言語から解決し、日本語以外は英語へフォールバックする。選択を永続化し、`document.documentElement.lang`、アクセシビリティ名、数値/単複表記も連動させる。

翻訳の対象は全画面、ツールチップ、ダイアログ、ヘルプ、通知、確認/検証エラー、進捗、空状態、復旧、出力比較、圧縮未達、暗号化、Office、結合依頼、設定、アプリ情報。`src/main.ts`だけ翻訳して完了にしない。

型付きの翻訳キーと日英辞書を設ける。推奨配置は`src/i18n/`、`src/settings.ts`、`src-tauri/src/settings.rs`。既存大規模ファイルの分割は必要箇所に限定し、全体の無関係なリファクタリングをしない。

Rust/コアのユーザー向けエラーと進捗は、安定したコード・引数とローカライズされた表示を分離する。文字列の日本語置換で分類しない。外部ライブラリ/OSの詳細エラーは翻訳された要約と詳細に分け、パスワードを漏らさない。

処理中・フォーム入力中の切り替えでも文書、選択、コメント入力、Undo履歴、出力設定を失わない。安全に即時切り替えできない局面は処理後に適用し、意味を表示する。グループ名や文書内容を翻訳しない。

**完了条件**：翻訳キー/引数の整合性テスト、設定再起動保持、英語OSでの初期選択、主要正常系と誤パスワード/保存不可/壊れた入力/Officeなし/復旧失敗の実アプリ確認が通る。英語の長いラベルが切れない。

## 6. 設定・案内・復旧データ管理

言語、テーマ、アプリ/パッケージバージョン、サポート、プライバシー、同梱ライセンスに到達できる画面を用意する。リンク先を捏造しない。URL未確定でもローカルの案内文・掲載文を作成し、本番準備の未充足として記録する。

復旧データが元文書のコピーを含むこと、パスワード付き入力の作業コピーが現状は復号済みで保存されることを日英で説明する。保存場所・復旧容量・削除操作を分かりやすく示す。削除はアプリ所有の復旧データに限定し、ユーザーが保存した`.pdftk`や元文書を削除しない。

復旧の保存方針を明確化する。無効化や削除後に、編集中の自動保存が説明なく即再作成する矛盾を避ける。必要なら自動保存設定と終了時の警告を整合させる。データ保存の保護要件を評価し、必要な対策と残存リスクを記録する。暗号化する場合はWindowsユーザーに結び付いた鍵管理、破損/復号失敗、旧平文からの移行をテストし、独自暗号を作らない。

**完了条件**：設定保存失敗、復旧削除、編集中/処理中の削除要求、強制終了からの復元、平文/保護方式の説明と実態の一致が検証される。

## 7. キーボード・画面・選定アイコン

主要操作をマウスなしでも進められるようにする。ページへのフォーカス、矢印移動、Space選択、範囲/複数選択、Enterプレビュー、メニュー操作、ダイアログ内フォーカスと閉じた後の復帰を点検する。ドラッグの代わりとなる移動・コピー操作を整える。

Narratorでページと選択状態、フォームラベル、処理状態を確認する。ロールと親子関係を整合させる。ライト/ダーク、高コントラスト、100/150/200%表示、宣言する最小画面サイズで日英UIを検証する。対応していない支援機能をStore説明で宣言しない。

採用するデザイン基準は次の保存済み画像。ユーザーが選んだのは、3案の中央にあった縦長の大きいPDF文字の案であり、後から生成された別案に置き換えない。

- `assets/branding/koharu-pdf-selected-review.png`
- SHA256：`5A07BE8EEF26FECAA0717A47B1B2745F610E3A46B4155DF3A3F0B2224DE6F9A4`
- 濃紺のやや細めの大きなPDF文字、文字に沿う白縁、矩形の帯なし、元のKoharuのタンポポに重ねる。

この画像はレビュー用であり、生成時の背景欠け/縁の乱れを点検して製品用に整える。文字の比率や配置は選定案を維持する。元の参照画像を残し、完成版を別名保存する。16/24/32/48pxとStore表示でPDFが読めるか実寸確認してICO/PNG/MSIX素材を生成する。画像の大幅な再設計はしない。

**完了条件**：キーボードだけの読込→選択→整理→出力を試し、日英/各表示倍率の画面証跡と、タスクバー/スタート/アプリ内の実アイコンを確認する。

## 8. MSIXのExplorer連携

既存`IExplorerCommand`を活用し、MSIXマニフェストのCOM登録・`windows.fileExplorerContextMenus`へ統合する。NSISのHKCU登録をMSIXのインストール時フックとして流用しない。必要なcapabilityは用途を記録し、不要な権限は追加しない。

Shell DLLは対象Explorerと同じx64。メニュー構築中にPDF読込や長時間処理をしない。タイトルを日英対応し、OS言語/アプリ設定との規則を記録する。言語・有効設定の変更反映を検証する。MSIXでは登録自体が宣言的である点を踏まえ、実現できない即時登録/解除UIを作らない。アプリ設定での表示抑制等を使う場合も実際のShell挙動を確かめる。

パッケージ化でDLLのホストプロセス、起動方法、保存先が変わる可能性を検証する。特に結合依頼のspoolをShellとアプリが同じ場所で読み書きできること、パッケージ更新後に古い絶対パスで起動しないことを確認する。現在の隣接EXE起動がそのまま使えると仮定しない。

テストIdentityと製品Identity、およびNSIS版が共存する場合のCLSID、単一起動、キューの衝突を防ぐ。製品CLSIDを変更する場合は旧登録の所有者確認と移行方針を定める。試験だけのために利用者の登録を置き換えない。

**完了条件**：実Explorerで複数PDF選択→右クリック→結合依頼が1件届く→順序確認→結合を確認する。2/20/100件、日本語/空白/長いパス、起動前/起動済み、誤パスワード/壊れたPDF、重複依頼、解除/更新後の状態も確認する。COM直接呼び出し試験だけで実右クリック受入完了としない。

## 9. 更新・NSIS版からの移行

Store版のバイナリ更新はStoreに任せ、NSISや独自更新プラグインでStore管理のファイルを上書きしない。Store外テストのN→N+1導入試験と、実Store配信の試験は別の結果として記録する。

MSIX版の設定・WebView2データ・復旧データの実パスを取得し、旧`lab.dailyai.pdf-toolkit`の保存先や結合キューとの関係を検証する。同じIDなら自動的に共有されるとは考えない。

移行は元データを残すコピーを基本とし、成功確認後も旧版の削除は勝手に行わない。旧データ発見、読込、必要なバックアップ、二重移行防止、失敗時の再実行を設計する。新旧が同時に同じ復旧ファイルを書き換えないようにする。

MSIXのアンインストールで削除されるデータと、ユーザーが選んだ場所に保存した文書・作業ファイルを区別して案内する。

**完了条件**：N→N+1更新後の日英/テーマ/復旧/作業ファイル維持、旧NSISデータ移行、失敗時に元データ不変、再移行、アンインストール後のShell解除とユーザーファイル保持を専用データで確認する。

## 10. 試験と完了判定

最初に現行テストの基準結果を取り、新規不具合と区別する。挙動が変わる箇所は意味のある回帰テストを追加する。低影響の文言/画像差し替えに実装をなぞるだけのテストを増やさない。

既存の基本コマンドは以下。使用中の環境とlockfileを確認して実行する。

```powershell
cargo test --workspace --locked
cargo test --manifest-path crates/shell-bridge/Cargo.toml --locked
cargo fmt --all -- --check
cargo fmt --manifest-path crates/shell-bridge/Cargo.toml -- --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo clippy --manifest-path crates/shell-bridge/Cargo.toml --all-targets --locked -- -D warnings
node --experimental-strip-types --test scripts/test-output.mjs
npm run build
```

新MSIXの生成・署名・導入・更新・解除コマンドは、実際に作成したスクリプトの引数と実行ログを記録する。存在しないCLIフラグやツールを推測で成功扱いしない。

専用環境で次の表を埋める。

| 試験軸 | 必須の確認 |
|---|---|
| OS/環境 | 宣言する最小OSと主要なWindows 11、x64、標準ユーザー、開発ツールなし |
| 言語/画面 | 日本語OS/英語OS、自動/明示切替、再起動、100/150/200%、明暗・高コントラスト |
| 依存 | Officeあり/なし、WebView2あり/なしの設計どおりの挙動、PDFiumのパッケージ内ロード |
| 基本回帰 | 編集/Undo、注釈、全形式出力、v1/v2/v3読込、保存/復元 |
| 追加機能 | 圧縮の実bytesと未達了承、AES-256、装飾、比較、キャンセル、100ページ |
| 異常系 | 壊れた文書、誤パスワード、保存権限なし、容量不足、入力先消失、長いパス |
| 配布 | 新規導入、同一Identityの更新、NSISからの移行、起動中更新、解除/再導入 |
| OS連携 | 実Explorer右クリック、2/20/100件、Shellロード中の更新/解除、再サインイン等の後の状態 |
| 品質 | キーボードのみ、Narrator、意図しない通信/秘密値ログなし、必要なライセンス同梱 |

各結果に、実施日、OS、対象パッケージ名/バージョン/ハッシュ、方法、期待値、実結果、証跡パスを付ける。モック、コア試験、CDP、実OS操作、実Store配信を区別する。実行不能は理由を付けて未検証とし、通過にしない。

Windows App Certification Kitを対象パッケージに適用してレポートを保存する。未解決の失敗は修正し、対象外と判断した項目には公式根拠を書く。WACK成功だけでStore審査合格とはしない。

## 11. 日英の掲載・審査資料

`docs/store/`に以下を作成する。

- `listing.ja.md`、`listing.en.md`：製品名、短い説明、詳細、機能、動作要件、Office依存、画像方式のOffice出力、ローカル処理、制限、リリースノート。
- `privacy.ja.md`、`privacy.en.md`：アクセスする文書、保存/復旧/一時データ、通信実態、削除方法、問い合わせ先。存在しない収集や暗号化を記載しない。
- `support.ja.md`、`support.en.md`：起動、Office未導入、保存、パスワード、復旧、Explorer、更新のFAQ。
- `certification-notes.md`：導入/起動/主要機能の確認手順、試験用PDF、Officeなしでの審査経路、Shell確認、capabilityの用途と既知の制限。
- `submission-checklist.md`：Identity、Publisher、名称予約、価格、市場、対象OS/アーキテクチャ、言語、年齢レーティング、連絡先、公開URL、素材と成果物の充足状況。

スクリーンショットは最終版の実アプリから日英で取得する。個人文書ではなく自作の試験文書を使い、説明と機能を一致させる。Store用画像の寸法・枚数・形式はその時点の公式要件を確認する。

Partner Centerの情報不足は、具体的な値/用途/影響を一つの一覧にまとめて問い合わせる。無料/有料、Publisher、連絡先を捏造しない。ローカル文書だけで公開URLの要件を満たしたことにしない。

## 12. 実行順序・記録・外部操作

推奨順序は以下。初期MSIX技術検証の結果を各工程へ反映する。

1. 現状/基準試験の確認、MSIX技術検証、Identity/依存/保存先の判断。
2. 翻訳基盤と日英UI、設定・アプリ情報。
3. 復旧管理、キーボード/表示支援、選定アイコンの製品化。
4. ExplorerのMSIX登録と配送、更新・NSISデータ移行。
5. 最終パッケージ、クリーン環境の受入、認定前検査。
6. 日英掲載資料・スクリーンショット・提出チェックリスト。

実装時に`docs/msix-implementation-plan.md`を具体化し、`docs/msix-progress.md`、`docs/msix-test-report.md`、`docs/msix-decisions.md`を維持する。進捗は各成果物の未着手/実装中/検証待ち/完了/外部情報待ちで示す。環境がないことを理由に未検証を消したり、全体100%と報告したりしない。

通常のローカル実装・生成物作成・検証は本書の範囲で進め、各工程ごとに不要な承認待ちを作らない。本書を実行する指示だけでは、課金、外部サイトへの公開、Partner Centerへの提出・本番公開、メッセージ送信まで許可されたとは扱わない。必要な外部操作は具体的な成果物と差分を用意してから、既存の許可を確認し、不足分だけ確認する。

認証・外部情報・検証環境が欠ける場合も、影響する工程と独立した作業を分けて可能な範囲を完了する。実行後は次の形で報告する。

- 実装した内容と残項目。
- ローカル検証完了/Store提出準備完了/公開完了のどこまで到達したか。
- 最終MSIXの絶対パス、Identity、Version、サイズ、SHA256、テスト署名か提出用か。
- 実行した検査・実OS試験の結果、未検証条件、重大な制限。
- 日英掲載資料と検証記録へのリンク。
- ユーザーから必要な情報が残る場合、その値と理由の短い一覧。

## 13. 公式資料

以下は2026-09-22時点の調査元。実行時にも関連箇所を再確認し、パッケージ方式が異なる説明を混同しない。

- [MSIXのStoreパッケージ要件](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/app-package-requirements)
- [Windowsアプリの配布方式](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/choose-distribution-path)
- [パッケージ化アプリのExplorer連携](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/integrate-packaged-app-with-file-explorer)
- [WebView2 Runtimeの配布](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)
- [MSIXアプリのStore掲載情報](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/add-and-edit-store-listing-info)
- [Microsoft Store Policies](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies)
- [TauriのMicrosoft Storeガイド](https://v2.tauri.app/distribute/microsoft-store/)：現行の標準案内はEXE/MSI経路。本計画のMSIX工程とは区別して参照する。

---

**開始指示：** まず現状と差分を確認し、本書に沿ってMSIX技術検証を始めてください。計画の提示だけで止まらず、実装・検証・提出資料まで進め、未確認のものを完了扱いせず、最後に到達段階と成果物を報告してください。
