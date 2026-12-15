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
  'starterLockPwConfirm', 'starterLockStrBar', 'starterLockStrLabel', 'starterLockInfo', 'starterLockContinue', 'starterLockClose'];

function loadDialog({ defaultBookEncrypted = false } = {}) {
  const els = Object.fromEntries(IDS.map((id) => [id, el()]));
  const sandbox = {
    console, setTimeout,
    document: { getElementById: (id) => els[id] },
    window: { focus() {} },
    getAppSettings: () => ({ defaultBookEncrypted }),
    wirePwToggle: () => {},
    updatePwStrength: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(read('modals/starter-lock.js'), sandbox);
  return { ask: (name) => sandbox.window.askLockStarterBook(name), els };
}

const type = (input, value) => { input.value = value; input.fire('input'); };

// ── the "Lock this Password Book?" dialog ──────────────────────────────────

test('the dialog opens unlocked by default and names the book', () => {
  const { ask, els } = loadDialog();
  ask('Passwords');
  assert.equal(els.starterLockOverlay.classList.contains('open'), true);
  assert.match(els.starterLockLead.textContent, /“Passwords”/);
  assert.equal(els.starterLockToggle.checked, false);
  assert.equal(els.starterLockFields.classList.contains('show'), false);
  assert.equal(els.starterLockContinue.disabled, false);
});

test('Continue with locking off leaves the book unlocked', async () => {
  const { ask, els } = loadDialog();
  const answer = ask('Passwords');
  els.starterLockContinue.fire('click');
  assert.equal(await answer, null);
  assert.equal(els.starterLockOverlay.classList.contains('open'), false);
});

test('turning locking on shows the password fields and needs a valid, matching password', async () => {
  const { ask, els } = loadDialog();
  const answer = ask('Passwords');

  els.starterLockToggle.checked = true;
  els.starterLockToggle.fire('change');
  assert.equal(els.starterLockFields.classList.contains('show'), true);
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
  assert.equal(await answer, 'long-enough-1');
});

test('a disabled Continue does nothing', async () => {
  const { ask, els } = loadDialog();
  const answer = ask('Passwords');
  els.starterLockToggle.checked = true;
  els.starterLockToggle.fire('change');
  els.starterLockContinue.fire('click');
  assert.equal(els.starterLockOverlay.classList.contains('open'), true);

  els.starterLockClose.fire('click');
  assert.equal(await answer, null);
});

test('closing the dialog, or clicking outside it, means do not lock', async () => {
  for (const close of [(e) => e.starterLockClose.fire('click'), (e) => e.starterLockOverlay.fire('click')]) {
    const { ask, els } = loadDialog();
    const answer = ask('Passwords');
    els.starterLockToggle.checked = true;
    els.starterLockToggle.fire('change');
    type(els.starterLockPw, 'long-enough-1');
    type(els.starterLockPwConfirm, 'long-enough-1');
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
  els.starterLockToggle.checked = true;
  els.starterLockToggle.fire('change');
  type(els.starterLockPw, 'long-enough-1');
  type(els.starterLockPwConfirm, 'long-enough-1');
  els.starterLockContinue.fire('click');
  await answer;
  assert.equal(els.starterLockPw.value, '');
  assert.equal(els.starterLockPwConfirm.value, '');

  answer = ask('Other');
  assert.equal(els.starterLockPw.value, '');
  els.starterLockClose.fire('click');
  await answer;
});

test('"Encrypt new books by default" is the starting position of the switch', () => {
  const { ask, els } = loadDialog({ defaultBookEncrypted: true });
  ask('Passwords');
  assert.equal(els.starterLockToggle.checked, true);
  assert.equal(els.starterLockFields.classList.contains('show'), true);
  assert.equal(els.starterLockContinue.disabled, true, 'a password is still needed');
});

test('Enter in a password field continues once the form is valid', async () => {
  const { ask, els } = loadDialog();
  const answer = ask('Passwords');
  els.starterLockToggle.checked = true;
  els.starterLockToggle.fire('change');
  type(els.starterLockPw, 'long-enough-1');
  els.starterLockPwConfirm.fire('keydown', { key: 'Enter' });
  assert.equal(els.starterLockOverlay.classList.contains('open'), true, 'not valid yet: Enter does nothing');

  type(els.starterLockPwConfirm, 'long-enough-1');
  els.starterLockPwConfirm.fire('keydown', { key: 'Enter' });
  assert.equal(await answer, 'long-enough-1');
});

test('a second question while one is open leaves its book unlocked and keeps the first', async () => {
  const { ask, els } = loadDialog();
  const first = ask('Passwords');
  assert.equal(await ask('Other'), null);
  assert.equal(els.starterLockOverlay.classList.contains('open'), true);
  els.starterLockContinue.fire('click');
  assert.equal(await first, null);
});

// ── the create flows (vault-folder.js) ─────────────────────────────────────

function loadFolderFlows({ create, lockAnswer = null, encryptFails = false, books = { Passwords: {} } }) {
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
    askLockStarterBook: async (name) => { calls.push(['ask', name]); return lockAnswer; },
    doEncryptBook: async (name, pw) => {
      calls.push(['encrypt', name, pw]);
      if (encryptFails) throw new Error('disk is full.');
    },
  };
  vm.createContext(sandbox);
  vm.runInContext(read('vault/vault-folder.js'), sandbox);
  return { sandbox, calls };
}

const fresh = { path: '/docs/Password Vault', existed: false, starterBook: 'Passwords', starterCollection: 'My Passwords.txt' };
const names = (calls) => calls.map((c) => c[0]);
const lastToast = (calls) => calls.filter((c) => c[0] === 'toast').pop()[1];

test('creating automatically asks about locking, then locks the starter book once the vault has loaded', async () => {
  const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: 'secret-pw-1' });
  assert.equal(await sandbox.createVaultFolderAutomatically(), true);

  assert.deepEqual(calls.find((c) => c[0] === 'ask'), ['ask', 'Passwords']);
  assert.deepEqual(calls.find((c) => c[0] === 'encrypt'), ['encrypt', 'Passwords', 'secret-pw-1']);
  assert.ok(names(calls).indexOf('ask') < names(calls).indexOf('setDefaultPath'), 'asked before the vault is switched to');
  assert.ok(names(calls).indexOf('load') < names(calls).indexOf('encrypt'), 'locked after the book exists in the app');
  assert.match(lastToast(calls), /locked “Passwords” book ready/);
});

