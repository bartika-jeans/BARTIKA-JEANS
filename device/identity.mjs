// Preserve the identity of a registered till when its local database folder must be
// recovered into a sibling directory. These small files are not database data, but the
// cloud uses install-id.txt to recognize the device and cloud-token.json to authorize it.
import fs from "node:fs";
import path from "node:path";

const IDENTITY_FILES = ["cloud-sync.json", "cloud-token.json", "install-id.txt"];

export function preserveDeviceIdentity(sourceDir, targetDir, log = () => {}) {
  const copied = [];
  fs.mkdirSync(targetDir, { recursive: true });

  for (const name of IDENTITY_FILES) {
    const source = path.join(sourceDir, name);
    const target = path.join(targetDir, name);
    try {
      if (fs.existsSync(target) || !fs.lstatSync(source).isFile()) continue;
      fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
      try { fs.chmodSync(target, 0o600); } catch { /* Windows ACLs provide the file permissions. */ }
      copied.push(name);
      log(`recovery: preserved device identity file ${name}`);
    } catch (error) {
      if (error && error.code !== "ENOENT" && error.code !== "EEXIST") {
        log(`recovery: could not preserve ${name}: ${error.message || error}`);
      }
    }
  }

  return copied;
}
