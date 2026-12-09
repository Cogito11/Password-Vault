const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const {
  REOPEN_GUARD_MS, POPUP_SIZE, queryStatusNotifierWatcher, isTrayHostMissing, popupPosition, createTrayController,
} = require('../tray.js');

const tick = () => new Promise((resolve) => setImmediate(resolve));

class FakeWindow extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.visible = false;
    this.destroyed = false;
    this.sent = [];
    this.webContents = Object.assign(new EventEmitter(), {
      send: (channel, ...args) => this.sent.push([channel, ...args]),
      setWindowOpenHandler: () => {},
    });
  }
  setMenu() {}
  loadFile() { return Promise.resolve(); }
  setBounds(b) { this.bounds = b; }
  show() { this.visible = true; }
  hide() { this.visible = false; }
  focus() { this.emit('focus'); }
  isVisible() { return this.visible; }
  isMinimized() { return false; }
  isDestroyed() { return this.destroyed; }
  destroy() { this.destroyed = true; this.emit('closed'); }
  // what the window's X button does
  requestClose() {
    let prevented = false;
    this.emit('close', { preventDefault: () => { prevented = true; } });
    return prevented;
  }
}

function setup({ platform = 'linux', env = {}, config = {}, watcher = true } = {}) {
  const trays = [];
  const windows = [];
  const copied = [];
  const handlers = new Map();
  const listeners = new Map();
  let time = 100000;
  let quits = 0;

  const display = { bounds: { x: 0, y: 0, width: 1280, height: 800 }, workArea: { x: 0, y: 28, width: 1280, height: 772 } };

  class FakeTray extends EventEmitter {
    constructor() { super(); this.destroyed = false; trays.push(this); }
    setToolTip() {}
    setContextMenu(menu) { this.menu = menu; }
    getBounds() { return { x: 0, y: 0, width: 0, height: 0 }; }
    destroy() { this.destroyed = true; }
  }

  const app = Object.assign(new EventEmitter(), { quit: () => { quits++; app.emit('before-quit'); } });
  const mainWindow = new FakeWindow({});

  const controller = createTrayController({
    app,
    Tray: FakeTray,
    Menu: { buildFromTemplate: (items) => items },
    BrowserWindow: class extends FakeWindow { constructor(o) { super(o); windows.push(this); } },
    ipcMain: { handle: (c, fn) => handlers.set(c, fn), on: (c, fn) => listeners.set(c, fn) },
    screen: {
      getCursorScreenPoint: () => ({ x: 900, y: 10 }),
      getDisplayNearestPoint: () => display,
      getPrimaryDisplay: () => display,
    },
    getMainWindow: () => mainWindow,
    getConfig: () => config,
    setConfig: (k, v) => { config[k] = v; },
    copyValue: (text, seconds) => copied.push([text, seconds]),
    execFile: (_cmd, _args, _opts, cb) => (watcher === null ? cb(new Error('missing')) : cb(null, `(${watcher},)`)),
    platform,
    env,
    now: () => time,
  });

  controller.start();
  controller.attachMainWindow(mainWindow);
  mainWindow.visible = true;

  return {
    controller, app, mainWindow, trays, windows, copied, handlers, listeners, config,
    quits: () => quits,
    advance: (ms) => { time += ms; },
    menu: (label) => trays[0].menu.find((i) => i.label === label).click(),
  };
}

test('close to tray is on by default: closing hides the window instead of quitting', async () => {
  const t = setup();
  assert.equal(t.trays.length, 1);
  assert.equal(t.mainWindow.requestClose(), true);
  await tick();
  assert.equal(t.mainWindow.visible, false);
  assert.equal(t.quits(), 0);
});

test('turned off: no tray icon and the window closes normally', () => {
  const t = setup({ config: { closeToTray: false } });
  assert.equal(t.trays.length, 0);
  assert.equal(t.mainWindow.requestClose(), false);
});

