# Changelog

## 1.0.5 (2026-12-17)
- Add first-run device enrollment directly to the Windows login screen before local credentials exist.
- Start Windows installs with an isolated empty database instead of reusing old shop-data directories.
- Bootstrap only the product catalog, 42 size/color/barcode variants, 8 product-image links, colour associations, zero-stock rows, minimal settings and the existing admin identity.
- Remove previous local shop databases only after the new catalog is verified.
- Reset the live cloud business data to zero while retaining all six product models and Cloudinary image links.
- Stop registration attempts without an enrollment code and load the cloud catalog immediately after successful enrollment.
- Keep the one-time enrollment code out of local config files; add regression tests for the enrollment gate.

## 1.0.4 (2026-12-16)
- Preserve the enrolled device identity and cloud token when Windows has to recover the local database into a new data folder.
- Restore the device ID and cloud token from the preserved `.broken-*` or `.recovered-*` folder when upgrading from 1.0.3.
- Renew a rejected device token and retry login and queued cloud sync without changing the local shop data.
- Show cloud verification outages separately from incorrect account credentials.
- Add tests for both fresh recovery and 1.0.3 recovery-folder migration.


## 1.0.3 (2026-12-16)
- Rebuild Windows x64 with Electron 45.7.0; fresh installs prefer `D:\\BARTIKA JEANS` and existing installs keep their location.
- Close failed PGlite handles so local database recovery can retry safely.
- Gate Windows and Android releases with install/update tests, manifest and SHA-256 checksums.


## 2.0.0 (2026-12-09)
- Coupons end to end: a code on the sale, the discount stored on the sale, the invoice and the 80mm receipt showing the code and the amount taken off, and the coupon's used count moved once per sale (migration 0105, 0106).
- Invoice totals as one tested function: subtotal, discount, coupon, net, paid and remaining come from a single calculation the screen and the receipt share, so the paper and the screen cannot disagree.
- The invoice button reads «طباعة الفاتورة» in the same green as the page's other primary actions.
- Exchanges: a return and its replacement are netted into one movement per piece, and a line knows how many pieces are still outstanding. outstanding = the line's original quantity + every replacement piece taken on it - every piece returned on it; at zero the line is finished and any further return on it is refused (migration 0107).
- Layaway: the deposit prints as «محصّلة مقدماً» on the invoice and on the 80mm receipt instead of reading like money taken today (0108).
- Layaway handover prices at the amount agreed when the deposit was taken, not today's catalogue. A price rise between deposit and handover used to charge the new price, and with it the customer's credit check refused the handover outright (0109).
- Version 2.0.0 across the site, the Windows app and the Android app.

## 1.9.21 (2026-12-08)
- Money, dates and digits: one shared formatter, Arabic-Indic digits on screens, the 80mm receipt and the offline till; Excel keeps real numbers. All times are Africa/Cairo, date fields are typed day/month/year.
- Inventory: stock status, "+ كمية" stock-in on each row (new database function adjust_stock, migration 0090), models with 2 pieces or fewer in total as the low-stock rule.
- Products: add form in sections, quantity no longer starts at 0, current stock shown on the edit page, archive confirm names the product and its stock.
- Cashier: invoice stays reachable on phones (bottom bar), sticky invoice with pinned totals on desktop, secondary payment fields folded, in-stock products first with an in-stock-only toggle. The offline till has the same layout.
- Receipt: the QR caption wraps instead of being cut on 80mm paper (not yet confirmed on a real printed receipt).
- Device apps rebuilt from this source; the bundled till copies are synced by `npm run build:device`.

## 1.9.20 (2026-12-07)
- Reports: filter by section, trouser type and style, on /reports and on the daily close. The invoice totals stay the cash that came in; beside them the screen now shows what the filtered products actually sold, with their cost and profit, and states the difference so a mixed basket is not read as one style's sales (migration 0089).
- Reports: the unfiltered numbers are unchanged - verified against the previous function on the live database, field by field.
- Inventory: search plus section, type and style filters, kept in the link.
- Reports: explicit from/to dates beside the 7/30/90 presets.
- Products carry a type and a style, filled for all 16 products in one transaction.
- Device apps rebuilt from this source.

## 1.9.19 (2026-12-07)
- Refusals in products, purchases, shipping, staff, settings, orders, stocktake, the deposit and the credit limit now come back as a message on the form instead of a crash page.
- Add customer writes the customer file and its credit limit in one database transaction (migration 0087).
- The credit limit check and the write happen in one transaction, so two screens cannot pass the same limit twice (migration 0088).
- Storefront: one shop page at /shop; the deposit is back and cash goes in a drawer.
- Online orders: fixed the invalid nesting that broke hydration on the screen.
- Device apps rebuilt from this source; the Android till keeps the reserved-block invoice number from 1.9.18.

## 1.9.18 (2026-12-07)
- Android: the till bundled in the app is loaded from `file:///android_asset`, where there is no server to ask for a number, so it now takes the number from the block this device reserved, spent atomically from the page's own database. The number is printed once and the cloud checks it belongs to a reserved block when the sale syncs.
- Android: the bundled till files shipped in the app were older than `public/`. They are generated from `public/` again and the service worker cache is bumped to v33.
- Device: if the cloud answers 401 when the app asks for its next block, the app registers this install again with its own install id, keeps the new token and asks once more, so a stale token no longer leaves the shop with no numbers to sell.
- Verified on the packaged Windows app: two independent devices reserved 1-500 and 501-1000, each sold offline and printed its own number, sync in reverse order was accepted, a replay returned the same sale, and the cloud held exactly two sales.
- Verified with the till files that ship inside the Android APK, run from a local file path the way the app runs them: two offline sales took 9001 and 9002 from the stored block, both were accepted by the cloud with the same numbers, and a replay of the first returned the same sale. Not yet run on a physical Android phone.
- Windows exe is unsigned. SHA-256 921aa0e5f4e1f40f366861544779f66bbf362bfcf63ff6fef6ab830dd98cea10, 133629156 bytes.
- Android APK 1.9.18, versionCode 10918, SHA-256 ce8b1c11889d0a9fe84ac27b0c3416666d762dda48398bd6902ef4115d06cfce, 427929 bytes.

