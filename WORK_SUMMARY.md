# Koharu PDF 作業サマリー

記録日：2026-09-22（日本時間）  
プロジェクト：`C:/Development/projects/PDF-toolkit`／ブランチ：`link`

## 現在の到達点

追加機能、名称変更、選定アイコン、日英UI、MSIX生成を実装し、ローカル自動テストと実画面検証を実施した。日英の掲載文・画像を用意し、ユーザーがPartner Centerの入力を進めている。

**Store提出準備完了・審査通過・公開完了ではない。** 実MSIXの導入・OS連携・更新／削除・WACK等が残る。Partner Centerへの保存・画像アップロード完了も、このタスクでは確認していない。

追加変更はローカルに未コミット・未Pushで残っている。過去に実施したコミット・Pushとは区別する。

## 実装・デザイン

- PDFのページ整理、結合・分割・抽出、圧縮、目標容量判定、パスワード保護、出力比較・確認。
- ページ番号・透かし・コメント、作業形式v3、従来形式の読み込み。
- Explorer向けRust COMブリッジ、結合依頼キュー、選択順序・エラー確認、NSIS登録・解除。
- アプリ名を **Koharu PDF**、アプリ版を **0.2.1** に変更。
- 日本語／英語／Windows言語に合わせる設定、テーマ、設定保存、プライバシー・ヘルプ・ライセンス表示。
- 復旧データ削除と自動保存無効化、再有効化時の現在データ保存、旧版復旧データの上書きしないコピー。
- MSIX Test／Storeのビルド、内部アプリ識別子、COM CLSID、保存先・キューを分離。
- WebView2不足時の案内と、DLL・ライセンス・アイコンの梱包。

アイコンは当初の下部バッジから、大きな「PDF」を文字だけのハンコのように重ねる方式へ変更。細めで背の高い文字の候補の**中央案**をユーザーが選定した。背景・透明境界を補修した原画は `assets/branding/koharu-pdf-final.png`。Windows ICOとUI PNGへ反映済み。詳細は `assets/branding/README.md`。

仕様：[MSIX Master Prompt](04_MSIX_Store_Master_Prompt.md)。進捗：[docs/msix-progress.md](docs/msix-progress.md)。

## Store識別情報・配布物

ユーザーから受領し、`packaging/msix/store-profile.json` に保存した値：

| 項目 | 値 |
|---|---|
| Identity Name | `DailyAILab.KoharuPDF` |
| Publisher | `CN=A9AE2965-A388-477D-A02E-CE0058BE1D00` |
| PublisherDisplayName | `Daily AI Lab` |
| MSIX候補版・CPU | `1.0.0.0`／x64 |

Store候補：`output/msix/Store/KoharuPDF_1.0.0.0_x64.msix`。未署名・未提出、15,892,101 bytes。  
SHA256：`EFA05B0F7CBD35A73540FC05206A403488B6237C32E80402653E8E181E67C4A3`

最新情報は `output/msix/Store/artifact.json`。テスト用は `output/msix/Test/`、Identityは `KoharuPDF.Verification`。

## 検証

- Rust workspace：60件成功、性能テスト1件ignored。
- Shell：3件成功。Node（翻訳・出力・復旧）：7件成功。
- MSIXプロファイル／manifest検証、Test／StoreビルドとMakeAppx生成成功。
- 分離した実WebView2で、日英切替、編集データ保持、キーボード複数選択、ライセンス、英語エラー、自動保存無効化・再開を確認。
- 独立レビューで見つかった言語切替の補間エラー、単一起動ID衝突、復旧設定の不整合、Office／受信エラーの翻訳漏れを修正。

実画面試験は**未インストールのテスト用実行ファイル**で実施した。過去のNSISやCOM単体試験の成功を、実MSIXのExplorer試験成功として扱わない。

詳細：[検証記録](docs/msix-test-report.md)、[判断と既知事項](docs/msix-decisions.md)。

## Store掲載文とプライバシー

