; Shop Device Windows installer (NSIS). Built with makensis on Linux.
; Per-user install, no admin needed. Shop data lives in %APPDATA%\shop-device,
; outside the install dir, so uninstall never deletes the store's data.
!define APP_NAME "BARTIKA JEANS"
!define APP_DIR_NAME "BartikaJeans"
!define VERSION "1.9.11"
!define SOURCE_DIR "dist/win-unpacked"

Name "${APP_NAME}"
OutFile "dist/BARTIKA-JEANS-${VERSION}-Windows-Setup.exe"
Unicode true
InstallDir "$LOCALAPPDATA\Programs\${APP_DIR_NAME}"
RequestExecutionLevel user
SetCompressor zlib
ShowInstDetails show

Page directory
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles

Section "Install"
  SetOutPath "$INSTDIR"
  File /r "${SOURCE_DIR}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateDirectory "$SMPROGRAMS\${APP_NAME}"
  CreateShortcut "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk" "$INSTDIR\BARTIKA JEANS.exe"
  CreateShortcut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\BARTIKA JEANS.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_DIR_NAME}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_DIR_NAME}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_DIR_NAME}" "DisplayIcon" "$INSTDIR\BARTIKA JEANS.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_DIR_NAME}" "UninstallString" "$INSTDIR\Uninstall.exe"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_DIR_NAME}" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_DIR_NAME}" "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\${APP_NAME}.lnk"
  Delete "$SMPROGRAMS\${APP_NAME}\${APP_NAME}.lnk"
  RMDir "$SMPROGRAMS\${APP_NAME}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${APP_DIR_NAME}"
SectionEnd