test('switching the setting creates and removes the tray icon and is remembered', async () => {
  const t = setup();
  const set = t.handlers.get('tray:set-close-to-tray');
  const event = { sender: t.mainWindow.webContents };

  assert.equal((await set(event, false)).enabled, false);
  assert.equal(t.config.closeToTray, false);
  assert.equal(t.trays[0].destroyed, true);
  assert.equal(t.mainWindow.requestClose(), false);

  assert.equal((await set(event, true)).enabled, true);
  assert.equal(t.trays.length, 2);
  assert.equal(t.mainWindow.requestClose(), true);
});

test('with no tray on the desktop, closing quits rather than leaving an invisible app', async () => {
  const t = setup({ env: { XDG_CURRENT_DESKTOP: 'GNOME' }, watcher: false });
  t.mainWindow.requestClose();
  await tick();
  assert.equal(t.quits(), 1);
  assert.equal(t.mainWindow.visible, true);
  assert.equal(t.mainWindow.requestClose(), false, 'quitting is not intercepted');
});

test('quitting is never turned into hiding', () => {
  const t = setup();
  t.menu('Close Password Vault');
  assert.equal(t.quits(), 1);
  assert.equal(t.mainWindow.requestClose(), false);
});

test('macOS is left as it was: no tray, nothing intercepted', async () => {
  const t = setup({ platform: 'darwin' });
  assert.equal(t.trays.length, 0);
  assert.equal(t.mainWindow.requestClose(), false);
  assert.equal((await t.controller.describe()).supported, false);
});

test('the tray menu has the expected items', () => {
  const t = setup();
  assert.deepEqual(t.trays[0].menu.filter((i) => i.label).map((i) => i.label),
    ['Open App', 'Show Popup', 'Lock All Books', 'Close Password Vault']);
  t.mainWindow.visible = false;
  t.menu('Open App');
  assert.equal(t.mainWindow.visible, true);
  t.menu('Lock All Books');
  assert.deepEqual(t.mainWindow.sent.at(-1), ['tray:lock-all']);
});

test('clicking the icon toggles one popup, which is hidden rather than destroyed', async () => {
  const t = setup();
  t.trays[0].emit('click', {}, { x: 0, y: 0, width: 0, height: 0 });
  await tick();
  const popup = t.windows[0];
  assert.equal(popup.visible, true);
  assert.equal(popup.options.webPreferences.sandbox, true);

  t.trays[0].emit('click', {});
  assert.equal(popup.visible, false);

  t.trays[0].emit('click', {});
  await tick();
  assert.equal(popup.visible, true);
  assert.equal(t.windows.length, 1, 'same window, so it keeps what was typed');
  assert.equal(popup.requestClose(), true);
  assert.equal(popup.visible, false);
});

test('a click that itself blurred the popup shut does not reopen it', async () => {
  const t = setup({ platform: 'win32' });
  t.controller.togglePopup();
  await tick();
  const popup = t.windows[0];
  popup.emit('blur');
  assert.equal(popup.visible, false);

  t.controller.togglePopup();
  await tick();
  assert.equal(popup.visible, false);

  t.advance(REOPEN_GUARD_MS + 1);
  t.controller.togglePopup();
  await tick();
  assert.equal(popup.visible, true);
});

test('closing the main window for real destroys the popup so the app can exit', async () => {
  const t = setup();
  t.controller.togglePopup();
  await tick();
  t.mainWindow.destroy();
  assert.equal(t.windows[0].destroyed, true);
});

test('search and copy are relayed through the main window; the popup never gets the value', async () => {
  const t = setup();
  t.controller.togglePopup();
  await tick();
  const popup = t.windows[0];
  const fromPopup = { sender: popup.webContents };
  const respond = (result) => {
    const [, request] = t.mainWindow.sent.at(-1);
    t.listeners.get('tray:response')({ sender: t.mainWindow.webContents }, request.id, result);
    return request;
  };

  const search = t.handlers.get('popup:search')(fromPopup, 'git');
  assert.deepEqual(respond({ matches: [] }).payload, { query: 'git' });
  assert.deepEqual(await search, { matches: [] });

  const copy = t.handlers.get('popup:copy')(fromPopup, { book: 'b' });
  respond({ ok: true, value: 'hunter2', clearSeconds: 30 });
  assert.deepEqual(await copy, { ok: true, clearSeconds: 30 });
  assert.deepEqual(t.copied, [['hunter2', 30]]);
});

