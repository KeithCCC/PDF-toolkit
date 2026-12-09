param([string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
if (!$OutputDirectory) {
    $OutputDirectory = Join-Path $root ("output/verification/print/" + [guid]::NewGuid().ToString())
}
$dir = (New-Item -ItemType Directory -Force -Path $OutputDirectory).FullName
Get-Printer -Name "Microsoft Print to PDF" -ErrorAction Stop | Out-Null
Push-Location $root
$prior = $env:KOHARU_PRINT_VERIFICATION
try {
    $env:KOHARU_PRINT_VERIFICATION = $dir
    @"
import pymupdf as pdf, os
from pathlib import Path
out=Path(os.environ["KOHARU_PRINT_VERIFICATION"])
with pdf.open() as d:
    for i in range(4):
        w,h=(480,320) if i==1 else (320,480)
        p=d.new_page(width=w,height=h)
        p.draw_rect(p.rect,color=None,fill=(.85,.9,.95))
        for (x,y),c in zip([(10,10),(w-30,10),(10,h-30),(w-30,h-30)],[(1,0,0),(0,1,0),(0,0,1),(1,.5,0)]):
            p.draw_rect(pdf.Rect(x,y,x+20,y+20),color=None,fill=c)
        p.insert_text((42,85),f"印刷ページ {i+1}",fontname="Noto",fontfile="assets/fonts/NotoSansJP.ttf",fontsize=24)
    d.subset_fonts()
    d.save(out/"input.pdf")
    for name,flags in [("denied",0),("low",pdf.PDF_PERM_PRINT)]:
        d.save(out/(name+".pdf"),encryption=pdf.PDF_ENCRYPT_AES_256,owner_pw="test-owner",user_pw="",permissions=flags)
"@ | python -
    if ($LASTEXITCODE) { throw "Fixture generation failed" }
    $before = (Get-FileHash (Join-Path $dir "input.pdf")).Hash
    cargo test -p pdf-toolkit printing::tests::print_ranges -- --nocapture
    if ($LASTEXITCODE) { throw "Printer range tests failed" }
    cargo test -p pdf-toolkit printing::tests::virtual_pdf_spool -- --ignored --nocapture
    if ($LASTEXITCODE) { throw "Virtual printer failed" }
    if ($before -ne (Get-FileHash (Join-Path $dir "input.pdf")).Hash) { throw "Original changed" }
    @"
import pymupdf as pdf, os
from PIL import Image, ImageChops, ImageStat
from pathlib import Path
out=Path(os.environ["KOHARU_PRINT_VERIFICATION"])
with pdf.open(out/"input.pdf") as src:
    for name,indices in [("all",[0,1,2,3]),("current",[1]),("range",[0,2,3]),("rotated",[1]),("low-output",[0])]:
        with pdf.open(out/(name+".pdf")) as printed:
            assert len(printed)==len(indices), name
            for page,index in zip(printed,indices):
                def bitmap(p):
                    return p.get_pixmap(matrix=pdf.Matrix(1,1)).pil_image().convert("RGB")
                actual=bitmap(page)
                bounds=ImageChops.difference(actual,Image.new("RGB",actual.size,"white")).convert("L").point(lambda x:255 if x>15 else 0).getbbox()
                assert bounds, name
                actual=actual.crop(bounds)
                expected=bitmap(src[index])
                if name=="rotated": expected=expected.transpose(Image.Transpose.ROTATE_270)
                assert abs((actual.width/actual.height)/(expected.width/expected.height)-1)<.04, name
                actual=actual.resize(expected.size)
                def mean_error(a,b): return sum(ImageStat.Stat(ImageChops.difference(a,b)).mean)/3
                assert mean_error(actual,expected)<6,(name,index)
                if name!="rotated":
                    for rect in [(8,8,32,32),(expected.width-32,8,expected.width-8,32),(8,expected.height-32,32,expected.height-8),(expected.width-32,expected.height-32,expected.width-8,expected.height-8),(40,60,190,90)]:
                        assert mean_error(actual.crop(rect),expected.crop(rect))<22,(name,index,rect)
                if name=="low-output":
                    image=page.get_images(full=True)[0]
                    assert image[2]<=src[index].rect.width and image[3]<=src[index].rect.height, image
    with pdf.open(out/"draft.pdf") as draft, pdf.open(out/"current.pdf") as unchanged:
        a,b=(d[0].get_pixmap().pil_image().convert("RGB") for d in (draft,unchanged))
        diff=ImageChops.difference(a,b).convert("L").point(lambda x:255 if x>80 else 0)
        assert sum(diff.histogram()[1:])>150,"Missing printed draft"
    with pdf.open(out/"highlight.pdf") as marked, pdf.open(out/"draft.pdf") as plain:
        colors=zip(marked[0].get_pixmap().pil_image().convert("RGB").getdata(),plain[0].get_pixmap().pil_image().convert("RGB").getdata())
        assert sum(1 for (r,g,b),(r0,g0,b0) in colors if b0-b>40 and r>1.2*b and g>1.2*b)>500,"Missing printed highlight"
print(out)
"@ | python -
    if ($LASTEXITCODE) { throw "Printed output comparison failed" }
} finally {
    $env:KOHARU_PRINT_VERIFICATION = $prior
    Pop-Location
}
