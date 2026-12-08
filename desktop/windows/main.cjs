/* eslint-disable @typescript-eslint/no-require-imports -- Electron main process is a CommonJS entry point. */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { fileURLToPath } = require("node:url");
const {
  app,
  BrowserWindow,
  screen,
  shell,
  session,
  ipcMain,
  dialog,
  Notification,
  safeStorage
} = require("electron");

const { saveDailyReport, autoRun } = require("./reports.cjs");
const settings = require("./settings.cjs");

// The window opens on the management dashboard, not the public store home. The address is the
// shop's own setting (settings.cjs), so the app can be pointed at a new host without a rebuild.
let appSettings = {
  origin: settings.DEFAULT_ORIGIN,
  originSource: "built-in",
  syncToken: "",
  tokenState: "empty"
};
function appOrigin() {
  return appSettings.origin;
}
function appUrl() {
  return settings.dashboardUrl(appOrigin());
}
function appHost() {
  try {
    return new URL(appOrigin()).hostname;
  } catch (_error) {
    return new URL(settings.DEFAULT_ORIGIN).hostname;
  }
}
// The offline POS ships inside the app: when the site is unreachable (or answers an error) this
// local copy opens, so the shop can keep selling without any internet at all.
const OFFLINE_POS_FILE = path.join(__dirname, "offline-pos", "offline-pos.html");
const REMOTE_LOAD_TIMEOUT_MS = 30000;
const REMOTE_START_DELAY_MS = 500;

let mainWindow = null;
let remoteLoadTimer = null;
let remotePageLoaded = false;
let fallbackShown = false;
let logFilePath = null;

function writeLog(message) {
  const line = `[${new Date().toISOString()}] ${message}\r\n`;
  try {
    if (logFilePath) {
      fs.appendFileSync(logFilePath, line, "utf8");
    } else {
      process.stderr.write(line);
    }
  } catch (_error) {
    process.stderr.write(line);
  }
}

function resolveLogPath() {
  // Documents is where the shop already finds its backups, and it is easy to send back.
  const candidates = [];
  try {
    candidates.push(path.join(app.getPath("documents"), "BARTIKA-Backups", "logs"));
  } catch (_error) {
    /* no Documents folder on this profile */
  }
  try {
    candidates.push(path.join(app.getPath("userData"), "logs"));
  } catch (_error) {
    /* userData is always available in practice */
  }
  for (const directory of candidates) {
    try {
      fs.mkdirSync(directory, { recursive: true });
      return path.join(directory, "startup.log");
    } catch (_error) {
      /* try the next candidate */
    }
  }
  return null;
}

let fatalReported = false;

/** A startup failure must never be silent: show a box the shop can photograph. */
function reportFatal(stage, error) {
  const detail = error && error.message ? error.message : String(error || "unknown error");
  writeLog(`FATAL ${stage}: ${detail}`);
  if (fatalReported) return;
  fatalReported = true;
  const body =
    `${stage}\n\n${detail}\n\n` +
    `Windows: ${process.getSystemVersion ? process.getSystemVersion() : "unknown"} (${process.arch})\n` +
    `Electron: ${process.versions.electron || "unknown"}\n\n` +
    `ملف السجل:\n${logFilePath || "غير متاح"}\n\n` +
    "صوّر الرسالة دي وابعتها للمطور.";
  try {
    dialog.showErrorBox("BARTIKA JEANS — تعذر التشغيل", body);
  } catch (_error) {
    /* the box is best effort only */
  }
}

function initializeDiagnostics() {
  try {
    logFilePath = resolveLogPath();
    writeLog("--------------------------------------------------");
    writeLog(`Starting BARTIKA JEANS desktop ${app.getVersion()}`);
    writeLog(`Electron: ${process.versions.electron || "unknown"}`);
    writeLog(`Chromium: ${process.versions.chrome || "unknown"}`);
    writeLog(`Node: ${process.versions.node || "unknown"}`);
    writeLog(`Platform: ${process.platform} ${process.arch}`);
    writeLog(`Windows release: ${process.getSystemVersion ? process.getSystemVersion() : "unknown"}`);
    writeLog(`User data: ${app.getPath("userData")}`);
  } catch (error) {
    writeLog(`Could not initialize diagnostics: ${error && error.message ? error.message : error}`);
  }
}

function isTrustedAppUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === appHost();
  } catch (_error) {
    return false;
  }
}

