# BUILD

Everything here builds from a fresh clone of this repository. No file from outside the repo is required.

## Requirements

| Tool | Version | Needed for |
| --- | --- | --- |
| Node.js | 24.23.0 (Electron 45.7.0 runtime) | web app, device bundle, Electron shell |
| npm | 10.x | dependencies (lockfiles are committed) |
| Java | 17 | Android build |
| Android SDK | platform 35, build-tools 36.0.0 | Android build |
| Gradle | 8.13 (via the wrapper or a local install) | Android build |
| NSIS | bundled by electron-builder | Windows installer |
| Windows host (or wine) | Windows 10/11, or wine 8+ on Linux | the NSIS packaging step only |

## Web app (storefront + admin)

```bash
npm ci
npm run build      # next build
npm start          # serves the built app
```

Checks: `npm test`, `npm run typecheck`, `npm run lint`, or `npm run gate` for all of them.

## Windows device app (installer)

The device build must be compiled against the local stack, not the cloud: Next inlines `NEXT_PUBLIC_*` at build time, so `scripts/build-device.mjs` sets them and runs `next build`, then copies `.next/static` and `public/` into `.next/standalone`.

```bash
npm ci
npm run build:device                 # node scripts/sync-offline-pos.mjs && node scripts/build-device.mjs
cd device/electron
npm ci
npx electron-builder --win nsis --x64 --publish never
```

Output: `device/electron/dist/BARTIKA-JEANS-<version>-Windows-Setup.exe` (per-user NSIS installer, no admin needed, desktop and Start-menu shortcuts, uninstaller).

Electron is pinned at 33.4.11 and electron-builder at 26.18 in `device/electron/package.json`.

The NSIS packaging step needs a Windows host (or wine on Linux); the `next build` half of the device build runs anywhere.

`device/bin/` is committed: `postgrest.exe` and the DLLs beside it (`libpq`, `libssl`, `libcrypto`, `libiconv`, `libintl`, `libwinpthread`) are the database server the packaged app starts, and `vcruntime140.dll` / `vcruntime140_1.dll` are the Visual C++ runtime, so the target machine needs no redistributable. `device/seed/cloud-sync.json` is committed too. A fresh clone therefore builds a complete installer with no side fetch.

The installer is **not code signed**, so Windows SmartScreen may show "Windows protected your PC" on first run: More info -> Run anyway. Signing needs a paid certificate.

## Android app

```bash
gradle -p android assembleSideload -PappVersionName=2.0.7 -PappVersionCode=20007
# APK: android/app/build/outputs/apk/sideload/app-sideload.apk

gradle -p android bundleRelease -PappVersionName=2.0.7 -PappVersionCode=20007
# AAB: android/app/build/outputs/bundle/release/app-release.aab
```

Version code convention: `major * 10000 + minor * 100 + patch`.

The APK is signed with the debug/sideload key and is meant for direct install; the AAB is for a store upload.


## Windows 10 and installation drive

The Windows x64 desktop build uses Electron 45.7.0. Fresh installs prefer `D:\\BARTIKA JEANS` when D: is writable; otherwise they use `%LOCALAPPDATA%\\Programs\\BARTIKA JEANS`. Existing installs keep their folder during upgrades. Shop data remains in `%APPDATA%\\BARTIKA JEANS\\shop-data` and is not deleted by uninstall.
