!include "${__FILEDIR__}\shell-version.nsh"
!define PDFTK_CLSID "{7AA9BC30-C4F8-4B98-A3B4-0EF874813C18}"
!define PDFTK_VERB "Software\Classes\SystemFileAssociations\.pdf\shell\PDFToolkit.Merge"
!define PDFTK_COM "Software\Classes\CLSID\${PDFTK_CLSID}"
!define PDFTK_LEGACY_UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\PDF Toolkit"

!macro NSIS_HOOK_PREINSTALL
  ; Keep an existing installation's location when using the new default name.
  ReadRegStr $0 HKCU "${PDFTK_LEGACY_UNINSTALL}" "InstallLocation"
  StrCpy $2 $0 1
  ${If} $2 == '$\"'
    StrCpy $0 $0 -1 1
  ${EndIf}
  ReadRegStr $1 HKCU "${PDFTK_LEGACY_UNINSTALL}" "MainBinaryName"
  ${If} $1 == "pdf-toolkit.exe"
  ${AndIf} $0 != ""
  ${AndIf} $INSTDIR == "$LOCALAPPDATA\Koharu PDF"
    StrCpy $INSTDIR $0
    SetOutPath "$INSTDIR"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Retire the old display-name entry only when this installer replaced its EXE.
  ReadRegStr $0 HKCU "${PDFTK_LEGACY_UNINSTALL}" "InstallLocation"
  StrCpy $2 $0 1
  ${If} $2 == '$\"'
    StrCpy $0 $0 -1 1
  ${EndIf}
  ReadRegStr $1 HKCU "${PDFTK_LEGACY_UNINSTALL}" "MainBinaryName"
  ${If} $0 == $INSTDIR
  ${AndIf} $1 == "pdf-toolkit.exe"
    DeleteRegKey HKCU "${PDFTK_LEGACY_UNINSTALL}"
    !insertmacro IsShortcutTarget "$SMPROGRAMS\PDF Toolkit.lnk" "$INSTDIR\pdf-toolkit.exe"
    Pop $0
    ${If} $0 = 1
      Delete "$SMPROGRAMS\PDF Toolkit.lnk"
    ${EndIf}
    !insertmacro IsShortcutTarget "$DESKTOP\PDF Toolkit.lnk" "$INSTDIR\pdf-toolkit.exe"
    Pop $0
    ${If} $0 = 1
      Delete "$DESKTOP\PDF Toolkit.lnk"
    ${EndIf}
  ${EndIf}
  MessageBox MB_YESNO|MB_ICONQUESTION "Explorerに「Koharu PDFで結合」メニューを追加しますか？（Windows 11では「その他のオプションを確認」内）" /SD IDYES IDNO pdftk_skip_shell
  WriteRegStr HKCU "${PDFTK_COM}" "PDFToolkitOwner" "$INSTDIR\pdf-toolkit.exe"
  WriteRegStr HKCU "${PDFTK_COM}\InprocServer32" "" "$INSTDIR\${PDFTK_SHELL_DLL}"
  WriteRegStr HKCU "${PDFTK_COM}\InprocServer32" "ThreadingModel" "Apartment"
  WriteRegStr HKCU "${PDFTK_VERB}" "PDFToolkitOwner" "$INSTDIR\pdf-toolkit.exe"
  WriteRegStr HKCU "${PDFTK_VERB}" "MUIVerb" "Koharu PDFで結合"
  WriteRegStr HKCU "${PDFTK_VERB}" "ExplorerCommandHandler" "${PDFTK_CLSID}"
  WriteRegStr HKCU "${PDFTK_VERB}" "MultiSelectModel" "Player"
  WriteRegStr HKCU "${PDFTK_VERB}" "Icon" "$INSTDIR\pdf-toolkit.exe,0"
  Goto pdftk_shell_done
  pdftk_skip_shell:
  ReadRegStr $0 HKCU "${PDFTK_VERB}" "PDFToolkitOwner"
  StrCmp $0 "$INSTDIR\pdf-toolkit.exe" 0 +2
    DeleteRegKey HKCU "${PDFTK_VERB}"
  ReadRegStr $0 HKCU "${PDFTK_COM}" "PDFToolkitOwner"
  StrCmp $0 "$INSTDIR\pdf-toolkit.exe" 0 +2
    DeleteRegKey HKCU "${PDFTK_COM}"
  pdftk_shell_done:
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  ReadRegStr $0 HKCU "${PDFTK_VERB}" "PDFToolkitOwner"
  StrCmp $0 "$INSTDIR\pdf-toolkit.exe" 0 +2
    DeleteRegKey HKCU "${PDFTK_VERB}"
  ReadRegStr $0 HKCU "${PDFTK_COM}" "PDFToolkitOwner"
  StrCmp $0 "$INSTDIR\pdf-toolkit.exe" 0 +2
    DeleteRegKey HKCU "${PDFTK_COM}"
  ; Do not schedule same-content DLLs for reboot deletion: a reinstall may reuse them.
  ; Windows can retain a locked orphan until Explorer exits; registration is removed.
  Delete "$INSTDIR\pdf_toolkit_shell_*.dll"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
