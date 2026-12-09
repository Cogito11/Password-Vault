// The tray popup's whole view of the app. Unlike preload.js it has no file system
// or clipboard access: it can search, ask for a value to be copied, and dismiss itself.
const { contextBridge, ipcRenderer } = require('electron');

const listen = (channel) => (callback) => {
  ipcRenderer.on(channel, () => callback());
};

contextBridge.exposeInMainWorld('trayPopup', {
  search: (query) => ipcRenderer.invoke('popup:search', String(query)),
  copy: (ref) => ipcRenderer.invoke('popup:copy', ref),
  hide: () => ipcRenderer.send('popup:hide'),
  openApp: () => ipcRenderer.send('popup:open-app'),
  onShown: listen('popup:shown'),
  onHidden: listen('popup:hidden'),
  onClear: listen('popup:clear'),
});
