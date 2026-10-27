$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/msix-common.ps1"
function Rejects($action) {
    $failed = $false
    try { & $action } catch { $failed = $true }
    if (!$failed) { throw 'Expected invalid profile to be rejected' }
}
$test = [pscustomobject]@{ IdentityName='KoharuPDF.Verification'; Publisher='CN=Koharu PDF Local Test'; PublisherDisplayName='Local verification'; Version='1.0.0.0'; MinimumVersion='10.0.19041.0' }
Assert-MsixProfile $test Test
Rejects { Assert-MsixProfile $test Store }
Rejects { Assert-MsixProfile ([pscustomobject]@{IdentityName='../escape'}) Test }
$test.Version = '1.0.0.1'
Rejects { Assert-MsixProfile $test Test }
$test.Version = '1.0.0.0'
$xml = New-MsixManifest $test '{2177CAFD-A7D2-4ED5-8E73-9127655F620C}'
[xml]$document = $xml
if ($document.Package.Identity.Name -ne 'KoharuPDF.Verification') { throw 'Identity differs' }
if ($document.Package.Identity.ProcessorArchitecture -ne 'x64') { throw 'Architecture differs' }
if ($xml -notmatch 'windows.fileExplorerContextMenus' -or $xml -notmatch 'windows.comServer') { throw 'Shell declarations missing' }
$association=$document.SelectSingleNode("//*[local-name()='FileTypeAssociation']")
if(!$association -or $association.Parameters -ne '"%1"'){throw 'Quoted PDF open activation is missing'}
if(!$association.SelectSingleNode(".//*[local-name()='FileType' and text()='.pdf']")){throw 'PDF file type association missing'}
if ($xml -match 'unvirtualizedResources') { throw 'Unnecessary broad capability' }
if ($xml -match 'Id="\{|Clsid="\{') { throw 'Manifest GUIDs must not use registry braces' }
Write-Output 'MSIX profile and manifest tests passed'