## 1.9.17 (2026-12-07)
- Invoice numbers on the device now come from a block the device reserves from the cloud with its own credential: 500 numbers, stored in the device database, spent one at a time by the till, so a number prints once and never changes. The cloud refuses a number outside this device's own block and a number already used; nothing is renumbered. When the block runs out the sale does not complete with a temporary number.
- The service worker served the till page cache-first, so a device kept the old till code after an update. Cache version bumped.
- The offline reference accepts any digit count (OFF-4): the shop's sequence is at 3, so the first block starts single-digit.
- create_sale refuses a sale from an account that is not an active admin or seller, so the device writing straight to its own database runs the same check as the API path.
- Verified on the packaged app: two independent devices reserved 1-500 and 501-1000 from one stand-in cloud, each sold offline and printed its own number, sync in reverse order was accepted, a replay returned the same sale, and a number from another device's block and an already-used number were both refused.
- The database process no longer collides with itself. PostgREST keeps prepared statements on its session; the bundled Postgres (PGlite) runs several queries on one shared session, so a second query with the same statement name failed with `42P05 prepared statement "0" already exists` and the app died after the login screen. The app now writes `db-prepared-statements = false` into postgrest.conf.
- "cannot execute UPDATE in a read-only transaction" on the sync-state write is handled: a query that comes back aborted (`25P02`) or read-only (`25006`) gets one `rollback` and one retry, so the shared session recovers instead of failing the write.
- The startup log no longer carries the harmless `WARNING: there is no transaction in progress` line.
- Verified on the packaged build with the network cut: window 1366x820, login reaches /dashboard, all 17 routes render, /shop redirects to /dashboard, a sale records through `create_sale` (HTTP 200, invoice 335), the conf file the app writes contains `db-prepared-statements = false`, and the postgrest log shows the schema cache loading with no 42P05 and no read-only error. Restart offline reaches the dashboard again.
- Still open, found in this round: a sale recorded offline is rejected by the cloud when its shift (cash session) was created on the device and never reached the cloud - the cloud sale trigger only accepts a cash_session_id that already exists there. Fix belongs on the server side.
- Windows exe is unsigned. SHA-256 409384b99b196a44cbf0b9e3c15d2642aab7ffdcd73f7ced10c5b8777f2cd3e6, 123288463 bytes.
- Android 1.9.17 is not published. The bundled Android till page is loaded from `file:///android_asset`, and it takes its invoice number by calling the app's own `/api/device/invoice-number` route, which only the Windows app serves. The bundled copy it ships with is also older than `public/` (`scripts/sync-offline-pos.mjs --check` fails), so it still numbers sales from a local counter instead of the reserved block. Needs a bundled branch that spends the reserved block from IndexedDB, then a rebuild and a proof on a real device.

## 1.9.16 (2026-12-06)
- Stale database process: a postgrest left running by an earlier session (or an older install) held port 3001, and the new one died with `resource busy` and exit code 1. The app now stops any postgrest before starting its own and waits for the port, since the single-instance lock means any postgrest belongs to a dead session.
- Failures are readable: the app writes postgrest's own output and its exit code to startup.log, and the dialog is one sentence plus one action instead of a bare number. `0x1` now says the port is busy or the config is invalid; `0xC0000135` says a library is missing.
- A failed first start no longer leaves a half-initialised database: if this run created the data directory and initialisation throws, the directory is removed so the next attempt starts clean.
- Verified on the packaged build: with port 3001 occupied the log shows the port check, postgrest's own `Address in use` line, the translated exit code and the Arabic message; with the port free the app logs `port 3001 is free` and reaches the dashboard offline.
- Windows exe is unsigned. SHA-256 5cb909f5e5b1540e95c1db0ed48a06c7583778b533245601863229e08f4273f3, 161921205 bytes.

## 1.9.15 (2026-12-06)
- Fixed the launch failure on his Windows machine: postgrest.exe exited with 0xC0000135 (STATUS_DLL_NOT_FOUND). The official PostgREST Windows build needs libpq and its libraries, and a clean Windows has no VC++ runtime either. The package now ships libpq.dll, libcrypto-3-x64.dll, libssl-3-x64.dll, libintl-9.dll, libiconv-2.dll, libwinpthread-1.dll, vcruntime140.dll and vcruntime140_1.dll next to postgrest.exe, so it needs nothing installed on the machine.
- The build audit now walks the import table of every exe and dll in the package and fails if a dependency is neither shipped nor a Windows system library. Removing libpq.dll on purpose makes it fail with `bin/postgrest.exe needs LIBPQ.dll`.
- A native binary that dies at startup is reported in Arabic with its hex code and a hint, and the code is written to startup.log, instead of a bare number.
- Login form: visible placeholders, a border that reads as an input, and a show/hide password toggle. Every field in the app gets the stronger border and placeholder colour.
- Verified on the packaged build with the network cut: login screen renders the new fields, sign-in works, 17 admin screens load, a sale is recorded, /shop redirects to /dashboard.
- Windows exe is unsigned. SHA-256 e25e0619f1a4c3b6d84cb8976b3437d684b688fb829b179c9ac194f3b1382bcd, 161920607 bytes.