function isTrustedLocalPage(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "file:") return false;
    const localPath = path.resolve(fileURLToPath(url));
    const relativePath = path.relative(path.resolve(__dirname), localPath);
    return (
      relativePath === "startup.html" ||
      relativePath === "settings.html" ||
      relativePath === "offline.html" ||
      relativePath === path.join("offline-pos", "offline-pos.html")
    );
  } catch (_error) {
    return false;
  }
}

function isTrustedOfflinePos(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "file:") return false;
    return path.resolve(fileURLToPath(url)) === path.resolve(OFFLINE_POS_FILE);
  } catch (_error) {
    return false;
  }
}

/** Any page this app is allowed to act for: the hosted site and its own bundled pages. */
function isTrustedPage(value) {
  return isTrustedAppUrl(value) || isTrustedLocalPage(value);
}

function openExternalSafely(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" || url.protocol === "mailto:") {
      void shell.openExternal(value);
    }
  } catch (_error) {
    writeLog(`Blocked malformed external URL: ${value}`);
  }
}

function clearRemoteLoadTimer() {
  if (remoteLoadTimer) {
    clearTimeout(remoteLoadTimer);
    remoteLoadTimer = null;
  }
}

function showLocalOfflinePage(reason) {
  if (!mainWindow || mainWindow.isDestroyed() || fallbackShown) return;
  fallbackShown = true;
  clearRemoteLoadTimer();
  writeLog(`Opening the bundled offline POS: ${reason}`);
  void mainWindow.loadFile(OFFLINE_POS_FILE).catch((error) => {
    writeLog(`Failed to load the bundled offline POS: ${error && error.message ? error.message : error}`);
    if (!mainWindow || mainWindow.isDestroyed()) return;
    // Last resort: the plain help screen, which needs nothing but itself.
    void mainWindow.loadFile(path.join(__dirname, "offline.html")).catch((inner) => {
      writeLog(`Failed to load the local offline help page: ${inner && inner.message ? inner.message : inner}`);
    });
  });
}

function startRemoteNavigation() {
  if (!mainWindow || mainWindow.isDestroyed()) return;

  remotePageLoaded = false;
  fallbackShown = false;
  clearRemoteLoadTimer();

  writeLog(`Opening hosted application: ${appUrl()}`);
  remoteLoadTimer = setTimeout(() => {
    if (!remotePageLoaded) {
      showLocalOfflinePage(`Hosted application did not finish loading within ${REMOTE_LOAD_TIMEOUT_MS}ms`);
    }
  }, REMOTE_LOAD_TIMEOUT_MS);

  void mainWindow.loadURL(appUrl()).catch((error) => {
    const message = error && error.message ? error.message : String(error);
    // ERR_ABORTED just means our own fallback navigation replaced this one; it is not a failure.
    if (message.indexOf("ERR_ABORTED") !== -1) return;
    writeLog(`Hosted application navigation failed: ${message}`);
    showLocalOfflinePage("The hosted application could not be opened");
  });
}

let httpFailureWatchRegistered = false;
// Status of the newest hosted app document. The bundled POS clears the fallback only when the
// site is actually healthy again, so a recovery followed by another outage still falls back.
let lastHostedStatus = 0;

/**
 * Opens the bundled offline POS when the hosted app document answers a non-2xx status.
 * Registered once per session, not once per window.
 */
function registerHttpFailureWatch() {
  if (httpFailureWatchRegistered) return;
  httpFailureWatchRegistered = true;
  const failedMainFrame = (details) =>
    Boolean(details) &&
    details.resourceType === "mainFrame" &&
    details.statusCode >= 400 &&
    isTrustedAppUrl(details.url);
  const openBundled = (details) => {
    writeLog(`Hosted application answered HTTP ${details.statusCode}; opening the bundled offline POS`);
    showLocalOfflinePage(`HTTP ${details.statusCode} from the hosted application`);
  };
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details && details.resourceType === "mainFrame" && isTrustedAppUrl(details.url)) {
      lastHostedStatus = details.statusCode;
    }
    if (failedMainFrame(details)) openBundled(details);
    callback({ cancel: false });
  });
  session.defaultSession.webRequest.onCompleted((details) => {
    if (failedMainFrame(details)) openBundled(details);
  });
}

