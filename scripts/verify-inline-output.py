"""Compare WebView2's visible text origins against an independently opened saved PDF."""
import json
import sys
import pymupdf

preview = json.loads(sys.argv[2])
with pymupdf.open(sys.argv[1]) as doc:
    page = doc[int(sys.argv[3]) if len(sys.argv) > 3 else 0]
    if len(sys.argv) > 4:
        assert page.rotation == int(sys.argv[4]), (page.rotation, sys.argv[4])
    spans = [
        span for block in page.get_text("dict")["blocks"]
        for line in block.get("lines", []) for span in line["spans"]
    ]
    assert preview
    if len(sys.argv) == 3:
        assert len(preview) == 3
        assert "Koharu native text" not in page.get_text()
    for expected in preview:
        found = [span for span in spans if span["text"] == expected["text"]]
        assert len(found) == 1, (expected, [s["text"] for s in spans])
        x, y = found[0]["origin"]
        assert abs(x - expected["x"]) <= 1 and abs(y - expected["y"]) <= 1, (expected, x, y)
print(f"{len(preview)} inline line(s) match saved searchable PDF text and baselines within 1 pt.")
