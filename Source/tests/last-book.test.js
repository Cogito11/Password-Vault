const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// db.js with a fake localStorage
function load(storage) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript/storage/db.js'), 'utf8');
  const sandbox = { console, localStorage: storage, indexedDB: { open() { return { result: {} }; } } };
  sandbox.global = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);
  return sandbox;
}

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
    removeItem: (k) => { delete data[k]; },
  };
}

const VAULT = '/home/me/Documents/Password Vault';

test('nothing is remembered to start with', () => {
  const s = load(memoryStorage());
  assert.equal(s.getLastBook(VAULT), null);
});

test('a saved book comes back for the same vault folder', () => {
  const s = load(memoryStorage());
  s.saveLastBook(VAULT, 'Work');
  assert.equal(s.getLastBook(VAULT), 'Work');
  s.saveLastBook(VAULT, 'Personal');
  assert.equal(s.getLastBook(VAULT), 'Personal');
});

test('a book remembered for one vault folder is not offered for another', () => {
  const s = load(memoryStorage());
  s.saveLastBook(VAULT, 'Work');
  assert.equal(s.getLastBook('/mnt/usb/Password Vault'), null);
  assert.equal(s.getLastBook(null), null);
  assert.equal(s.getLastBook(''), null);
});

test('only the folder and book name are stored, nothing secret', () => {
  const storage = memoryStorage();
  load(storage).saveLastBook(VAULT, 'Work');
  assert.deepEqual(JSON.parse(storage.data.pwvault_last_book), { vaultPath: VAULT, bookName: 'Work' });
});

test('empty values are ignored rather than stored', () => {
  const storage = memoryStorage();
  const s = load(storage);
  s.saveLastBook(VAULT, '');
  s.saveLastBook('', 'Work');
  s.saveLastBook(null, null);
  assert.equal('pwvault_last_book' in storage.data, false);
});

test('deleting the remembered book forgets it, deleting another does not', () => {
  const s = load(memoryStorage());
  s.saveLastBook(VAULT, 'Work');
  s.forgetLastBook(VAULT, 'Personal');
  assert.equal(s.getLastBook(VAULT), 'Work');
  s.forgetLastBook('/somewhere/else', 'Work');
  assert.equal(s.getLastBook(VAULT), 'Work');
  s.forgetLastBook(VAULT, 'Work');
  assert.equal(s.getLastBook(VAULT), null);
});

test('renaming the remembered book follows the new name, renaming another does not', () => {
  const s = load(memoryStorage());
  s.saveLastBook(VAULT, 'Work');
  s.renameLastBook(VAULT, 'Personal', 'Home');
  assert.equal(s.getLastBook(VAULT), 'Work');
  s.renameLastBook(VAULT, 'Work', 'Office');
  assert.equal(s.getLastBook(VAULT), 'Office');
});

test('clearing forgets everything', () => {
  const s = load(memoryStorage());
  s.saveLastBook(VAULT, 'Work');
  s.clearLastBook();
  assert.equal(s.getLastBook(VAULT), null);
});

test('damaged or unexpected stored values are treated as nothing remembered', () => {
  for (const bad of ['{not json', 'null', '"Work"', '{"vaultPath":1,"bookName":"Work"}', '{"vaultPath":"/x","bookName":""}', '[]']) {
    const s = load(memoryStorage({ pwvault_last_book: bad }));
    assert.equal(s.getLastBook('/x'), null, bad);
  }
});

test('a storage that throws never breaks the app', () => {
  const broken = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('full'); },
    removeItem() { throw new Error('blocked'); },
  };
  const s = load(broken);
  assert.doesNotThrow(() => s.saveLastBook(VAULT, 'Work'));
  assert.equal(s.getLastBook(VAULT), null);
  assert.doesNotThrow(() => s.clearLastBook());
  assert.doesNotThrow(() => s.forgetLastBook(VAULT, 'Work'));
  assert.doesNotThrow(() => s.renameLastBook(VAULT, 'Work', 'Office'));
});
