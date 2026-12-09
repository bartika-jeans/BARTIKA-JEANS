# How the counter app updates itself

The Windows app carries its own copy of the site, so a web fix reaches the counter only when the
bundled copy is replaced. `electron-updater` does that quietly:

- checks on launch (20 seconds after the window opens) and every 4 hours;
- downloads in the background without asking;
- when the download is done it shows «التحديث جاهز — أعد التشغيل للتثبيت» with «إعادة التشغيل الآن» and «لاحقًا»;
- never restarts on its own. «لاحقًا» installs on the next normal quit (`autoInstallOnAppQuit`), so a sale in progress is never lost.

## Where the feed lives

The feed URL comes from config, never from code, in this order:

1. `BARTIKA_UPDATE_URL` environment variable;
2. `update.json` in the app's data folder (`%APPDATA%\shop-device\update.json`) with `{ "url": "https://..." }`;
3. `app-update.yml`, which electron-builder writes next to the exe from the `publish` block in `device/electron/package.json`.

The build reads `${env.BARTIKA_UPDATE_URL}`, so a build made without it carries an empty feed and will not check for updates until `update.json` exists.

## Publishing one build

1. Build with a feed URL:

   ```
   BARTIKA_UPDATE_URL=https://<host>/<prefix> npm run build:device
   cd device/electron && BARTIKA_UPDATE_URL=https://<host>/<prefix> npx electron-builder --win dir --x64
   cd /tmp/bjm && bash scripts/finish-win-unpacked.sh
   cd device/electron && NSISDIR=$HOME/.cache/electron-builder/nsis-3.0.4.1/nsis-3.0.4.1-1mx3n \
     $NSISDIR/linux/makensis installer.nsi
   ```

2. Prepare and validate the feed:

   ```
   BARTIKA_UPDATE_URL=https://<host>/<prefix> node scripts/publish-update.mjs --dist device/electron/dist --out /tmp/feed
   ```

   This fails loudly if `latest.yml` is missing a version, a file entry, its sha512 or its size, or if the installer's size does not match the feed.

3. Upload the folder to the host with the host's own tool. For an S3-compatible host:

   ```
   aws s3 cp /tmp/feed s3://<bucket>/<prefix> --recursive --endpoint-url https://<account>.r2.cloudflarestorage.com
   ```

4. Check it from outside: fetch `<BARTIKA_UPDATE_URL>/latest.yml` and confirm the version and the file name.

## What is proven and what is not

Proven: the feed parser accepts a real `latest.yml` and rejects one missing its version, a sha512 or a size (six tests in `src/lib/update-feed.test.ts`), and the publish step refuses a feed whose size does not match the installer.

Not proven: the running app picking up an update. That needs a Windows machine: install build N, publish N+1, open the app, and watch the prompt. Until someone does that, treat the updater as wired but unverified.
