// electron-builder has no way to write a file into resources/, and main.cjs refuses to run
// when resources/version.txt does not match the running app version (that check is what
// stops a half-updated install folder from launching yesterday's code). So the stamp is
// written here, from the same package.json electron-builder reads, before every build.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, "..", "device", "electron");
const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
fs.writeFileSync(path.join(dir, "version.txt"), `${pkg.version}\n`, "utf8");
console.log(`[stamp] device/electron/version.txt = ${pkg.version}`);