日本語と英語（米国）の「説明」「製品の機能」を貼り付け用に会話中で提供した。英語版には指定により **“Built with Rust for a lightweight, responsive experience”** を説明と機能に追加。初回申請の「このバージョンの最新情報」は空欄と案内した。

掲載文では、PDFからWord／Excelへの出力はページ画像でOCRではないこと、Office入力変換の依存、容量目標の非保証、作業・復旧ファイルの非暗号化を説明している。

原稿は `docs/store/` の `listing.ja.md`、`listing.en.md`、`privacy.ja.md`、`privacy.en.md`、`support.ja.md`、`support.en.md`。審査手順と提出チェックリストも同フォルダー。掲載文ファイルは初期原稿で、会話中の最終貼り付け文とは表現が異なる。

Partner Centerでは「個人情報を使用しません」を選んでも、宣言機能に基づきプライバシーポリシーが必要との表示が出た。公式説明では権限の検出によって自動的に「はい」とされる場合がある。`runFullTrust` は宣言しているが、今回の判定原因がそれだけかは未確認。実態に沿うポリシー登録を案内した。公開URL／本文登録の完了は未確認。

参考：[Microsoft公式のMSIXプライバシー説明](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/support-info)。

## 掲載画像の成果物

日本語・英語とも実アプリの **1600×900 PNGを4枚**作成。架空の4ページ企画資料を使い、1. ページ整理、2. プレビューとコメント、3. 書き出しと装飾、4. 言語・テーマ等の設定、の順に撮影した。個人文書は使っていない。撮影後にテスト版の復旧データと設定を撮影前へ戻した。

| 用途 | 場所 |
|---|---|
| 日本語スクリーンショット4枚 | `output/store/ja-JP/01-ページ整理.png` ～ `04-日本語設定.png` |
| 日本語スクリーンショットZIP | `output/store/Koharu-PDF-Store-ja-JP.zip` |
| 共通ロゴ3枚 | `output/store/logos/300x300.png`、`150x150.png`、`71x71.png` |
| 共通ロゴZIP | `output/store/Koharu-PDF-Store-logos.zip` |
| 英語スクリーンショット4枚 | `output/store/en-US/screenshots/` |
| 英語版に同梱した共通ロゴ | `output/store/en-US/logos/` |
| 英語スクリーンショット＋ロゴZIP | `output/store/Koharu-PDF-Store-en-US.zip` |

ロゴは日英共通、すべて5MB未満。任意のポスター／ボックスアートは未作成。ZIPにはアップロード用画像だけを収録。PDF、撮影スクリプト、`before-*.pdftk`等のバックアップは作業用であり掲載対象ではない。

## 残項目

1. テスト証明書の作成・信頼ストア登録の保留中の許可を確認し、署名付きMSIXを導入する。現時点で信頼ストア変更は未実施。
2. 実パッケージで共有キュー、Explorer右クリック（2／20／100件）、Office変換、更新・解除・再導入、旧版共存・移行を検証する。
3. クリーンOS、最低対応OS、WebView2なし／オフライン、Officeなし、Narrator、高DPIとWACKを確認する。
4. アプリ版0.2.1とMSIX版1.0.0.0の最終番号を確定する。製品画面が変われば掲載画像も更新する。
5. 公開サポート・プライバシー、価格、市場、年齢区分等とPartner Centerの保存状況を確認する。
6. 軽微な既知事項：Aboutのパッケージ版表示、言語切替後の一部補助表示、英語の単複数、LocalAppDataを移動した環境での旧版移行。
7. コミット・Push、Store提出・公開は別途指示に従う。

## 再開用コマンド

```powershell
# 分離したローカルテスト版を起動（MSIXインストールではない）
powershell -NoProfile -File scripts/start-msix-test.ps1
# Test MSIXの再ビルド
powershell -NoProfile -File scripts/build-msix.ps1
# Store候補の再ビルド
powershell -NoProfile -File scripts/build-msix.ps1 -Mode Store -ProfilePath packaging/msix/store-profile.json
```

再ビルド後は `artifact.json` のサイズ・ハッシュを確認する。`output/` の生成物は通常Git対象外であり、ソースのPushだけでは共有されない。
