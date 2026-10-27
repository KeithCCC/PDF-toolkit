param([switch]$Build)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    & python scripts/create-viewer-fixtures.py
    if($LASTEXITCODE){throw 'Synthetic input generation failed (requires PyMuPDF)'}
    $fixture=(Get-ChildItem -LiteralPath (Join-Path $root 'output/verification/viewer') -Filter '*reader input.pdf' -File).FullName
    & "$PSScriptRoot/start-viewer-test.ps1" -Build:$Build -ResetSyntheticSession -EnableDiagnostics -PdfPath $fixture
    $ready=$false
    for($attempt=0;$attempt -lt 100;$attempt++) {
        try {$tabs=Invoke-RestMethod 'http://127.0.0.1:9225/json/list';if($tabs.Count){$ready=$true;break}} catch {}
        Start-Sleep -Milliseconds 200
    }
    if(!$ready){throw 'Dedicated WebView2 diagnostics did not become ready'}
    foreach($script in @('verify-viewer-text-save.mjs','verify-text-drafts.mjs','verify-font-recovery.mjs','verify-reader-stress.mjs')) {
        & node (Join-Path $PSScriptRoot $script)
        if($LASTEXITCODE){throw "UI acceptance failed: $script"}
    }
} finally {Pop-Location}
