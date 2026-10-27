param([switch]$EnableDiagnostics)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$artifact=Get-Content (Join-Path $root 'output/msix/Test/artifact.json') -Raw | ConvertFrom-Json
if($artifact.Channel -ne 'msix-test' -or $artifact.Identity -ne 'KoharuPDF.Verification'){throw 'Unexpected test artifact'}
$stage=[IO.Path]::GetFullPath($artifact.Stage)
$allowed=[IO.Path]::GetFullPath((Join-Path $root 'output/msix/Test'))+[IO.Path]::DirectorySeparatorChar
if(!$stage.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase)){throw 'Test stage outside workspace'}
$exe=Join-Path $stage 'pdf-toolkit.exe'
if(!(Test-Path $exe)){throw 'Build test MSIX first using scripts/build-msix.ps1'}
$previous=$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
try {
 if($EnableDiagnostics){$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9225'}
 Start-Process -FilePath $exe -WindowStyle Hidden
}finally{$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=$previous}
Write-Output 'Started isolated test channel without package installation. This does not test MSIX identity or Explorer registration.'
