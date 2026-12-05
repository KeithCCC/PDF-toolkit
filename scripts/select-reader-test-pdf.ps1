# Select a synthetic fixture in the isolated reader's native Windows Open dialog.
param([Parameter(Mandatory)][string]$Fixture,[ValidateSet('reader','viewer')][string]$Suite='reader')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$output=Join-Path (Split-Path -Parent $PSScriptRoot) "output/verification/$Suite"
$exe=(Resolve-Path -LiteralPath (Join-Path $output 'app/pdf-toolkit.exe')).Path
$pdf=(Resolve-Path -LiteralPath (Join-Path $output $Fixture)).Path
if ((Split-Path -Parent $pdf) -ne $output -or [IO.Path]::GetExtension($pdf) -ne '.pdf') {throw 'Expected a PDF in the synthetic fixture directory'}
$app=@(Get-Process -Name pdf-toolkit | Where-Object Path -eq $exe)
if ($app.Count -ne 1) {throw 'Expected one isolated reader'}
$scope=[System.Windows.Automation.TreeScope]::Descendants
$element=[System.Windows.Automation.AutomationElement]
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ReaderPicker {
    private delegate bool Visit(IntPtr window, IntPtr unused);
    [DllImport("user32.dll")] private static extern bool EnumWindows(Visit visit, IntPtr unused);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint processId);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr hwnd, int id);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] private static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder name, int size);
    public static IntPtr FindDialog(uint processId) {
        IntPtr found=IntPtr.Zero;
        EnumWindows(delegate(IntPtr hwnd, IntPtr unused) {
            uint owner;
            GetWindowThreadProcessId(hwnd, out owner);
            if (owner!=processId || !IsWindowVisible(hwnd)) return true;
            var name=new System.Text.StringBuilder(64);
            GetClassName(hwnd,name,name.Capacity);
            if (name.ToString()!="#32770" || GetDlgItem(hwnd,1)==IntPtr.Zero) return true;
            found=hwnd;
            return false;
        },IntPtr.Zero);
        return found;
    }
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    public static extern IntPtr SendMessage(IntPtr hwnd, uint message, IntPtr parameter, string text);
    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr parameter, IntPtr data);
}
"@

for ($i=0;$i -lt 100;$i++) {
  $handle=[ReaderPicker]::FindDialog($app[0].Id)
  if ($handle -ne [IntPtr]::Zero) {break}
  Start-Sleep -Milliseconds 100
}
if ($handle -eq [IntPtr]::Zero) {throw 'The reader file picker did not open'}
$dialog=$element::FromHandle($handle)
$fieldId=[System.Windows.Automation.PropertyCondition]::new($element::AutomationIdProperty,'1148')
$editClass=[System.Windows.Automation.PropertyCondition]::new($element::ClassNameProperty,'Edit')
$edit=$dialog.FindFirst($scope,[System.Windows.Automation.AndCondition]::new($fieldId,$editClass))
if (!$edit) {throw 'Filename field missing'}
if ([ReaderPicker]::SendMessage($edit.Current.NativeWindowHandle,0x000C,[IntPtr]::Zero,$pdf) -eq [IntPtr]::Zero) {throw 'Could not enter the fixture path'}
$open=[ReaderPicker]::GetDlgItem($handle,1)
if (![ReaderPicker]::PostMessage($open,0x00F5,[IntPtr]::Zero,[IntPtr]::Zero)) {throw 'Could not choose the fixture'}
