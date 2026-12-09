/**
 * Whether this machine is a device build, and whether the shop has paired it.
 *
 * The device app ships without a token: the first run asks for the enrollment code the owner
 * generates in the admin, and the install keeps the token it gets back. Both answers are read
 * from disk because they are facts about this machine, not about the shop database.
 */
import fs from "node:fs";
import path from "node:path";

/** True only inside the Windows/Android device build, where this app is the shop. */
export function isDeviceBuild(): boolean {
  return process.env.DEVICE_LOCAL === "1";
}

/** The folder the device app keeps its token, install id and cloud settings in. */
export function deviceDataDir(): string {
  return process.env.BARTIKA_DATA_DIR || path.join(process.cwd(), ".device-data");
}

/** True once this install holds a cloud token. A hosted build has nothing to pair. */
export function cloudPaired(): boolean {
  if (!isDeviceBuild()) return true;
  try {
    const saved = JSON.parse(fs.readFileSync(path.join(deviceDataDir(), "cloud-token.json"), "utf8")) as { token?: unknown };
    return typeof saved?.token === "string" && saved.token.length > 0;
  } catch {
    return false;
  }
}
