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
OutFile "{{INSTALLER_NAME}}"
InstallDir "$LOCALAPPDATA\{{INSTALL_SUBDIR}}"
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
!ifdef MODO_CLIENTE
Var ServidorInicial
Var ServidorCtrl
!endif

Page Custom CreateDesktopShortcutPageShow CreateDesktopShortcutPageLeave
!ifdef MODO_CLIENTE
Page Custom ClienteServidorPageShow ClienteServidorPageLeave
!endif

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
  !ifdef MODO_SERVIDOR
    ; El servidor arranca solo con Windows, sin ventana (modo fondo).
    ; Misma entrada que usan la app y activar-servidor.bat.
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "InventarioBanda" '"$INSTDIR\{{PRODUCT_FILENAME}}.exe" --servidor'
  !endif
  !ifdef MODO_CLIENTE
    ; El cliente queda apuntado al servidor central (si se indicó en el asistente)
    ${If} $ServidorInicial != ""
      CreateDirectory "$APPDATA\inventario-banda-app\datos"
      FileOpen $0 "$APPDATA\inventario-banda-app\datos\cliente.json" w
      FileWrite $0 '{"servidor":"$ServidorInicial"}'
      FileClose $0
    ${EndIf}
  !endif
!macroend

!macro customUnInstall
  Delete "$DESKTOP\{{PRODUCT_NAME}}.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "InventarioBanda"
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

!ifdef MODO_CLIENTE
; Página del instalador de cliente: dirección del servidor central.
; También admite /SERVIDOR=http://... por línea de comandos (instalación silenciosa).
Function ClienteServidorPageShow
  nsDialogs::Create 1018
  Pop $0
  ${NSD_CreateLabel} 0 0 100% 28u "Dirección del servidor central (ej. 192.168.1.50). Puedes dejarlo vacío y configurarlo después con el engranaje de la app."
  Pop $0
  ${NSD_CreateText} 0 32u 100% 14u "$ServidorInicial"
  Pop $ServidorCtrl
FunctionEnd
Function ClienteServidorPageLeave
  ${NSD_GetText} $ServidorCtrl $ServidorInicial
FunctionEnd
!endif

; Initialize
Function .onInit
  ; Initialize our variable to 1 (checked by default)
  StrCpy $CreateDesktopShortcutOpt 1
  !ifdef MODO_CLIENTE
    StrCpy $ServidorInicial ""
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} $0 "/SERVIDOR=" $ServidorInicial
  !endif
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