## 1.9.14 (2026-12-06)
- Updating no longer leaves yesterday's app in place. The installer remembers the folder it installed to (`InstallDirRegKey` + `InstallLocation`), so an update lands on the same copy instead of starting a second one somewhere else.
- Before updating it stops the running app and its database process (`taskkill`), which is what left the old exe and app.asar locked and undeletable in 1.9.13's attempt, and then clears any known leftovers in the install folder before writing the new files.
- The app now refuses to start on a mixed folder: the build stamps `resources/version.txt` and the app compares it with its own version, logs `REFUSED: build stamp ... does not match ...` and shows an Arabic dialog instead of running old code.
- Every start logs its version and install path, so a support screenshot of startup.log is enough to tell which build is running.
- Verified here: launches offline from a folder with spaces on a non-C style root, signs in, opens the dashboard, logs `version 1.9.14`; and with a deliberately mismatched stamp it refuses and never creates a window. The installer logic itself could not be executed on Linux (no NSIS/Windows here), so the in-place-upgrade path is verified by reading the script and compiling it, not by running it.
- Windows exe is unsigned. SHA-256 a12a12019fe36b7ed9ff9f56af27bd7e4cbb3c31105f108f686844d6cbd3521a, 158662164 bytes.

## 1.9.13 (2026-12-06)
- Fixed the Windows launch failure `Received protocol 'd:'`: every device module is now loaded through `pathToFileURL`, so the app starts from any drive and any folder, including paths with spaces.
- Fixed a second launch defect found while testing the installed layout: the installer left out the server's `node_modules` (electron-builder drops them from extraResources), so the app could not have started even after the path fix. `scripts/finish-win-unpacked.sh` copies them in.
- Permanent build gate `scripts/audit-device-package.mjs`: fails the build if a module the app loads is missing from the installer, if a dynamic import uses a raw path, or if the seed file ships.
- Single instance: a second launch focuses the open window instead of fighting for the ports. Quitting now stops the local database cleanly.
- The storefront entry points are gone from the app: no "رؤية الموقع" menu item and no public-shop link on the login page.
- Verified on the installed layout (a folder with spaces, non-C style root, loopback only for the offline steps): first launch with cloud snapshot, sign-in, offline cold start, offline sign-in, 17 admin screens, /shop redirecting to /dashboard, a sale, restart with data kept, sync when the network came back (6 rows applied, 0 rejected, cloud sale and stock correct). Test rows were removed from the cloud afterwards.
- Not verifiable here: real Windows (NSIS install/uninstall, maximised window, printing). Windows exe is unsigned. SHA-256 b352e7f6d659929aaf83ddafb69b700c6bbef1550e2f14d5ce01118313b26354, 158657892 bytes.

## 1.9.12 (2026-12-05)
- The device app is the admin and the website is the store: the device build redirects `/shop`, `/store`, `/site-preview` and `/links` (and their subpaths) to `/dashboard`, so the till can never open the storefront.
- Sign-in on a new laptop: the account is checked once against the cloud (`/api/device/login`, device-token protected), and the laptop then stores its own password hash, so every later sign-in works with the network cut.
- The window opens maximised.
- Offline defect fixed: `/reports` returned 500 (`permission denied for schema auth`) on the laptop because the local auth schema had no grants for the app roles. Device migration `0003_auth_grants.sql` grants them the same access the hosted project has.
- Verified on the packaged build with the network cut (fresh cold start, loopback only): all 17 admin screens render, a sale recorded through `create_sale` (invoice 3, 200 EGP, stock 50 to 48), data survives a restart, and the queue flushed to the cloud when the network came back (cloud sale `offline_ref` `device-invoice-3`, cloud stock 48, movement -2 "مزامنة بيع من جهاز الكاشير"). Scratch sale, product, movements and test device registrations were removed afterwards; cloud counts are back to the 14 products / 70 variants / 2 sales / 52 movements baseline.
- Known limit: product photos are served from Cloudinary, so they do not load with the network cut until the browser has cached them. Data, sales, stock, invoices, receipts and reports are local.
- Windows exe is unsigned (no purchased certificate). Verify with SHA-256 dccf9c291b2f287b4b24a2ad1ede7039874f98740d2376fa202ff4727ba42633.
- Android APK rebuilt at 1.9.12 (versionCode 10912), signed with the project release keystore (cert SHA-256 f28a96ab33b9b5602c00f2072a123946ca2c578b8bb7e06dc7b09b657a65a514), SHA-256 e770b44096db01d316350a48c03ab7cd683347ad2d762da655b11ebcfc15685b. Data-free: it bundles only the offline POS page. Online it opens the admin at /dashboard, not the store; offline it opens that bundled POS page with its own sync queue. It is not a full offline admin.

