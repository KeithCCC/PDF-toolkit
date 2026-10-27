Set-StrictMode -Version Latest
function Assert-MsixProfile($Profile, [string]$Mode) {
    foreach ($field in @('IdentityName','Publisher','PublisherDisplayName','Version','MinimumVersion')) {
        if (!$Profile.PSObject.Properties[$field] -or [string]::IsNullOrWhiteSpace($Profile.$field)) { throw "MSIX profile requires $field" }
    }
    if ($Profile.IdentityName -notmatch '^[A-Za-z0-9][A-Za-z0-9.-]{2,49}$') { throw 'Invalid Identity Name' }
    if ($Profile.Publisher -notmatch '^CN=.+') { throw 'Publisher must be a certificate distinguished name' }
    if ($Profile.Version -notmatch '^[1-9][0-9]*\.[0-9]+\.[0-9]+\.0$') { throw 'Store version must be Major.Minor.Build.0 with Major >= 1' }
    foreach ($part in $Profile.Version.Split('.')) { if ([long]$part -gt 65535) { throw 'Version component exceeds 65535' } }
    if ($Profile.MinimumVersion -notmatch '^10\.0\.[0-9]+\.0$') { throw 'Invalid Windows minimum version' }
    if ($Mode -eq 'Store') {
        if (!$Profile.PSObject.Properties['StoreIdentityConfirmed'] -or $Profile.StoreIdentityConfirmed -ne $true) { throw 'Store mode needs confirmed Partner Center identity' }
        if ($Profile.IdentityName -match 'Verification|Test|Example' -or $Profile.Publisher -match 'Local Test|Example') { throw 'Test identity cannot produce Store artifact' }
    }
}
function New-MsixManifest($Profile, [string]$Clsid) {
    $Clsid = ([guid]$Clsid).ToString('D')
    $identity = [Security.SecurityElement]::Escape($Profile.IdentityName)
    $publisher = [Security.SecurityElement]::Escape($Profile.Publisher)
    $display = [Security.SecurityElement]::Escape($Profile.PublisherDisplayName)
    return @"
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
 xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
 xmlns:uap3="http://schemas.microsoft.com/appx/manifest/uap/windows10/3"
 xmlns:desktop4="http://schemas.microsoft.com/appx/manifest/desktop/windows10/4"
 xmlns:desktop5="http://schemas.microsoft.com/appx/manifest/desktop/windows10/5"
 xmlns:com="http://schemas.microsoft.com/appx/manifest/com/windows10"
 xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
 IgnorableNamespaces="uap uap3 desktop4 desktop5 com rescap">
 <Identity Name="$identity" Publisher="$publisher" Version="$($Profile.Version)" ProcessorArchitecture="x64" />
 <Properties><DisplayName>Koharu PDF</DisplayName><PublisherDisplayName>$display</PublisherDisplayName><Logo>Assets\StoreLogo.png</Logo></Properties>
 <Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="$($Profile.MinimumVersion)" MaxVersionTested="10.0.26100.0" /></Dependencies>
 <Resources><Resource Language="ja-JP"/><Resource Language="en-US"/></Resources>
 <Applications><Application Id="App" Executable="pdf-toolkit.exe" EntryPoint="Windows.FullTrustApplication">
  <uap:VisualElements DisplayName="Koharu PDF" Description="Organize and export PDF documents locally" BackgroundColor="transparent" Square150x150Logo="Assets\Square150x150Logo.png" Square44x44Logo="Assets\Square44x44Logo.png" />
  <Extensions>
   <uap:Extension Category="windows.fileTypeAssociation"><uap3:FileTypeAssociation Name="koharupdf" Parameters="&quot;%1&quot;"><uap:DisplayName>Koharu PDF</uap:DisplayName><uap:SupportedFileTypes><uap:FileType>.pdf</uap:FileType></uap:SupportedFileTypes></uap3:FileTypeAssociation></uap:Extension>
   <com:Extension Category="windows.comServer"><com:ComServer><com:SurrogateServer DisplayName="Koharu PDF merge"><com:Class Id="$Clsid" Path="pdf_toolkit_shell.dll" ThreadingModel="STA"/></com:SurrogateServer></com:ComServer></com:Extension>
   <desktop4:Extension Category="windows.fileExplorerContextMenus"><desktop4:FileExplorerContextMenus><desktop5:ItemType Type=".pdf"><desktop5:Verb Id="KoharuPdfMerge" Clsid="$Clsid"/></desktop5:ItemType></desktop4:FileExplorerContextMenus></desktop4:Extension>
  </Extensions>
 </Application></Applications>
 <Capabilities><rescap:Capability Name="runFullTrust"/></Capabilities>
</Package>
"@
}
function Find-WindowsSdkTool([string]$Name) {
    $bins = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/bin'
    $versions = Get-ChildItem -LiteralPath $bins -Directory | Where-Object Name -match '^10\.0\.' | Sort-Object { [version]$_.Name } -Descending
    foreach ($version in $versions) {
        $candidate = Join-Path $version.FullName "x64/$Name"
        if (Test-Path -LiteralPath $candidate) { return $candidate }
    }
    throw "Windows SDK tool missing: $Name"
}
