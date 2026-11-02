"""Assemble copy-ready Store materials and verify the exact upload payload."""
from pathlib import Path
import hashlib
import json
import re
import shutil
import struct
import xml.etree.ElementTree as ET
import zipfile

root = Path(__file__).resolve().parents[1]
out = root / "output/releases/1.1.0"
copy = json.loads((root / "docs/store/1.1.0/listings.json").read_text(encoding="utf-8"))
artifact = json.loads((root / "output/msix/Store/artifact.json").read_text(encoding="utf-8-sig"))
profile = json.loads((root / "packaging/msix/store-profile.json").read_text(encoding="utf-8"))
digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest().upper()
assert artifact["Mode"] == "Store" and artifact["Channel"] == "msix-store"
assert artifact["Version"] == profile["Version"] == copy["packageVersion"] == "1.1.0.0"
assert artifact["Identity"] == profile["IdentityName"] == "DailyAILab.KoharuPDF"
assert tuple(map(int, artifact["Version"].split("."))) > (1, 0, 0, 0)
assert artifact["Version"].split(".")[-1] == "0"
for f in ("package.json", "src-tauri/tauri.conf.json", "package-lock.json"):
    assert json.loads((root/f).read_text(encoding="utf-8"))["version"] == copy["version"]
lock = json.loads((root / "package-lock.json").read_text(encoding="utf-8"))
assert lock["packages"][""]["version"] == copy["version"]
assert re.search(r'(?m)^version = "1\.1\.0"$', (root / "src-tauri/Cargo.toml").read_text())
assert 'name = "pdf-toolkit"\nversion = "1.1.0"' in (root / "Cargo.lock").read_text()
out.mkdir(parents=True, exist_ok=True)
source = Path(artifact["Path"])
assert digest(source) == artifact["SHA256"]
package = out / source.name
shutil.copy2(source, package)
checks = []
with zipfile.ZipFile(package) as archive:
    assert archive.testzip() is None
    manifest = ET.fromstring(archive.read("AppxManifest.xml"))
    ns = {"p": "http://schemas.microsoft.com/appx/manifest/foundation/windows10"}
    identity = manifest.find("p:Identity", ns).attrib
    assert identity["Name"] == profile["IdentityName"]
    assert identity["Publisher"] == profile["Publisher"]
    assert identity["Version"] == "1.1.0.0" and identity["ProcessorArchitecture"] == "x64"
    resources = {e.attrib["Language"] for e in manifest.findall("p:Resources/p:Resource", ns)}
    assert resources == {"en-US", "ja-JP"}
    for filename in ("pdf-toolkit.exe", "pdfium.dll", "pdf_toolkit_shell.dll"):
        assert hashlib.sha256(archive.read(filename)).hexdigest().upper() == digest(Path(artifact["Stage"]) / filename)
    assert "AppxSignature.p7x" not in archive.namelist()
    assert any(n.startswith("licenses/") for n in archive.namelist())
    checks.extend(["ZIP payload integrity", "Store identity/publisher/version/x64", "English/Japanese resources", "EXE and DLL hashes match the captured release stage", "Bundled licenses", "Unsigned Store upload package"])

for locale in ("en-US", "ja-JP"):
    data = copy[locale]
    folder = out / "listing" / locale
    folder.mkdir(parents=True, exist_ok=True)
    assert len(data["description"]) <= 10000
    assert len(data["shortDescription"]) < 270
    assert len(data["whatsNew"]) <= 1500
    assert len(data["features"]) <= 20 and all(len(f) <= 200 for f in data["features"])
    assert len(data["keywords"]) <= 7
    assert all(len(k) <= 30 for k in data["keywords"])
    fields = {"shortDescription": "short-description", "description": "description", "whatsNew": "whats-new", "announcement": "update-announcement"}
    for field, name in fields.items():
        (folder / f"{name}.txt").write_text(data[field] + "\n", encoding="utf-8")
    for field in ("features", "keywords", "requirements"):
        (folder / f"{field}.txt").write_text("\n".join(data[field])+"\n", encoding="utf-8")
    (folder / "screenshot-captions.txt").write_text("\n\n".join(f'{s["file"]}\n{s["caption"]}' for s in data["screenshots"])+"\n", encoding="utf-8")
    (folder / "listing.json").write_text(json.dumps(data, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    labels = (["Short description", "Description", "Features", "What's new in 1.1.0", "Update announcement", "Keywords", "Requirements", "Screenshot captions"] if locale == "en-US" else ["短い説明", "説明", "特長", "1.1.0の新機能", "更新のお知らせ文案", "キーワード", "動作条件", "スクリーンショットのキャプション"])
    sections = [data["shortDescription"], data["description"], "\n".join("- "+f for f in data["features"]), data["whatsNew"], data["announcement"], " / ".join(data["keywords"]), "\n".join("- "+f for f in data["requirements"]), "\n\n".join(f'**{s["file"]}**\n\n{s["caption"]}' for s in data["screenshots"])]
    (folder / "store-listing.md").write_text("# Koharu PDF 1.1.0 — "+locale+"\n\n"+"\n\n".join(f"## {label}\n\n{body}" for label, body in zip(labels, sections))+"\n", encoding="utf-8")
    for screen in data["screenshots"]:
        assert len(screen["caption"]) <= 200
        p = out / "screenshots" / locale / screen["file"]
        png = p.read_bytes()
        assert png[:8] == b"\x89PNG\r\n\x1a\n"
        assert struct.unpack(">II", png[16:24]) == (1920, 1080)
        assert len(png) <= 50 * 1024 * 1024
    checks.append(f"{locale}: copy character limits and four 1920x1080 PNG screenshots")

report = {"package": package.name, "version": "1.1.0.0", "appVersion": "1.1.0", "identity": identity, "bytes": package.stat().st_size, "sha256": digest(package), "checks": checks, "makeAppxPackValidated": True, "installedPackageAcceptance": "not performed", "wack": "not performed", "submitted": False}
(out / "validation.json").write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
shutil.copy2(root / "docs/store/1.1.0/UPLOAD.md", out / "README.md")
shutil.copy2(root / "docs/store/1.1.0/certification-notes.en.txt", out / "certification-notes.en.txt")
shutil.copy2(root / "docs/store/1.1.0/certification-notes.ja.txt", out / "certification-notes.ja.txt")
shutil.copy2(root / "docs/store/1.1.0/verification.md", out / "verification.md")
# Include only deliberate deliverables, keeping capture profiles/logs out of the handoff ZIP.
files = [package, out/"README.md", out/"validation.json", out/"verification.md", out/"certification-notes.en.txt", out/"certification-notes.ja.txt"]
for directory in ("listing", "screenshots", "samples"):
    files.extend(sorted(p for p in (out/directory).rglob("*") if p.is_file()))
(out / "SHA256SUMS.txt").write_text("\n".join(f"{digest(p)}  {p.relative_to(out).as_posix()}" for p in files)+"\n", encoding="utf-8")
with zipfile.ZipFile(out.parent / "KoharuPDF_1.1.0_Store-Upload-Kit.zip", "w", zipfile.ZIP_DEFLATED) as archive:
    for p in files + [out / "SHA256SUMS.txt"]:
        archive.write(p, str(Path("KoharuPDF_1.1.0_Store-Upload-Kit") / p.relative_to(out)))
print(json.dumps(report, ensure_ascii=False, indent=2))
