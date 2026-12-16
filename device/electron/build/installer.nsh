; Per-user install location policy.
; customInit runs after initMultiUser. Preserve an existing install folder on upgrade.
; A fresh install uses D: when the installer process can create and write there.
!macro customInit
  FileOpen $9 "$TEMP\bartika-nsis-install-path.log" w
  IfErrors bartika_no_debug_log
  FileWrite $9 "customInit=entered$\r$\n"
  FileWrite $9 "initial_INSTDIR=$INSTDIR$\r$\n"
  FileClose $9
  Goto bartika_after_debug
  bartika_no_debug_log:
  bartika_after_debug:

  IfFileExists "$INSTDIR\BARTIKA JEANS.exe" bartika_keep_existing

  ClearErrors
  CreateDirectory "D:\BARTIKA JEANS"
  IfErrors bartika_use_user_programs
  ClearErrors
  FileOpen $3 "D:\BARTIKA JEANS\.bartika-write-test" w
  IfErrors bartika_use_user_programs
  FileWrite $3 "ok"
  FileClose $3
  Delete "D:\BARTIKA JEANS\.bartika-write-test"
  StrCpy $INSTDIR "D:\BARTIKA JEANS"
  Goto bartika_install_dir_ready

  bartika_use_user_programs:
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\BARTIKA JEANS"
  Goto bartika_install_dir_ready

  bartika_keep_existing:
  ; Keep $INSTDIR resolved by initMultiUser for an existing installation.

  bartika_install_dir_ready:
  SetOutPath "$INSTDIR"
  SetRegView 64
  WriteRegExpandStr HKCU "\${INSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"
  SetRegView 32
  WriteRegExpandStr HKCU "\${INSTALL_REGISTRY_KEY}" "InstallLocation" "$INSTDIR"

  FileOpen $9 "$TEMP\bartika-nsis-install-path.log" a
  IfErrors bartika_no_debug_log_end
  FileWrite $9 "selected_INSTDIR=$INSTDIR$\r$\n"
  FileClose $9
  bartika_no_debug_log_end:
!macroend