function createMainWindow() {
  // Fit the window to the real screen work area first: on a 1366x768 laptop with Windows
  // scaling the old fixed 1366x900 window was taller and wider than the display, so the
  // left edge of the RTL layout sat off-screen and the dashboard looked cut off.
  let workArea = { width: 1280, height: 720 };
  try {
    workArea = screen.getPrimaryDisplay().workAreaSize;
  } catch (error) {
    writeLog(`Could not read the screen size: ${error && error.message ? error.message : error}`);
  }
  const windowWidth = Math.max(960, Math.min(1440, workArea.width));
  const windowHeight = Math.max(600, Math.min(960, workArea.height));

  mainWindow = new BrowserWindow({
    width: windowWidth,
    height: windowHeight,
    minWidth: 960,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: "#03140b",
    title: "BARTIKA JEANS",
    icon: path.join(__dirname, "build", "icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      devTools: false,
      backgroundThrottling: false
    }
  });

  mainWindow.removeMenu();
  // Show the window before anything is loaded. A machine where the local page or the hosted
  // site fails must still show a window; a hidden window looks exactly like "the app did not open".
  mainWindow.show();
  // Start full screen so the shop never sees the taskbar or the window frame. F11 toggles it and
  // Escape leaves it; starting the app with --windowed keeps the normal window instead.
  const startWindowed = process.argv.includes("--windowed");
  if (startWindowed) mainWindow.maximize();
  else mainWindow.setFullScreen(true);
  // Some Windows 10 GPU drivers paint the first frame black until the surface is resized once.
  // Nudge the bounds after the window is on screen so the startup page always paints.
  setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      const bounds = mainWindow.getBounds();
      mainWindow.setBounds({ x: bounds.x, y: bounds.y, width: bounds.width - 1, height: bounds.height });
      setTimeout(() => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        mainWindow.setBounds(bounds);
        writeLog("Applied the first-paint nudge");
      }, 120);
    } catch (error) {
      writeLog(`Could not nudge the window bounds: ${error && error.message ? error.message : error}`);
    }
  }, 1200);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isTrustedAppUrl(url)) return { action: "allow" };
    openExternalSafely(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, targetUrl) => {
    if (isTrustedAppUrl(targetUrl) || isTrustedLocalPage(targetUrl)) return;
    event.preventDefault();
    openExternalSafely(targetUrl);
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, description, failedUrl, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || !mainWindow) return;
    writeLog(`Main-frame load failed (${errorCode}): ${description}; URL: ${failedUrl}`);

    if (failedUrl.indexOf(APP_HOST) !== -1 || isTrustedOfflinePos(failedUrl)) {
      showLocalOfflinePage(`Network/navigation error ${errorCode}`);
    }
  });

  // An HTTP error is not a navigation failure: Chromium renders the 402/500 body happily, which is
  // how the shop ended up looking at an error page instead of the offline POS. Any non-2xx answer
  // for the app document counts as a failure and opens the bundled copy.
  registerHttpFailureWatch();

  mainWindow.webContents.on("did-finish-load", () => {
    if (!mainWindow) return;
    const currentUrl = mainWindow.webContents.getURL();
    writeLog(`Page finished loading: ${currentUrl}`);
    // Only a healthy hosted page clears the fallback: an error page that still finished loading
    // must not put the app back into a broken state, and a real recovery must re-arm the fallback
    // for the next outage.
    if (isTrustedAppUrl(currentUrl) && lastHostedStatus > 0 && lastHostedStatus < 400) {
      remotePageLoaded = true;
      fallbackShown = false;
      clearRemoteLoadTimer();
    }
  });

  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    writeLog(`Renderer process exited: ${JSON.stringify(details)}`);
    showLocalOfflinePage("The application display process stopped unexpectedly");
  });

  // Keyboard: F5 reloads (Ctrl+Shift+F5 ignoring cache), F11 toggles full screen, Escape leaves it.
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    if (input.control && input.shift && (input.key === "S" || input.key === "s")) {
      event.preventDefault();
      openSettingsWindow();
      writeLog("Settings screen opened from the keyboard (Ctrl+Shift+S)");
      return;
    }
    if (input.key === "F11") {
      event.preventDefault();
      const next = !mainWindow.isFullScreen();
      mainWindow.setFullScreen(next);
      writeLog(`Full screen toggled (F11): ${next}`);
      return;
    }
    if (input.key === "Escape" && mainWindow.isFullScreen()) {
      event.preventDefault();
      mainWindow.setFullScreen(false);
      writeLog("Left full screen (Escape)");
      return;
    }
    if (input.key !== "F5") return;
    event.preventDefault();
    writeLog("Manual reload requested (F5)");
    if (input.control || input.shift) mainWindow.webContents.reloadIgnoringCache();
    else mainWindow.webContents.reload();
  });

  mainWindow.on("unresponsive", () => {
    writeLog("Application window became unresponsive");
  });

  mainWindow.on("responsive", () => {
    writeLog("Application window responded again");
  });

  mainWindow.on("closed", () => {
    writeLog("Application window closed");
    clearRemoteLoadTimer();
    mainWindow = null;
  });

  // The window is already visible; load the local startup screen and then the hosted app.
  void mainWindow.loadFile(path.join(__dirname, "startup.html")).then(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    writeLog("Local startup screen displayed");
    setTimeout(startRemoteNavigation, REMOTE_START_DELAY_MS);
  }).catch((error) => {
    writeLog(`Local startup screen failed: ${error && error.message ? error.message : error}`);
    if (mainWindow && !mainWindow.isDestroyed()) startRemoteNavigation();
  });
}