## 1.9.11 (2026-12-05)
- Windows device app now works offline-first with a local queue: sales, payments and stock changes are saved on the laptop and sent to the cloud when internet returns. Stock syncs as a delta keyed by the sale line, so a sale on another device is never overwritten and a replay never double counts.
- Data-free installer: the exe carries no shop data and no token. First run registers the install (rate limited) and pulls the shop snapshot from the cloud. Server routes: `/api/device/register`, `/api/device/bootstrap`, `/api/device/sync`.
- Cloud sale sync keeps the laptop invoice number unless it is already used, then takes the next free number and records the laptop number in `offline_ref`.
- Hosted site root sends the Electron app to `/dashboard` instead of the storefront.
- Installer removes an older Bartika install by itself and never touches the `%APPDATA%` shop folder.
- Android APK rebuilt at 1.9.11 (versionCode 10911), signed with the project release keystore (cert SHA-256 f28a96ab33b9b5602c00f2072a123946ca2c578b8bb7e06dc7b09b657a65a514). The APK is a viewer of the hosted shop and holds no shop data. Because the signing key differs from 1.9.9, uninstall the old app first.
- Windows exe is unsigned (no purchased certificate). Verify with SHA-256 4139d981de2db5f44c5bca0b8b91297c4e0b12d6e09418342f5da9e9dadae85f.

## 1.9.9 (2026-12-05)
- The bundled offline POS config pointed at the Supabase project we migrated away from, so the Windows and Android apps would have talked to the retired database whenever the site was unreachable. `public/offline-config.js` now names the current project, and `scripts/sync-offline-pos.mjs` rebuilt the copies inside both apps. Verified inside the built installer: `resources/next-standalone/public/offline-config.js` contains the new project and no reference to the old one.
- Windows installer rebuilt at 1.9.9 and delivered through signed private links, not a public bucket. Android APK built from the same commit.
- The public downloads bucket no longer holds any file that carries shop data. The installer parts, the APK, the launcher scripts and the hash list moved to a private bucket; the neutral ShopDevice files stay public.
## 1.9.6 (2026-12-04)
- The thermal receipt now sizes itself to the page the printer driver reports instead of a fixed 80mm box. A photo of a real printed receipt showed the ink at about 74% of the paper width (roughly 59mm), left aligned and clipped at the left edge: the 80mm box was wider than the roughly 70mm printable page, so Chromium shrank the whole print to about 87%. The print element, the raster image mode and the bundled offline POS now use 100% of the page width with a 3mm left pad. Simulation on a 70.7mm page (565 dots at 203 dpi): ink 527 dots (93%), starting at dot 27, no shrinking. Measured on a Chrome render, not on his printer. Monochrome look and QR size unchanged.
- The backup now also exports `profiles`, `manager_permissions`, `product_images`, `deleted_records`, `invoice_number_blocks` and `offline_operations`. Before, a restore would have lost user roles and product photos.
- The nightly backup works on Vercel. Tables are read in parallel (`src/lib/backup.ts`), each Cloudinary call has a 12 second timeout with a stage name, and the route answers with the stuck stage after 50 seconds instead of a silent platform 504. A production run returned 200 in about 2 seconds.
- Service worker cache bumped to v31 so the offline POS receipt CSS refreshes after one online visit.
- Windows app and Android APK rebuilt at 1.9.6.

## 1.9.5 (2026-12-04)
- The storefront shows two states and nothing else. Every size reads «متوفر» until the owner marks it unavailable from the admin, then it reads «غير متوفر» and its add button is disabled. No quantity and no stock number is printed anywhere on the customer side, and stock levels no longer decide the label (`src/lib/storefront/availability.ts`, migration 0067).
- The media moved to the new Cloudinary account (`jv37gpv6`). All 30 referenced assets (28 product photos, the gallery-only photo, the brand logo) were re-uploaded under the same public ids, verified byte-for-byte by SHA-256, and `products`, `product_images` and `store_settings.logo_url` were updated in one transaction with a backup table (`cloudinary_move_backup_20261204`). Product 11's `image_public_id` now matches the photo it actually showed.
- Build log is clean. `vercel.json` runs install and build through `env -u npm_config_cache_dir`, so npm no longer receives the `npm_config_cache_dir` that Vercel's build image injects and warns about as the unknown key `cache-dir`; `package.json` carries `allowScripts: { esbuild: true }` so npm 12 runs esbuild's postinstall instead of warning about it; the unused `selectedVariant` binding is gone.
- Docs point at the new Cloudinary account, and `CLOUDINARY_FOLDER_MODE` is documented as `fixed`, which is the live value (the code accepts `fixed` or `dynamic`).
- Windows app and Android APK rebuilt at 1.9.5. Nothing about the bundled offline POS changed in this release.

## 1.9.4 (2026-12-04)
- The apps now carry the offline POS. `offline-pos.html`, `offline-pos.js`, `offline-core.js`, `offline-config.js` and the logo are bundled into the Windows installer and the APK, and the fallback opens the local copy (`file://` on Windows, `file:///android_asset/offline-pos/offline-pos.html` on Android) instead of the hosted URL. `scripts/sync-offline-pos.mjs` regenerates those copies from `public/`, and CI fails when they drift.
- A non-2xx answer from the site is now a failure. Electron watches main-frame response headers and completion, and WebView handles `onReceivedHttpError`, so a 402/500 opens the bundled POS instead of an error page. That 402 is exactly what the shop saw instead of the offline POS.
- The offline POS primes and syncs straight against Supabase. One sign-in on the device stores a refresh token, then `seller_catalog`, `profiles`, `store_settings` and `create_sale` are called directly, so a fresh device fills its catalog while the site is down. The hosted page keeps using the site API.
- Silent printing accepts the bundled page: the preload bridge and the IPC handlers trust the app's own `file://` POS page, not only the hosted origin.
- The receipt/invoice QR base URL is a config value now (`publicUrl()` over `NEXT_PUBLIC_SITE_URL`) on the invoice, the POS page and the forgot-password redirect, so the account move does not break the printed link.
- Service worker cache v30, with `/offline-config.js` precached.
- Windows app and Android APK rebuilt at 1.9.4.

