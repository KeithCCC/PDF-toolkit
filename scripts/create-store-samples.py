"""Original, non-confidential documents for real Store screenshots (PyMuPDF)."""
from pathlib import Path
import json
import sys
import pymupdf as pdf

root = Path(__file__).resolve().parents[1]
version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
out = root / "output/releases" / version / "samples"
tools = root / "output/verification" / f"store-{version}"
sys.path.insert(0, str(tools / "python-deps"))
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

# The bundled variable font defaults to Thin. Use its Regular instance in the samples.
tools.mkdir(parents=True, exist_ok=True)
sample_font = tools / "NotoSansJP-Regular.ttf"
font = TTFont(root / "assets/fonts/NotoSansJP.ttf")
instantiateVariableFont(font, {"wght": 400}, inplace=True, updateFontNames=True)
font.save(sample_font)
blue, navy, gray = (0.16, 0.37, 0.64), (0.12, 0.18, 0.27), (0.38, 0.43, 0.49)

def document(language, notes=False):
    ja = language == "ja-JP"
    folder = out / language
    folder.mkdir(parents=True, exist_ok=True)
    titles = (["打合せメモ", "決定事項"] if notes else ["プロジェクト概要", "進行スケジュール", "次のアクション"]) if ja else (["Meeting notes", "Decisions"] if notes else ["Project overview", "Delivery schedule", "Next actions"])
    doc = pdf.open()
    for index, title in enumerate(titles):
        page = doc.new_page(width=960, height=620)
        font = "Noto" if ja else "helv"
        if ja:
            page.insert_font(fontname=font, fontfile=str(sample_font))
        def text(x, y, value, size=13, color=navy):
            page.insert_text((x, y), value, fontsize=size, fontname=font, color=color)
        page.draw_rect(pdf.Rect(0, 0, 12, 620), fill=blue, color=blue)
        text(52, 48, "企画資料  /  2026年11月" if ja else "PROJECT BRIEF  /  NOVEMBER 2026", 11, blue)
        text(52, 107, title, 35)
        text(52, 140, "チームで確認する、目標・進捗・これからの予定。" if ja else "A shared view of our goals, progress and next steps.", 14, gray)
        metrics = [("フェーズ", "03", "最終確認") , ("進行中のタスク", "12", "担当者と期限を確認"), ("完了した項目", "84%", "予定どおり進行")] if ja else [("PHASE", "03", "Final review"), ("ACTIVE TASKS", "12", "Owners and dates agreed"), ("COMPLETED", "84%", "Progress against the plan")]
        for col, (label, value, detail) in enumerate(metrics):
            x = 52 + col * 291
            page.draw_rect(pdf.Rect(x, 177, x+273, 290), fill=(0.94, 0.96, 0.98), color=(0.94, 0.96, 0.98))
            text(x+17, 202, label, 10, gray)
            text(x+17, 243, value, 30, blue)
            text(x+17, 271, detail, 11, gray)
        text(52, 330, "進捗のまとめ" if ja else "Progress at a glance", 18)
        for row, (en, jp, ratio) in enumerate([("Research", "調査", 1), ("Design", "設計", .92), ("Implementation", "実装", .84), ("Review", "確認", .66)]):
            y = 367 + row * 36
            text(52, y, jp if ja else en, 12)
            page.draw_rect(pdf.Rect(190, y-11, 555, y), fill=(.91, .93, .95), color=None)
            page.draw_rect(pdf.Rect(190, y-11, 190+365*ratio, y), fill=blue, color=None)
            text(570, y, f"{round(ratio*100)}%", 11, gray)
        page.draw_line((655, 318), (655, 506), color=(.84, .88, .92))
        text(683, 330, "確認ポイント" if ja else "Review notes", 18)
        for y, en, jp in [(368, "Confirm the final schedule.", "最終スケジュールを確認する。"), (402, "Share the updated brief.", "更新した資料を共有する。"), (436, "Collect feedback by Friday.", "金曜日までに意見を集める。")]:
            text(683, y, jp if ja else en, 11, gray)
        text(52, 556, "次回の確認：11月13日  /  チーム共有資料" if ja else "NEXT CHECK-IN: 13 NOVEMBER  /  TEAM WORKING DOCUMENT", 10, blue)
        page.draw_line((52, 576), (906, 576), color=(.84, .88, .92))
        text(52, 598, "スクリーンショット用の架空の文書・データです。" if ja else "Sample document. All names and figures are fictional.", 9, gray)
        text(880, 598, f"{index+1:02}", 10, gray)
    filename = ("打合せメモ.pdf" if notes else "プロジェクト概要.pdf") if ja else ("Meeting notes.pdf" if notes else "Project brief.pdf")
    doc.set_metadata({"title": titles[0], "author": "Koharu PDF sample documents"})
    doc.save(folder / filename, garbage=4, deflate=True)
    doc.close()

for locale in ("en-US", "ja-JP"):
    document(locale)
    document(locale, notes=True)
print(out)
