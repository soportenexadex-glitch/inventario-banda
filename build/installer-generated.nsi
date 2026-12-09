; Inventario Banda - Custom NSIS Installer Script Template
; Placeholders will be replaced by build script

; Unicode support (must be first)
Unicode true

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!include "FileFunc.nsh"
!include "WinCore.nsh"
!include "x64.nsh"

; Application info
Name "Inventario Banda"
OutFile "Inventario Banda Setup 2.33.0.exe"
InstallDir "$LOCALAPPDATA\Inventario Banda"
InstallDirRegKey HKCU "Software\com.banda.inventario" ""
RequestExecutionLevel user

; Set compression (must be before any File/Section)
SetCompress auto
SetCompressor /SOLID zlib

; Pages
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY

; Custom desktop shortcut page (inserted after directory page)
Var CreateDesktopShortcutOpt
Var CreateDesktopShortcutCtrl

Page Custom CreateDesktopShortcutPageShow CreateDesktopShortcutPageLeave

!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

; Uninstaller pages
!insertmacro MUI_UNPAGE_WELCOME
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_UNPAGE_FINISH

; Languages
!insertmacro MUI_LANGUAGE "Spanish"
!insertmacro MUI_LANGUAGE "English"

; Custom install macro
!macro customInstall
  IntCmp $CreateDesktopShortcutOpt 1 create_shortcut done
  create_shortcut:
    CreateShortCut "$DESKTOP\Inventario Banda.lnk" "$INSTDIR\Inventario Banda.exe"
  done:
!macroend

!macro customUnInstall
  Delete "$DESKTOP\Inventario Banda.lnk"
  Delete "$SMPROGRAMS\Inventario Banda.lnk"
  RMDir /r "$INSTDIR"
!macroend

; Custom page functions
Function CreateDesktopShortcutPageShow
  nsDialogs::Create 1018
  Pop $0

  ${NSD_CreateLabel} 0 0 100% 12u "Opciones adicionales"
  Pop $0

  ${NSD_CreateCheckbox} 15u 20u 100% 12u "Crear acceso directo en el escritorio"
  Pop $CreateDesktopShortcutCtrl
  SendMessage $CreateDesktopShortcutCtrl ${BM_SETCHECK} ${BST_CHECKED} 0

  nsDialogs::Show
FunctionEnd

Function CreateDesktopShortcutPageLeave
  ${NSD_GetState} $CreateDesktopShortcutCtrl $CreateDesktopShortcutOpt
FunctionEnd

; Initialize
Function .onInit
  ; Initialize our variable to 1 (checked by default)
  StrCpy $CreateDesktopShortcutOpt 1
FunctionEnd

; Installer sections
Section "MainSection" SEC01
  SetOutPath "$INSTDIR"
  
  ; Copy all files from unpacked app directory
  File /r "C:\\Users\\Joshua\\Documents\\Unreal Projects\\Anabel\\Anabel-app\\dist\\win-unpacked\*"
  
  ; Create uninstaller
  WriteUninstaller "$INSTDIR\uninstall.exe"
  
  ; Registry entries
  WriteRegStr HKCU "Software\com.banda.inventario" "" $INSTDIR
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.banda.inventario" "DisplayName" "Inventario Banda"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.banda.inventario" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.banda.inventario" "DisplayVersion" "2.33.0"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.banda.inventario" "Publisher" "Banda de M\u00fasica"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.banda.inventario" "NoModify" "1"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.banda.inventario" "NoRepair" "1"
  
  !insertmacro customInstall
SectionEnd

; Uninstaller section
Section "Uninstall"
  !insertmacro customUnInstall
  
  DeleteRegKey HKCU "Software\com.banda.inventario"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.banda.inventario"
SectionEnd