## Deployment rules (2026-12-04)
- Only pushes to `main` build on Vercel; every other branch is off, so pull-request previews no longer use the shared team quota.
- A push that only touches the docs, changelog, workflow files, scripts or the Windows/Android packaging skips the build step.

## 1.9.3 (2026-12-04)
- The QR on the 80mm receipt now scans. The print rasterizer ignored the CSS size of the QR and kept drawing it at the 84px the page renders it at; the print size is now set on the SVG itself at 118px, rasterized at 4x with a quiet zone, and a decoder reads the printed raster back as https://bartika-jeans.vercel.app/links.
- The 80mm raster no longer cuts its right edge. The receipt body carries its own side padding, so the document is a few pixels wider than the roll width and the right border plus the first letter of every right-hand label were being clipped; the canvas is now sized to the measured receipt width. The logo is sharper for the same reason.
- Windows app and Android APK rebuilt at 1.9.3.

## 1.9.2 (2026-12-04)
- Any size can be ordered from the store, including a size whose stock is zero. The customer is never told a size is unavailable and never sees a quantity; the order still reaches the admin, where the order card carries a red «فيه مقاس غير متوفر» badge, the affected line is marked «غير متوفر», and the notification title says the item is short of stock.
- The admin can add a size that has no stock yet (size, quantity 0, status) straight from the product page.
- Handover never blocks on a short-stock line: stock clamps at zero instead of going negative silently.
- Invoice: the الباركود column prints the model's own code (product SKU, e.g. 02) instead of the long generated barcode, on screen, on the A4 print, on the 80mm receipt and on the customer copy.
- Invoice on a phone: each item is a card (code, quantity × price, line total), so الإجمالي is never cut off the screen.
- Invoice payments print once. Fulfilling an order copies its payments into the sale ledger, and the invoice used to print both lists, so a 500 InstaPay deposit appeared twice.
- The deposit form reports a failed photo upload as its own error instead of hiding an order problem behind it.
- The first real sale is invoice 1 and the invoice numbering restarts so the next sale is 2; the unused offline number block was removed so numbers cannot collide.
- 80mm receipt: the QR is drawn larger and rasterized at 4x with a quiet zone under it, so it still scans after the 1-bit print conversion.
- The product editor can make any photo in a model's gallery the main image; it becomes the photo in the admin list and on the storefront, and it can be changed at any time.
- Windows app and Android APK rebuilt at 1.9.2.

## 1.9.1 (2026-12-04)
- A rejected order no longer shows the crash screen. Every refusal the shop can give (quantity not available, item no longer available, wrong phone, delivery not configured, too many orders from one number) comes back to the cart as a red line with the Arabic reason, and the cart keeps what the customer typed.
- Delivery without any shipping zone can no longer be submitted: the cart says التوصيل غير متاح حاليًا, keeps the branch pickup option, and refuses the submit until a zone exists. Adding zones in the shipping screen turns it back on.
- The error page reloads itself once when the failure is a stale server action from a tab opened before a deploy, so an old tab recovers instead of showing a crash screen.
- Windows app and Android APK rebuilt at 1.9.1.

## 1.9.0 (2026-12-04) - online orders end to end
- Handover on the order itself: the admin sets the final sale price, applies a discount as an EGP amount or a percentage, takes whatever is still due with its method and reference, and presses one button that records the collection, issues the sale invoice, deducts stock, releases the reservation, records cost so profit is right, and marks the order delivered.
- The declared deposit is a suggestion now: any amount from 1 up to the order total is accepted, and the confirmation records the amount actually received.
- Customers never see stock quantities. Each size reads متاح, مخزون (storage) or غير متاح, and the admin sets that per size.
- Product pages carry a photo gallery; the admin uploads several photos at once, deletes one, and reorders them from the product page.
- «مدفوعات أونلاين وإثبات تحويل»: one admin page with every transfer, receipt and payment, the customer, the models, what is still owed and a copy of the invoice.
- Customer invoice copy at /shop/invoice with print and save-PDF, opened from the order card.
- Notifications: a header bell with an unread count, a chime and a toast for new online orders and transfer receipts, plus a native Windows notification in the desktop app.
- The deposit receipt image renders inline for the admin through a signed proxy; the private Cloudinary asset itself stays private.
- The Windows and Android apps open on the management dashboard, and رؤية الموقع shows the site from the admin side.
- Receipt address cleanup: the bazaar landmark is gone, the address is محرم بك، شارع الحديني.
- Shop data reset: all orders were exported to the private bucket bartika-backups and then deleted, with the order numbering restarted at 1.
- Service worker cache v27. Windows app and Android APK rebuilt at 1.9.0.

## 1.8.0 (2026-12-03) - the storefront release
- The website now has a customer store next to the shop system. bartika-jeans.vercel.app opens a brand home: a hero with a model, its name and price, the newest models, and a delivery-or-pickup note. The shop system moved to /dashboard, and sign-in and staff redirects follow it, so the admin side works as before.
- Store: a model grid with one page per model showing the sizes and colours that are actually in stock, add to cart, and a cart that offers delivery or branch reservation. Both take the deposit (20% with a 200 EGP minimum, set in Settings) and ask for a photo of the deposit receipt.
- Shop filters are a drawer now instead of a wall of chips: a filter button with a count badge opens القسم، اللون، المقاس, with a clear button, an apply button, removable chips and a sort choice. The model count follows the filters.
- Product names and descriptions are stored in Arabic and English; the store reads Arabic first.
- Product photos upload to Cloudinary, with Supabase Storage still accepted as a fallback. Existing photos were moved to Cloudinary and the store asks Cloudinary first.
- Admin link is hidden from the public pages.
- The daily XLSX report no longer uploads a 0-byte file.
- Service worker cache v23.
- Windows app: same full screen launcher as 1.7.1, rebuilt at 1.8.0 against the new site. Android APK rebuilt at 1.8.0.

