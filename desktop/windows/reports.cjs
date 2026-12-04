/* eslint-disable @typescript-eslint/no-require-imports -- Electron main process helper is CommonJS. */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { app, net, session, BrowserWindow } = require("electron");

const APP_URL = "https://bartika-jeans.vercel.app/";
const KEEP_BACKUPS = 30;

function cairoDate(offsetDays) {
  const d = new Date(Date.now() + (offsetDays || 0) * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(d);
}

function cairoHour() {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
}

function rootFolder() {
  return path.join(app.getPath("documents"), "BARTIKA-Backups");
}

function dayFolder(day) {
  return path.join(rootFolder(), "daily", day);
}

function reportExists(day) {
  return fs.existsSync(path.join(dayFolder(day), "bartika-daily-" + day + ".pdf"));
}

function writeAtomic(file, buffer) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, buffer);
  fs.renameSync(tmp, file);
}

// Request through the signed-in app session (same cookies as the app window).
function request(url, { method = "GET", body, contentType } = {}) {
  return new Promise((resolve, reject) => {
    const req = net.request({ method, url, session: session.defaultSession, useSessionCookies: true, redirect: "follow" });
    if (contentType) req.setHeader("Content-Type", contentType);
    req.on("response", (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () =>
        resolve({ status: res.statusCode, type: String(res.headers["content-type"] || ""), buffer: Buffer.concat(chunks) })
      );
      res.on("error", reject);
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function download(url, expectType) {
  const r = await request(url);
  if (r.status !== 200 || r.type.indexOf(expectType) === -1) {
    throw new Error("لم يتم تحميل الملف (تأكد أنك مسجل الدخول كمدير). الحالة " + r.status);
  }
  return r.buffer;
}

async function renderPdf(day) {
  const win = new BrowserWindow({
    show: false,
    width: 1200,
    height: 900,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false }
  });
  try {
    await win.loadURL(APP_URL + "reports/daily/full?day=" + encodeURIComponent(day));
    const finalUrl = win.webContents.getURL();
    if (finalUrl.indexOf("/reports/daily/full") === -1) throw new Error("تعذر فتح التقرير (سجل الدخول كمدير)");
    await new Promise((r) => setTimeout(r, 1500));
    return await win.webContents.printToPDF({ pageSize: "A4", printBackground: true, marginsType: 1 });
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

function pruneBackups() {
  const dir = path.join(rootFolder(), "backups");
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir).filter((f) => /^bartika-backup-.*\.json$/.test(f)).sort();
  for (const f of files.slice(0, Math.max(0, files.length - KEEP_BACKUPS))) {
    try {
      fs.unlinkSync(path.join(dir, f));
    } catch (_e) {
      /* ignore */
    }
  }
}

/** Saves day Excel + day PDF + running Excel + full JSON backup into Documents\BARTIKA-Backups, and uploads the PDF privately. */
async function saveDailyReport(day, log) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("تاريخ غير صالح");
  const files = [];
  const folder = dayFolder(day);

  const xlsx = await download(APP_URL + "api/reports/export?kind=day&day=" + day, "spreadsheetml");
  const xlsxFile = path.join(folder, "bartika-daily-" + day + ".xlsx");
  writeAtomic(xlsxFile, xlsx);
  files.push(xlsxFile);

  const running = await download(APP_URL + "api/reports/export?kind=running", "spreadsheetml");
  const runningFile = path.join(rootFolder(), "bartika-running.xlsx");
  writeAtomic(runningFile, running);
  files.push(runningFile);

  const pdf = await renderPdf(day);
  const pdfFile = path.join(folder, "bartika-daily-" + day + ".pdf");
  writeAtomic(pdfFile, pdf);
  files.push(pdfFile);

  try {
    const json = await download(APP_URL + "api/export?format=json", "json");
    const jsonFile = path.join(rootFolder(), "backups", "bartika-backup-" + cairoDate(0) + ".json");
    writeAtomic(jsonFile, json);
    files.push(jsonFile);
    pruneBackups();
  } catch (e) {
    log("Local JSON backup skipped: " + (e && e.message ? e.message : e));
  }

  // Private Cloudinary copy of the PDF (server checks it is private); a failure never loses the local files.
  let cloud = "";
  try {
    const r = await request(APP_URL + "api/reports/pdf?day=" + day, { method: "POST", body: pdf, contentType: "application/pdf" });
    cloud = r.status === 200 ? "ok" : "status " + r.status;
  } catch (e) {
    cloud = "failed: " + (e && e.message ? e.message : e);
  }
  log("Daily report saved for " + day + " (" + files.length + " files); cloud PDF: " + cloud);
  return { ok: true, folder, files, cloud };
}

let running = false;
async function autoRun(log) {
  if (running) return;
  running = true;
  try {
    const yesterday = cairoDate(-1);
    const today = cairoDate(0);
    if (!reportExists(yesterday)) await saveDailyReport(yesterday, log);
    if (cairoHour() >= 21 && !reportExists(today)) await saveDailyReport(today, log);
  } catch (e) {
    log("Automatic daily report skipped: " + (e && e.message ? e.message : e));
  } finally {
    running = false;
  }
}

module.exports = { saveDailyReport, autoRun };
