// Stable message identifiers shared by error construction and progress.
pub fn templates(key: &str) -> (&'static str, &'static str) {
    match key {
        "r000" => ("{key} がありません", "Missing {key}"),
        "r001" => (
            "出力結果が更新されました。もう一度確認してください",
            "The output has changed. Review it again before saving",
        ),
        "r002" => ("処理をキャンセルしました", "Operation cancelled"),
        "r003" => (
            "作業データを取得できません",
            "Unable to access project data",
        ),
        "r004" => ("ページがありません", "Page not found"),
        "r005" => ("PDFがありません", "PDF not found"),
        "r006" => ("OfficeでPDFに変換中…", "Converting with Office…"),
        "r007" => ("変換結果がありません", "No conversion result is available"),
        "r008" => ("変換形式が不正です", "Invalid output format"),
        "r009" => ("グループがありません", "Group not found"),
        "r010" => (
            "出力ファイル名が重複しています",
            "Output file names must be unique",
        ),
        "r011" => ("{} を変換中", "Converting {}"),
        "r012" => ("{}：{} / {} ページ", "{}: {} / {} pages"),
        "r013" => ("{}：圧縮候補 {} / {}", "{}: compression candidate {} / {}"),
        "r014" => (
            "{}：最終PDFを検証中 {} / {}",
            "{}: validating final PDF {} / {}",
        ),
        "r015" => ("出力結果が更新されました", "The output has changed"),
        "r016" => ("グループが不正です", "Invalid group"),
        "r017" => ("ページが不正です", "Invalid page"),
        "r018" => ("比較データがありません", "Comparison data is unavailable"),
        "r019" => ("ページが範囲外です", "Page is out of range"),
        "r020" => (
            "保存先フォルダーがありません",
            "Destination folder does not exist",
        ),
        "r021" => (
            "保存済み：{}。保存できなかったファイル：{}",
            "Saved: {}. Unable to save: {}",
        ),
        "r022" => (
            "作業ファイルの拡張子は.pdftkです",
            "Project files must use the .pdftk extension",
        ),
        "r023" => ("出力対象がありません", "Nothing to export"),
        "r024" => ("対象グループがありません", "Target group not found"),
        "r025" => ("サンプル.pdf", "Sample.pdf"),
        "r026" => ("抽出 {}", "Extract {}"),
        "r027" => ("分割位置が無効です", "Invalid split position"),
        "r028" => ("{} 分割", "{} split"),
        "r029" => ("同じグループです", "Cannot merge a group into itself"),
        "r030" => ("移動先がありません", "Destination not found"),
        "r031" => (
            "コメントをページ内に配置してください",
            "Place the comment inside the page",
        ),
        "r032" => ("未対応の操作です: {op}", "Unsupported operation: {op}"),
        "r033" => ("別の処理が実行中です", "Another operation is in progress"),
        "r034" => (
            "結合受付を取得できません",
            "Unable to access merge requests",
        ),
        "r035" => ("アプリを起動できませんでした", "Unable to start the app"),
        "r036" => ("結合依頼IDが無効です", "Invalid merge request ID"),
        "r037" => ("結合依頼ファイルが無効です", "Invalid merge request file"),
        "r038" => (
            "結合依頼ファイルが大きすぎます",
            "Merge request file is too large",
        ),
        "r039" => (
            "結合依頼IDが一致しません",
            "Merge request ID does not match",
        ),
        "r040" => ("未対応の起動引数です", "Unsupported launch arguments"),
        "r041" => (
            "結合依頼を受け取れません: {error}",
            "Unable to receive merge request: {error}",
        ),
        "r042" => ("結合依頼がありません", "Merge request not found"),
        "r043" => (
            "結合依頼の受付ファイルを削除できません。作業は変更していません",
            "Unable to delete the request file. Your project has not changed",
        ),
        "r044" => ("ファイルは1GBまでです", "Files must be no larger than 1 GB"),
        "r045" => (
            "この結合依頼は作業に反映済みです",
            "This merge request has already been applied",
        ),
        "r046" => (
            "結合対象を2件以上、重複なく選択してください",
            "Select at least two distinct files to merge",
        ),
        "r047" => (
            "除外するファイルを確認してください",
            "Confirm the files to exclude",
        ),
        "r048" => (
            "結合する入力の合計は1GBまでです",
            "The combined input size must be no larger than 1 GB",
        ),
        "r049" => ("読み込み失敗: {path}", "Unable to read: {path}"),
        "r050" => ("結合 {}", "Merge {}"),
        "r051" => (
            "圧縮するPDFを読み込めません",
            "Unable to read the PDF for compression",
        ),
        "r052" => (
            "圧縮前にPDFのパスワードを解除してください",
            "Unlock the PDF before compressing it",
        ),
        "r053" => ("{}付き画像は保持しました", "Images with {} were preserved"),
        "r054" => (
            "ImageMask画像は保持しました",
            "ImageMask images were preserved",
        ),
        "r055" => (
            "DeviceRGB以外の画像は保持しました",
            "Images outside DeviceRGB were preserved",
        ),
        "r056" => (
            "8bit以外の画像は保持しました",
            "Images with bit depths other than 8 were preserved",
        ),
        "r057" => ("画像サイズが不正です", "Invalid image size"),
        "r058" => (
            "画像サイズが対応範囲外です",
            "Image size is outside the supported range",
        ),
        "r059" => (
            "画像の寸法情報が一致しません",
            "Image dimensions do not match",
        ),
        "r060" => (
            "未対応の画像フィルターは保持しました",
            "Unsupported image filters were preserved",
        ),
        "r061" => (
            "画像のデータ長が一致しません",
            "Image data length does not match",
        ),
        "r062" => (
            "解像度は36～600dpiで指定してください",
            "Resolution must be between 36 and 600 dpi",
        ),
        "r063" => (
            "JPEG品質は1～100で指定してください",
            "JPEG quality must be between 1 and 100",
        ),
        "r064" => (
            "ページの親参照が循環しています",
            "Circular page parent reference",
        ),
        "r065" => (
            "解像度を保持しました：{error}",
            "Resolution preserved: {error}",
        ),
        "r066" => (
            "注釈またはマスクから参照される画像は保持しました",
            "Images referenced by annotations or masks were preserved",
        ),
        "r067" => (
            "変換形式またはページ数が無効です",
            "Invalid output format or page count",
        ),
        "r068" => ("ページサイズが不正です", "Invalid page size"),
        "r069" => (
            "1ページに複数の画像がある文書には未対応です",
            "Documents with multiple images per page are not supported",
        ),
        "r070" => ("画像のないページです", "This page has no image"),
        "r071" => (
            "セクション情報がありません",
            "Section information is missing",
        ),
        "r072" => (
            "印刷設定は1ページに収まる必要があります",
            "Print settings must fit one page",
        ),
        "r073" => ("画像参照がありません", "Image reference is missing"),
        "r074" => (
            "画像の関連付けがありません",
            "Image relationship is missing",
        ),
        "r075" => ("画像パスが不正です", "Invalid image path"),
        "r076" => (
            "変換結果にページがありません",
            "The converted document has no pages",
        ),
        "r077" => ("社外秘", "Confidential"),
        "r078" => ("装飾の色が無効です", "Invalid decoration color"),
        "r079" => ("ページ番号の値が無効です", "Invalid page numbering values"),
        "r080" => ("番号の位置が無効です", "Invalid page number position"),
        "r081" => ("透かしの位置が無効です", "Invalid watermark position"),
        "r082" => (
            "透かしの設定が無効です（1～200文字の1行）",
            "Watermark must be a single line of 1 to 200 characters",
        ),
        "r083" => (
            "ページ番号が上限を超えました",
            "Page number exceeds the limit",
        ),
        "r084" => ("ページ領域が無効です", "Invalid page area"),
        "r085" => ("未対応のページ回転です", "Unsupported page rotation"),
        "r086" => ("ページ階層が深すぎます", "Page hierarchy is too deep"),
        "r087" => (
            "装飾の画像サイズが大きすぎます",
            "Decoration image is too large",
        ),
        "r088" => (
            "装飾のページ数が一致しません",
            "Decoration page count does not match",
        ),
        "r089" => ("ページのUserUnitが無効です", "Invalid page UserUnit"),
        "r090" => (
            "ページに対して装飾の余白が大きすぎます",
            "Decoration margins are too large for the page",
        ),
        "r091" => ("配置行列が不正です", "Invalid placement matrix"),
        "r092" => (
            "ページ親参照が循環しています",
            "Circular page parent reference",
        ),
        "r093" => (
            "Formの入れ子が深いため解像度を保持しました",
            "Resolution preserved because Form nesting is too deep",
        ),
        "r094" => (
            "Type3フォントを含むため解像度を保持しました",
            "Resolution preserved because of Type3 fonts",
        ),
        "r095" => (
            "パターンを含むため解像度を保持しました",
            "Resolution preserved because of patterns",
        ),
        "r096" => (
            "配置の解析上限を超えたため解像度を保持しました",
            "Resolution preserved because placement analysis exceeded its limit",
        ),
        "r097" => (
            "画像配置の復元が不正です",
            "Invalid image placement restore",
        ),
        "r098" => ("XObject名がありません", "XObject name is missing"),
        "r099" => (
            "画像配置の寸法が不正です",
            "Invalid image placement dimensions",
        ),
        "r100" => ("Form参照が循環しています", "Circular Form reference"),
        "r101" => (
            "未対応XObjectのため解像度を保持しました",
            "Resolution preserved because of an unsupported XObject",
        ),
        "r102" => (
            "画像配置の保存と復元が一致しません",
            "Image placement save and restore do not match",
        ),
        "r103" => ("UserUnitが不正です", "Invalid UserUnit"),
        "r104" => (
            "結合するPDFは2～1000ファイルを選択してください",
            "Select 2 to 1000 PDFs to merge",
        ),
        "r105" => (
            "PDFの絶対パスが必要です: {path}",
            "An absolute PDF path is required: {path}",
        ),
        "r106" => (
            "同じファイルが複数回指定されています: {path}",
            "The same file was selected more than once: {path}",
        ),
        "r107" => ("選択一覧が大きすぎます", "Selection list is too large"),
        "r108" => (
            "結合依頼の上限に達しました。既存の依頼を処理してください",
            "Merge request limit reached. Process pending requests first",
        ),
        "r109" => ("挿入位置が無効です", "Invalid insertion position"),
        "r110" => ("ページを選択してください", "Select pages first"),
        "r111" => (
            "回転は90度単位です",
            "Rotation must be in 90-degree increments",
        ),
        "r112" => (
            "ファイル名に使用できない文字があります",
            "File name contains invalid characters",
        ),
        "r113" => (
            "Windowsの予約名は使えません",
            "Windows reserved names cannot be used",
        ),
        "r114" => ("目標サイズの書式が不正です", "Invalid target size format"),
        "r115" => (
            "目標サイズには正の数値を入力してください",
            "Enter a positive target size",
        ),
        "r116" => ("目標サイズが大きすぎます", "Target size is too large"),
        "r117" => (
            "目標サイズは小数点以下6桁までです",
            "Target size supports up to 6 decimal places",
        ),
        "r118" => (
            "目標サイズは0より大きい値にしてください",
            "Target size must be greater than zero",
        ),
        "r119" => ("有効な出力候補がありません", "No valid output candidate"),
        "r120" => (
            "パスワードは制御文字を除く1～127 UTF-8 bytesで入力してください",
            "Password must contain 1 to 127 UTF-8 bytes, without control characters",
        ),
        "r121" => (
            "暗号化するPDFを読み込めません",
            "Unable to read the PDF for encryption",
        ),
        "r122" => (
            "先に入力PDFのパスワードを解除してください",
            "Unlock the input PDF first",
        ),
        "r123" => (
            "暗号鍵の乱数を生成できません",
            "Unable to generate encryption key randomness",
        ),
        "r124" => (
            "所有者鍵の乱数を生成できません",
            "Unable to generate owner key randomness",
        ),
        "r125" => (
            "PDFの暗号化設定を作成できません",
            "Unable to create PDF encryption settings",
        ),
        "r126" => ("PDFを暗号化できません", "Unable to encrypt the PDF"),
        "r127" => (
            "空として扱われるパスワードは使用できません",
            "Passwords that normalize to empty cannot be used",
        ),
        "r128" => (
            "PDF処理の排他制御を取得できません",
            "Unable to acquire the PDF processing lock",
        ),
        "r129" => (
            "PDFを開けません。パスワードまたはファイルを確認してください",
            "Unable to open PDF. Check the password and file",
        ),
        "r130" => (
            "暗号化設定を読み取れません",
            "Unable to read encryption settings",
        ),
        "r131" => (
            "未対応のPDF保護形式です",
            "Unsupported PDF protection format",
        ),
        "r132" => (
            "このPDFの保護設定では編集できません",
            "This PDF does not permit editing",
        ),
        "r133" => ("PDFにページがありません", "PDF has no pages"),
        "r134" => (
            "空のグループは保存できません",
            "Empty groups cannot be exported",
        ),
        "r135" => (
            "ページ数が上限を超えています",
            "Page count exceeds the limit",
        ),
        "r136" => (
            "元PDFが作業データにありません",
            "Source PDF is missing from project data",
        ),
        "r137" => ("最終PDFを開けません", "Unable to open the final PDF"),
        "r138" => (
            "出力後のページ数が一致しません",
            "Output page count does not match",
        ),
        "r139" => ("色が無効です", "Invalid color"),
        "r140" => (
            "コメントのサイズまたは文字数が無効です",
            "Invalid comment size or text length",
        ),
        "r141" => (
            "目標未達のサイズを確認してから保存してください",
            "Review and accept the size above the target before saving",
        ),
        "r142" => (
            "開くパスワードを入力してください",
            "Enter the password to open the PDF",
        ),
        "r143" => ("画質を保持", "Preserve quality"),
        "r144" => ("可逆最適化", "Lossless optimization"),
        "r145" => (
            "最大{dpi} dpi / JPEG品質{quality}",
            "Maximum {dpi} dpi / JPEG quality {quality}",
        ),
        "r146" => (
            "最終PDFの認証に失敗しました",
            "Final PDF authentication failed",
        ),
        "r147" => ("入力IDが不正です", "Invalid input ID"),
        "r148" => ("元PDFがありません", "Source PDF not found"),
        "r149" => (
            "この作業ファイルのバージョンには対応していません",
            "Unsupported project file version",
        ),
        "r150" => ("不正な入力ID", "Invalid input ID"),
        "r151" => ("不正なページ情報", "Invalid page information"),
        "r152" => (
            "作業ファイルの展開容量は1GBまでです",
            "Expanded project data must be no larger than 1 GB",
        ),
        "r153" => ("保存先が不正です", "Invalid destination"),
        "r154" => (
            "元の入力ファイルは上書きできません。別名で保存してください",
            "Source files cannot be overwritten. Save under a different name",
        ),
        "r155" => (
            "同名ファイルがあります。上書きを確認してください",
            "A file with this name exists. Confirm overwrite",
        ),
        _ => ("不明なエラー", "Unknown error"),
    }
}
#[macro_export]
macro_rules! ui_message {
("r000" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r000", if $crate::i18n::english() { format!("Missing {}" $(, $arg)*) } else { format!("{} がありません" $(, $arg)*) }) };
("r001" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r001", if $crate::i18n::english() { format!("The output has changed. Review it again before saving" $(, $arg)*) } else { format!("出力結果が更新されました。もう一度確認してください" $(, $arg)*) }) };
("r002" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r002", if $crate::i18n::english() { format!("Operation cancelled" $(, $arg)*) } else { format!("処理をキャンセルしました" $(, $arg)*) }) };
("r003" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r003", if $crate::i18n::english() { format!("Unable to access project data" $(, $arg)*) } else { format!("作業データを取得できません" $(, $arg)*) }) };
("r004" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r004", if $crate::i18n::english() { format!("Page not found" $(, $arg)*) } else { format!("ページがありません" $(, $arg)*) }) };
("r005" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r005", if $crate::i18n::english() { format!("PDF not found" $(, $arg)*) } else { format!("PDFがありません" $(, $arg)*) }) };
("r006" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r006", if $crate::i18n::english() { format!("Converting with Office…" $(, $arg)*) } else { format!("OfficeでPDFに変換中…" $(, $arg)*) }) };
("r007" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r007", if $crate::i18n::english() { format!("No conversion result is available" $(, $arg)*) } else { format!("変換結果がありません" $(, $arg)*) }) };
("r008" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r008", if $crate::i18n::english() { format!("Invalid output format" $(, $arg)*) } else { format!("変換形式が不正です" $(, $arg)*) }) };
("r009" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r009", if $crate::i18n::english() { format!("Group not found" $(, $arg)*) } else { format!("グループがありません" $(, $arg)*) }) };
("r010" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r010", if $crate::i18n::english() { format!("Output file names must be unique" $(, $arg)*) } else { format!("出力ファイル名が重複しています" $(, $arg)*) }) };
("r011" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r011", if $crate::i18n::english() { format!("Converting {}" $(, $arg)*) } else { format!("{} を変換中" $(, $arg)*) }) };
("r012" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r012", if $crate::i18n::english() { format!("{}: {} / {} pages" $(, $arg)*) } else { format!("{}：{} / {} ページ" $(, $arg)*) }) };
("r013" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r013", if $crate::i18n::english() { format!("{}: compression candidate {} / {}" $(, $arg)*) } else { format!("{}：圧縮候補 {} / {}" $(, $arg)*) }) };
("r014" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r014", if $crate::i18n::english() { format!("{}: validating final PDF {} / {}" $(, $arg)*) } else { format!("{}：最終PDFを検証中 {} / {}" $(, $arg)*) }) };
("r015" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r015", if $crate::i18n::english() { format!("The output has changed" $(, $arg)*) } else { format!("出力結果が更新されました" $(, $arg)*) }) };
("r016" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r016", if $crate::i18n::english() { format!("Invalid group" $(, $arg)*) } else { format!("グループが不正です" $(, $arg)*) }) };
("r017" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r017", if $crate::i18n::english() { format!("Invalid page" $(, $arg)*) } else { format!("ページが不正です" $(, $arg)*) }) };
("r018" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r018", if $crate::i18n::english() { format!("Comparison data is unavailable" $(, $arg)*) } else { format!("比較データがありません" $(, $arg)*) }) };
("r019" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r019", if $crate::i18n::english() { format!("Page is out of range" $(, $arg)*) } else { format!("ページが範囲外です" $(, $arg)*) }) };
("r020" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r020", if $crate::i18n::english() { format!("Destination folder does not exist" $(, $arg)*) } else { format!("保存先フォルダーがありません" $(, $arg)*) }) };
("r021" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r021", if $crate::i18n::english() { format!("Saved: {}. Unable to save: {}" $(, $arg)*) } else { format!("保存済み：{}。保存できなかったファイル：{}" $(, $arg)*) }) };
("r022" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r022", if $crate::i18n::english() { format!("Project files must use the .pdftk extension" $(, $arg)*) } else { format!("作業ファイルの拡張子は.pdftkです" $(, $arg)*) }) };
("r023" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r023", if $crate::i18n::english() { format!("Nothing to export" $(, $arg)*) } else { format!("出力対象がありません" $(, $arg)*) }) };
("r024" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r024", if $crate::i18n::english() { format!("Target group not found" $(, $arg)*) } else { format!("対象グループがありません" $(, $arg)*) }) };
("r025" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r025", if $crate::i18n::english() { format!("Sample.pdf" $(, $arg)*) } else { format!("サンプル.pdf" $(, $arg)*) }) };
("r026" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r026", if $crate::i18n::english() { format!("Extract {}" $(, $arg)*) } else { format!("抽出 {}" $(, $arg)*) }) };
("r027" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r027", if $crate::i18n::english() { format!("Invalid split position" $(, $arg)*) } else { format!("分割位置が無効です" $(, $arg)*) }) };
("r028" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r028", if $crate::i18n::english() { format!("{} split" $(, $arg)*) } else { format!("{} 分割" $(, $arg)*) }) };
("r029" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r029", if $crate::i18n::english() { format!("Cannot merge a group into itself" $(, $arg)*) } else { format!("同じグループです" $(, $arg)*) }) };
("r030" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r030", if $crate::i18n::english() { format!("Destination not found" $(, $arg)*) } else { format!("移動先がありません" $(, $arg)*) }) };
("r031" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r031", if $crate::i18n::english() { format!("Place the comment inside the page" $(, $arg)*) } else { format!("コメントをページ内に配置してください" $(, $arg)*) }) };
("r032" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r032", if $crate::i18n::english() { format!("Unsupported operation: {}" $(, $arg)*) } else { format!("未対応の操作です: {}" $(, $arg)*) }) };
("r033" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r033", if $crate::i18n::english() { format!("Another operation is in progress" $(, $arg)*) } else { format!("別の処理が実行中です" $(, $arg)*) }) };
("r034" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r034", if $crate::i18n::english() { format!("Unable to access merge requests" $(, $arg)*) } else { format!("結合受付を取得できません" $(, $arg)*) }) };
("r035" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r035", if $crate::i18n::english() { format!("Unable to start the app" $(, $arg)*) } else { format!("アプリを起動できませんでした" $(, $arg)*) }) };
("r036" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r036", if $crate::i18n::english() { format!("Invalid merge request ID" $(, $arg)*) } else { format!("結合依頼IDが無効です" $(, $arg)*) }) };
("r037" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r037", if $crate::i18n::english() { format!("Invalid merge request file" $(, $arg)*) } else { format!("結合依頼ファイルが無効です" $(, $arg)*) }) };
("r038" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r038", if $crate::i18n::english() { format!("Merge request file is too large" $(, $arg)*) } else { format!("結合依頼ファイルが大きすぎます" $(, $arg)*) }) };
("r039" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r039", if $crate::i18n::english() { format!("Merge request ID does not match" $(, $arg)*) } else { format!("結合依頼IDが一致しません" $(, $arg)*) }) };
("r040" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r040", if $crate::i18n::english() { format!("Unsupported launch arguments" $(, $arg)*) } else { format!("未対応の起動引数です" $(, $arg)*) }) };
("r041" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r041", if $crate::i18n::english() { format!("Unable to receive merge request: {}" $(, $arg)*) } else { format!("結合依頼を受け取れません: {}" $(, $arg)*) }) };
("r042" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r042", if $crate::i18n::english() { format!("Merge request not found" $(, $arg)*) } else { format!("結合依頼がありません" $(, $arg)*) }) };
("r043" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r043", if $crate::i18n::english() { format!("Unable to delete the request file. Your project has not changed" $(, $arg)*) } else { format!("結合依頼の受付ファイルを削除できません。作業は変更していません" $(, $arg)*) }) };
("r044" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r044", if $crate::i18n::english() { format!("Files must be no larger than 1 GB" $(, $arg)*) } else { format!("ファイルは1GBまでです" $(, $arg)*) }) };
("r045" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r045", if $crate::i18n::english() { format!("This merge request has already been applied" $(, $arg)*) } else { format!("この結合依頼は作業に反映済みです" $(, $arg)*) }) };
("r046" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r046", if $crate::i18n::english() { format!("Select at least two distinct files to merge" $(, $arg)*) } else { format!("結合対象を2件以上、重複なく選択してください" $(, $arg)*) }) };
("r047" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r047", if $crate::i18n::english() { format!("Confirm the files to exclude" $(, $arg)*) } else { format!("除外するファイルを確認してください" $(, $arg)*) }) };
("r048" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r048", if $crate::i18n::english() { format!("The combined input size must be no larger than 1 GB" $(, $arg)*) } else { format!("結合する入力の合計は1GBまでです" $(, $arg)*) }) };
("r049" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r049", if $crate::i18n::english() { format!("Unable to read: {}" $(, $arg)*) } else { format!("読み込み失敗: {}" $(, $arg)*) }) };
("r050" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r050", if $crate::i18n::english() { format!("Merge {}" $(, $arg)*) } else { format!("結合 {}" $(, $arg)*) }) };
("r051" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r051", if $crate::i18n::english() { format!("Unable to read the PDF for compression" $(, $arg)*) } else { format!("圧縮するPDFを読み込めません" $(, $arg)*) }) };
("r052" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r052", if $crate::i18n::english() { format!("Unlock the PDF before compressing it" $(, $arg)*) } else { format!("圧縮前にPDFのパスワードを解除してください" $(, $arg)*) }) };
("r053" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r053", if $crate::i18n::english() { format!("Images with {} were preserved" $(, $arg)*) } else { format!("{}付き画像は保持しました" $(, $arg)*) }) };
("r054" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r054", if $crate::i18n::english() { format!("ImageMask images were preserved" $(, $arg)*) } else { format!("ImageMask画像は保持しました" $(, $arg)*) }) };
("r055" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r055", if $crate::i18n::english() { format!("Images outside DeviceRGB were preserved" $(, $arg)*) } else { format!("DeviceRGB以外の画像は保持しました" $(, $arg)*) }) };
("r056" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r056", if $crate::i18n::english() { format!("Images with bit depths other than 8 were preserved" $(, $arg)*) } else { format!("8bit以外の画像は保持しました" $(, $arg)*) }) };
("r057" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r057", if $crate::i18n::english() { format!("Invalid image size" $(, $arg)*) } else { format!("画像サイズが不正です" $(, $arg)*) }) };
("r058" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r058", if $crate::i18n::english() { format!("Image size is outside the supported range" $(, $arg)*) } else { format!("画像サイズが対応範囲外です" $(, $arg)*) }) };
("r059" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r059", if $crate::i18n::english() { format!("Image dimensions do not match" $(, $arg)*) } else { format!("画像の寸法情報が一致しません" $(, $arg)*) }) };
("r060" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r060", if $crate::i18n::english() { format!("Unsupported image filters were preserved" $(, $arg)*) } else { format!("未対応の画像フィルターは保持しました" $(, $arg)*) }) };
("r061" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r061", if $crate::i18n::english() { format!("Image data length does not match" $(, $arg)*) } else { format!("画像のデータ長が一致しません" $(, $arg)*) }) };
("r062" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r062", if $crate::i18n::english() { format!("Resolution must be between 36 and 600 dpi" $(, $arg)*) } else { format!("解像度は36～600dpiで指定してください" $(, $arg)*) }) };
("r063" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r063", if $crate::i18n::english() { format!("JPEG quality must be between 1 and 100" $(, $arg)*) } else { format!("JPEG品質は1～100で指定してください" $(, $arg)*) }) };
("r064" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r064", if $crate::i18n::english() { format!("Circular page parent reference" $(, $arg)*) } else { format!("ページの親参照が循環しています" $(, $arg)*) }) };
("r065" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r065", if $crate::i18n::english() { format!("Resolution preserved: {}" $(, $arg)*) } else { format!("解像度を保持しました：{}" $(, $arg)*) }) };
("r066" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r066", if $crate::i18n::english() { format!("Images referenced by annotations or masks were preserved" $(, $arg)*) } else { format!("注釈またはマスクから参照される画像は保持しました" $(, $arg)*) }) };
("r067" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r067", if $crate::i18n::english() { format!("Invalid output format or page count" $(, $arg)*) } else { format!("変換形式またはページ数が無効です" $(, $arg)*) }) };
("r068" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r068", if $crate::i18n::english() { format!("Invalid page size" $(, $arg)*) } else { format!("ページサイズが不正です" $(, $arg)*) }) };
("r069" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r069", if $crate::i18n::english() { format!("Documents with multiple images per page are not supported" $(, $arg)*) } else { format!("1ページに複数の画像がある文書には未対応です" $(, $arg)*) }) };
("r070" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r070", if $crate::i18n::english() { format!("This page has no image" $(, $arg)*) } else { format!("画像のないページです" $(, $arg)*) }) };
("r071" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r071", if $crate::i18n::english() { format!("Section information is missing" $(, $arg)*) } else { format!("セクション情報がありません" $(, $arg)*) }) };
("r072" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r072", if $crate::i18n::english() { format!("Print settings must fit one page" $(, $arg)*) } else { format!("印刷設定は1ページに収まる必要があります" $(, $arg)*) }) };
("r073" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r073", if $crate::i18n::english() { format!("Image reference is missing" $(, $arg)*) } else { format!("画像参照がありません" $(, $arg)*) }) };
("r074" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r074", if $crate::i18n::english() { format!("Image relationship is missing" $(, $arg)*) } else { format!("画像の関連付けがありません" $(, $arg)*) }) };
("r075" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r075", if $crate::i18n::english() { format!("Invalid image path" $(, $arg)*) } else { format!("画像パスが不正です" $(, $arg)*) }) };
("r076" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r076", if $crate::i18n::english() { format!("The converted document has no pages" $(, $arg)*) } else { format!("変換結果にページがありません" $(, $arg)*) }) };
("r077" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r077", if $crate::i18n::english() { format!("Confidential" $(, $arg)*) } else { format!("社外秘" $(, $arg)*) }) };
("r078" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r078", if $crate::i18n::english() { format!("Invalid decoration color" $(, $arg)*) } else { format!("装飾の色が無効です" $(, $arg)*) }) };
("r079" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r079", if $crate::i18n::english() { format!("Invalid page numbering values" $(, $arg)*) } else { format!("ページ番号の値が無効です" $(, $arg)*) }) };
("r080" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r080", if $crate::i18n::english() { format!("Invalid page number position" $(, $arg)*) } else { format!("番号の位置が無効です" $(, $arg)*) }) };
("r081" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r081", if $crate::i18n::english() { format!("Invalid watermark position" $(, $arg)*) } else { format!("透かしの位置が無効です" $(, $arg)*) }) };
("r082" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r082", if $crate::i18n::english() { format!("Watermark must be a single line of 1 to 200 characters" $(, $arg)*) } else { format!("透かしの設定が無効です（1～200文字の1行）" $(, $arg)*) }) };
("r083" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r083", if $crate::i18n::english() { format!("Page number exceeds the limit" $(, $arg)*) } else { format!("ページ番号が上限を超えました" $(, $arg)*) }) };
("r084" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r084", if $crate::i18n::english() { format!("Invalid page area" $(, $arg)*) } else { format!("ページ領域が無効です" $(, $arg)*) }) };
("r085" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r085", if $crate::i18n::english() { format!("Unsupported page rotation" $(, $arg)*) } else { format!("未対応のページ回転です" $(, $arg)*) }) };
("r086" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r086", if $crate::i18n::english() { format!("Page hierarchy is too deep" $(, $arg)*) } else { format!("ページ階層が深すぎます" $(, $arg)*) }) };
("r087" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r087", if $crate::i18n::english() { format!("Decoration image is too large" $(, $arg)*) } else { format!("装飾の画像サイズが大きすぎます" $(, $arg)*) }) };
("r088" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r088", if $crate::i18n::english() { format!("Decoration page count does not match" $(, $arg)*) } else { format!("装飾のページ数が一致しません" $(, $arg)*) }) };
("r089" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r089", if $crate::i18n::english() { format!("Invalid page UserUnit" $(, $arg)*) } else { format!("ページのUserUnitが無効です" $(, $arg)*) }) };
("r090" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r090", if $crate::i18n::english() { format!("Decoration margins are too large for the page" $(, $arg)*) } else { format!("ページに対して装飾の余白が大きすぎます" $(, $arg)*) }) };
("r091" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r091", if $crate::i18n::english() { format!("Invalid placement matrix" $(, $arg)*) } else { format!("配置行列が不正です" $(, $arg)*) }) };
("r092" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r092", if $crate::i18n::english() { format!("Circular page parent reference" $(, $arg)*) } else { format!("ページ親参照が循環しています" $(, $arg)*) }) };
("r093" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r093", if $crate::i18n::english() { format!("Resolution preserved because Form nesting is too deep" $(, $arg)*) } else { format!("Formの入れ子が深いため解像度を保持しました" $(, $arg)*) }) };
("r094" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r094", if $crate::i18n::english() { format!("Resolution preserved because of Type3 fonts" $(, $arg)*) } else { format!("Type3フォントを含むため解像度を保持しました" $(, $arg)*) }) };
("r095" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r095", if $crate::i18n::english() { format!("Resolution preserved because of patterns" $(, $arg)*) } else { format!("パターンを含むため解像度を保持しました" $(, $arg)*) }) };
("r096" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r096", if $crate::i18n::english() { format!("Resolution preserved because placement analysis exceeded its limit" $(, $arg)*) } else { format!("配置の解析上限を超えたため解像度を保持しました" $(, $arg)*) }) };
("r097" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r097", if $crate::i18n::english() { format!("Invalid image placement restore" $(, $arg)*) } else { format!("画像配置の復元が不正です" $(, $arg)*) }) };
("r098" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r098", if $crate::i18n::english() { format!("XObject name is missing" $(, $arg)*) } else { format!("XObject名がありません" $(, $arg)*) }) };
("r099" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r099", if $crate::i18n::english() { format!("Invalid image placement dimensions" $(, $arg)*) } else { format!("画像配置の寸法が不正です" $(, $arg)*) }) };
("r100" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r100", if $crate::i18n::english() { format!("Circular Form reference" $(, $arg)*) } else { format!("Form参照が循環しています" $(, $arg)*) }) };
("r101" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r101", if $crate::i18n::english() { format!("Resolution preserved because of an unsupported XObject" $(, $arg)*) } else { format!("未対応XObjectのため解像度を保持しました" $(, $arg)*) }) };
("r102" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r102", if $crate::i18n::english() { format!("Image placement save and restore do not match" $(, $arg)*) } else { format!("画像配置の保存と復元が一致しません" $(, $arg)*) }) };
("r103" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r103", if $crate::i18n::english() { format!("Invalid UserUnit" $(, $arg)*) } else { format!("UserUnitが不正です" $(, $arg)*) }) };
("r104" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r104", if $crate::i18n::english() { format!("Select 2 to 1000 PDFs to merge" $(, $arg)*) } else { format!("結合するPDFは2～1000ファイルを選択してください" $(, $arg)*) }) };
("r105" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r105", if $crate::i18n::english() { format!("An absolute PDF path is required: {}" $(, $arg)*) } else { format!("PDFの絶対パスが必要です: {}" $(, $arg)*) }) };
("r106" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r106", if $crate::i18n::english() { format!("The same file was selected more than once: {}" $(, $arg)*) } else { format!("同じファイルが複数回指定されています: {}" $(, $arg)*) }) };
("r107" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r107", if $crate::i18n::english() { format!("Selection list is too large" $(, $arg)*) } else { format!("選択一覧が大きすぎます" $(, $arg)*) }) };
("r108" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r108", if $crate::i18n::english() { format!("Merge request limit reached. Process pending requests first" $(, $arg)*) } else { format!("結合依頼の上限に達しました。既存の依頼を処理してください" $(, $arg)*) }) };
("r109" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r109", if $crate::i18n::english() { format!("Invalid insertion position" $(, $arg)*) } else { format!("挿入位置が無効です" $(, $arg)*) }) };
("r110" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r110", if $crate::i18n::english() { format!("Select pages first" $(, $arg)*) } else { format!("ページを選択してください" $(, $arg)*) }) };
("r111" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r111", if $crate::i18n::english() { format!("Rotation must be in 90-degree increments" $(, $arg)*) } else { format!("回転は90度単位です" $(, $arg)*) }) };
("r112" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r112", if $crate::i18n::english() { format!("File name contains invalid characters" $(, $arg)*) } else { format!("ファイル名に使用できない文字があります" $(, $arg)*) }) };
("r113" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r113", if $crate::i18n::english() { format!("Windows reserved names cannot be used" $(, $arg)*) } else { format!("Windowsの予約名は使えません" $(, $arg)*) }) };
("r114" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r114", if $crate::i18n::english() { format!("Invalid target size format" $(, $arg)*) } else { format!("目標サイズの書式が不正です" $(, $arg)*) }) };
("r115" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r115", if $crate::i18n::english() { format!("Enter a positive target size" $(, $arg)*) } else { format!("目標サイズには正の数値を入力してください" $(, $arg)*) }) };
("r116" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r116", if $crate::i18n::english() { format!("Target size is too large" $(, $arg)*) } else { format!("目標サイズが大きすぎます" $(, $arg)*) }) };
("r117" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r117", if $crate::i18n::english() { format!("Target size supports up to 6 decimal places" $(, $arg)*) } else { format!("目標サイズは小数点以下6桁までです" $(, $arg)*) }) };
("r118" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r118", if $crate::i18n::english() { format!("Target size must be greater than zero" $(, $arg)*) } else { format!("目標サイズは0より大きい値にしてください" $(, $arg)*) }) };
("r119" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r119", if $crate::i18n::english() { format!("No valid output candidate" $(, $arg)*) } else { format!("有効な出力候補がありません" $(, $arg)*) }) };
("r120" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r120", if $crate::i18n::english() { format!("Password must contain 1 to 127 UTF-8 bytes, without control characters" $(, $arg)*) } else { format!("パスワードは制御文字を除く1～127 UTF-8 bytesで入力してください" $(, $arg)*) }) };
("r121" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r121", if $crate::i18n::english() { format!("Unable to read the PDF for encryption" $(, $arg)*) } else { format!("暗号化するPDFを読み込めません" $(, $arg)*) }) };
("r122" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r122", if $crate::i18n::english() { format!("Unlock the input PDF first" $(, $arg)*) } else { format!("先に入力PDFのパスワードを解除してください" $(, $arg)*) }) };
("r123" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r123", if $crate::i18n::english() { format!("Unable to generate encryption key randomness" $(, $arg)*) } else { format!("暗号鍵の乱数を生成できません" $(, $arg)*) }) };
("r124" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r124", if $crate::i18n::english() { format!("Unable to generate owner key randomness" $(, $arg)*) } else { format!("所有者鍵の乱数を生成できません" $(, $arg)*) }) };
("r125" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r125", if $crate::i18n::english() { format!("Unable to create PDF encryption settings" $(, $arg)*) } else { format!("PDFの暗号化設定を作成できません" $(, $arg)*) }) };
("r126" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r126", if $crate::i18n::english() { format!("Unable to encrypt the PDF" $(, $arg)*) } else { format!("PDFを暗号化できません" $(, $arg)*) }) };
("r127" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r127", if $crate::i18n::english() { format!("Passwords that normalize to empty cannot be used" $(, $arg)*) } else { format!("空として扱われるパスワードは使用できません" $(, $arg)*) }) };
("r128" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r128", if $crate::i18n::english() { format!("Unable to acquire the PDF processing lock" $(, $arg)*) } else { format!("PDF処理の排他制御を取得できません" $(, $arg)*) }) };
("r129" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r129", if $crate::i18n::english() { format!("Unable to open PDF. Check the password and file" $(, $arg)*) } else { format!("PDFを開けません。パスワードまたはファイルを確認してください" $(, $arg)*) }) };
("r130" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r130", if $crate::i18n::english() { format!("Unable to read encryption settings" $(, $arg)*) } else { format!("暗号化設定を読み取れません" $(, $arg)*) }) };
("r131" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r131", if $crate::i18n::english() { format!("Unsupported PDF protection format" $(, $arg)*) } else { format!("未対応のPDF保護形式です" $(, $arg)*) }) };
("r132" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r132", if $crate::i18n::english() { format!("This PDF does not permit editing" $(, $arg)*) } else { format!("このPDFの保護設定では編集できません" $(, $arg)*) }) };
("r133" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r133", if $crate::i18n::english() { format!("PDF has no pages" $(, $arg)*) } else { format!("PDFにページがありません" $(, $arg)*) }) };
("r134" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r134", if $crate::i18n::english() { format!("Empty groups cannot be exported" $(, $arg)*) } else { format!("空のグループは保存できません" $(, $arg)*) }) };
("r135" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r135", if $crate::i18n::english() { format!("Page count exceeds the limit" $(, $arg)*) } else { format!("ページ数が上限を超えています" $(, $arg)*) }) };
("r136" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r136", if $crate::i18n::english() { format!("Source PDF is missing from project data" $(, $arg)*) } else { format!("元PDFが作業データにありません" $(, $arg)*) }) };
("r137" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r137", if $crate::i18n::english() { format!("Unable to open the final PDF" $(, $arg)*) } else { format!("最終PDFを開けません" $(, $arg)*) }) };
("r138" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r138", if $crate::i18n::english() { format!("Output page count does not match" $(, $arg)*) } else { format!("出力後のページ数が一致しません" $(, $arg)*) }) };
("r139" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r139", if $crate::i18n::english() { format!("Invalid color" $(, $arg)*) } else { format!("色が無効です" $(, $arg)*) }) };
("r140" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r140", if $crate::i18n::english() { format!("Invalid comment size or text length" $(, $arg)*) } else { format!("コメントのサイズまたは文字数が無効です" $(, $arg)*) }) };
("r141" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r141", if $crate::i18n::english() { format!("Review and accept the size above the target before saving" $(, $arg)*) } else { format!("目標未達のサイズを確認してから保存してください" $(, $arg)*) }) };
("r142" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r142", if $crate::i18n::english() { format!("Enter the password to open the PDF" $(, $arg)*) } else { format!("開くパスワードを入力してください" $(, $arg)*) }) };
("r143" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r143", if $crate::i18n::english() { format!("Preserve quality" $(, $arg)*) } else { format!("画質を保持" $(, $arg)*) }) };
("r144" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r144", if $crate::i18n::english() { format!("Lossless optimization" $(, $arg)*) } else { format!("可逆最適化" $(, $arg)*) }) };
("r145" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r145", if $crate::i18n::english() { format!("Maximum {} dpi / JPEG quality {}" $(, $arg)*) } else { format!("最大{} dpi / JPEG品質{}" $(, $arg)*) }) };
("r146" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r146", if $crate::i18n::english() { format!("Final PDF authentication failed" $(, $arg)*) } else { format!("最終PDFの認証に失敗しました" $(, $arg)*) }) };
("r147" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r147", if $crate::i18n::english() { format!("Invalid input ID" $(, $arg)*) } else { format!("入力IDが不正です" $(, $arg)*) }) };
("r148" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r148", if $crate::i18n::english() { format!("Source PDF not found" $(, $arg)*) } else { format!("元PDFがありません" $(, $arg)*) }) };
("r149" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r149", if $crate::i18n::english() { format!("Unsupported project file version" $(, $arg)*) } else { format!("この作業ファイルのバージョンには対応していません" $(, $arg)*) }) };
("r150" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r150", if $crate::i18n::english() { format!("Invalid input ID" $(, $arg)*) } else { format!("不正な入力ID" $(, $arg)*) }) };
("r151" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r151", if $crate::i18n::english() { format!("Invalid page information" $(, $arg)*) } else { format!("不正なページ情報" $(, $arg)*) }) };
("r152" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r152", if $crate::i18n::english() { format!("Expanded project data must be no larger than 1 GB" $(, $arg)*) } else { format!("作業ファイルの展開容量は1GBまでです" $(, $arg)*) }) };
("r153" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r153", if $crate::i18n::english() { format!("Invalid destination" $(, $arg)*) } else { format!("保存先が不正です" $(, $arg)*) }) };
("r154" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r154", if $crate::i18n::english() { format!("Source files cannot be overwritten. Save under a different name" $(, $arg)*) } else { format!("元の入力ファイルは上書きできません。別名で保存してください" $(, $arg)*) }) };
("r155" $(, $arg:expr)* $(,)?) => { $crate::i18n::Message::new("r155", if $crate::i18n::english() { format!("A file with this name exists. Confirm overwrite" $(, $arg)*) } else { format!("同名ファイルがあります。上書きを確認してください" $(, $arg)*) }) };
}