## 1.7.1 (2026-12-03)
- Windows app starts full screen, with no taskbar and no window frame, so the shop screen is all cash register. F11 toggles full screen, Escape leaves it, and starting the app with --windowed gives the normal window back.
- The desktop smoke check now asserts the full screen start and both escape keys, so a future build cannot silently lose them.
- Android APK rebuilt at the same version; no Android changes.

## 1.7.0 (2026-12-03) - clean handover
- The receipt address now comes only from Settings. When that field is empty the receipt prints no address line at all; the built-in fallback address is gone, so the shop types its own once and it appears on the 80mm receipt, online and offline.
- Stale offline work can no longer undo a shop data reset: the offline admin page retires queued writes created before the reset instead of pushing them, and the POS already refuses to sell cached items once the server catalog is empty.
- Service worker cache v22.
- Android APK rebuilt at the same version; no Android changes.

## 1.6.2 (2026-12-03)
- Nightly backup that needs nothing from anybody: a scheduled GitHub Actions job (scripts/backup, workflow nightly-backup.yml) writes the full JSON backup and the daily and running XLSX reports into the private Supabase Storage bucket "bartika-backups", and prunes backups older than 30. It replaces the Vercel cron routes, which were answering 503 because their environment variables were never set, so no cloud backup had ever run.
- The two Vercel cron routes stay in the app for the day the environment is configured, unchanged.
- Offline pages now declare the monogram favicon, so they stop requesting a missing /favicon.ico and logging a 404; service worker cache bumped to v21.
- Android APK rebuilt at the same version; no Android changes.

## 1.6.1 (2026-12-03)
- Windows app: fixed the window that opened solid black on Windows 10. The app now shows its window before it loads anything, so a slow page can never look like "the app did not open", and it draws the startup screen on Chromium's software path only. The two extra GPU switches (--disable-gpu-compositing and --disable-gpu-rasterization) are gone: on Windows 10 they force a compositor that paints the window black.
- Windows app: after the window appears the bounds are nudged once, which fixes the drivers that show a black first frame until the window is resized.
- Windows app: a startup failure now shows an error box with the Windows and Electron versions and the log path instead of quitting silently, and the log moved to Documents\BARTIKA-Backups\logs\startup.log where the shop can find it.
- Windows app: F5 reloads the page and Ctrl+Shift+F5 reloads it without cache, so a stuck page can be recovered without reinstalling.
- Arabic troubleshooting guide updated with the black-screen steps and the new log location.
- Android APK rebuilt at the same version; no Android changes.

## 1.6.0 (2026-12-02) - final shop release
- The final version to install on the shop devices. Same application code as 1.5.10, released under its own version number as the handover build.
- Covers the whole shop flow as it stands: POS with cash, InstaPay, Visa, mixed and partial payment and credit sales; invoices, exchanges and refunds; stock with sizes, colors and barcodes; purchases and suppliers; online orders; customers with credit limits and statements; shifts and cash close; daily and Z reports; staff permissions; backups and export.
- Offline: the POS, the offline admin, product creation and price changes, and sales all work without internet and sync when it comes back.
- Receipts print on 80mm rolls only, as an image with the embedded Cairo Bold, so Arabic comes out correct on the thermal printer.
- Windows installer (x64 and ia32, Windows 7 compatible) and the Android APK are attached to this release.

## 1.5.10 (2026-12-02)
- 80mm is now the only receipt paper size. The 58mm and A4 choices are gone from Settings, the invoice screen and the print buttons, and 80mm is fixed everywhere: the invoice receipt, the offline POS receipt, the Z-report and the customer statement.
- Any stored config that still says 58mm is normalised to 80mm on read and on save, so older devices pick up the fixed size by themselves.
- Removed the dead 58mm code and CSS (print rules, raster width constant, offline branches), and updated the printing guide and pilot checklist to the single size.
- The boxed layout and the embedded Cairo Bold from 1.5.9 are unchanged.
- Service worker cache bumped to v20.

## 1.5.9 (2026-12-02)
- New thermal receipt layout: every field sits in its own thin black frame, like the shop's reference receipt. Boxed logo, then the invoice type, number, date, cashier and customer, then a boxed item table (item / amount), the subtotal, discount and delivery rows, a heavy boxed TOTAL, and boxed paid, due and payment-method rows. Solid 1px lines only, no gray fills.
- The shop name prints once, and the exchange policy prints once; a free-text note keeps its own box.
- Heavier type: the receipt embeds Cairo Bold (Arabic and Latin subsets) and renders at weight 700, so the Arabic looks the same heavy way on any device instead of depending on the installed fonts.
- Same builder for the normal print and the image (raster) print, and the offline page's copy is kept byte-identical by a test.
- Service worker cache bumped to v19.

