; Per-user installation: preserve an existing path, otherwise choose writable D:.
!macro preInit
  SetRegView 64
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  SetRegView 32
  ReadRegStr $1 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  StrCpy $2 ""
  StrCmp $0 "" +2
  StrCpy $2 "$0"
  StrCmp $2 "" 0 bartika_keep_existing
  StrCmp $1 "" 0 bartika_keep_legacy
  IfFileExists "D:\." 0 bartika_fallback
  CreateDirectory "D:\BARTIKA JEANS"
  ClearErrors
  FileOpen $3 "D:\BARTIKA JEANS\.bartika-write-test" w
  IfErrors bartika_fallback
  FileClose $3
  Delete "D:\BARTIKA JEANS\.bartika-write-test"
  StrCpy $2 "D:\BARTIKA JEANS"
  Goto bartika_save_path
  bartika_keep_legacy:
  StrCpy $2 "$1"
  Goto bartika_save_path
  bartika_fallback:
  StrCpy $2 "$LOCALAPPDATA\Programs\BARTIKA JEANS"
  Goto bartika_save_path
  bartika_keep_existing:
  ; $2 already contains the previous directory.
  bartika_save_path:
  StrCpy $INSTDIR "$2"
  SetRegView 64
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation" "$2"
  SetRegView 32
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation" "$2"
!macroend
