$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
try {
    & cargo build --manifest-path crates/shell-bridge/Cargo.toml --locked --release --lib
    if ($LASTEXITCODE -ne 0) { throw 'Shell bridge build failed' }
    $taskMetadata = (& cargo metadata --manifest-path crates/shell-bridge/Cargo.toml --format-version 1 --no-deps | ConvertFrom-Json)
    if ($LASTEXITCODE -ne 0) { throw 'Shell metadata failed' }
    $source = Join-Path $taskMetadata.target_directory 'release/pdf_toolkit_shell.dll'
    $sha = [Security.Cryptography.SHA256]::Create()
    try { $hash = [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($source))).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose() }
    $filename = 'pdf_toolkit_shell_' + $hash.Substring(0,16) + '.dll'
    $destination = Join-Path $projectRoot 'vendor/shell'
    [IO.Directory]::CreateDirectory($destination) | Out-Null
    foreach ($oldFile in [IO.Directory]::EnumerateFiles($destination, 'pdf_toolkit_shell_*.dll')) {
        if ([IO.Path]::GetFileName($oldFile) -ne $filename) { [IO.File]::Delete($oldFile) }
    }
    [IO.File]::Copy($source, (Join-Path $destination $filename), $true)
    $define = '!define PDFTK_SHELL_DLL "' + $filename + '"'
    [IO.File]::WriteAllText((Join-Path $projectRoot 'src-tauri/windows/shell-version.nsh'), $define + "`n")
    Write-Output "Shell bridge: $filename (SHA256 $hash)"
} finally { Pop-Location }
