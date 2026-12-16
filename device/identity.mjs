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

// 1.0.3 could already have created a fresh ".recovered-*" folder or renamed the old
// database to ".broken-*". On the first 1.0.4 launch, recover only the small identity
// files from those preserved siblings; never copy database files or overwrite active data.
export function restoreDeviceIdentityFromSiblings(dataDir, log = () => {}) {
  const resolved = path.resolve(dataDir);
  const parent = path.dirname(resolved);
  const activeName = path.basename(resolved);
  const originalName = activeName.replace(/\.recovered-[^\\/]+$/, "");
  const candidates = [];

  const addCandidate = (candidate) => {
    if (path.resolve(candidate) === resolved) return;
    try {
      if (fs.statSync(candidate).isDirectory()) candidates.push(candidate);
    } catch { /* candidate does not exist */ }
  };

  if (originalName !== activeName) addCandidate(path.join(parent, originalName));

  try {
    const siblingNames = fs.readdirSync(parent).filter((name) =>
      name.startsWith(`${originalName}.broken-`) || name.startsWith(`${originalName}.recovered-`),
    );
    siblingNames.sort((a, b) => {
      const aBroken = a.startsWith(`${originalName}.broken-`);
      const bBroken = b.startsWith(`${originalName}.broken-`);
      if (aBroken !== bBroken) return aBroken ? -1 : 1;
      return fs.statSync(path.join(parent, b)).mtimeMs - fs.statSync(path.join(parent, a)).mtimeMs;
    });
    for (const name of siblingNames) addCandidate(path.join(parent, name));
  } catch (error) {
    log(`recovery: could not inspect preserved data folders: ${error.message || error}`);
  }

  const copied = [];
  for (const sourceDir of candidates) {
    copied.push(...preserveDeviceIdentity(sourceDir, resolved, log));
    if (IDENTITY_FILES.every((name) => fs.existsSync(path.join(resolved, name)))) break;
  }

  if (copied.length) log(`recovery: restored prior cloud identity from a preserved data folder: ${copied.join(", ")}`);
  return copied;
}