## 1.5.8 (2026-12-02)
- Offline products: add a product with no internet from the offline admin page (name, code, cost, price, size, color, barcode, opening quantity). It is saved on the device and created on the server when there is internet, in one atomic step with its inventory row and opening movement.
- Offline price change: pick a product and set a new price offline. Both product operations carry their own key, so a retried request can never create the product twice.
- Safe conflicts: a barcode or product code that already exists comes back as "needs review" naming the product that owns it, and a price that moved on the server comes back as "needs review" with the current price. Nothing is overwritten.
- Manual posting for a stuck offline sale: on the offline admin page an admin opens a sale that could not sync, maps each line to a product that exists now, and approves it. The server always assigns a fresh official invoice number and keeps the printed number as a reference, so two devices can never share an invoice number.
- Server report snapshot offline: the POS caches the server's own report numbers (today, last 7 days, outstanding customer balance, low-stock count) while online, and the offline admin page shows them with an "as of" time next to the device's own report.
- Service worker cache bumped to v18.

## 1.5.7 (2026-12-02)
- Offline stock adjustment: from the offline admin page pick a product, enter the change (+/-) and a reason. The change is saved on the device and applied on the server when there is internet.
- A stock change can never apply twice: each one carries its own key and the server records a unique stock movement for it, so a retried request after a timeout returns the state it already produced.
- Conflict instead of overwriting: every change carries the quantity the device saw. If someone else changed that product first, the change comes back as "needs review" with the current quantity on the server, and nothing is written. Admin only (migration 0054 apply_stock_adjustment).
- Offline device report: today's invoices, their total and how many are still waiting for approval, calculated from the invoices saved on the device, with an "as of" timestamp.
- Offline device settings: store name, receipt language, paper width and the saved discount limit, with the snapshot time.
- Service worker cache bumped to v15.

## 1.5.6 (2026-12-02)
- Safe reconnect after the shop data reset: an old device that still holds the pre-reset snapshot is flagged, and the offline POS refuses to record new offline sales against products that no longer exist until the POS is opened online again.
- Offline admin page: a button that downloads every invoice this device holds (items, amounts, numbers, statuses) as a JSON file. Read-only, nothing is cleared.
- Offline phase 2, first slice: add a customer with no internet from the offline admin page. The record is saved on the device and sent when there is internet, one at a time.
- Conflict flag instead of a silent overwrite: if that phone exists on the server under a different real name, the change comes back as "needs review" with the existing name, and nothing on the server changes. The placeholder name "عميل" written by a phone-only sale is replaced with the real name.
- Fixed the pending-invoice total on the offline admin page, which always showed zero.
- Service worker cache bumped to v14.

## 1.5.5 (2026-12-02)
- Real invoice numbers offline: the device reserves a block of 200 invoice numbers from the server while it is online, and every sale made without internet prints its final invoice number, not a temporary OFF- number. The number the customer takes home is the number on the server, so no renumbering and no duplicate.
- The block is taken one number at a time inside a single local transaction, so a crash, a double tap or two tabs can never hand the same number to two invoices.
- Server side (migration 0053): create_sale accepts a reserved number, checks it belongs to that device's block and has not been used, and writes it as the invoice number. A number outside the block or already used is refused, and the sale falls back to review instead of silently taking another number.
- If the device has no reserved block yet (never opened online, or a non-admin account), selling keeps working exactly as before with the device number, and the number becomes official after sync.
- Service worker cache bumped to v12.

## 1.5.4 (2026-12-02)
- Offline receipt prints as a normal sale invoice: the temporary-invoice box, the provisional number and the "official number after sync" text are gone; the device number (OFF-A-...) is the invoice number.
- Offline receipt quality matches the online one: image pinned to 68 mm on 80 mm paper (46 mm on 58 mm), rasterized at 4x for crisper text, new BJ emblem logo, and both QR codes with their Arabic captions. The map QR appears once the POS has saved a snapshot that contains it (opening the POS online refreshes it).
- Offline phase 1: /offline-admin.html opens with no internet from the device snapshot - products with stock and low-stock flags, cached customers with search, and this device's invoice queue (pending / needs review / synced with totals). The POS now also caches up to 1000 customers. Read-only; edits stay online-only.
- Service worker cache bumped to v11 so shop devices pick up the new offline code on the next online start.

## 1.5.3 (2026-12-02)
- Product edit page: add new size/color variants to an existing product (any number of lines, optional barcode auto-generated when empty, opening quantity). Additive migration 0051 add_product_variants: admin-only, atomic, inserts each variant with its inventory row and an opening stock movement, and rejects duplicate barcodes or a size/color the product already has. Existing variants, stock and history are never touched or deleted.

## 1.5.2 (2026-12-02)
- Thermal receipt stays English (labels, amounts, Latin digits) but the shop's Arabic lines are back: the exchange policy and the thank-you line, plus both QR captions (social/shop and map), print in Arabic on every thermal receipt.
- New Settings option "receipt language" (لغة الإيصال الحراري): English (default) or a fully Arabic right-to-left receipt with Arabic labels and ج.م amounts. Stored in receipt_config JSON, no DB migration.
- Clearer thermal logo: the BJ emblem alone in high-contrast black on white (public/thermal-logo.png) instead of the dark logo badge that printed as an unclear box.
- Fixed the right-edge clipping seen on real 80 mm prints: the raster image is now 68 mm wide with a 4 mm left offset (46 mm on 58 mm paper) in the invoice, offline receipt and Z-report/statement raster paths, inside the printer's ~72 mm printable width.
- Service worker cache bumped to v9 (offline receipt page + thermal logo cached).

