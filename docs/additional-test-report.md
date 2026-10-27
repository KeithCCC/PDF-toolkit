# 追加開発テスト記録

実施日：2026-09-20。基点：`a747cfa`。対象は初期のRustコア実装で、追加機能全体の受入完了ではない。

## 自動検証

| 検証 | 結果 |
|---|---|
| `cargo test -p pdf-toolkit-core` | 28件成功（既存14件＋追加14件） |
| `cargo clippy -p pdf-toolkit-core --all-targets -- -D warnings` | 成功 |
| `cargo fmt --all -- --check` | 成功 |
| `cargo check -p pdf-toolkit` | 成功 |

出力・圧縮テストは未実装での失敗を確認してから実装した。Unicodeのsoft hyphenだけからなるパスワードについて、空へ正規化されるため従来の非空チェックを通る回帰テストの失敗を確認。暗号化直後の空パスワード認証を検査する修正後、成功を確認した。

## 実PDFによる検証

- Decimal MB、1 byte境界、ゼロ・桁あふれ・不正形式、品質優先選択、達成不能、暗号化の容量増分を検証。
- PDF暗号辞書のV=5、R=6、暗号フィルタAESV3を確認。PDFiumで正しい日本語パスワードのみ受理し、毎回の出力が乱数によって変わることを確認。
- RGB画像入り2ページ＋日本語FreeText注釈の試料で、本文検索文字・ページ数・注釈を保持。Mask付き画像は変更せず理由を返す。キャンセル・不正品質値も検証。
- 圧縮＋暗号化試料は入力2,366,536 bytesから最終441,304 bytesへ縮小し、1,000,000 bytesの目標を達成。この結果はテスト試料の実測値であり、任意のPDFでの達成を保証しない。
- 独立したMuPDFで正誤パスワード、2ページ、検索テキスト、日本語注釈Contentsを確認。レンダリング画像 `output/verification/additional-compressed.png` も目視し、本文・注釈・画像の表示を確認。

検証用PDFと画像は `output/verification/` 配下の生成物で、Git管理しない。試料中のパスワードはテスト専用。

## 2026-09-21：GUI統合・回帰

Windows上の実Tauri/WebView2アプリ（検証専用ID `lab.dailyai.pdf-toolkit.verification`）を使用。`scripts/verify-additional.mjs` が通常アプリIDを拒否し、検証用作業だけを操作する。

- `cargo test --workspace`：通常41件成功。100ページ性能テスト1件は通常実行ではignore、releaseテストバイナリで別途実行して成功。
- `cargo clippy --workspace --all-targets -- -D warnings`、fmt、`npm run build`、デバッグアプリのビルド成功。
- `node --experimental-strip-types --test scripts/test-output.mjs`：2件成功。
- ネイティブ統合試験：目標0.1MBに対し暗号化後約71.1KBを達成。1 byte目標は約23.6KBで未達として扱い、了承なしの保存を拒否。
- 全2ページの比較画像、確認したbytesと保存ファイルサイズの一致、編集後の古いトークン拒否、保護設定を持つ作業の再開時にパスワードが必要なことを確認。
- 実アプリからキャンセルし、保存済み出力のSHA-256が変わらないことを確認。DOCX/XLSXへの出力も成功。
- 独立したMuPDFで暗号化出力を認証、2ページと本文検索文字、日本語注釈を確認。ZIP内manifestを調べ、v2の保護フラグがあり秘密値・passwordフィールドがないことを確認。
- 前後比較・未達了承の画面を `output/verification/additional/comparison.png` で目視。

### 不具合の再現と修正

- パスワードなしのlopdf読み込みでは暗号辞書しか取得できず、後からdecryptしてもプレビューにページがないことを再現。読み込み時に認証を渡す修正で描画成功。
- 注釈 `/P` がページツリー全体を圧縮除外にする問題を再現。保護参照の走査をPage/Pagesで止め、本文画像だけを圧縮できることを確認。
- ExtGStateのSMaskグループ内画像が変換される問題を、間接参照・直接辞書の両方で再現。マスク参照を保護対象に追加してサンプル保持を確認。
- 最終検証をページごとにキャンセル可能なPDFium描画検証へ変更。誤認証・ページ数不一致・途中キャンセルをテスト。
- PDFiumの個別FFI呼び出し間で別スレッドの処理が混ざる問題を、12スレッドの誤認証＋読み込み＋書き出し＋描画で再現。Engine操作全体の排他制御後、並列回帰を含む全テストが成功。
- CMYK、Decode付き画像のサンプル保持、共有画像の最大配置、UserUnit、回転を含むForm行列、元解像度を超えない縮小を確認。

### 100ページ性能試験

`hundred_page_scan_benchmark` をreleaseプロファイルで実行。100個の独立した1024×768画像XObjectを持つ合成試料（絵柄は繰り返し）。ページ番号の検索テキストと全100ページを維持。

