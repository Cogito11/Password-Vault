const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript', file), 'utf8');

// ── a tiny fake DOM element: enough for the dialog's own wiring ────────────

function el() {
  const handlers = {};
  const classes = new Set();
  return {
    value: '', checked: false, disabled: false, textContent: '', style: {},
    classList: {
      add: (c) => classes.add(c),
      remove: (c) => classes.delete(c),
      toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)),
      contains: (c) => classes.has(c),
    },
    focus() {},
    click() { this.fire('click'); },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    fire(type, props = {}) {
      const event = { target: this, preventDefault() {}, ...props };
      (handlers[type] || []).forEach((fn) => fn.call(this, event));
    },
  };
}

const IDS = ['starterLockOverlay', 'starterLockLead', 'starterLockToggle', 'starterLockFields', 'starterLockPw',
  'starterLockPwConfirm', 'starterLockStrBar', 'starterLockStrLabel', 'starterLockRecovery', 'starterLockInfo',
  'starterLockContinue', 'starterLockClose'];

// `choose` stands in for the save dialog: it gets called with (bookName, vaultFolder) and answers
// { path }, { canceled: true } or { error }
function loadDialog({ defaultBookEncrypted = false, choose } = {}) {
  const els = Object.fromEntries(IDS.map((id) => [id, el()]));
  const chosen = [];
  const sandbox = {
    console, setTimeout,
    document: { getElementById: (id) => els[id] },
    window: {
      focus() {},
      electronAPI: { chooseRecoveryPath: async (...args) => { chosen.push(args); return choose ? choose(...args) : { canceled: true }; } },
    },
    getAppSettings: () => ({ defaultBookEncrypted }),
    wirePwToggle: () => {},
    updatePwStrength: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(read('modals/starter-lock.js'), sandbox);
  return { ask: (name, vault = '/vault') => sandbox.window.askLockStarterBook(name, vault), els, chosen };
}

// Fill in a valid, matching password
function fillPassword(els, pw = 'long-enough-1') {
  type(els.starterLockPw, pw);
  type(els.starterLockPwConfirm, pw);
}

// Objects made inside the sandbox have the sandbox's Object prototype; compare them as plain ones
const plain = (x) => (x ? { ...x } : x);

// Let the dialog's async click handler finish
const settled = () => new Promise((r) => setImmediate(r));

const type = (input, value) => { input.value = value; input.fire('input'); };

// ── the "Lock this Password Book?" dialog ──────────────────────────────────

test('the dialog opens with locking switched on and the recovery file off, and names the book', () => {
  const { ask, els } = loadDialog();
  ask('Passwords');
  assert.equal(els.starterLockOverlay.classList.contains('open'), true);
  assert.match(els.starterLockLead.textContent, /“Passwords”/);
  assert.equal(els.starterLockToggle.checked, true);
  assert.equal(els.starterLockFields.classList.contains('show'), true);
  assert.equal(els.starterLockRecovery.checked, false);
  assert.equal(els.starterLockContinue.disabled, true, 'a password is needed first');
});

test('locking starts on whatever "Encrypt new books by default" says', () => {
  for (const defaultBookEncrypted of [false, true]) {
    const { ask, els } = loadDialog({ defaultBookEncrypted });
    ask('Passwords');
    assert.equal(els.starterLockToggle.checked, true, 'default setting ' + defaultBookEncrypted);
  }
});

test('switching locking off leaves the book unlocked', async () => {
  const { ask, els } = loadDialog();
  const answer = ask('Passwords');
  els.starterLockToggle.checked = false;
  els.starterLockToggle.fire('change');
  assert.equal(els.starterLockFields.classList.contains('show'), false);
  assert.equal(els.starterLockContinue.disabled, false);

  els.starterLockContinue.fire('click');
  assert.equal(await answer, null);
  assert.equal(els.starterLockOverlay.classList.contains('open'), false);
});

test('locking needs a valid, matching password before Continue is enabled', async () => {
  const { ask, els } = loadDialog();
  const answer = ask('Passwords');
  assert.equal(els.starterLockContinue.disabled, true, 'empty password');

  type(els.starterLockPw, 'abc');
  assert.equal(els.starterLockContinue.disabled, true, 'too short');
  assert.match(els.starterLockInfo.textContent, /too short/i);

  type(els.starterLockPw, 'long-enough-1');
  assert.equal(els.starterLockContinue.disabled, true, 'not confirmed yet');

  type(els.starterLockPwConfirm, 'something-else');
  assert.equal(els.starterLockContinue.disabled, true, 'mismatch');
  assert.match(els.starterLockInfo.textContent, /do not match/i);

  type(els.starterLockPwConfirm, 'long-enough-1');
  assert.equal(els.starterLockContinue.disabled, false);

  els.starterLockContinue.fire('click');
  await settled();
  assert.deepEqual(plain(await answer), { password: 'long-enough-1', recoveryPath: null });
});

test('a disabled Continue does nothing', async () => {
  const { ask, els } = loadDialog();
  const answer = ask('Passwords');
  els.starterLockContinue.fire('click');
  await settled();
  assert.equal(els.starterLockOverlay.classList.contains('open'), true);

  els.starterLockClose.fire('click');
  assert.equal(await answer, null);
});

test('closing the dialog, or clicking outside it, means do not lock', async () => {
  for (const close of [(e) => e.starterLockClose.fire('click'), (e) => e.starterLockOverlay.fire('click')]) {
    const { ask, els } = loadDialog();
    const answer = ask('Passwords');
    fillPassword(els);
    els.starterLockRecovery.checked = true;
    els.starterLockRecovery.fire('change');
    close(els);
    assert.equal(await answer, null, 'a typed password must not be used when the dialog is dismissed');
  }
});

test('clicking inside the dialog does not dismiss it', () => {
  const { ask, els } = loadDialog();
  ask('Passwords');
  els.starterLockOverlay.fire('click', { target: els.starterLockFields });
  assert.equal(els.starterLockOverlay.classList.contains('open'), true);
});

test('nothing typed is kept after the dialog closes, and it reopens clean', async () => {
  const { ask, els } = loadDialog();
  let answer = ask('Passwords');
  fillPassword(els);
  els.starterLockRecovery.checked = true;
  els.starterLockRecovery.fire('change');
  els.starterLockClose.fire('click');
  await answer;
  assert.equal(els.starterLockPw.value, '');
  assert.equal(els.starterLockPwConfirm.value, '');

  answer = ask('Other');
  assert.equal(els.starterLockPw.value, '');
  assert.equal(els.starterLockRecovery.checked, false, 'the recovery file is off again');
  assert.equal(els.starterLockToggle.checked, true, 'locking is on again');
  els.starterLockClose.fire('click');
  await answer;
});

test('Enter in a password field continues once the form is valid', async () => {
  const { ask, els } = loadDialog();
  const answer = ask('Passwords');
  type(els.starterLockPw, 'long-enough-1');
  els.starterLockPwConfirm.fire('keydown', { key: 'Enter' });
  await settled();
  assert.equal(els.starterLockOverlay.classList.contains('open'), true, 'not valid yet: Enter does nothing');

  type(els.starterLockPwConfirm, 'long-enough-1');
  els.starterLockPwConfirm.fire('keydown', { key: 'Enter' });
  await settled();
  assert.deepEqual(plain(await answer), { password: 'long-enough-1', recoveryPath: null });
});

test('a second question while one is open leaves its book unlocked and keeps the first', async () => {
  const { ask, els } = loadDialog();
  const first = ask('Passwords');
  assert.equal(await ask('Other'), null);
  assert.equal(els.starterLockOverlay.classList.contains('open'), true);
  els.starterLockClose.fire('click');
  assert.equal(await first, null);
});

// ── the recovery file option ───────────────────────────────────────────────

test('with the recovery file on, Continue asks where to save it, outside the new vault folder', async () => {
  const { ask, els, chosen } = loadDialog({ choose: async () => ({ path: '/safe/Passwords.pvrecovery' }) });
  const answer = ask('Passwords', '/docs/Password Vault');
  fillPassword(els);
  els.starterLockRecovery.checked = true;
  els.starterLockRecovery.fire('change');
  assert.match(els.starterLockInfo.textContent, /where to save the recovery file/i);

  els.starterLockContinue.fire('click');
  assert.deepEqual(plain(await answer), { password: 'long-enough-1', recoveryPath: '/safe/Passwords.pvrecovery' });
  assert.deepEqual(chosen, [['Passwords', '/docs/Password Vault']]);
  assert.equal(els.starterLockOverlay.classList.contains('open'), false);
});

test('without the recovery file nothing is asked about where to save', async () => {
  const { ask, els, chosen } = loadDialog();
  const answer = ask('Passwords');
  fillPassword(els);
  els.starterLockContinue.fire('click');
  await answer;
  assert.deepEqual(chosen, []);
});

test('cancelling the save dialog keeps the dialog open, with everything that was typed', async () => {
  let call = 0;
  const { ask, els, chosen } = loadDialog({ choose: async () => (++call === 1 ? { canceled: true } : { path: '/safe/p.pvrecovery' }) });
  const answer = ask('Passwords');
  fillPassword(els);
  els.starterLockRecovery.checked = true;
  els.starterLockRecovery.fire('change');

  els.starterLockContinue.fire('click');
  await settled();
  assert.equal(els.starterLockOverlay.classList.contains('open'), true);
  assert.equal(els.starterLockPw.value, 'long-enough-1');
  assert.equal(els.starterLockRecovery.checked, true);
  assert.equal(els.starterLockContinue.disabled, false, 'can try again');

  els.starterLockContinue.fire('click');
  assert.deepEqual(plain(await answer), { password: 'long-enough-1', recoveryPath: '/safe/p.pvrecovery' });
  assert.equal(chosen.length, 2);
});

test('a place that is not allowed is explained, and the dialog stays open', async () => {
  const { ask, els } = loadDialog({ choose: async () => ({ error: 'Save the recovery file somewhere outside your vault folder.' }) });
  const answer = ask('Passwords');
  fillPassword(els);
  els.starterLockRecovery.checked = true;
  els.starterLockRecovery.fire('change');

  els.starterLockContinue.fire('click');
  await settled();
  assert.equal(els.starterLockOverlay.classList.contains('open'), true);
  assert.match(els.starterLockInfo.textContent, /outside your vault folder/);
  assert.equal(els.starterLockInfo.style.color, '#e05555');
  assert.equal(els.starterLockContinue.disabled, false);

  // Turning the recovery file off continues without it
  els.starterLockRecovery.checked = false;
  els.starterLockRecovery.fire('change');
  assert.equal(els.starterLockInfo.style.color, '', 'the error is cleared once the form changes');
  els.starterLockContinue.fire('click');
  assert.deepEqual(plain(await answer), { password: 'long-enough-1', recoveryPath: null });
});

test('the recovery file belongs to a locked book: with locking off it is ignored', async () => {
  const { ask, els, chosen } = loadDialog();
  const answer = ask('Passwords');
  els.starterLockRecovery.checked = true;
  els.starterLockRecovery.fire('change');
  els.starterLockToggle.checked = false;
  els.starterLockToggle.fire('change');

  els.starterLockContinue.fire('click');
  assert.equal(await answer, null);
  assert.deepEqual(chosen, []);
});

test('the dialog cannot be dismissed while the save dialog is open', async () => {
  let release;
  const { ask, els } = loadDialog({ choose: () => new Promise((r) => { release = r; }) });
  const answer = ask('Passwords');
  fillPassword(els);
  els.starterLockRecovery.checked = true;
  els.starterLockRecovery.fire('change');

  els.starterLockContinue.fire('click');
  els.starterLockClose.fire('click');
  els.starterLockOverlay.fire('click');
  assert.equal(els.starterLockOverlay.classList.contains('open'), true);

  release({ path: '/safe/p.pvrecovery' });
  assert.deepEqual(plain(await answer), { password: 'long-enough-1', recoveryPath: '/safe/p.pvrecovery' });
});

// ── the create flows (vault-folder.js) ─────────────────────────────────────

function loadFolderFlows({ create, lockAnswer = null, encryptFails = false, recoveryFails = false, books = { Passwords: {} } }) {
  const calls = [];
  const sandbox = {
    console,
    document: { getElementById: () => el() },
    rightEmptyChooseBtn: el(),
    refreshVaultFolderSettings: () => {},
    activeBookName: 'Passwords',
    bookHandles: books,
    collList: {},
    window: {
      vault: { openFolder: async () => '/parent' },
      electronAPI: {
        getAutoVaultInfo: async () => ({ inUse: false }),
        createDefaultVault: async () => create,
        createVaultFolderIn: async () => create,
        setDefaultPath: async (p) => calls.push(['setDefaultPath', p]),
      },
    },
    anyBookUnlocked: () => false,
    saveLastBook: (...a) => calls.push(['saveLastBook', ...a]),
    resetVaultState: () => {},
    setNoFolderState: () => {},
    closeFolderSetupModal: () => calls.push(['closeSetup']),
    loadFromElectronPath: async () => calls.push(['load']),
    findByData: () => ({}),
    openCollection: () => calls.push(['openCollection']),
    showToast: (m) => calls.push(['toast', m]),
    askLockStarterBook: async (...args) => { calls.push(['ask', ...args]); return lockAnswer; },
    doEncryptBook: async (name, pw) => {
      calls.push(['encrypt', name, pw]);
      if (encryptFails) throw new Error('disk is full');
    },
    doSetRecoveryKey: async (name, pw, savePath) => {
      calls.push(['recovery', name, pw, savePath]);
      if (recoveryFails) throw new Error('That folder is read-only.');
      return savePath;
    },
    reportRecoveryFileName: (...a) => calls.push(['report', ...a]),
  };
  vm.createContext(sandbox);
  vm.runInContext(read('vault/vault-folder.js'), sandbox);
  return { sandbox, calls };
}

const fresh = { path: '/docs/Password Vault', existed: false, starterBook: 'Passwords', starterCollection: 'My Passwords.txt' };
const lockOnly = { password: 'secret-pw-1', recoveryPath: null };
const lockWithRecovery = { password: 'secret-pw-1', recoveryPath: '/safe/Passwords.pvrecovery' };
const names = (calls) => calls.map((c) => c[0]);
const lastToast = (calls) => calls.filter((c) => c[0] === 'toast').pop()[1];

test('creating automatically asks about locking, then locks the starter book once the vault has loaded', async () => {
  const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: lockOnly });
  assert.equal(await sandbox.createVaultFolderAutomatically(), true);

  assert.deepEqual(calls.find((c) => c[0] === 'ask'), ['ask', 'Passwords', '/docs/Password Vault']);
  assert.deepEqual(calls.find((c) => c[0] === 'encrypt'), ['encrypt', 'Passwords', 'secret-pw-1']);
  assert.ok(names(calls).indexOf('ask') < names(calls).indexOf('setDefaultPath'), 'asked before the vault is switched to');
  assert.ok(names(calls).indexOf('load') < names(calls).indexOf('encrypt'), 'locked after the book exists in the app');
  assert.equal(names(calls).includes('recovery'), false, 'no recovery file unless asked for');
  assert.match(lastToast(calls), /locked “Passwords” book ready$/);
});

