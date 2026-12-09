// ═══════════════════════════════
// TRAY - the system tray icon, "close to tray", and the quick search popup
// (Windows and Linux)
//
// The unlocked books only ever live in the main window's page. When "Close to
// system tray" is on, that window is hidden rather than closed, and the popup
// (a second, much more limited window) asks it for what it needs by way of this
// file:
//
//   popup  --search / copy-->  main process  --tray:request-->  main window
//   popup  <----results------  main process  <--tray:response--  main window
//
// The popup is never sent a secret value. For a copy, the value goes from the
// main window to this process, which puts it on the clipboard itself.
// ═══════════════════════════════

const CONFIG_KEY = 'closeToTray';
const SUPPORTED_PLATFORMS = ['win32', 'linux'];
const POPUP_SIZE = { width: 360, height: 460 };
const POPUP_MARGIN = 8;
// Clicking the tray icon while the popup is open first takes focus away from the
// popup (which hides it) and then reports the click. A click that arrives this
// soon after that means "close it", not "open it again".
const REOPEN_GUARD_MS = 300;
const REQUEST_TIMEOUT_MS = 5000;

const WATCHER_NAME = 'org.kde.StatusNotifierWatcher';
const DBUS_QUERIES = [
  ['gdbus', ['call', '--session', '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus',
    '--method', 'org.freedesktop.DBus.NameHasOwner', WATCHER_NAME]],
  ['dbus-send', ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus',
    'org.freedesktop.DBus.NameHasOwner', 'string:' + WATCHER_NAME]],
];

// Is a StatusNotifierItem tray running? Resolves true, false, or null if there is
// no way to tell.
function queryStatusNotifierWatcher(execFile, queries = DBUS_QUERIES) {
  if (!queries.length) return Promise.resolve(null);
  const [[command, args], ...rest] = queries;

  return new Promise((resolve) => {
    execFile(command, args, { timeout: 1500 }, (err, stdout) => {
      const match = !err && /\b(true|false)\b/.exec(String(stdout));
      resolve(match ? match[1] === 'true' : queryStatusNotifierWatcher(execFile, rest));
    });
  });
}

function isWaylandSession(env) {
  return env.XDG_SESSION_TYPE === 'wayland' || !!env.WAYLAND_DISPLAY;
}

// True only when we're confident a tray icon would be invisible, so that closing
// the window must not hide it. Stock GNOME is the common case. Other X11 desktops
// without a StatusNotifierItem tray may still have the older kind (which Electron
// falls back to, and which can't be detected from here), so they get the benefit
// of the doubt. Launching the app again always brings the window back.
function isTrayHostMissing({ platform, env, hasWatcher }) {
  if (platform !== 'linux' || hasWatcher !== false) return false;
  return isWaylandSession(env) || /gnome/i.test(env.XDG_CURRENT_DESKTOP || '');
}

// Where to put the popup, fully inside the screen's work area: next to the anchor
// (the tray icon or the mouse pointer) if there is one. Otherwise in the right-hand
// corner beside the panel or taskbar, which shows up as the part of the screen
// missing from the work area.
function popupPosition({ anchor, workArea, screenBounds, size, platform }) {
  const minX = workArea.x + POPUP_MARGIN;
  const minY = workArea.y + POPUP_MARGIN;
  const maxX = workArea.x + workArea.width - size.width - POPUP_MARGIN;
  const maxY = workArea.y + workArea.height - size.height - POPUP_MARGIN;

  const above = workArea.y - screenBounds.y;
  const below = screenBounds.y + screenBounds.height - (workArea.y + workArea.height);
  const panelAtBottom = below > above || (below === above && platform === 'win32');

  let x = maxX;
  let y = panelAtBottom ? maxY : minY;

  if (anchor) {
    const lowerHalf = anchor.y + anchor.height / 2 > workArea.y + workArea.height / 2;
    x = anchor.x + anchor.width / 2 - size.width / 2;
    y = lowerHalf ? anchor.y - size.height - POPUP_MARGIN : anchor.y + anchor.height + POPUP_MARGIN;
  }

  return {
    x: Math.round(Math.max(minX, Math.min(maxX, x))),
    y: Math.round(Math.max(minY, Math.min(maxY, y))),
  };
}

