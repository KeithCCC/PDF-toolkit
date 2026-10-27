# MSIX進捗 — 04_MSIX_Store_Master_Prompt.md

- 2026-09-22 開始。現在の作業ツリーの変更を保持。
- Ruling: 既存branch linkを継続する — 未コミットの追加機能が必須の基点であり、HEADだけの新worktreeでは欠落するため。既存変更と新変更の混在は差分と記録で追跡する。
- Ruling: Master Promptは実行仕様であり詳細なコード手順は未作成。実装計画を作り、変更単位でテスト→実装→検証を進める。
- SDK 10.0.26100.0のMakeAppx、WACKの存在を確認。実行/認定成功はまだ未確認。
- 本番Identity/Publisherはユーザー回答を保存済み。価格/市場/公開URLは未回答。

| 工程 | 状態 |
|---|---|
| 基準試験・MSIX基盤 | Test/Store実装、MakeAppx生成・検証通過。最終成果物はartifact.json |
| ランタイム/共有キュー | チャネル分離とCOM宣言を実装。実パッケージOS検証待ち |
| 日英UI | 辞書・保存・切替を実装、WebView2実画面で検証。小さな残項目はdecisions参照 |
| 設定・復旧・移行 | 設定/削除/コピーを実装。保存・失敗・上書き防止テスト通過。旧版との実移行は検証待ち |
| 操作性・アイコン | 選定アイコン反映、キーボード複数選択確認。Narrator/表示倍率の全受入は未検証 |
| 実MSIX/OS検証 | 証明書信頼の許可待ち。インストール、更新、解除、Explorer、WACK未実施 |
| 掲載資料・最終レビュー | 日英原稿保存、独立レビューと重要指摘修正。公開URL/価格/市場は外部情報待ち |

## 検証と現時点の到達点
ローカル実装と一部検証まで。Store提出準備完了・公開完了ではない。

- Rust workspace、Shell、Node辞書/出力/復旧テスト、manifestテストを実行。正確な結果はmsix-test-report.md。
- `scripts/verify-msix-ui.mjs` は未インストールのmsix-testチャネルだけを操作し、通常版とStore版のデータに触れない。
- 日英画面、編集内容保持、Space複数選択、ライセンス、英語エラー、自動保存再開を確認。
- レビュー修正：言語切替時の必須補間引数不足、単一起動ID衝突、復旧設定変更時の不整合、Office/受信エラーの翻訳。
- 最終判断・小さな残項目はmsix-decisions.md、提出前項目はstore/submission-checklist.md。