// Silent printing: window.print() in the hosted app prints straight to the Windows default printer
// (set the thermal printer as default). Start the app with --no-silent-print to get the normal print dialog.
const SILENT_PRINT = !process.argv.includes("--no-silent-print");

ipcMain.on("bartika:print", (event) => {
  const sender = event.sender;
  if (!isTrustedPage(sender.getURL())) {
    writeLog("Ignored print request from an untrusted page");
    return;
  }
  if (!SILENT_PRINT) {
    sender.print({ silent: false, printBackground: true });
    return;
  }
  sender.print({ silent: true, printBackground: true }, (success, reason) => {
    if (success) {
      writeLog("Silent print sent to the default printer");
      return;
    }
    writeLog(`Silent print failed (${reason}); opening the print dialog instead`);
    if (!sender.isDestroyed()) sender.print({ silent: false, printBackground: true });
  });
});

// Native Windows toast for a new online order or transfer receipt. The page posts the title and
// body through the preload bridge; nothing is fetched or stored here.
ipcMain.on("bartika:notify", (event, title, body) => {
  if (!isTrustedPage(event.sender.getURL())) {
    writeLog("Ignored notification request from an untrusted page");
    return;
  }
  if (!Notification.isSupported()) {
    writeLog("Native notifications are not supported on this machine");
    return;
  }
  try {
    const toast = new Notification({
      title: String(title || "BARTIKA JEANS"),
      body: String(body || ""),
      icon: path.join(__dirname, "build", "icon.ico")
    });
    toast.on("click", () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
    toast.show();
    writeLog(`Native notification shown: ${title}`);
  } catch (error) {
    writeLog(`Native notification failed: ${error && error.message ? error.message : error}`);
  }
});

ipcMain.handle("bartika:save-report", async (event, day) => {
  if (!isTrustedPage(event.sender.getURL())) return { ok: false, error: "untrusted page" };
  try {
    return await saveDailyReport(String(day || ""), writeLog);
  } catch (error) {
    writeLog(`Manual daily report failed: ${error && error.message ? error.message : error}`);
    return { ok: false, error: error && error.message ? error.message : String(error) };
  }
});

// ---- Program settings -----------------------------------------------------------------------
// The shop's address and sync token live in a settings file on the machine, so the app can be
// pointed at a new host without a new installer. The token is only ever written after safeStorage
// encrypted it (DPAPI on Windows); when the machine cannot encrypt, the save is refused instead of
// leaving a readable secret on disk.
let settingsWindow = null;

function encryptSecret(text) {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    return safeStorage.encryptString(text).toString("base64");
  } catch (_error) {
    return null;
  }
}

function decryptSecret(blob) {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    return safeStorage.decryptString(Buffer.from(blob, "base64"));
  } catch (_error) {
    return null;
  }
}

function settingsDir() {
  try {
    return app.getPath("userData");
  } catch (_error) {
    return __dirname;
  }
}

