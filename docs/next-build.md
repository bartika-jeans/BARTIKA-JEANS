# Next build list

Agreed items that wait for the next version. Nothing here is in 1.0.2, and no new version is
published while the owner is being asked to install 1.0.2.

## 1. Self-repair that survives a locked data folder

When the local database will not open, the app already tries to move the folder aside
(`recoverDatabase` in `device/electron/main.cjs`). On Windows that rename fails with `EPERM`
while any copy of the app, or its `postgrest` child, still holds a file in the folder, and the
app then dies. The update test hit exactly this on a clean runner.

What it should do: stop its own child processes and retry the move before giving up, and treat a
still-locked folder as a state to retry rather than a fatal end.

## 2. A fatal screen a shop owner can act on

Today a failure that the app cannot repair shows a technical box ("PGlite failed to initialize
properly") plus the log path. A shop owner cannot act on that.

What it should say, in Arabic, in this order:

1. اقفل البرنامج تمامًا من Task Manager (BARTIKA JEANS أو electron أو postgrest)، ولو مش متأكد اعمل restart للجهاز.
2. افتح المجلد: `%APPDATA%\BARTIKA JEANS` — with the real path filled in.
3. غيّر اسم مجلد `shop-data` إلى `shop-data-old`.
4. افتح البرنامج تاني؛ هيعمل قاعدة جديدة وينزّل بيانات المحل من السحابة بعد كود تسجيل الجهاز.
5. اللي مش وصل للسحابة قبل كده بس هو اللي ممكن يكون ضاع؛ المجلد القديم بيفضل موجود.

Plus a button that opens `%APPDATA%` for them, and the log path.

## 3. Not yet a defect, worth watching

The update question of 1.0.2 updating itself is answered by the update-test workflow
(`.github/workflows/update-test.yml`), which builds a local 1.0.3 and never publishes it.
