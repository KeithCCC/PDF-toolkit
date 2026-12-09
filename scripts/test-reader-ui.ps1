param([switch]$Build)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$exe=Join-Path $root 'output/verification/reader/app/pdf-toolkit.exe'
$oldSuite=$env:KOHARU_TEST_SUITE
function Wait-Reader {
 for($attempt=0;$attempt -lt 100;$attempt++) {
  try {
   $pages=Invoke-RestMethod 'http://127.0.0.1:9235/json/list'
   if($pages | Where-Object { $_.type -eq 'page' -and $_.url -match '^https?://tauri\.localhost/' -and $_.title -eq 'Koharu PDF' }){return}
  } catch {}
  Start-Sleep -Milliseconds 200
 }
 throw 'Dedicated reader WebView2 diagnostics did not become ready'
}
function Invoke-ReaderCheck([string]$Name,[string[]]$CheckArguments=@()) {
 & node (Join-Path $PSScriptRoot $Name) @CheckArguments
 if($LASTEXITCODE){throw "Reader acceptance failed: $Name"}
}
Push-Location $root
try {
 $env:KOHARU_TEST_SUITE='reader'
 & python scripts/create-viewer-fixtures.py --suite reader
 if($LASTEXITCODE){throw 'Synthetic input generation failed (requires PyMuPDF)'}
 $searchFixture=Join-Path $root 'output/verification/reader/reader-search.pdf'
 & "$PSScriptRoot/start-reader-test.ps1" -Build:$Build -ResetSyntheticSession -EnableDiagnostics -PdfPath $searchFixture
 Wait-Reader
 Invoke-ReaderCheck 'verify-reader-search.mjs' @('--synthetic')
 Invoke-ReaderCheck 'verify-reader-highlights.mjs'
 Invoke-ReaderCheck 'verify-target-menus.mjs'
 # Reopen the fixture with its original save destination after the page removal test.
 & "$PSScriptRoot/start-reader-test.ps1" -ResetSyntheticSession -EnableDiagnostics -PdfPath $searchFixture
 Wait-Reader
 Invoke-ReaderCheck 'verify-document-modes.mjs'
 & "$PSScriptRoot/start-reader-test.ps1" -ResetSyntheticSession -EnableDiagnostics -PdfPath (Join-Path $root 'output/verification/reader/reader-interactions.pdf')
 Wait-Reader
 Invoke-ReaderCheck 'verify-print-settings.mjs'
 Invoke-ReaderCheck 'verify-reader-web-links.mjs'
 $fixture=(Get-ChildItem -LiteralPath (Join-Path $root 'output/verification/reader') -Filter '*reader input.pdf' -File).FullName
 & "$PSScriptRoot/start-reader-test.ps1" -ResetSyntheticSession -EnableDiagnostics -PdfPath $fixture
 Wait-Reader
 foreach($check in @('verify-viewer-text-save.mjs','verify-text-drafts.mjs','verify-font-recovery.mjs','verify-reader-stress.mjs','verify-compact-reader.mjs','verify-reader-edges.mjs')) {Invoke-ReaderCheck $check}
 # Earlier save checks intentionally alter the synthetic input; restore it for tab assertions.
 & python scripts/create-viewer-fixtures.py --suite reader
 if($LASTEXITCODE){throw 'Synthetic input regeneration failed'}
 & "$PSScriptRoot/start-reader-test.ps1" -ResetSyntheticSession -EnableDiagnostics
 Wait-Reader
 Invoke-ReaderCheck 'verify-edit-drop.mjs'
 Invoke-ReaderCheck 'verify-file-tabs.mjs'
 # Simulate process loss, preserving the dedicated channel's dirty recovery files.
 Get-Process -Name pdf-toolkit -ErrorAction SilentlyContinue|Where-Object Path -EQ $exe|Stop-Process
 & "$PSScriptRoot/start-reader-test.ps1" -EnableDiagnostics
 Wait-Reader
 Invoke-ReaderCheck 'verify-file-tabs.mjs' @('--recover')
 $historyProcesses=Get-Process -Name pdf-toolkit -ErrorAction SilentlyContinue|Where-Object Path -EQ $exe
 if(!$historyProcesses){throw 'Dedicated reader preview was not running before history restart test'}
 Invoke-ReaderCheck 'verify-reader-history.mjs' @('--prepare-restart')
 $remainingHistoryProcesses=@($historyProcesses | Where-Object { !$_.HasExited })
 if($remainingHistoryProcesses.Count){Wait-Process -InputObject $remainingHistoryProcesses -Timeout 15}
 & "$PSScriptRoot/start-reader-test.ps1" -EnableDiagnostics
 Wait-Reader
 Invoke-ReaderCheck 'verify-reader-history.mjs' @('--after-restart')
 Invoke-ReaderCheck 'verify-window-close.mjs'
 Write-Output 'Reader/tab desktop acceptance passed; dedicated test window closed.'
} finally {$env:KOHARU_TEST_SUITE=$oldSuite;Pop-Location}