test('channels are ignored when they come from the wrong window', async () => {
  const t = setup();
  t.controller.togglePopup();
  await tick();
  const fromPopup = { sender: t.windows[0].webContents };
  const fromMain = { sender: t.mainWindow.webContents };

  assert.equal(await t.handlers.get('popup:search')(fromMain, 'x'), null);
  assert.equal(await t.handlers.get('popup:copy')(fromMain, {}), null);
  assert.equal(await t.handlers.get('tray:set-close-to-tray')(fromPopup, false), null);
  assert.equal(t.config.closeToTray, undefined);
});

test('isTrayHostMissing only says so when it is confident', () => {
  const missing = (env, hasWatcher, platform = 'linux') => isTrayHostMissing({ platform, env, hasWatcher });
  assert.equal(missing({ XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }, false), true);
  assert.equal(missing({ XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'sway' }, false), true);
  assert.equal(missing({ XDG_CURRENT_DESKTOP: 'GNOME' }, true), false);
  assert.equal(missing({ XDG_CURRENT_DESKTOP: 'GNOME' }, null), false);
  assert.equal(missing({ XDG_CURRENT_DESKTOP: 'i3' }, false), false, 'may have an older style tray');
  assert.equal(missing({}, false, 'win32'), false);
});

test('the watcher query falls back to a second tool, then gives up', async () => {
  const tried = [];
  const dbusSendOnly = (cmd, _args, _opts, cb) => {
    tried.push(cmd);
    if (cmd === 'gdbus') cb(new Error('ENOENT'));
    else cb(null, 'method return\n   boolean false\n');
  };
  assert.equal(await queryStatusNotifierWatcher(dbusSendOnly), false);
  assert.deepEqual(tried, ['gdbus', 'dbus-send']);
  assert.equal(await queryStatusNotifierWatcher((_c, _a, _o, cb) => cb(new Error('no'))), null);
});

test('popupPosition stays on screen, above a bottom taskbar and below a top panel', () => {
  const screenBounds = { x: 0, y: 0, width: 1920, height: 1080 };
  const taskbarBelow = { x: 0, y: 0, width: 1920, height: 1040 };
  const panelAbove = { x: 0, y: 30, width: 1920, height: 1050 };
  const place = (anchor, workArea, platform = 'win32') => popupPosition({ anchor, workArea, screenBounds, size: POPUP_SIZE, platform });

  const bottom = place({ x: 1900, y: 1044, width: 24, height: 24 }, taskbarBelow);
  assert.deepEqual(bottom, { x: 1552, y: 572 });
  assert.equal(place({ x: 900, y: 2, width: 24, height: 24 }, panelAbove).y, 38);

  assert.deepEqual(place(null, taskbarBelow, 'linux'), { x: 1552, y: 572 });
  assert.deepEqual(place(null, panelAbove, 'linux'), { x: 1552, y: 38 });
  assert.equal(place(null, screenBounds, 'linux').y, 8, 'no reserved space: top, where most Linux trays are');
  assert.equal(place(null, screenBounds, 'win32').y, 612, 'auto-hidden Windows taskbar: bottom');
});

test('on Linux the popup goes to the panel corner, ignoring the pointer', async () => {
  const t = setup();
  t.controller.togglePopup({ x: 0, y: 0, width: 0, height: 0 });
  await tick();
  assert.deepEqual(t.windows[0].bounds, { x: 912, y: 36, ...POPUP_SIZE });
});

test('double-clicking the icon leaves the popup open', async () => {
  const t = setup({ platform: 'win32' });
  t.trays[0].emit('click', {});
  await tick();
  t.windows[0].emit('blur'); // the second mouse press lands on the taskbar
  t.trays[0].emit('double-click', {});
  await tick();
  assert.equal(t.windows[0].visible, true);
});