test('answering "don\'t lock" leaves the starter book as it was created', async () => {
  const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: null });
  await sandbox.createVaultFolderAutomatically();

  assert.equal(names(calls).includes('encrypt'), false);
  assert.match(lastToast(calls), /with a “Passwords” book ready/);
  assert.doesNotMatch(lastToast(calls), /locked/);
});

test('picking a location asks the same question and locks the same way', async () => {
  const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: 'secret-pw-1' });
  assert.equal(await sandbox.createVaultFolderAtChosenLocation(), true);

  assert.deepEqual(calls.find((c) => c[0] === 'encrypt'), ['encrypt', 'Passwords', 'secret-pw-1']);
  assert.match(lastToast(calls), /locked “Passwords” book ready/);
});

test('reusing an existing folder creates no book, so nothing is asked or locked', async () => {
  const reused = { path: '/docs/Password Vault', existed: true };
  for (const flow of ['createVaultFolderAutomatically', 'createVaultFolderAtChosenLocation']) {
    const { sandbox, calls } = loadFolderFlows({ create: reused, lockAnswer: 'secret-pw-1' });
    await sandbox[flow]();
    assert.equal(names(calls).includes('ask'), false, flow);
    assert.equal(names(calls).includes('encrypt'), false, flow);
  }
});

test('if locking fails the vault is still set up, and the person is told how to lock it later', async () => {
  const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: 'secret-pw-1', encryptFails: true });
  assert.equal(await sandbox.createVaultFolderAutomatically(), true);

  assert.ok(names(calls).includes('setDefaultPath'));
  const toast = lastToast(calls);
  assert.match(toast, /could not be locked/);
  assert.match(toast, /disk is full\./);
  assert.match(toast, /Edit/);
  assert.doesNotMatch(toast, /locked “Passwords” book ready/);
});

test('the starter book is only locked when it actually loaded', async () => {
  const { sandbox, calls } = loadFolderFlows({ create: fresh, lockAnswer: 'secret-pw-1', books: {} });
  await sandbox.createVaultFolderAutomatically();
  assert.equal(names(calls).includes('encrypt'), false);
});
