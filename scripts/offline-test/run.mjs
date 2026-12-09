// One entry point for an offline scenario: the stand-in cloud and the device both run as
// children of this process, so nothing survives the call and every exit is captured.
//
// usage: node scripts/offline-test/run.mjs <scenario> <workDir> [cloudPort]
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const scenario = process.argv[2] || "online-once";
const workDir = process.argv[3] || "/tmp/h/run";
const cloudPort = Number(process.argv[4] || 4110);
const repo = path.resolve(import.meta.dirname, "..", "..");
fs.mkdirSync(workDir, { recursive: true });

const children = [];
function start(name, args, env) {
  const child = spawn(process.execPath, args, {
    cwd: repo,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.out = "";
  child.err = "";
  child.stdout.on("data", (d) => { child.out += String(d); process.stdout.write(`[${name}] ${d}`); });
  child.stderr.on("data", (d) => { child.err += String(d); process.stdout.write(`[${name}!] ${d}`); });
  child.on("exit", (code, signal) => { child.exit = { code, signal }; });
  children.push(child);
  return child;
}

async function waitForHealth(port, tries = 60) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/healthz`);
      if (r.ok) return true;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function report(name, child) {
  console.log(`\n===== ${name} exit=${JSON.stringify(child.exit)} =====`);
  console.log("--- stdout ---\n" + (child.out.trim() || "(none)"));
  if (child.err.trim()) console.log("--- stderr ---\n" + child.err.trim().slice(0, 2000));
}

let cloudServer;
try {
  // The stand-in cloud runs inside this process: one child only, so nothing can hang behind a
  // pipe and the teardown is a single close().
  process.env.BARTIKA_DB_PORT = "5435";
  const { startStub } = await import("./cloud-stub.mjs");

  const stub = await startStub({ dataDir: path.join(workDir, "cloud"), port: cloudPort });
  cloudServer = stub.server;
  // The device child must use the default port: leaving this set would make it fight the
  // stand-in cloud for the same socket, which is what made it hang with no output.
  delete process.env.BARTIKA_DB_PORT;
  const healthy = await waitForHealth(cloudPort);
  console.log(`cloud healthy: ${healthy}`);
  if (!healthy) { process.exitCode = 1; }
  else {
    const device = start("device", [path.join(repo, "scripts/offline-test/device-online-once.mjs"), path.join(workDir, "device"), `http://127.0.0.1:${cloudPort}`], { BARTIKA_DEBUG: "1" });
    await new Promise((r) => { device.on("exit", r); setTimeout(r, 40000); });
    report("device", device);
  }
} finally {
  if (cloudServer) { try { cloudServer.close(); } catch { /* gone */ } }
  for (const child of children) { try { child.kill("SIGKILL"); } catch { /* gone */ } }
  const strays = children.filter((c) => c.exit === undefined).length;
  console.log(`\nchildren still running after teardown: ${strays}`);
}
