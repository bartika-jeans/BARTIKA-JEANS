/* eslint-disable @typescript-eslint/no-require-imports -- Electron preload is CommonJS. */
"use strict";

const { contextBridge, ipcRenderer, webFrame } = require("electron");

// The silent-print bridge belongs to the shop's own pages: the hosted app, and the offline POS
// that ships inside the app. The bundled POS is a file:// page, and it is exactly where the app
// lands when the site is unreachable or answering an error, so it needs printing too.
const HOSTED = location.protocol === "https:" && location.hostname === "bartika-jeans.vercel.app";
const BUNDLED = location.protocol === "file:";

if (HOSTED || BUNDLED) {
  contextBridge.exposeInMainWorld("bartikaDesktop", {
    print: () => ipcRenderer.send("bartika:print"),
    notify: (title, body) => ipcRenderer.send("bartika:notify", String(title || ""), String(body || "")),
    saveDailyReport: (day) => ipcRenderer.invoke("bartika:save-report", String(day)),
    openSettings: () => ipcRenderer.send("bartika:open-settings")
  });
  // Replace window.print() in the page so receipts print without a dialog.
  void webFrame.executeJavaScript(
    "(function(){var native=window.print;window.print=function(){" +
      "try{window.bartikaDesktop.print();}catch(e){native.call(window);}};})();"
  );
}
