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
Name "{{PRODUCT_NAME}}"
OutFile "{{PRODUCT_FILENAME}} Setup {{VERSION}}.exe"
InstallDir "$LOCALAPPDATA\{{PRODUCT_NAME}}"
InstallDirRegKey HKCU "Software\{{APP_ID}}" ""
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
    CreateShortCut "$DESKTOP\{{PRODUCT_NAME}}.lnk" "$INSTDIR\{{PRODUCT_FILENAME}}.exe"
  done:
!macroend

!macro customUnInstall
  Delete "$DESKTOP\{{PRODUCT_NAME}}.lnk"
  Delete "$SMPROGRAMS\{{PRODUCT_NAME}}.lnk"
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
  File /r "{{APP_UNPACKED_DIR}}\*"
  
  ; Create uninstaller
  WriteUninstaller "$INSTDIR\uninstall.exe"
  
  ; Registry entries
  WriteRegStr HKCU "Software\{{APP_ID}}" "" $INSTDIR
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{{APP_ID}}" "DisplayName" "{{PRODUCT_NAME}}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{{APP_ID}}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{{APP_ID}}" "DisplayVersion" "{{VERSION}}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{{APP_ID}}" "Publisher" "Banda de M\u00fasica"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{{APP_ID}}" "NoModify" "1"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{{APP_ID}}" "NoRepair" "1"
  
  !insertmacro customInstall
SectionEnd

; Uninstaller section
Section "Uninstall"
  !insertmacro customUnInstall
  
  DeleteRegKey HKCU "Software\{{APP_ID}}"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{{APP_ID}}"
SectionEnd