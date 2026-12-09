"""Create synthetic inputs for the isolated Windows UI tests (requires PyMuPDF)."""
import json
from pathlib import Path
import zipfile
import argparse

import pymupdf as pdf

root = Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--suite',choices=['viewer','reader'],default='viewer')
suite = parser.parse_args().suite
output = root / "output" / "verification" / suite
output.mkdir(parents=True, exist_ok=True)

doc = pdf.open()
page = doc.new_page(width=595, height=842)
# A colored background reveals any destructive mask behind editable text.
page.draw_rect(pdf.Rect(55, 60, 315, 115), color=None, fill=(0.76, 0.88, 0.96))
band = pdf.Pixmap(pdf.csRGB, 2, 1, bytes([198, 225, 238, 222, 244, 209]), False)
page.insert_image(pdf.Rect(60, 64, 310, 112), stream=band.tobytes("png"), keep_proportion=False)
page.insert_text((72, 100), "Koharu native text", fontsize=22)
page.insert_text((72, 125), "Next line", fontsize=12)
page.insert_text((72, 160), "Japanese: 日本語の文書", fontname="Noto",
                 fontfile=str(root / "assets/fonts/NotoSansJP.ttf"), fontsize=18)
page.draw_rect(pdf.Rect(60, 210, 535, 720), color=(0.2, 0.4, 0.8))
doc.new_page().insert_text((72, 100), "Second page")
doc.set_metadata({"title": "Viewer acceptance document"})
doc.save(output / "日本語 reader input.pdf")
doc.close()

with pdf.open() as doc:
    font = pdf.Font(fontfile=str(root / "assets/fonts/NotoSansJP.ttf"))
    for index, count in enumerate((1, 0, 4, 1)):
        page = doc.new_page(width=595, height=842)
        for n in range(count):
            writer = pdf.TextWriter(page.rect)
            writer.append((100, 100 + n * 45), "東洋", font=font, fontsize=20)
            writer.write_text(page)
        if index == 2:
            page.set_cropbox(pdf.Rect(30, 40, 560, 780))
            page.set_rotation(90)
    doc.subset_fonts()
    doc.save(output / "reader-search.pdf")

doc = pdf.open()
for index in range(100):
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 100), f"Reader page {index + 1}", fontsize=24)
    if index % 3 == 1:
        page.set_rotation(90)
doc.save(output / "100-page-reader.pdf")
doc.close()

with pdf.open() as doc:
    for index in range(120):
        page = doc.new_page(width=595, height=842)
        page.insert_text((72, 100), f"Navigation page {index + 1}", fontsize=24)
        if index == 78:
            page.set_cropbox(pdf.Rect(30, 40, 560, 780))
            page.set_rotation(90)
    doc.set_toc([
        [1, "Navigation chapter", 21],
        [2, "Section", 79, {"kind": pdf.LINK_GOTO, "page": 78, "to": pdf.Point(170, 300)}],
        [1, "Final chapter", 120],
    ])
    japanese_outline_xref = doc.get_toc(simple=False)[1][3]["xref"]
    doc.xref_set_key(japanese_outline_xref, "Title", "<feff" + "日本語の節".encode("utf-16-be").hex() + ">")
    doc.save(output / "reader-navigation.pdf")

doc = pdf.open()
pages = []
for index in range(2):
    doc.new_page(width=595, height=842).insert_text((72, 100), f"Portable page {index + 1}")
    pages.append({
        "id": f"portable-page-{index}", "source": "portable-source",
        "source_name": "portable.pdf", "source_path": "", "index": index,
        "width": 595, "height": 842, "rotation": 0, "comments": [],
        "text_edits": {"replacements": [], "boxes": [{
            "id": f"portable-box-{index}", "text": "移動した日本語",
            "x": 50, "y": 150, "width": 350, "height": 100,
            "style": {"font_family": "MissingOnThisMachine", "font_size": 18,
                      "bold": False, "italic": False, "underline": False,
                      "color": "#202020", "alignment": "left"},
        }]},
    })
with zipfile.ZipFile(output / "missing-font.pdftk", "w", zipfile.ZIP_DEFLATED) as archive:
    archive.writestr("manifest.json", json.dumps({"version": 4, "project": {"groups": [{
        "id": "portable-group", "name": "portable", "pages": pages,
    }]}}))
    archive.writestr("sources/portable-source.pdf", doc.tobytes())
doc.close()
print(f"Created synthetic viewer inputs in {output}")

# Linked Japanese text, a rotated cropped destination, and an image-only page.
with pdf.open() as doc:
    doc.new_page(width=450, height=650)
    doc.new_page(width=450, height=650)
    doc.new_page(width=450, height=650)
    doc[0].insert_text((50, 80), "Go to the Japanese text")
    doc[0].insert_link({"kind": pdf.LINK_GOTO,
                        "from": pdf.Rect(49, 65, 190, 86),
                        "page": 1, "to": pdf.Point(150, 320)})
    for line, (label, uri) in enumerate((
        ("Local web link", "http://127.0.0.1:39274/koharu-link-test"),
        ("HTTPS web link", "https://example.org/koharu"),
        ("Email", "mailto:reader@example.org"),
        ("Relative path", "file:///C:/example.pdf"),
    )):
        y = 125 + line * 30
        doc[0].insert_text((50, y), label)
        doc[0].insert_link({"kind": pdf.LINK_URI, "from": pdf.Rect(49, y - 13, 170, y + 4), "uri": uri})
    doc[1].insert_link({"kind": pdf.LINK_URI, "from": pdf.Rect(150, 290, 235, 318), "uri": "https://example.org/rotated"})
    doc[1].insert_text((150, 320), "日本語の文書", fontsize=20, fontname="Noto",
                       fontfile=str(root / "assets/fonts/NotoSansJP.ttf"))
    doc[1].insert_text((6, 50), "Outside CropBox", fontsize=5)
    doc[1].set_cropbox(pdf.Rect(60, 90, 400, 610))
    doc[1].set_rotation(90)
    # An embedded image with no accompanying text objects.
    pix = pdf.Pixmap(pdf.csRGB, pdf.IRect(0, 0, 16, 16), False)
    pix.clear_with(100)
    doc[2].insert_image(pdf.Rect(50, 80, 400, 580), pixmap=pix)
    doc.subset_fonts()
    doc.save(output / "reader-interactions.pdf", garbage=4, deflate=True)