| 入力 | 最終出力 | 処理時間 | ピークWorking Set | 候補 |
|---:|---:|---:|---:|---:|
| 117,259,716 bytes | 32,106,221 bytes | 5.41秒 | 632,516,608 bytes | 3 |

時間はコアの候補生成、メモリは試料生成を含むテストプロセスをWindowsで測定。実スキャン原稿の多様性やアプリ全体のピークは別途測定が必要。記録は `output/verification/100-page-performance.json` と `100-page-memory.json`。

## 前回時点の制限（2026-09-21・このタスク開始前）

- GUI統合は検証ビルドに含む。リリース実行ファイル・インストーラーは未更新。
- 画像再圧縮は8bit DeviceRGBに限定。透明度・特殊色空間・注釈等は保持。Type3フォント・Pattern・解析困難な配置ではDPI縮小を行わず理由を表示。
- 番号・透かし、Explorer連携と登録・解除は未実装。
- 同じ出力設定の再適用でもUndo履歴が増える軽微な指摘を記録。機能上の重要指摘は修正済み。
- 実ユーザー文書や別のWindows環境での統合受入は未実施。


## 2026-09-21 継続実行：v0.2.0

### 今回実行した検証

- `cargo test --workspace --no-default-features`：53件成功、性能試験1件は通常実行対象外。`cargo clippy --workspace --all-targets -- -D warnings`、fmt、TypeScript/Vite成功。
- Shell独立crate：2件、clippy/fmt、x64リリースDLL、実COMによる2/20/100/2ファイル・317文字の日本語/空白パス。長いパスはShellが返した短縮別名の正規化後ファイル同一性で確認。詳細 `shell-bridge.md`。
- `verify-decorations.mjs`：専用IDの実TauriアプリでUndo/Redo、保存/再開、PDF/DOCX/XLSX、装飾＋圧縮＋AES-256、最終bytes一致。
- MuPDFで保護PDFを正しいパスワードだけで開けること、元の検索テキスト、番号・日本語透かしの描画を確認。DOCX/XLSXは各2ページ画像を抽出して確認。ページ全体を装飾のために画像化せず、透過文字画像を独立Formとして追加。
- `verify-merge.mjs`：起動済みアプリへ複数依頼、重複配送、自然順、選択順、失敗時に作業不変、元グループ保持、100ファイル→200ページ。
- `verify-merge-ui.mjs`：モーダル内の進捗/キャンセル、重複操作時busy維持、複数グループの保存済み装飾が維持されること。
- 装飾のCropBox・回転・UserUnit・可視領域交差、対象ID・コピー・保存、再生成で二重描画しないことをRustテスト。
- 読み込み中で削除できない受付ファイルではエラーを返し、依頼を保持。全入力成功前に作業を変更しないテスト。
- `npm run tauri -- build`：v0.2.0 NSIS生成成功。WebView2オフラインインストーラー、PDFium、内容ハッシュ名のShell DLL、ライセンスを同梱。
- 新規導入の終了コード0。登録済みCoCreateInstance + IShellItemArrayで配布版を起動し、2つの対象PDFが1つの依頼として届いた。通常アプリの既存復旧データは開いたり破棄したりしていない。

### 現在の制限

- 実Explorerの右クリックメニューを操作する受入、Windows 11各環境、OS再起動をまたぐロード中DLLの解除は未検証。COM配送試験と実Explorer操作を同一視しない。
- 装飾の日本語文字は同梱Noto Sans JPで作る透過画像。元PDF本文は検索可能だが、追加した装飾文字自体は検索テキストではない。余白・サイズは物理ptへ換算し、収まらなければ縮小する。
- 手元PCの自動試験の結果であり、別PC、実プリンター、実業務文書の網羅検証ではない。
- 同じ出力設定の再適用でもUndo履歴が増える既知の軽微事項は維持。


### 最終インストーラー検証

- 新規導入・同版再導入・0.1.0から0.2.0への更新：終了コード0。ユーザー単位の登録は1つ。
- 導入EXEの差分はTauriのbundle marker `UNK`→`NSS`の3 bytesだけで、これを正規化すると最終release EXEと完全一致。
- 更新後の登録済みCOMから20ファイルを渡し、導入アプリで1依頼・全20件・エラー0を確認。2件の新規起動試験と別に実施。
- アンインストール終了コード0。対象のメニュー登録・CLSID登録・導入EXEが消えた。Explorer強制終了はしていない。
- 配布物：`target/release/bundle/nsis/PDF Toolkit_0.2.0_x64-setup.exe`
- サイズ：226,493,460 bytes。SHA-256：`66fbdf750259f0e65606bd4e4909ef0fe70bc55ff14ba123f9585ba2d54876e4`。
- 実Explorer操作が未確認のため、追加開発進捗は85％。機能実装/COM/アプリ/配布試験の成功を、実右クリックの受入完了とは扱わない。
