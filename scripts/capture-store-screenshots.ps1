$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$artifact=Get-Content (Join-Path $root 'output/msix/Store/artifact.json') -Raw | ConvertFrom-Json
$appVersion=(Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
if($artifact.Mode -ne 'Store' -or $artifact.Identity -ne 'DailyAILab.KoharuPDF' -or $artifact.Version -ne "$appVersion.0"){throw 'Build the matching Store artifact before capturing screenshots'}
$allowed=[IO.Path]::GetFullPath((Join-Path $root 'output/msix/Store'))+[IO.Path]::DirectorySeparatorChar
$stage=[IO.Path]::GetFullPath($artifact.Stage)
if(!$stage.StartsWith($allowed,[StringComparison]::OrdinalIgnoreCase)){throw 'Store stage is outside the expected directory'}
$captureRoot=Join-Path $root "output/verification/store-$appVersion"
[IO.Directory]::CreateDirectory($captureRoot)|Out-Null
$savedLocal=$env:LOCALAPPDATA;$savedArgs=$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS;$savedWebData=$env:WEBVIEW2_USER_DATA_FOLDER
$captureProcess=$null
Push-Location $root
try {
 $env:LOCALAPPDATA=Join-Path $captureRoot 'LocalAppData'
 $env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $captureRoot 'WebView2'
 $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9245'
 $captureProcess=Start-Process -FilePath (Join-Path $stage 'pdf-toolkit.exe') -WindowStyle Hidden -PassThru
 $ready=$false
 for($attempt=0;$attempt -lt 100;$attempt++){
  try{if((Invoke-RestMethod 'http://127.0.0.1:9245/json/list').Count){$ready=$true;break}}catch{}
  Start-Sleep -Milliseconds 200
 }
 if(!$ready){throw 'Dedicated screenshot WebView2 did not become ready'}
 & node scripts/capture-store-screenshots.mjs
 if($LASTEXITCODE){throw 'Store screenshots failed'}
} finally {
 if($captureProcess -and !$captureProcess.HasExited){$captureProcess | Stop-Process}
 $env:LOCALAPPDATA=$savedLocal;$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=$savedArgs;$env:WEBVIEW2_USER_DATA_FOLDER=$savedWebData
 Pop-Location
}
