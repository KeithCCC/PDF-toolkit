param([string]$InstallerPath,[string]$PdfPath)
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
if(!$InstallerPath){$InstallerPath=Join-Path $root 'target/msix-test/release/bundle/nsis/Koharu PDF Viewer Test_0.2.1_x64-setup.exe'}
if(!$PdfPath){$taskInputs=@(Get-ChildItem -LiteralPath (Join-Path $root 'output/verification/viewer') -Filter '*reader input.pdf' -File);if($taskInputs.Count -ne 1){throw 'Expected exactly one synthetic reader input'};$PdfPath=$taskInputs[0].FullName}
if(!(Test-Path -LiteralPath $PdfPath)){throw 'Synthetic PDF input is missing'}
$output=[IO.Path]::GetFullPath((Join-Path $root 'output/verification/viewer'))
$install=[IO.Path]::GetFullPath((Join-Path $output 'nsis-installed'))
if(!$install.StartsWith($output+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)){throw 'Install path escaped test output'}
$progId='lab.dailyai.pdf-toolkit.viewer.nsis.verification.PDF'
$classKey="HKCU:\Software\Classes\$progId"
$defaultKey='HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.pdf\UserChoice'
$defaultBefore=(Get-ItemProperty $defaultKey -ErrorAction SilentlyContinue).ProgId
if(Test-Path $classKey){$owner=(Get-ItemProperty $classKey).KoharuOwner;if($owner -ne "$install\pdf-toolkit.exe"){throw 'A different installation owns the test ProgID'}}
function Run-Installer {
 $process=Start-Process -FilePath $InstallerPath -ArgumentList ('/S /D='+$install) -WindowStyle Hidden -PassThru -Wait
 if($process.ExitCode -ne 0){throw "Installer failed: $($process.ExitCode)"}
}
function Stop-TestApp {Get-Process -Name pdf-toolkit -ErrorAction SilentlyContinue|Where-Object Path -EQ "$install\pdf-toolkit.exe"|Stop-Process}
Run-Installer
$command=(Get-ItemProperty "$classKey\shell\open\command").'(default)'
if($command -ne ('"'+$install+'\pdf-toolkit.exe" "%1"')){throw "Incorrect open command: $command"}
if(!(Get-Item 'HKCU:\Software\Classes\.pdf\OpenWithProgids').GetValueNames().Contains($progId)){throw 'OpenWith registration missing'}
if((Get-ItemProperty $defaultKey -ErrorAction SilentlyContinue).ProgId -ne $defaultBefore){throw 'Installer changed the default PDF application'}
Add-Type -TypeDefinition @'
using System;using System.Runtime.InteropServices;
public static class KoharuShellAcceptance {
 [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)] public struct Info {
  public uint cbSize,fMask;public IntPtr hwnd;public string verb,file,parameters,directory;public int show;public IntPtr instance,idList;public string className;public IntPtr classKey;public uint hotKey;public IntPtr icon,process;
 }
 [DllImport("shell32.dll",CharSet=CharSet.Unicode,SetLastError=true)]static extern bool ShellExecuteExW(ref Info info);
 [DllImport("kernel32.dll")]static extern bool CloseHandle(IntPtr h);
 public static void Open(string file,string progId){var i=new Info();i.cbSize=(uint)Marshal.SizeOf(typeof(Info));i.fMask=0x541;i.verb="open";i.file=file;i.className=progId;i.show=0;if(!ShellExecuteExW(ref i))throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());if(i.process!=IntPtr.Zero)CloseHandle(i.process);}
}
'@
$oldArgs=$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS
try{
 $env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS='--remote-debugging-port=9335'
 [KoharuShellAcceptance]::Open([IO.Path]::GetFullPath($PdfPath),$progId)
 & node (Join-Path $root 'scripts/verify-file-activation.mjs') 9335 'viewer-nsis-test' ([IO.Path]::GetFullPath($PdfPath))
 if($LASTEXITCODE){throw 'Installed shell activation check failed'}
}finally{$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=$oldArgs;Stop-TestApp}
Run-Installer
$uninstaller=Join-Path $install 'uninstall.exe'
if(!(Test-Path -LiteralPath $uninstaller)){throw 'Test uninstaller missing'}
$process=Start-Process -FilePath $uninstaller -ArgumentList '/S' -WindowStyle Hidden -PassThru -Wait
if($process.ExitCode){throw "Uninstall failed: $($process.ExitCode)"}
if(Test-Path $classKey){throw 'Owned PDF association remained after uninstall'}
if((Get-ItemProperty $defaultKey -ErrorAction SilentlyContinue).ProgId -ne $defaultBefore){throw 'Lifecycle test changed the default PDF application'}
@{passed=$true;installer=$InstallerPath;installDirectory=$install;progId=$progId;defaultUnchanged=$true;installedShellActivation=$true;repair=$true;uninstall=$true}|ConvertTo-Json|Set-Content (Join-Path $output 'nsis-report.json') -Encoding utf8
Write-Output 'NSIS install, owned OpenWith registration, installed shell activation, repair and uninstall passed; default PDF application unchanged.'
