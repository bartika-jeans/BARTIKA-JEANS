/**
 * Superseded build artifacts the shop approved for deletion (Telegram 81428809, «١/ امسح»).
 *
 * Hardcoded on purpose: this list is the whole permission. Anything not named here is never
 * touched, and a name is only ever added after the owner approves that exact set. Nothing here is
 * customer data - these are old Windows installers and one duplicated shop-device set. The
 * keystore backups, the backup files and the current build are deliberately absent.
 */
export const SUPERSEDED_ARTIFACTS: { bucket: string; name: string }[] = [
  ...["0", "1", "2", "3"].map((n) => ({ bucket: "bartika-private", name: `BARTIKA-JEANS-1.9.7-Setup.part${n}` })),
  ...["0", "1", "2", "3"].map((n) => ({ bucket: "bartika-private", name: `BARTIKA-JEANS-1.9.8-Setup.part${n}` })),
  ...["0", "1", "2", "3"].map((n) => ({ bucket: "bartika-private", name: `BARTIKA-JEANS-1.9.9-Setup.part${n}` })),
  ...["0", "1", "2", "3"].map((n) => ({ bucket: "bartika-private", name: `BARTIKA-JEANS-1.9.10.part${n}` })),
  ...["0", "1", "2", "3"].map((n) => ({ bucket: "downloads", name: `SHOP-DEVICE-0.2.0-Setupb.part${n}` })),
];

/** A file may only be removed when its exact bucket and name appear in the approved list. */
export function isApprovedForRemoval(bucket: string, name: string): boolean {
  return SUPERSEDED_ARTIFACTS.some((item) => item.bucket === bucket && item.name === name);
}
