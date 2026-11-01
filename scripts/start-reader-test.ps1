param([switch]$Build,[switch]$EnableDiagnostics,[switch]$ResetSyntheticSession,[string]$PdfPath)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$output=Join-Path $root 'output/verification/reader'
$stage=Join-Path $output 'app'
[IO.Directory]::CreateDirectory($stage)|Out-Null
$exe=Join-Path $stage 'pdf-toolkit.exe'
if($ResetSyntheticSession){
 Get-Process -Name pdf-toolkit -ErrorAction SilentlyContinue|Where-Object Path -EQ $exe|Stop-Process
 $recovery=Join-Path $env:LOCALAPPDATA 'KoharuPDF.ReaderVerification/recovery.pdftk'
 if(Test-Path -LiteralPath $recovery){Remove-Item -LiteralPath $recovery}
 $tabRecovery=Join-Path $env:LOCALAPPDATA 'KoharuPDF.ReaderVerification/recovery-tabs'
 if(Test-Path -LiteralPath $tabRecovery){Get-ChildItem -LiteralPath $tabRecovery -Filter '*.pdftk' -File|Where-Object {$parsedTabId=[guid]::Empty;[guid]::TryParse($_.BaseName,[ref]$parsedTabId)}|ForEach-Object {Remove-Item -LiteralPath $_.FullName}}
}
if($Build){
 $oldChannel=$env:PDFTK_CHANNEL;$oldTarget=$env:CARGO_TARGET_DIR
 Push-Location $root
 try{
  $env:PDFTK_CHANNEL='reader-test';$env:CARGO_TARGET_DIR=Join-Path $root 'target/msix-test'
  $config=Join-Path $output 'tauri-build.json'
  [IO.File]::WriteAllText($config,'{"identifier":"lab.dailyai.pdf-toolkit.reader.verification","build":{"beforeBuildCommand":""}}')
  & npm.cmd run build
  if($LASTEXITCODE){throw 'Frontend build failed'}
  & npm.cmd run tauri -- build --no-bundle --config $config
  if($LASTEXITCODE){throw 'Test app build failed'}
  Copy-Item (Join-Path $root 'target/msix-test/release/pdf-toolkit.exe') $exe
  Copy-Item (Join-Path $root 'vendor/pdfium/bin/pdfium.dll') $stage
 }finally{$env:PDFTK_CHANNEL=$oldChannel;$env:CARGO_TARGET_DIR=$oldTarget;Pop-Location}
}
if(!(Test-Path -LiteralPath $exe)){throw 'Build the isolated preview first with -Build'}
$oldBrowserArgs=$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
try{
 if($EnableDiagnostics){$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9235'}
 if($PdfPath){Start-Process -FilePath $exe -ArgumentList ('"'+[IO.Path]::GetFullPath($PdfPath)+'"') -WindowStyle Hidden}
 else{Start-Process -FilePath $exe -WindowStyle Hidden}
}finally{$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=$oldBrowserArgs}
Write-Output "Started isolated reader-test preview: $exe"