function createTrayController({
  app,
  Tray,
  Menu,
  BrowserWindow,
  ipcMain,
  screen,
  getMainWindow,
  getConfig,
  setConfig,
  copyValue, // (text, clearAfterSeconds) puts text on the clipboard
  iconPath,
  popupFile,
  popupPreload,
  execFile,
  platform = process.platform,
  env = process.env,
  now = Date.now,
  log = () => {},
}) {
  const supported = SUPPORTED_PLATFORMS.includes(platform);

  let tray = null;
  let popup = null;
  let popupLoaded = null;
  let popupHadFocus = false;
  let popupWanted = false; // false again if it was dismissed while still loading
  let blurHiddenAt = 0;
  let quitting = false;
  let closePending = false;
  let nextRequestId = 1;
  const pending = new Map(); // request id -> resolve

  const isEnabled = () => supported && getConfig()[CONFIG_KEY] !== false;

  const alive = (win) => (win && !win.isDestroyed() ? win : null);
  const mainWin = () => alive(getMainWindow());

  async function hostMissing() {
    if (platform !== 'linux') return false;
    const hasWatcher = await queryStatusNotifierWatcher(execFile);
    return isTrayHostMissing({ platform, env, hasWatcher });
  }

  async function describe() {
    const enabled = isEnabled();
    return { supported, enabled, hostMissing: supported ? await hostMissing() : false };
  }

  // ── Main window ───────────────────────────────────────────────────

  function showMain() {
    const win = mainWin();
    hidePopup();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  // Called for every main window as it's created
  function attachMainWindow(win) {
    win.on('close', (event) => {
      if (quitting || !isEnabled() || !tray) return; // a normal close

      event.preventDefault();
      if (closePending) return;
      closePending = true;

      hostMissing().then((missing) => {
        closePending = false;
        if (win.isDestroyed()) return;
        if (missing) {
          log('no system tray found, quitting instead of hiding');
          app.quit();
        } else {
          win.hide();
        }
      });
    });

    // A hidden popup still counts as an open window, and would keep the app
    // running with nothing on screen
    win.on('closed', destroyPopup);
  }

  // ── Popup ─────────────────────────────────────────────────────────

  function createPopup() {
    const win = new BrowserWindow({
      ...POPUP_SIZE,
      show: false,
      frame: false,
      resizable: false,
      maximizable: false,
      minimizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      title: 'Password Vault Search',
      icon: iconPath,
      backgroundColor: '#151518',
      webPreferences: {
        preload: popupPreload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });

    win.setMenu(null);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => event.preventDefault());

    win.on('focus', () => { popupHadFocus = true; });
    win.on('blur', () => {
      // Only once it has actually had focus: some window managers report a blur
      // as the window appears
      if (!popupHadFocus || !win.isVisible()) return;
      blurHiddenAt = now();
      hidePopup();
    });
    // Alt+F4 and friends put it away; it keeps what was typed
    win.on('close', (event) => {
      if (quitting) return;
      event.preventDefault();
      hidePopup();
    });

    popup = win;
    popupLoaded = win.loadFile(popupFile).catch((err) => log("couldn't load the popup", err));
  }

  function destroyPopup() {
    const win = alive(popup);
    popup = null;
    popupLoaded = null;
    popupWanted = false;
    if (win) win.destroy();
  }

  function hidePopup() {
    popupWanted = false;
    const win = alive(popup);
    if (!win || !win.isVisible()) return;
    win.hide();
    win.webContents.send('popup:hidden');
  }

  // The icon's rectangle, or failing that the mouse pointer (Windows). Linux
  // reports no icon position, and the pointer position Electron gives for it is
  // stale after a click on a panel, so there it goes by the screen layout alone.
  function findAnchor(bounds) {
    if (platform !== 'win32') return null;
    const usable = (r) => (r && r.width > 0 && r.height > 0 ? r : null);
    const icon = usable(bounds) || usable(tray && tray.getBounds());
    if (icon) return icon;
    const point = screen.getCursorScreenPoint();
    return point && (point.x || point.y) ? { x: point.x, y: point.y, width: 0, height: 0 } : null;
  }

  async function showPopup(bounds) {
    if (!mainWin()) return;
    if (!alive(popup)) createPopup();

    const anchor = findAnchor(bounds); // read now, before the pointer moves on
    const win = popup;
    popupWanted = true;

    await popupLoaded;
    if (win.isDestroyed() || !popupWanted) return;

    const display = anchor ? screen.getDisplayNearestPoint({ x: Math.round(anchor.x), y: Math.round(anchor.y) }) : screen.getPrimaryDisplay();
    const { x, y } = popupPosition({ anchor, workArea: display.workArea, screenBounds: display.bounds, size: POPUP_SIZE, platform });

    popupHadFocus = false;
    // Size too: Windows can rescale a window that moves between displays
    win.setBounds({ x, y, ...POPUP_SIZE });
    win.show();
    win.focus();
    win.webContents.send('popup:shown');
  }

  function togglePopup(bounds) {
    if (alive(popup) && popup.isVisible()) {
      hidePopup();
      return;
    }
    if (now() - blurHiddenAt < REOPEN_GUARD_MS) return;
    showPopup(bounds);
  }

  function clearPopup() {
    const win = alive(popup);
    if (win) win.webContents.send('popup:clear');
  }

  function lockAll() {
    const win = mainWin();
    if (win) win.webContents.send('tray:lock-all');
    clearPopup();
  }

  // ── Tray icon ─────────────────────────────────────────────────────

  function createTray() {
    if (tray || !isEnabled()) return;

    try {
      tray = new Tray(iconPath);
    } catch (err) {
      log("couldn't create the tray icon", err);
      return;
    }

    tray.setToolTip('Password Vault');
    // Right-click shows this. Some Linux desktops (GNOME's AppIndicator
    // extension, for one) show it for a left click too, which is why "Show Popup"
    // has to be in it.
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open App', click: showMain },
      { label: 'Show Popup', click: () => showPopup() },
      { label: 'Lock All Books', click: lockAll },
      { type: 'separator' },
      { label: 'Close Password Vault', click: () => app.quit() },
    ]));
    tray.on('click', (_event, bounds) => togglePopup(bounds));
    // Windows only. The second click of a double-click takes focus from the popup,
    // which would otherwise just flash and vanish.
    tray.on('double-click', (_event, bounds) => showPopup(bounds));
  }

  function destroyTray() {
    destroyPopup();
    if (tray) tray.destroy();
    tray = null;
  }

  function setEnabled(value) {
    if (!supported) return;
    setConfig(CONFIG_KEY, !!value);
    if (value) createTray();
    else destroyTray();
  }

  // ── Talking to the two windows ────────────────────────────────────

  function askMainWindow(type, payload) {
    const win = mainWin();
    if (!win) return Promise.resolve(null);

    return new Promise((resolve) => {
      const id = nextRequestId++;
      const timer = setTimeout(() => finish(null), REQUEST_TIMEOUT_MS);
      function finish(result) {
        clearTimeout(timer);
        pending.delete(id);
        resolve(result);
      }
      pending.set(id, finish);
      win.webContents.send('tray:request', { id, type, payload });
    });
  }

  function registerIpc() {
    // Each channel is only honoured from the window it is meant for
    const fromMain = (event) => !!mainWin() && event.sender === mainWin().webContents;
    const fromPopup = (event) => !!alive(popup) && event.sender === popup.webContents;

    ipcMain.handle('tray:get-settings', (event) => (fromMain(event) ? describe() : null));
    ipcMain.handle('tray:set-close-to-tray', (event, value) => {
      if (!fromMain(event)) return null;
      setEnabled(value === true);
      return describe();
    });
    ipcMain.on('tray:response', (event, id, result) => {
      if (fromMain(event) && pending.has(id)) pending.get(id)(result);
    });
    ipcMain.on('tray:vault-cleared', (event) => {
      if (fromMain(event)) clearPopup();
    });

    ipcMain.handle('popup:search', (event, query) => (
      fromPopup(event) ? askMainWindow('search', { query: String(query) }) : null
    ));
    ipcMain.handle('popup:copy', async (event, ref) => {
      if (!fromPopup(event)) return null;
      const found = await askMainWindow('copy', ref);
      if (!found || !found.ok) return { ok: false };
      copyValue(String(found.value), found.clearSeconds);
      return { ok: true, clearSeconds: found.clearSeconds };
    });
    ipcMain.on('popup:hide', (event) => { if (fromPopup(event)) hidePopup(); });
    ipcMain.on('popup:open-app', (event) => { if (fromPopup(event)) showMain(); });
  }

  function start() {
    registerIpc();
    app.on('before-quit', () => { quitting = true; });
    createTray();
  }

  return { start, attachMainWindow, hidePopup, showPopup, togglePopup, setEnabled, describe };
}

module.exports = {
  POPUP_SIZE,
  REOPEN_GUARD_MS,
  queryStatusNotifierWatcher,
  isTrayHostMissing,
  popupPosition,
  createTrayController,
};
