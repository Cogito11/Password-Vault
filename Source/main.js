const { app, BrowserWindow, ipcMain, dialog, session, clipboard, powerMonitor, Tray, Menu, screen, shell } = require('electron');
const { execFile } = require('child_process');
const fs   = require('fs');
const path = require('path');
const { writeFileAtomic } = require('./fs-atomic');
const { createUpdater, registerUpdaterIpc } = require('./updater');
const { createTrayController } = require('./tray');
const { createVaultLocation, isIgnoredFolder, checkRecoveryPath } = require('./vault-location');

const configPath = path.join(app.getPath('userData'), 'vault-config.json');

let _config = null;

function getIconPath() {
  const base = path.join(__dirname, 'PasswordVault/assets/logos');
  switch (process.platform) {
    case 'win32': return path.join(base, 'Password Vault Logo.ico');
    case 'linux': return path.join(base, 'icons', '256x256.png');
    case 'darwin': return path.join(base, 'Password Vault Logo.icns');
    default: return path.join(base, 'Password Vault Logo.png');
  }
}

function getConfig() {
  if (_config) return _config;

  let raw = null;
  try { raw = fs.readFileSync(configPath, 'utf8'); }
  catch (e) { /* no config yet, that's fine */ }

  if (raw === null) {
    _config = {};
    return _config;
  }

  try {
    const parsed = JSON.parse(raw);
    _config = (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) ? parsed : {};
  } catch (e) {
    // The file exists but is unreadable. Keep a copy instead of silently
    // starting over (the next save would otherwise overwrite it for good).
    try { fs.copyFileSync(configPath, configPath + '.corrupt'); } catch (_) { /* best effort */ }
    _config = {};
  }

  return _config;
}

function setConfig(key, val) {
  const conf = getConfig();
  conf[key] = val;
  writeFileAtomic(configPath, JSON.stringify(conf));
}

let mainWindow = null;
let trayController = null;

// ── Single instance ─────────────────────────────────────────────────
// Only one copy of the app may run at a time. Two windows open on the same vault
// would each write their own idea of its contents, and whichever saved last would
// silently overwrite the other's changes. Launching the app again instead brings
// the window that's already running to the front.
const hasInstanceLock = app.requestSingleInstanceLock();

if (!hasInstanceLock) {
  app.quit();
}

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

// Browser permissions the page may use (see the handlers in app.whenReady below).
// None: copying goes through the native clipboard in preload.js, file access goes
// through the Node bridge, and neither involves a browser permission. (Electron
// asks for "clipboard-read" even when a page only WRITES with navigator.clipboard,
// so allowing the browser clipboard API would also let the page read the clipboard.)
const ALLOWED_PERMISSIONS = new Set([]);

// ── Clipboard clearing ──────────────────────────────────────────────
// After a value is copied (and the user has turned this on), the clipboard is
// emptied again after a delay, but only if it still holds that same text, so
// something the user copied afterwards is never wiped. This lives here rather
// than in the page so it survives a page reload and can be flushed on quit.
let clipboardTimer = null;
let clipboardPending = null;

function runClipboardClear() {
  clearTimeout(clipboardTimer);
  clipboardTimer = null;

  if (clipboardPending !== null) {
    try {
      if (clipboard.readText() === clipboardPending) clipboard.clear();
    } catch (e) { /* clipboard unavailable, nothing to do */ }
  }

  clipboardPending = null;
}

function scheduleClipboardClear(text, seconds) {
  if (typeof text !== 'string' || !text) return false;

  const secs = Math.min(600, Math.max(1, Math.round(Number(seconds)) || 30));

  clearTimeout(clipboardTimer);
  clipboardPending = text;
  clipboardTimer = setTimeout(runClipboardClear, secs * 1000);
  return true;
}

// Tell the page the computer was locked or is going to sleep (it decides what to do)
function notifySystemLock(reason) {
  runClipboardClear(); // leaving the computer: don't leave a copied password behind
  if (trayController) trayController.hidePopup();
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('system-lock', reason);
}

// In-place updates (see updater.js). Created once the app is ready so electron-updater is only
// loaded when it will actually be used, and never in a dev run or a build that can't update itself.
// Nothing here talks to the network: that only happens when the person clicks "Check for update".
function setupUpdater() {
  const updater = createUpdater({
    app,
    BrowserWindow,
    loadAutoUpdater: () => require('electron-updater').autoUpdater,
    log: (...args) => console.error('[updater]', ...args),
  });
  registerUpdaterIpc({ ipcMain, updater });
}

// Tray icon, "close to tray" and the quick search popup (see tray.js)
function setupTray() {
  trayController = createTrayController({
    app,
    Tray,
    Menu,
    BrowserWindow,
    ipcMain,
    screen,
    execFile,
    getMainWindow: () => mainWindow,
    getConfig,
    setConfig,
    copyValue: (text, clearAfterSeconds) => {
      clipboard.writeText(text);
      if (clearAfterSeconds) scheduleClipboardClear(text, clearAfterSeconds);
    },
    // A PNG on both platforms, which reads reliably from inside app.asar
    iconPath: path.join(__dirname, 'PasswordVault/assets/logos/icons/32x32.png'),
    popupFile: path.join(__dirname, 'PasswordVault/popup.html'),
    popupPreload: path.join(__dirname, 'popup-preload.js'),
    log: (...args) => console.error('[tray]', ...args),
  });
  trayController.start();
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,

    // Minimum size
    minWidth: 380,
    minHeight: 350,

    title: "Password Vault",
    icon: getIconPath(),
    autoHideMenuBar: true,
    backgroundColor: '#1a1a1a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      sandbox: false
    },
  });

  mainWindow = win;
  win.on('closed', () => { if (mainWindow === win) mainWindow = null; });
  trayController.attachMainWindow(win);

  win.once('ready-to-show', () => {
    win.show();
  });

  win.loadFile('PasswordVault/index.html');
}