function loadAppSettings() {
  try {
    appSettings = settings.load(settingsDir(), { encrypt: encryptSecret, decrypt: decryptSecret, env: process.env });
    writeLog(`Settings: opening ${appUrl()} (address from ${appSettings.originSource}); token ${appSettings.tokenState}`);
  } catch (error) {
    writeLog(`Could not read the settings, keeping the built-in address: ${error && error.message ? error.message : error}`);
  }
}

function isSettingsPage(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "file:") return false;
    return path.resolve(fileURLToPath(url)) === path.resolve(path.join(__dirname, "settings.html"));
  } catch (_error) {
    return false;
  }
}

function openSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 660,
    height: 620,
    parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
    modal: false,
    show: true,
    autoHideMenuBar: true,
    backgroundColor: "#03140b",
    title: "إعدادات البرنامج",
    icon: path.join(__dirname, "build", "icon.ico"),
    webPreferences: {
      preload: path.join(__dirname, "settings-preload.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      devTools: false
    }
  });
  settingsWindow.removeMenu();
  settingsWindow.on("closed", () => {
    settingsWindow = null;
  });
  void settingsWindow.loadFile(path.join(__dirname, "settings.html")).catch((error) => {
    writeLog(`Settings screen failed to open: ${error && error.message ? error.message : error}`);
  });
}

ipcMain.handle("bartika:settings-get", (event) => {
  if (!isSettingsPage(event.sender.getURL())) return { ok: false, error: "untrusted page" };
  return {
    ok: true,
    appUrl: appSettings.origin,
    originSource: appSettings.originSource,
    tokenState: appSettings.tokenState,
    tokenMasked: settings.maskToken(appSettings.syncToken),
    defaultOrigin: settings.DEFAULT_ORIGIN,
    encryptionAvailable: Boolean(encryptSecret("probe"))
  };
});

ipcMain.handle("bartika:settings-save", (event, values) => {
  if (!isSettingsPage(event.sender.getURL())) return { ok: false, error: "untrusted page" };
  const result = settings.save(
    settingsDir(),
    { appUrl: values && values.appUrl, syncToken: values && values.syncToken },
    { encrypt: encryptSecret }
  );
  writeLog(result.ok ? `Settings saved: ${result.origin}` : `Settings save refused: ${result.error}`);
  if (result.ok) loadAppSettings();
  return result;
});

ipcMain.on("bartika:settings-close", (event) => {
  if (!isSettingsPage(event.sender.getURL())) return;
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();
});

// The hosted app may ask for the settings screen, so the shop can reach it from inside the program.
ipcMain.on("bartika:open-settings", (event) => {
  if (!isTrustedPage(event.sender.getURL())) return;
  openSettingsWindow();
});

app.setAppUserModelId("com.bartika.jeans.desktop");

// Legacy Windows 7 machines commonly have unsupported/unstable GPU drivers, so the app runs on
// Chromium's software path. This is the single supported switch for that; the extra
// --disable-gpu-compositing / --disable-gpu-rasterization flags were removed because on Windows 10
// they force a compositor that leaves the window painted solid black.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");

process.on("uncaughtException", (error) => {
  writeLog(`Uncaught exception: ${error && error.stack ? error.stack : error}`);
  if (!mainWindow || mainWindow.isDestroyed()) reportFatal("خطأ غير متوقع أثناء التشغيل", error);
});

process.on("unhandledRejection", (reason) => {
  writeLog(`Unhandled promise rejection: ${reason && reason.stack ? reason.stack : reason}`);
});

app.whenReady().then(() => {
  initializeDiagnostics();
  loadAppSettings();
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });

  app.on("child-process-gone", (_event, details) => {
    writeLog(`Child process exited: ${JSON.stringify(details)}`);
  });

  try {
    createMainWindow();
  } catch (error) {
    reportFatal("تعذر فتح نافذة البرنامج", error);
    app.quit();
    return;
  }

  if (process.argv.includes("--settings")) openSettingsWindow();

  // Daily report: check shortly after start, then every 30 minutes (needs the admin to be signed in).
  setTimeout(() => void autoRun(writeLog), 90 * 1000);
  setInterval(() => void autoRun(writeLog), 30 * 60 * 1000);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
}).catch((error) => {
  writeLog(`Application initialization failed: ${error && error.stack ? error.stack : error}`);
  reportFatal("تعذر تشغيل البرنامج", error);
  app.quit();
});

app.on("window-all-closed", () => {
  clearRemoteLoadTimer();
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  clearRemoteLoadTimer();
  writeLog("Application is closing");
});
