# Work log

## 2026-09-20 — Basic版と追加開発プロンプトの保存

- Branch: `link`
- Rust＋TauriによるPDF整理、注釈、作業保存・復旧、DOCX/XLSX変換、Office入力を実装。Koharu準拠の日本語UIとNSIS配布を追加。
- 依存ロック、PDFium取得・ハッシュ検証、同梱ライセンス、試験スクリプト、要件対応と検証記録を保存。
- 圧縮・容量指定、ページ番号・透かし・パスワード、Explorer結合の追加開発プロンプトを作成。追加実装はこのコミット後に開始する。
- 検証：Basic版のRustテスト14件、fmt/clippy、TypeScript、release/NSIS、導入・起動・アンインストールは `docs/test-report.md` に記録。コミット前にRustテストとフロントエンドビルドを再実行。
- 制限：Office未導入の別OS、実プリンターなどの環境互換試験は未実施。配布バイナリ・生成出力・取得DLLは除外し、再生成手順をGit管理する。

## 2026-09-20 — コミット・プッシュ後の追加開発開始

- `a747cfa` を `origin/link` へプッシュ済み。
- 追加実装計画・進捗・要件対応表を作成し、容量判定、非破壊圧縮の初期処理、AES-256暗号化をRustコアへ追加。
- Rustテスト28件、clippy、fmt、Tauri check成功。PDFiumとMuPDFで暗号化PDFを検証。
- 追加コードはローカルで未コミット。GUI・装飾・Explorer連携は後続作業。詳細は `additional-progress.md` と `additional-test-report.md`。

## 2026-09-21 — 圧縮フェーズのGUI統合

- 画像配置に基づくDPI縮小、最大8候補探索、暗号化後の容量判定と保存までを実装。全ページ比較・未達了承・キャンセル・候補無効化を接続。
- グループの出力設定と保護フラグをv2作業へ保存、v1移行と秘密値非保存を検証。番号・透かしに先行して出力UIを統合。
- Rust41件、UI入力2件、実Tauri操作、独立MuPDF、100ページ性能、fmt/clippy/buildを検証。レビュー指摘とPDFium並列問題は再現後に修正。
- フェーズ2の25点を加算し全体25％。Shell実証・装飾・全機能の統合・配布は未完了。変更は未コミット。

## 2026-09-21 00:47 JST — 追加開発25％時点のコミット・プッシュ

- Branch: `link`。PDF圧縮・目標サイズ・AES-256保護・全ページ比較・確認保存を追加したソース、v2作業保存とv1移行、検証スクリプト・進捗記録をまとめて保存。
- 検証：直前の開発でRust41件、UI入力2件、fmt/clippy/build、実Tauri操作、独立MuPDF、100ページ性能試験が成功。今回の保存では差分と検証ログ、ステージ内容を確認。
- 出力候補の無効化、キャンセル、注釈・マスク保持、PDFium並列処理の修正を含む。生成PDF・実行ファイル・取得DLLはGit対象外。
- 後続：ページ番号・透かし、Explorer結合、全機能統合とインストーラー。軽微な既知事項は同一出力設定の再適用でもUndo履歴が増えること。追加開発進捗は25％。


## 2026-09-21 — 追加プロンプトの保存確認・実行

参照タスクの03追加プロンプトを照合し、保存済み文書へ継続実行を記録。装飾設定・v3保存・出力統合、Explorer用Rust COMブリッジ、受付キューと順序/エラー確認画面、NSIS任意登録・所有登録解除を実装。独立レビューで装飾の複数グループ上書き・物理座標・結合設定説明、モーダルキャンセル・受付削除失敗・DLL遅延削除を修正。

Rust53件、Shell2件、UI入力2件、実Tauri操作、独立MuPDF、2/20/100選択COM試験、100ファイル200ページ結合、配布版への登録済みCOM配送、NSIS導入・旧版更新・解除に成功。実Explorer右クリック操作は未確認として85％。配布物0.2.0のSHA256/サイズと詳細はadditional-test-report.md。変更は未コミット・未Push。

## 2026-09-22 — Koharu PDFへの名称変更・アイコン追加

製品名、ウィンドウ、画面内、ヘルプ、ExplorerメニューをKoharu PDFへ変更し、v0.2.1へ更新。Koharuのタンポポアイコンに紺色のPDFバッジを重ね、Windows実行ファイル・画面・インストーラー・アンインストーラーへ反映。元画像と生成プロンプトはassets/branding/README.mdに記録。実行ファイル名、アプリ識別子、復旧データ保存先、作業形式とCOM識別子は維持。

Coreテスト50件成功（1件ignored）、Shellテスト2件成功、cargo fmtと差分空白チェック成功。実アプリのタイトル・ヘッダー・アイコン画像読み込みをCDPで確認し、output/verification/koharu-brand-ui.pngで外観を確認。ユーザーの復旧データには変更を加えていない。

最終ビルド成功。検証用の旧版0.2.0をインストール後、0.2.1の既定インストールから旧設置先を引き継ぎ、表示名・バージョン・Explorerメニュー更新と旧アンインストール登録の削除を確認。検証版のアンインストールも成功。最終配布物のサイズ・SHA256はoutput/verification/koharu-brand-installer.jsonに記録。ローカル試用用にtarget/release/pdf-toolkit.exeを起動。追加機能全体の実Explorer右クリック未確認（85％）は従来どおり。

## 2026-09-22 — MSIX実装・日英Store掲載準備のサマリー保存

日英UI、設定・復旧管理、Test/Store別MSIX生成、選定済みPDFスタンプアイコンを実装。Rust60件、Shell3件、Node7件とmanifest検証、分離した実WebView2の回帰検証を実施。Store候補はDailyAILab.KoharuPDF、1.0.0.0、未署名。

日本語・英語の貼り付け用掲載文を提供し、英語の機能には「Built with Rust for a lightweight, responsive experience」を追加。実アプリの1600×900スクリーンショットを日英各4枚、共通ロゴ300/150/71pxを作成し、output/storeにZIP保存。撮影後はテスト版のデータ・設定を復元した。

全体サマリーをプロジェクト直下WORK_SUMMARY.mdに保存。実MSIX導入・Explorer・更新/解除・WACK、公開情報確定は残作業。Store提出・公開、今回の変更のコミット・Pushは未実施。
