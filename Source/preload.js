const { contextBridge, ipcRenderer, shell, clipboard } = require('electron');
const fs = require('fs');
const path = require('path');
const { writeFileAtomic } = require('./fs-atomic');

const packageJsonPath = path.join(__dirname, 'package.json');
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));

contextBridge.exposeInMainWorld('electronAPI', {
  openExternal: (url) => shell.openExternal(url),
  getAppVersion: () => packageJson.version || 'unknown',
  // Config & Path exposed to the frontend
  /** Where "create automatically" will put the vault folder (Documents/Password Vault), and whether
   *  one is already there (exists) and is the vault folder in use right now (inUse) */
  getAutoVaultInfo: () => ipcRenderer.invoke('get-auto-vault-info'),
  /** Create the vault folder in Documents. Resolves to { path, existed } or { error } */
  createDefaultVault: () => ipcRenderer.invoke('create-default-vault'),
  /** Create a "Password Vault" folder inside parentDir. Resolves to { path, existed } or { error } */
  createVaultFolderIn: (parentDir) => ipcRenderer.invoke('create-vault-folder-in', String(parentDir || '')),
  /** Show the vault folder in the system file manager. Resolves to {} or { error } */
  openVaultFolder: () => ipcRenderer.invoke('open-vault-folder'),
  /** What a folder looks like: { state: 'empty' | 'vault' | 'unrecognised' } or null if unreadable */
  describeFolder: (dir) => ipcRenderer.invoke('describe-folder', String(dir || '')),
  getDefaultPath: () => ipcRenderer.invoke('get-default-path'),
  setDefaultPath: (targetPath) => ipcRenderer.invoke('set-default-path', targetPath),
  
  scanVaultStructure: (vaultPath) => ipcRenderer.invoke('scan-vault-structure', vaultPath),

    // On-demand file reads
    readBookFiles: (bookPath)  => ipcRenderer.invoke('read-book-files', bookPath),
    readVaultFiles: (vaultPath) => ipcRenderer.invoke('read-vault-files', vaultPath),

  // Clipboard
  /**
   * Put text on the system clipboard. This uses Electron's native clipboard, which
   * needs no browser permission, so the page is never granted any (and can't read
   * the clipboard back). navigator.clipboard can't be used for this: Electron asks
   * for its "clipboard-read" permission even to WRITE.
   */
  copyText: (text) => { clipboard.writeText(String(text)); },

  // Security
  /** Ask where to save a book's recovery file. Resolves to { path }, { canceled } or { error } */
  chooseRecoveryPath: (bookName, bookFolder) => ipcRenderer.invoke('choose-recovery-path', String(bookName), String(bookFolder)),

  /** Ask the main process to empty the clipboard after `seconds`, if it still holds `text` */
  scheduleClipboardClear: (text, seconds) => ipcRenderer.invoke('schedule-clipboard-clear', String(text), Number(seconds)),

  // System tray (see tray.js)
  getTraySettings: () => ipcRenderer.invoke('tray:get-settings'),
  setCloseToTray: (enabled) => ipcRenderer.invoke('tray:set-close-to-tray', !!enabled),

  /** Answer the tray popup's searches and copies: handler(type, payload) resolves to the reply */
  onTrayRequest: (handler) => {
    if (typeof handler !== 'function') return;
    ipcRenderer.on('tray:request', async (_event, request) => {
      let result = null;
      try { result = await handler(request.type, request.payload); }
      catch (e) { console.error('tray request failed', e); }
      ipcRenderer.send('tray:response', request.id, result);
    });
  },

  /** "Lock All Books" was chosen in the tray menu */
  onTrayLockAll: (cb) => {
    if (typeof cb === 'function') ipcRenderer.on('tray:lock-all', () => cb());
  },

  /** Tell the popup that something was locked or closed, so it drops what it's showing */
  notifyVaultCleared: () => ipcRenderer.send('tray:vault-cleared'),

  /** Be told when the computer is locked or goes to sleep (cb receives the reason) */
  onSystemLock: (cb) => {
    if (typeof cb === 'function') ipcRenderer.on('system-lock', (_event, reason) => cb(String(reason)));
  },
});

contextBridge.exposeInMainWorld('vault', {
  /** Open a native folder-picker dialog; resolves to a path string or null if cancelled */
  openFolder: () => ipcRenderer.invoke('open-folder'),

  /**
   * Read a directory synchronously.
   * Returns plain { name, isFile, isDirectory } objects — NOT Dirent instances.
   * Dirent class methods are stripped when values cross the contextBridge.
   */
  readDir: (folderPath) => fs.readdirSync(folderPath, { withFileTypes: true }).map(e => ({
    name: e.name,
    // resolved to boolean here, in the Node context
    isFile: e.isFile(),
    // resolved to boolean here, in the Node context
    isDirectory: e.isDirectory(),  
  })),

  /** Read a text file synchronously */
  readFile: (p) => fs.readFileSync(p, 'utf8'),

  /**
   * Write a text file. Crash-safe: the new contents are written to a temp file
   * and renamed over the destination, so a failed write never damages the
   * existing file. opts: { exclusive } fail if the file already exists.
   */
  writeFile: (p, data, opts) => writeFileAtomic(p, String(data), opts),

  /**
   * Write a binary file (accepts Uint8Array / Buffer), crash-safe like writeFile.
   * opts: { exclusive } fail if it already exists, { backup } keep the previous
   * version as <file>.bak.
   */
  writeFileBin: (p, buf, opts) => writeFileAtomic(p, Buffer.from(buf), opts),

  /** Read a binary file synchronously; returns a Buffer */
  readFileBin: (p) => fs.readFileSync(p),

  /**
   * Create a directory. Deliberately NOT recursive: it fails with EEXIST if the
   * folder is already there, so creating a "new" book can never silently reuse
   * (and then overwrite files in) an existing one.
   */
  mkdir: (p) => fs.mkdirSync(p),

  /** Delete a file */
  deleteFile: (p) => fs.unlinkSync(p),

  /** Remove an EMPTY directory (fails if anything is still inside it) */
  rmdir: (p) => fs.rmdirSync(p),

  /** Rename / move a file or directory */
  rename: (oldP, newP) => fs.renameSync(oldP, newP),

  /** Return true if the path exists */
  exists: (p) => fs.existsSync(p),

  /** Join path segments using the OS separator */
  joinPath: (...args) => path.join(...args),

  /** Return the last segment of a path (i.e. the folder/file name) */
  basename: (p) => path.basename(p),
});

// In-place updates (see updater.js). The main process owns the whole process; this only lets the page
// read the current state, ask for the next step, and hear when the state changes.
contextBridge.exposeInMainWorld('vaultUpdater', {
  getState: () => ipcRenderer.invoke('updater:get-state'),
  check: () => ipcRenderer.invoke('updater:check'),
  download: () => ipcRenderer.invoke('updater:download'),
  install: () => ipcRenderer.invoke('updater:install'),
  onStateChange: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on('updater:state-changed', listener);
    return () => ipcRenderer.removeListener('updater:state-changed', listener);
  },
});