test('answering "don\'t lock" leaves the starter book as it was created', async () => {
  const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: null });
  await sandbox.createVaultFolderAutomatically();

  assert.equal(names(calls).includes('encrypt'), false);
  assert.match(lastToast(calls), /with a “Passwords” book ready/);
  assert.doesNotMatch(lastToast(calls), /locked/);
});

test('picking a location asks the same question and locks the same way', async () => {
  const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: lockOnly });
  assert.equal(await sandbox.createVaultFolderAtChosenLocation(), true);

  assert.deepEqual(calls.find((c) => c[0] === 'encrypt'), ['encrypt', 'Passwords', 'secret-pw-1']);
  assert.match(lastToast(calls), /locked “Passwords” book ready/);
});

test('a recovery file is created after the book is locked, with the same password and the chosen path', async () => {
  for (const flow of ['createVaultFolderAutomatically', 'createVaultFolderAtChosenLocation']) {
    const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: lockWithRecovery });
    await sandbox[flow]();

    assert.deepEqual(calls.find((c) => c[0] === 'recovery'), ['recovery', 'Passwords', 'secret-pw-1', '/safe/Passwords.pvrecovery'], flow);
    assert.ok(names(calls).indexOf('encrypt') < names(calls).indexOf('recovery'), 'the book must be encrypted first');
    assert.deepEqual(calls.find((c) => c[0] === 'report'), ['report', '/safe/Passwords.pvrecovery', '/safe/Passwords.pvrecovery']);
    assert.match(lastToast(calls), /locked “Passwords” book ready and a recovery file saved/);
  }
});

