const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const plain = (x) => JSON.parse(JSON.stringify(x));
const entry = (name, attrs) => ({ name, attrs: Object.entries(attrs).map(([key, val]) => ({ key, val })) });

// quick-search.js with the real secret-field detection, and stand-ins for the app state around it
function load(state = {}) {
  const sandbox = {
    bookHandles: {}, collections: {}, isMultiBookMode: true, activeBookName: null,
    idleChecks: 0,
    checkIdle() { sandbox.idleChecks++; },
    noteActivity() {},
    getAppSettings: () => ({ theme: 'classic', clearClipboardEnabled: true, clearClipboardSeconds: 30 }),
    loadPlainBook: async () => {},
    ...state,
  };
  vm.createContext(sandbox);
  for (const file of ['core/utils.js', 'vault/quick-search.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript', file), 'utf8'), sandbox);
  }
  return sandbox;
}

const books = [{
  name: 'Personal',
  collections: {
    'Work.txt': [entry('GitHub', { Username: 'octo', Password: 'zebra-secret' }), entry('Old GitHub', { Username: 'cat' })],
    'Home.txt': [entry('Router', { Login: 'admin', Password: 'pw', Notes: 'github mirror\nsecond line' })],
  },
}];

test('matches are ranked by name and carry no secret values', () => {
  const { quickSearch } = load();
  const result = plain(quickSearch(books, 'github'));
  assert.deepEqual(result.matches.map((m) => m.name), ['GitHub', 'Old GitHub', 'Router']);
  assert.equal(result.entryCount, 3);
  assert.ok(!JSON.stringify(result).includes('zebra-secret'));
  assert.deepEqual(result.matches[0].attrs[1], { key: 'Password', secret: true, preview: '' });
  assert.equal(result.matches[2].attrs[2].preview, 'github mirror');
});

test('every word must match, secret values are not searched, and nothing typed lists nothing', () => {
  const { quickSearch } = load();
  assert.deepEqual(plain(quickSearch(books, 'git octo')).matches.map((m) => m.name), ['GitHub']);
  assert.equal(quickSearch(books, 'zebra').total, 0);
  assert.equal(quickSearch(books, '   ').total, 0);
  assert.equal(quickSearch(books, 'work').total, 2, 'collection names match');
});

test('results are limited but the total is still reported', () => {
  const { quickSearch } = load();
  const result = quickSearch(books, 'github', 1);
  assert.equal(result.matches.length, 1);
  assert.equal(result.total, 3);
});

test('quickResolve returns the value, or null once the reference no longer fits', () => {
  const { quickResolve } = load();
  const ref = { book: 'Personal', collection: 'Work.txt', index: 0, name: 'GitHub', attrIndex: 1, key: 'Password' };
  assert.equal(quickResolve(books, ref), 'zebra-secret');
  assert.equal(quickResolve(books, { ...ref, name: 'Other' }), null);
  assert.equal(quickResolve(books, { ...ref, key: 'Username' }), null);
  assert.equal(quickResolve(books, { ...ref, index: 9 }), null);
  assert.equal(quickResolve(books, { ...ref, collection: '__proto__' }), null);
  assert.equal(quickResolve([], ref), null);
  assert.equal(quickResolve(books, null), null);
});

test('plain books are loaded for the search; locked ones are only counted', async () => {
  const bookHandles = {
    Open: { path: '/v/Open', isEncrypted: true, isUnlocked: true, collections: { 'a.txt': [entry('Mail one', { Password: '1' })] } },
    Locked: { path: '/v/Locked', isEncrypted: true, isUnlocked: false, collections: {} },
    Plain: { path: '/v/Plain', isEncrypted: false, isUnlocked: false, collections: {} },
  };
  const loaded = [];
  const sandbox = load({
    bookHandles,
    loadPlainBook: async (name) => {
      loaded.push(name);
      bookHandles[name].collections = { 'b.txt': [entry('Mail two', { Password: '2' })] };
      bookHandles[name].isUnlocked = true;
    },
  });

  const [first, second] = await Promise.all([
    sandbox.handleTrayRequest('search', { query: 'mail' }),
    sandbox.handleTrayRequest('search', { query: 'mail' }),
  ]);

  assert.deepEqual(loaded, ['Plain'], 'read once even when searches overlap');
  assert.equal(first.total, 2);
  assert.equal(second.total, 2);
  assert.equal(first.lockedBooks, 1);
  assert.equal(first.hasVault, true);
});

test('copy checks the idle lock first and passes on the clipboard-clear setting', async () => {
  const collections = { 'a.txt': [entry('Mail', { Password: 'pw1' })] };
  const sandbox = load({
    isMultiBookMode: false,
    collections,
    bookHandles: { Solo: { path: '/v', isEncrypted: false, isUnlocked: true, collections: {} } },
  });
  const ref = { book: 'Solo', collection: 'a.txt', index: 0, name: 'Mail', attrIndex: 0, key: 'Password' };

  assert.deepEqual(plain(await sandbox.handleTrayRequest('copy', ref)), { ok: true, value: 'pw1', clearSeconds: 30 });
  assert.equal(sandbox.idleChecks, 1);

  sandbox.bookHandles.Solo.isUnlocked = false;
  assert.deepEqual(plain(await sandbox.handleTrayRequest('copy', ref)), { ok: false });
});
