/* eslint-disable @typescript-eslint/no-require-imports -- Electron preload is CommonJS. */
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

// The settings screen is the only page that may read or write the app's own settings.
contextBridge.exposeInMainWorld("bartikaSettings", {
  get: () => ipcRenderer.invoke("bartika:settings-get"),
  save: (values) => ipcRenderer.invoke("bartika:settings-save", values),
  close: () => ipcRenderer.send("bartika:settings-close")
});
