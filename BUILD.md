# BUILD

Everything here builds from a fresh clone of this repository. No file from outside the repo is required.

## Requirements

| Tool | Version | Needed for |
| --- | --- | --- |
| Node.js | 20.x (tested on 20.20) | web app, device bundle, Electron shell |
| npm | 10.x | dependencies (lockfiles are committed) |
| Java | 17 | Android build |
| Android SDK | platform 35, build-tools 36.0.0 | Android build |
| Gradle | 8.13 (via the wrapper or a local install) | Android build |
| NSIS | bundled by electron-builder | Windows installer |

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

Output: `device/electron/dist/BARTIKA JEANS-<version>-Windows-Setup.exe` (per-user NSIS installer, no admin needed, desktop and Start-menu shortcuts, uninstaller).

Electron is pinned at 33.4.11 and electron-builder at 26.18 in `device/electron/package.json`.

The installer is **not code signed**, so Windows SmartScreen shows "Windows protected your PC" on first run: More info -> Run anyway. Signing needs a paid certificate.

## Android app

```bash
gradle -p android assembleSideload -PappVersionName=2.0.7 -PappVersionCode=20007
# APK: android/app/build/outputs/apk/sideload/app-sideload.apk

gradle -p android bundleRelease -PappVersionName=2.0.7 -PappVersionCode=20007
# AAB: android/app/build/outputs/bundle/release/app-release.aab
```

Version code convention: `major * 10000 + minor * 100 + patch`.

The APK is signed with the debug/sideload key and is meant for direct install; the AAB is for a store upload.
