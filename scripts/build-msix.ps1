param(
    [ValidateSet('Test','Store')][string]$Mode = 'Test',
    [string]$ProfilePath,
    [switch]$SkipBuild,
    [string]$CertificateThumbprint
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/msix-common.ps1"
$root = Split-Path -Parent $PSScriptRoot
if (!$ProfilePath) {
    if ($Mode -eq 'Store') { throw 'Store mode requires -ProfilePath with Partner Center values' }
    $ProfilePath = Join-Path $root 'packaging/msix/test-profile.json'
}
$profileData = Get-Content -LiteralPath $ProfilePath -Raw | ConvertFrom-Json
Assert-MsixProfile $profileData $Mode
$makeappx = Find-WindowsSdkTool 'makeappx.exe'
$channel = if ($Mode -eq 'Test') { 'msix-test' } else { 'msix-store' }
$clsid = if ($Mode -eq 'Test') { '{2177CAFD-A7D2-4ED5-8E73-9127655F620C}' } else { '{BF653C08-9321-4F4A-B832-058F6ED9A4C1}' }
$buildDir = Join-Path $root "target/$channel"
$outputDir = Join-Path $root "output/msix/$Mode"
# Use a fresh stage for every run, avoiding stale DLLs and unsafe recursive deletion.
$stage = Join-Path $outputDir ('stage-' + [guid]::NewGuid().ToString('N'))
[IO.Directory]::CreateDirectory($stage) | Out-Null
Push-Location $root
$oldChannel = $env:PDFTK_CHANNEL
$oldTarget = $env:CARGO_TARGET_DIR
try {
    $env:PDFTK_CHANNEL = $channel
    $env:CARGO_TARGET_DIR = $buildDir
    if (!$SkipBuild) {
        & npm.cmd run build
        if ($LASTEXITCODE) { throw 'Frontend build failed' }
        $tauriId = if ($Mode -eq 'Test') { 'lab.dailyai.pdf-toolkit.msix.verification' } else { 'lab.dailyai.pdf-toolkit.msix.store' }
        $config = Join-Path $outputDir 'tauri-build.json'
        @{identifier=$tauriId;build=@{beforeBuildCommand=''}} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $config -Encoding UTF8
        & npm.cmd run tauri -- build --no-bundle --config $config
        if ($LASTEXITCODE) { throw 'Tauri build failed' }
        & cargo build --manifest-path crates/shell-bridge/Cargo.toml --locked --release --lib
        if ($LASTEXITCODE) { throw 'Shell build failed' }
        [IO.File]::WriteAllText((Join-Path $buildDir 'channel.txt'), $channel)
    }
    if (!(Test-Path "$buildDir/channel.txt") -or (Get-Content "$buildDir/channel.txt" -Raw) -ne $channel) { throw 'Missing matching channel build; omit -SkipBuild' }
    Copy-Item "$buildDir/release/pdf-toolkit.exe" $stage
    Copy-Item "$buildDir/release/pdf_toolkit_shell.dll" $stage
    Copy-Item 'vendor/pdfium/bin/pdfium.dll' $stage
    [IO.Directory]::CreateDirectory("$stage/licenses") | Out-Null
    Copy-Item 'assets/licenses' "$stage/licenses/dependencies" -Recurse
    Copy-Item 'vendor/pdfium/licenses' "$stage/licenses/pdfium" -Recurse
    Copy-Item 'vendor/pdfium/LICENSE' "$stage/licenses/PDFium-LICENSE"
    Copy-Item 'assets/fonts/OFL.txt' "$stage/licenses/NotoSansJP-OFL.txt"
    & npx.cmd tauri icon assets/branding/koharu-pdf-final.png --output "$outputDir/generated-icons"
    if ($LASTEXITCODE) { throw 'Icon conversion failed' }
    [IO.Directory]::CreateDirectory("$stage/Assets") | Out-Null
    foreach ($asset in @('StoreLogo','Square150x150Logo','Square44x44Logo')) { Copy-Item "$outputDir/generated-icons/$asset.png" "$stage/Assets/$asset.png" }
    [IO.File]::WriteAllText("$stage/AppxManifest.xml", (New-MsixManifest $profileData $clsid), [Text.UTF8Encoding]::new($false))
    $artifact = Join-Path $outputDir ("KoharuPDF_" + $profileData.Version + '_x64.msix')
    & $makeappx pack /d $stage /p $artifact /o
    if ($LASTEXITCODE) { throw 'MakeAppx validation/pack failed' }
    if ($CertificateThumbprint) {
        if ($Mode -ne 'Test') { throw 'Local test signing is restricted to Test mode' }
        $signTool = Find-WindowsSdkTool 'signtool.exe'
        & $signTool sign /fd SHA256 /sha1 $CertificateThumbprint $artifact
        if ($LASTEXITCODE) { throw 'Signing failed' }
    }
    $summary = @{Mode=$Mode;Identity=$profileData.IdentityName;Version=$profileData.Version;Publisher=$profileData.Publisher;Path=$artifact;Bytes=(Get-Item $artifact).Length;SHA256=(Get-FileHash $artifact -Algorithm SHA256).Hash;Signed=[bool]$CertificateThumbprint;Stage=$stage;Channel=$channel}
    $summary | ConvertTo-Json | Set-Content "$outputDir/artifact.json" -Encoding UTF8
    $summary | ConvertTo-Json
} finally {
    $env:PDFTK_CHANNEL = $oldChannel
    $env:CARGO_TARGET_DIR = $oldTarget
    Pop-Location
}
