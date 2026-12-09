; Inventario Banda - Custom NSIS Installer Script
; Based on electron-builder's default template with custom desktop shortcut page

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "nsDialogs.nsh"
!include "FileFunc.nsh"
!include "WinCore.nsh"
!include "x64.nsh"
!include "InstallOptions.nsh"
!include "MUI2.nsh"

; Defines passed by electron-builder via command line (in nsisconf.nsh)
; APP_ID, APP_GUID, UNINSTALL_APP_KEY
; PRODUCT_NAME, PRODUCT_FILENAME, APP_FILENAME, APP_DESCRIPTION, VERSION
; PROJECT_DIR, BUILD_RESOURCES_DIR, APP_PACKAGE_NAME
; MUI_ICON, MUI_UNICON
; APP_64, APP_64_NAME, APP_64_HASH, APP_64_UNPACKED_SIZE
; APP_INSTALLER_STORE_FILE
; COMPRESSION_METHOD
; MULTIUSER_INSTALLMODE_ALLOW_ELEVATION, INSTALL_MODE_PER_ALL_USERS_REQUIRED
; allowToChangeInstallationDirectory
; SHORTCUT_NAME, UNINSTALL_DISPLAY_NAME
; DO_NOT_CREATE_DESKTOP_SHORTCUT
; MUI_WELCOMEFINISHPAGE_BITMAP, MUI_UNWELCOMEFINISHPAGE_BITMAP
; ESTIMATED_SIZE, COMPRESS
; BUILD_UNINSTALLER, UNINSTALLER_OUT_FILE

; Application info
Name "${PRODUCT_NAME}"
OutFile "${PRODUCT_FILENAME} Setup ${VERSION}.exe"
InstallDir "$LOCALAPPDATA\${PRODUCT_NAME}"
InstallDirRegKey HKCU "Software\${APP_ID}" ""
RequestExecutionLevel user

; Multi-user install mode - use standard MUI macros
!ifdef MULTIUSER_INSTALLMODE_ALLOW_ELEVATION
  InstallButtonText "$(InstallButtonText)"
!endif

!ifdef INSTALL_MODE_PER_ALL_USERS_REQUIRED
  RequestExecutionLevel admin
!endif

; Pages
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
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

; Custom variable for desktop shortcut option
Var CreateDesktopShortcutOpt

; Custom install macro
!macro customInstall
  ${If} $CreateDesktopShortcutOpt == 1
    CreateShortCut "$DESKTOP\${PRODUCT_NAME}.lnk" "$INSTDIR\${PRODUCT_FILENAME}.exe"
  ${EndIf}
!macroend

!macro customUnInstall
  Delete "$DESKTOP\${PRODUCT_NAME}.lnk"
  Delete "$SMPROGRAMS\${PRODUCT_NAME}.lnk"
  RMDir /r "$INSTDIR"
!macroend

; Custom page for desktop shortcut option
Function CreateDesktopShortcutPage
  nsDialogs::Create 1018
  Pop $R0

  ${NSD_CreateLabel} 0 0 100% 12u "Opciones adicionales"
  Pop $R0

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
  
  ; Check Windows version
  ${IfNot} ${AtLeastWin7}
    MessageBox MB_OK "Esta aplicación requiere Windows 7 o superior."
    Quit
  ${EndIf}
FunctionEnd

; Install pages - insert custom page after directory page
!define MUI_PAGE_CUSTOMFUNCTION_PRE CreateDesktopShortcutPage
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE CreateDesktopShortcutPageLeave
!insertmacro MUI_PAGE_CUSTOM CreateDesktopShortcutPage CreateDesktopShortcutPageLeave

; Installer sections
Section "MainSection" SEC01
  SetOutPath "$INSTDIR"
  
  ; Extract main app files
  File "/oname=${PRODUCT_FILENAME}.exe" "${APP_64}"
  
  ; Create uninstaller
  WriteUninstaller "$INSTDIR\uninstall.exe"
  
  ; Registry entries
  WriteRegStr HKCU "Software\${APP_ID}" "" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "DisplayName" "${PRODUCT_NAME}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "UninstallString" "\"$INSTDIR\uninstall.exe\""
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "Publisher" "Banda de Música"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "NoModify" "1"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}" "NoRepair" "1"
  
  !insertmacro customInstall
SectionEnd

; Uninstaller section
Section "Uninstall"
  !insertmacro customUnInstall
  
  DeleteRegKey HKCU "Software\${APP_ID}"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_ID}"
SectionEnd

; Set compression
!ifdef COMPRESS
  SetCompress ${COMPRESS}
!else
  SetCompress auto
!endif

; Compression method
!ifdef COMPRESSION_METHOD
  SetCompressor /SOLID ${COMPRESSION_METHOD}
!else
  SetCompressor /SOLID zlib
!endif

; Estimated size
!ifdef ESTIMATED_SIZE
  InstalledSize ${ESTIMATED_SIZE}
!endif

; Unicode support
Unicode true