## 1.5.1 (2026-12-01)
- Printing, final fix for "?" on the shop thermal printer: every thermal output (online receipt, offline temporary receipt, daily Z-report, customer statement) prints as an app-generated image, so no Arabic text ever reaches the printer driver. Thermal receipt is fully English (Latin digits, EGP, English exchange policy and address fallback with the Settings address winning); Arabic product/customer names still print correctly because they are drawn into the image. A4 invoice unchanged (Arabic).
- Paper size is a shop setting (Settings > receipt design > paper width): 80 mm default, 58 mm option; all four print paths follow it automatically. No DB migration (stored in receipt_config JSON).
- Sidebar grouped into sections with active-page highlighting; sticky table headers; every main admin page reviewed at 1366x768 and 125%/150% scaling (no clipping, responsive).
- Branded Arabic error page with retry replaces the generic English Next.js production crash screen.
- Service worker cache bumped to v8 so shop devices pick up the new printing code automatically on next online start.
- Requires the printer's real Windows driver (not "Generic / Text Only", which cannot print images). No new SQL for this release.

## 1.5.0 (2026-12-01)
- Online checkout is now a real delivery flow: the customer can share a device location or paste a maps link, and the order is linked to a customer record by phone (match or create, POS and online share one record). Additive migration 0049.
- Deposit before fulfilment: `store_settings.deposit_percent` (0 = none) is previewed in the cart, shown on the confirmation page with the InstaPay handle, and the customer sends a transfer reference and/or a private receipt photo (Cloudinary authenticated, JPG/PNG/WEBP up to 3 MB). The order stays "waiting for deposit" until an admin confirms it; confirmation records the amount in the existing payment ledger.
- Admin online orders: map link, deposit amount/status/reference, temporary proof link, confirm-deposit action.
- POS cart: switch a line to another size/colour of the same product without losing it; quantity clamped to the new variant's stock, merged when that variant is already in the cart, identical offline.
- One idempotent paste file for Supabase: `docs/sql/run-in-supabase-v1.5.0.sql` (0046-0049). The app degrades safely without it.
- Arabic notes: `docs/releases/v1.5.0.md`.

## 1.4.1 (2026-12-01)
- Receipts (online invoice and offline temporary receipt now match): BARTIKA monogram + "BARTIKA JEANS™" lockup; compact thermal item layout for 80/58 mm (long names wrap above quantity x price and line total; A4 unchanged); address from Settings (store_settings.address), falling back to "محرم بك، شارع الحديني، أمام بازار جدو" only when empty; exchange line "الاستبدال خلال N أيام، مع الحفاظ على الحقوق القانونية للمستهلك." with N from exchange_days (0 = no line).
- Supersedes #52 (which hardcoded the address and 3 days and failed lint). Tests keep online and offline wording identical. Service worker v7 caches the monogram. No schema change. Notes: `docs/releases/v1.4.1.md`.

## 1.4.0 (2026-12-01)
- Offline POS (phase 1): an offline sale prints an Arabic 80 mm receipt immediately, labelled "temporary invoice" with a provisional number `OFF-A-0001` (atomic per-device counter, never reused). The official invoice number is still assigned by the server on sync and is shown next to the provisional one on the device.
- Local stock on the device = cached stock minus offline sales since the snapshot; 5xx/404 on sync keeps sales pending (retry) instead of "needs review".
- `/pos` hands the sale to the offline page when the connection drops (same idempotency key, no duplicate); `/pos` opens the offline POS when the app is offline (service worker v6).
- Additive migration 0048: `sales.offline_ref` + `set_sale_offline_ref()`. The code works without it. All pending migrations in one paste: `docs/sql/run-in-supabase-v1.4.0.sql`.
- #50 `/links` page redesigned (icons, premium mobile layout) and fully English. Receipts stay Arabic.
- Not included: offline admin sections, queued edits (planned phases 2 and 3). Arabic notes: `docs/releases/v1.4.0.md`.

## 1.3.0 (2026-12-01)
- #46 Invoice shows a second QR that opens the store location in Google Maps (toggle + editable link in receipt design; no schema change).
- #47 Public /links page has a "store location on the map" button.
- Daily reports: Excel for the day, a running all-time Excel (one RTL sheet per area), and a full printable PDF report (sales, invoices, payments, stock movement, shortages, suppliers and dues, expenses, exchanges, cash). New `/api/reports/*` (admin) and `/api/cron/daily-report` (needs CRON_SECRET + service key, private Cloudinary copy).
- Windows app: saves day Excel + PDF + running Excel + JSON backup to `Documents\BARTIKA-Backups`, automatically (after 21:00 and on next start for yesterday) and with a button in Reports > Z report.
- Private (authenticated) Cloudinary copies in `bartika-jeans/daily-reports`; no schema changes.
- Arabic release notes: `docs/releases/v1.3.0.md`.

## 1.2.0 (2026-11-30)
- #41 Product edit page and archive/restore (no hard delete).
- #42 Invoice search/filters; customer page shows returns and exchanges.
- #43 Optional customer name at POS, phone autofill; additive migration 0046 (`set_sale_customer_name`).
- #44 Admin-configurable receipt/invoice layout; additive migration 0047 (`store_settings.receipt_config`).
- Migrations 0046 and 0047 must be run once in the Supabase SQL editor.
- Arabic release notes: `docs/releases/v1.2.0.md`.

## 1.1.0 (2026-11-27)
- First official release: brand, thermal receipts, POS barcode/hold, size matrix, Z-report, customer ledger, returns, Cloudinary backup, Android APK and Windows 7 installer. Notes: `docs/releases/v1.1.0.md`.