app.whenReady().then(() => {
  // A second copy is on its way out (see above); don't build anything for it
  if (!hasInstanceLock) return;

  ipcMain.handle('schedule-clipboard-clear', (_event, text, seconds) => scheduleClipboardClear(text, seconds));

  setupUpdater(); // registers its IPC handlers before the window asks for them

  // 'lock-screen' is only emitted on Windows and macOS; 'suspend' on all platforms
  powerMonitor.on('lock-screen', () => notifySystemLock('lock-screen'));
  powerMonitor.on('suspend', () => notifySystemLock('suspend'));

  // Only the permissions the app actually uses are granted (see ALLOWED_PERMISSIONS).
  // Everything else (camera, microphone, location, notifications, ...) is refused:
  // the app has no use for them, and "allow everything" would hand them to any page
  // that ever got loaded into the window.
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
    return ALLOWED_PERMISSIONS.has(permission);
  });

  ipcMain.handle('get-default-path', () => {
    return getConfig().defaultVaultPath || null;
  });

  ipcMain.handle('set-default-path', (event, targetPath) => {
    setConfig('defaultVaultPath', targetPath);
  });

  // Creating the vault folder. None of these remember it as THE vault folder: the page
  // does that (set-default-path) once it has checked it can use the folder, so
  // cancelling part way never leaves the config pointing somewhere new.
  const vaultLocation = createVaultLocation({ app, fs, shell });

  // Turns a thrown error into { error } so the page gets a readable message
  const attempt = (fn) => {
    try { return fn(); }
    catch (e) { return { error: (e && e.message) || 'Something went wrong.' }; }
  };

  ipcMain.handle('get-auto-vault-info', () => vaultLocation.autoInfo(getConfig().defaultVaultPath));
  ipcMain.handle('create-default-vault', () => attempt(() => vaultLocation.createAutomatically()));
  ipcMain.handle('create-vault-folder-in', (event, parentDir) => attempt(() => vaultLocation.createIn(parentDir)));
  ipcMain.handle('describe-folder', (event, dir) => vaultLocation.describe(dir));

  // Show the vault folder in the system file manager. Always the folder saved in the config,
  // never a path from the page, so this can only ever open the vault folder.
  ipcMain.handle('open-vault-folder', () => vaultLocation.openFolder(getConfig().defaultVaultPath));

  ipcMain.handle('open-folder', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    return result.canceled ? null : result.filePaths[0];
  });

  // Where to save a book's recovery file. Only picks the place: the page writes the file.
  ipcMain.handle('choose-recovery-path', async (event, bookName, bookFolder) => {
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender), {
      title: 'Save recovery file',
      // Not Documents: the default vault folder is in there, so they'd be copied together
      defaultPath: path.join(app.getPath('home'), path.basename(String(bookName)) + '.pvrecovery'),
      filters: [{ name: 'Password Vault recovery file', extensions: ['pvrecovery'] }],
    });
    if (result.canceled || !result.filePath) return { canceled: true };

    return checkRecoveryPath(result.filePath, [getConfig().defaultVaultPath, String(bookFolder || '')], { fs });
  });

  // Fast launch scan, structure only, no file contents
  ipcMain.handle('scan-vault-structure', async (event, vaultPath) => {
    if (!vaultPath || !fs.existsSync(vaultPath)) return null;

    const name = path.basename(vaultPath);
    const entries = fs.readdirSync(vaultPath, { withFileTypes: true });

    const subBooks = [];
    const hasTxt = [];
    let hasEnc = false;

    for (const entry of entries) {
      if (entry.isDirectory()) 
      {
        if (isIgnoredFolder(entry.name)) continue;

        const bookPath = path.join(vaultPath, entry.name);
        const isEncrypted = fs.existsSync(path.join(bookPath, 'vault.enc'));
        subBooks.push({ name: entry.name, path: bookPath, isEncrypted });
      } 
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.txt')) 
      {
        hasTxt.push(entry.name);
      } 
      else if (entry.isFile() && entry.name.toLowerCase().endsWith('.enc')) 
      {
        hasEnc = true;
      }
    }

    return { name, path: vaultPath, subBooks, hasTxt, hasEnc };
  });

  // On-demand file read — only called when user opens a book/collection
  ipcMain.handle('read-book-files', async (event, bookPath) => {
    const entries  = await fs.promises.readdir(bookPath, { withFileTypes: true });
    const txtFiles = await Promise.all(
      entries
        .filter(e => e.isFile() && e.name.toLowerCase().endsWith('.txt'))
        .map(async e => ({
          name: e.name,
          text: await fs.promises.readFile(path.join(bookPath, e.name), 'utf8')
        }))
    );
    return txtFiles;
  });

  // On-demand single-book flat .txt read (for single-book vaults)
  ipcMain.handle('read-vault-files', async (event, vaultPath) => {
    const entries  = await fs.promises.readdir(vaultPath, { withFileTypes: true });
    const txtFiles = await Promise.all(
      entries
        .filter(e => e.isFile() && e.name.toLowerCase().endsWith('.txt'))
        .map(async e => ({
          name: e.name,
          text: await fs.promises.readFile(path.join(vaultPath, e.name), 'utf8')
        }))
    );
    return txtFiles;
  });
  
  setupTray();
  createWindow();
});

// Don't leave a copied value on the clipboard just because the app was closed
app.on('before-quit', runClipboardClear);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
