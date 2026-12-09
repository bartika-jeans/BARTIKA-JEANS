# INSTALL

## Windows (shop till)

1. Run `BARTIKA-JEANS-<version>-Windows-Setup.exe`.
2. If SmartScreen appears: More info -> Run anyway (the installer is not code signed).
3. The installer is per user (no admin). It puts the app under `%LOCALAPPDATA%\Programs\` and adds a desktop and a Start-menu shortcut.
4. Start "BARTIKA JEANS" from the Start menu.

Uninstall from Settings -> Apps, or the Start-menu uninstaller. Uninstalling does **not** delete shop data.

## Android

1. Copy the APK to the phone and open it, or `adb install BARTIKA-JEANS-<version>.apk`.
2. Allow install from unknown sources when the phone asks.

## Where the data lives

| Platform | Path |
| --- | --- |
| Windows | `%APPDATA%\BARTIKA JEANS\shop-data` (local Postgres-compatible database, pglite) |
| Windows logs | `%APPDATA%\BARTIKA JEANS\logs` |
| Android | the app's private storage |

The database is created and migrated on first start; there is no separate install step. Backups are written from the app's own backup screen.

## First start

The till opens the local database, applies every migration, and starts the bundled server on `127.0.0.1:3100`. If a database file cannot be opened it is moved aside (never deleted) and a fresh one is created, so the till still opens.
