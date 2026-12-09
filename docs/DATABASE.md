# DATABASE

## What ships

- `supabase/migrations/` - the shared schema, 118 migrations, applied in filename order.
- `device/migrations/` - device-only migrations (sync tables, stock deltas, auth grants), applied after the shared ones.
- `device/seed.mjs` - the rows a fresh till needs to be usable.

The till applies both directories itself on first boot (`device/db.mjs`, table `_device.migrations` records what has run). No manual SQL step is needed.

## Where it runs

| Where | Engine | Path |
| --- | --- | --- |
| Windows till | pglite (Postgres in WebAssembly), plus a Postgres wire socket for PostgREST | `%APPDATA%\BARTIKA JEANS\shop-data` |
| Cloud | Supabase project `rhrwdrqrmqsuoaujhwuo` | managed |

Both use the same SQL migrations, so a device database and the cloud database have the same shape.

## Keys

- The **anon** key ships inside the app (`public/offline-config.js` and its copies under `desktop/windows/offline-pos/` and `android/app/src/main/assets/offline-pos/`). It is a public key by design and only reaches row-level-security-guarded reads.
- The **service_role** key is never in this repository. `scripts/build-device.mjs` strips it from the build environment so it cannot be inlined into the device bundle.

## Real shop data

Customer, invoice and stock rows are **not** in this repository, and the till's data directory is git-ignored (`device/.device-data/`, `.device-data/`). A copy of the live data is a separate private archive, not part of the source.
