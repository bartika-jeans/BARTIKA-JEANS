; Shop Device Windows installer (NSIS). Built with makensis on Linux.
; Per-user install, no admin needed. Shop data lives in %APPDATA%\shop-device,
; outside the install dir, so uninstall never deletes the store's data.
!define APP_NAME "BARTIKA JEANS"
!define APP_DIR_NAME "BartikaJeans"
!define VERSION "1.9.13"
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
  ; Remove an older Bartika install first so he never has to uninstall by hand.
  ; Only programs and shortcuts go; the shop data lives in %APPDATA% and is left alone.
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\BartikaJeans" "UninstallString"
  StrCmp $0 "" check_legacy
    DetailPrint "Removing the previous version..."
    ExecWait '"$0" /S'
    Sleep 1500
  check_legacy:
  StrCpy $1 0
  enum_loop:
    EnumRegKey $2 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall" $1
    StrCmp $2 "" enum_done
    ReadRegStr $3 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\$2" "DisplayName"
    StrCmp $3 "${APP_NAME}" 0 next_key
    ReadRegStr $4 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\$2" "UninstallString"
    StrCmp $4 "" next_key
    DetailPrint "Removing $3..."
    ExecWait '"$4" /S'
    Sleep 1500
    Goto enum_done
  next_key:
    IntOp $1 $1 + 1
    Goto enum_loop
  enum_done:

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
