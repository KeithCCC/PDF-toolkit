param(
    [Parameter(Mandatory)][int]$AppProcessId,
    [int]$TimeoutSeconds = 25,
    [Parameter(Mandatory,ParameterSetName="Save")][string]$VirtualPdfPath,
    [Parameter(Mandatory,ParameterSetName="Preferences")][switch]$CancelPrinterPreferences
)
$ErrorActionPreference = 'Stop'
if (-not ('KoharuPrintWindows' -as [type])) {
    Add-Type @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
public static class KoharuPrintWindows {
    delegate bool Visitor(IntPtr h, IntPtr arg);
    [DllImport("user32.dll")] static extern bool EnumWindows(Visitor visitor, IntPtr arg);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
    public static int WindowPid(IntPtr h) { uint pid; GetWindowThreadProcessId(h,out pid); return (int)pid; }
    public static string Class(IntPtr h) { var s=new StringBuilder(128);GetClassName(h,s,128);return s.ToString(); }
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h, Visitor visitor, IntPtr arg);
    [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetParent(IntPtr h);
    [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr h, int id);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,uint msg,IntPtr w,string text);
    [DllImport("user32.dll", EntryPoint="SendMessageW",CharSet=CharSet.Unicode)] static extern IntPtr ReadText(IntPtr h,uint msg,IntPtr n,StringBuilder text);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,uint msg,IntPtr w,IntPtr l);
    public static bool Cancel(IntPtr h) { return PostMessage(h,0x0010,IntPtr.Zero,IntPtr.Zero); }
    public static string Title(IntPtr h) { var s=new StringBuilder(512); GetWindowText(h,s,512); return s.ToString(); }
    public static bool SubmitSave(IntPtr picker, string path) {
        var edits=new List<IntPtr>();
        EnumChildWindows(picker,(h,arg)=>{
            if (IsWindowVisible(h) && GetDlgCtrlID(h)==1001 && Class(h)=="Edit" && Class(GetParent(h))=="ComboBox") edits.Add(h);
            return true;
        },IntPtr.Zero);
        var save=GetDlgItem(picker,1);
        if(edits.Count!=1 || save==IntPtr.Zero || Class(save)!="Button" || !IsWindowVisible(save)) return false;
        if(SendMessage(edits[0],0x000c,IntPtr.Zero,path)==IntPtr.Zero) return false;
        var actual=new StringBuilder(path.Length+1);
        ReadText(edits[0],0x000d,new IntPtr(actual.Capacity),actual);
        if(actual.ToString()!=path) return false;
        return PostMessage(picker,0x0111,new IntPtr(1),save);
    }
    public static IntPtr[] Visible() {
        var handles=new List<IntPtr>();
        EnumWindows((h,arg)=>{if(IsWindowVisible(h))handles.Add(h);return true;},IntPtr.Zero);
        return handles.ToArray();
    }
}
"@
}
if ($CancelPrinterPreferences) {
    $deadline=[DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    while ([DateTime]::UtcNow -lt $deadline) {
        foreach ($window in [KoharuPrintWindows]::Visible()) {
            $owner=[KoharuPrintWindows]::GetWindow($window,4)
            if ([KoharuPrintWindows]::Class($window) -eq '#32770' -and
                [KoharuPrintWindows]::WindowPid($owner) -eq $AppProcessId -and
                [KoharuPrintWindows]::Title($window) -match '(Microsoft Print to PDF|印刷設定|Printing Preferences)' -and
                [KoharuPrintWindows]::Cancel($window)) { return }
        }
        Start-Sleep -Milliseconds 200
    }
    throw 'Test printer preferences did not appear.'
}
$root = Split-Path $PSScriptRoot
if (![IO.Path]::IsPathRooted($VirtualPdfPath)) { $VirtualPdfPath = Join-Path $root $VirtualPdfPath }
$destination = [IO.Path]::GetFullPath($VirtualPdfPath)
$prefix = [IO.Path]::GetFullPath($root).TrimEnd('\') + '\'
if (!$destination.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)) { throw "Expected an output in this checkout." }
$relative = $destination.Substring($prefix.Length).Replace('\','/')
if ($relative -notmatch '^output/(msix/Test/workflow-[^/]+|verification/reader)/([^/]+/)*[^/]+\.pdf$' -or
    (Test-Path -LiteralPath $destination) -or !(Test-Path -LiteralPath (Split-Path $destination) -PathType Container)) {
    throw "Expected a new PDF in an existing workflow verification directory."
}
function Save-VirtualOutput {
    $until = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    while ([DateTime]::UtcNow -lt $until) {
        foreach ($h in [KoharuPrintWindows]::Visible()) {
            if ([KoharuPrintWindows]::Class($h) -ne '#32770') { continue }
            $owner = [KoharuPrintWindows]::GetWindow($h,4)
            if ([KoharuPrintWindows]::WindowPid($h) -ne $AppProcessId -and [KoharuPrintWindows]::WindowPid($owner) -ne $AppProcessId) { continue }
            if ([KoharuPrintWindows]::Title($h) -notmatch '(Save Print Output As|印刷.*保存)') { continue }
            if (Test-Path -LiteralPath $destination) { throw "Output already exists." }
            if (![KoharuPrintWindows]::SubmitSave($h,$destination)) { continue }
            while ([DateTime]::UtcNow -lt $until) {
                $out=Get-Item -LiteralPath $destination -ErrorAction SilentlyContinue
                if ($out -and $out.Length -gt 0) {
                    try {
                        $stream=[IO.File]::Open($destination,'Open','Read','None')
                        $stream.Dispose()
                        return $destination
                    } catch [IO.IOException] { }
                }
                Start-Sleep -Milliseconds 200
            }
            throw "Timed out waiting for completed PDF output."
        }
        Start-Sleep -Milliseconds 250
    }
    throw "Timed out locating the app's virtual-printer save dialog."
}
Save-VirtualOutput
