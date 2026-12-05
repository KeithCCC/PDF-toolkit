# Koharu PDF 1.1.1 のストア更新

対象は x64 の `KoharuPDF_1.1.1.0_x64.msix` です。インストール済みの Store 版 1.1.0.0 と同じ製品 ID `DailyAILab.KoharuPDF`、発行元 `CN=A9AE2965-A388-477D-A02E-CE0058BE1D00` を使用しています。

1. [Partner Center](https://partner.microsoft.com/dashboard) で既存の「Koharu PDF」を開き、製品リリースから更新を開始します。
2. 登録済みのパッケージのバージョンを確認し、「パッケージ」に `KoharuPDF_1.1.1.0_x64.msix` を追加します。提出用 MSIX は公開時に Microsoft Store が署名します。
3. 日本語と英語の掲載情報を開き、「新機能」欄にそれぞれ `whats-new.ja-JP.txt` と `whats-new.en-US.txt` の内容を貼り付けます。
4. パッケージの検証結果と提出内容を確認し、認定に送信します。

`validation.json` に、この MSIX のローカル検証結果を記録しています。Partner Center 上の登録済みバージョンとアップロード後の検証結果は、更新画面で確認してください。

- [Microsoft Learn の更新提出手順](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/publish-update-to-your-app-on-store)
- [MSIX のバージョンと署名要件](https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/app-package-requirements)