test('reusing an existing folder creates no book, so nothing is asked or locked', async () => {
  const reused = { path: '/docs/Password Vault', existed: true };
  for (const flow of ['createVaultFolderAutomatically', 'createVaultFolderAtChosenLocation']) {
    const { sandbox, calls } = loadFolderFlows({ create: reused, lockAnswer: lockWithRecovery });
    await sandbox[flow]();
    assert.equal(names(calls).includes('ask'), false, flow);
    assert.equal(names(calls).includes('encrypt'), false, flow);
    assert.equal(names(calls).includes('recovery'), false, flow);
  }
});

test('if locking fails the vault is still set up, and the person is told how to lock it later', async () => {
  const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: lockWithRecovery, encryptFails: true });
  assert.equal(await sandbox.createVaultFolderAutomatically(), true);

  assert.ok(names(calls).includes('setDefaultPath'));
  assert.equal(names(calls).includes('recovery'), false, 'no recovery file for a book that is not locked');
  const toast = lastToast(calls);
  assert.match(toast, /could not be locked: disk is full\. You can lock it from Edit\./);
  assert.doesNotMatch(toast, /locked “Passwords” book ready/);
});

test('if only the recovery file fails, the book stays locked and the message says what is missing', async () => {
  const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: lockWithRecovery, recoveryFails: true });
  assert.equal(await sandbox.createVaultFolderAtChosenLocation(), true);

  assert.ok(names(calls).includes('encrypt'));
  const toast = lastToast(calls);
  assert.match(toast, /“Passwords” is locked, but its recovery file could not be saved: That folder is read-only\. You can create one from Edit\./);
  assert.equal(names(calls).includes('report'), false);
});

test('the starter book is only locked when it actually loaded', async () => {
  const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: lockWithRecovery, books: {} });
  await sandbox.createVaultFolderAutomatically();
  assert.equal(names(calls).includes('encrypt'), false);
  assert.equal(names(calls).includes('recovery'), false);
});
