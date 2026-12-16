; Per-user install location policy.
; Electron-builder's customInit runs after initMultiUser, so $INSTDIR is final here.
; Preserve an existing install folder on upgrade; otherwise prefer writable D:.
!macro customInit
  IfFileExists "$INSTDIR\BARTIKA JEANS.exe" bartika_keep_existing

  IfFileExists "D:\\." 0 bartika_use_user_programs
  CreateDirectory "D:\\BARTIKA JEANS"
  ClearErrors
  FileOpen $3 "D:\\BARTIKA JEANS\\.bartika-write-test" w
  IfErrors bartika_use_user_programs
  FileClose $3
  Delete "D:\\BARTIKA JEANS\\.bartika-write-test"
  StrCpy $INSTDIR "D:\\BARTIKA JEANS"
  Goto bartika_install_dir_ready

  bartika_use_user_programs:
  StrCpy $INSTDIR "$LOCALAPPDATA\\Programs\\BARTIKA JEANS"
  Goto bartika_install_dir_ready

  bartika_keep_existing:
  ; Keep $INSTDIR resolved by initMultiUser for an existing installation.

  bartika_install_dir_ready:
  SetOutPath "$INSTDIR"
  SetRegView 64
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
  SetRegView 32
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
!macroend
