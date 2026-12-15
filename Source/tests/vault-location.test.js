const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createVaultLocation, isIgnoredFolder, VAULT_FOLDER_NAME, STARTER_BOOK_NAME, STARTER_COLLECTION_FILE } = require('../vault-location');

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-location-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const documents = path.join(root, 'Documents');
  const app = { getPath: (name) => { assert.equal(name, 'documents'); return documents; } };
  return { root, documents, location: createVaultLocation({ app, fs }) };
}

const touch = (...parts) => { fs.mkdirSync(path.dirname(path.join(...parts)), { recursive: true }); fs.writeFileSync(path.join(...parts), 'x'); };

test('the automatic location is "Password Vault" inside Documents', (t) => {
  const { documents, location } = setup(t);
  assert.equal(location.autoPath(), path.join(documents, VAULT_FOLDER_NAME));
});

test('create automatically makes Documents too when it is missing', (t) => {
  const { documents, location } = setup(t);
  const result = location.createAutomatically();
  assert.deepEqual(result, { path: path.join(documents, VAULT_FOLDER_NAME), existed: false, starterBook: 'Passwords', starterCollection: 'My Passwords.txt' });
  assert.ok(fs.statSync(result.path).isDirectory());
});

test('creating again reuses the folder and leaves what is inside untouched', (t) => {
  const { documents, location } = setup(t);
  const first = location.createAutomatically();
  touch(first.path, 'Personal', 'Banking.txt');

  const second = location.createAutomatically();
  assert.equal(second.existed, true);
  assert.equal(second.path, first.path);
  assert.equal(fs.readFileSync(path.join(documents, VAULT_FOLDER_NAME, 'Personal', 'Banking.txt'), 'utf8'), 'x');
});

test('create in a chosen location puts "Password Vault" inside it', (t) => {
  const { root, location } = setup(t);
  const parent = path.join(root, 'Drive');
  fs.mkdirSync(parent);
  assert.deepEqual(location.createIn(parent), { path: path.join(parent, VAULT_FOLDER_NAME), existed: false, starterBook: 'Passwords', starterCollection: 'My Passwords.txt' });
});

test('create in refuses a missing location, a file, and a file in the way', (t) => {
  const { root, location } = setup(t);
  assert.throws(() => location.createIn(path.join(root, 'nope')), /no longer exists/);
  assert.throws(() => location.createIn(''), /No location/);
  assert.throws(() => location.createIn(undefined), /No location/);

  touch(root, 'plain.txt');
  assert.throws(() => location.createIn(path.join(root, 'plain.txt')), /not a folder/);

  touch(root, VAULT_FOLDER_NAME); // a FILE named like the folder we want to make
  assert.throws(() => location.createIn(root), /already exists/);
});

test('describe: empty, vault and unrecognised folders', (t) => {
  const { root, location } = setup(t);

  const empty = path.join(root, 'empty');
  fs.mkdirSync(empty);
  fs.mkdirSync(path.join(empty, '.hidden'));
  assert.equal(location.describe(empty).state, 'empty');

  // Books are sub-folders: collections or a vault.enc loose in the folder are not part of any book
  const loose = path.join(root, 'loose');
  touch(loose, 'Banking.txt');
  assert.equal(location.describe(loose).state, 'unrecognised');

  const looseEncrypted = path.join(root, 'loose-encrypted');
  touch(looseEncrypted, 'vault.enc');
  assert.equal(location.describe(looseEncrypted).state, 'unrecognised');

  const multi = path.join(root, 'multi');
  touch(multi, 'Work', 'vault.enc');
  touch(multi, 'Personal', 'Social.txt');
  assert.equal(location.describe(multi).state, 'vault');

  const newBooks = path.join(root, 'new-books');
  fs.mkdirSync(path.join(newBooks, 'Work'), { recursive: true });
  assert.equal(location.describe(newBooks).state, 'vault');

  const docs = path.join(root, 'docs');
  touch(docs, 'Taxes', 'return.pdf');
  touch(docs, 'Photos', 'cat.jpg');
  touch(docs, 'resume.docx');
  assert.equal(location.describe(docs).state, 'unrecognised');
});

test('describe returns null for something it cannot read', (t) => {
  const { root, location } = setup(t);
  assert.equal(location.describe(path.join(root, 'missing')), null);
  assert.equal(location.describe(''), null);
});

test('folders that are never books', () => {
  for (const n of ['.git', '$RECYCLE.BIN', 'System Volume Information', 'node_modules']) assert.equal(isIgnoredFolder(n), true, n);
  assert.equal(isIgnoredFolder('Personal'), false);
});

test('a new vault folder starts with a "Passwords" book holding a "My Passwords" collection', (t) => {
  const { documents, location } = setup(t);
  const result = location.createAutomatically();

  assert.equal(result.starterBook, 'Passwords');
  assert.equal(STARTER_BOOK_NAME, 'Passwords');
  assert.equal(STARTER_COLLECTION_FILE, 'My Passwords.txt');
  assert.deepEqual(fs.readdirSync(path.join(documents, VAULT_FOLDER_NAME)), ['Passwords']);
  assert.deepEqual(fs.readdirSync(path.join(documents, VAULT_FOLDER_NAME, 'Passwords')), ['My Passwords.txt']);
  assert.equal(fs.readFileSync(path.join(documents, VAULT_FOLDER_NAME, 'Passwords', 'My Passwords.txt'), 'utf8'), '');

  // and it now looks like a vault to the app
  assert.equal(location.describe(result.path).state, 'vault');
});

test('creating again does not add a second starter book or touch what is there', (t) => {
  const { documents, location } = setup(t);
  const first = location.createAutomatically();
  touch(first.path, 'Passwords', 'My Passwords.txt'); // overwrite with content ("x")

  const second = location.createAutomatically();
  assert.equal(second.existed, true);
  assert.equal(second.starterBook, null);
  assert.equal(second.starterCollection, null);
  assert.equal(fs.readFileSync(path.join(documents, VAULT_FOLDER_NAME, 'Passwords', 'My Passwords.txt'), 'utf8'), 'x');
  assert.deepEqual(fs.readdirSync(path.join(documents, VAULT_FOLDER_NAME)), ['Passwords']);
});

test('an existing but empty "Password Vault" folder gets the starter book', (t) => {
  const { root, location } = setup(t);
  fs.mkdirSync(path.join(root, VAULT_FOLDER_NAME));
  const result = location.createIn(root);
  assert.equal(result.existed, true);
  assert.equal(result.starterBook, 'Passwords');
});

test('an existing vault folder with anything in it is left exactly as it is', (t) => {
  const { root, location } = setup(t);
  const dir = path.join(root, VAULT_FOLDER_NAME);
  touch(dir, 'Work', 'Tools.txt');

  const result = location.createIn(root);
  assert.equal(result.starterBook, null);
  assert.deepEqual(fs.readdirSync(dir), ['Work']);

  // even if what is in it is not a vault at all
  const other = path.join(root, 'sub');
  fs.mkdirSync(other);
  touch(other, VAULT_FOLDER_NAME, 'notes.pdf');
  assert.equal(location.createIn(other).starterBook, null);
  assert.deepEqual(fs.readdirSync(path.join(other, VAULT_FOLDER_NAME)), ['notes.pdf']);
});

test('if the starter book cannot be written, the folder is still created', (t) => {
  const { root } = setup(t);
  const failing = { ...fs, writeFileSync: () => { throw new Error('disk full'); } };
  const location = createVaultLocation({ app: { getPath: () => root }, fs: failing });

  const result = location.createIn(root);
  assert.equal(result.starterBook, null);
  assert.equal(result.existed, false);
  assert.ok(fs.statSync(result.path).isDirectory());
});

test('the renderer and the main process agree on the default collection name', () => {
  const vm = require('node:vm');
  const sandbox = { console };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript/core/utils.js'), 'utf8'), sandbox);
  assert.equal(sandbox.DEFAULT_COLLECTION_FILE, STARTER_COLLECTION_FILE);
  assert.equal(STARTER_COLLECTION_FILE, 'My Passwords.txt');
});

function withShell(t, openPath) {
  const { root } = setup(t);
  const calls = [];
  const shell = { openPath: async (p) => { calls.push(p); return openPath ? openPath(p) : ''; } };
  return { root, calls, location: createVaultLocation({ app: { getPath: () => root }, fs, shell }) };
}

test('opening the vault folder hands it to the file manager', async (t) => {
  const { root, calls, location } = withShell(t);
  assert.deepEqual(await location.openFolder(root), {});
  assert.deepEqual(calls, [root]);
});

test('opening refuses anything that is not an existing folder, without calling the file manager', async (t) => {
  const { root, calls, location } = withShell(t);
  touch(root, 'plain.txt');

  assert.match((await location.openFolder(undefined)).error, /No vault folder/);
  assert.match((await location.openFolder('')).error, /No vault folder/);
  assert.match((await location.openFolder(path.join(root, 'gone'))).error, /can.t be found/);
  assert.match((await location.openFolder(path.join(root, 'plain.txt'))).error, /not a folder/);
  assert.deepEqual(calls, []);
});

test('a failure from the file manager comes back as a readable error', async (t) => {
  const { root, location } = withShell(t, () => 'No application is registered to open this folder');
  assert.deepEqual(await location.openFolder(root), { error: 'No application is registered to open this folder' });

  const throwing = withShell(t, () => { throw new Error('boom'); });
  assert.deepEqual(await throwing.location.openFolder(throwing.root), { error: 'boom' });
});

function infoSetup(t, platform = 'linux') {
  const { root, documents } = setup(t);
  const location = createVaultLocation({ app: { getPath: () => documents }, fs, platform });
  return { root, documents, location, vault: path.join(documents, VAULT_FOLDER_NAME) };
}

test('autoInfo: nothing there yet', (t) => {
  const { location, vault } = infoSetup(t);
  assert.deepEqual(location.autoInfo(null), { path: vault, exists: false, inUse: false });
});

test('autoInfo: a Password Vault folder is already there, but another folder is the vault', (t) => {
  const { root, location, vault } = infoSetup(t);
  fs.mkdirSync(vault, { recursive: true });
  assert.deepEqual(location.autoInfo(null), { path: vault, exists: true, inUse: false });
  assert.deepEqual(location.autoInfo(path.join(root, 'Elsewhere')), { path: vault, exists: true, inUse: false });
});

test('autoInfo: that folder is the vault folder in use', (t) => {
  const { location, vault } = infoSetup(t);
  fs.mkdirSync(vault, { recursive: true });
  assert.equal(location.autoInfo(vault).inUse, true);
  assert.equal(location.autoInfo(vault + path.sep).inUse, true);                       // trailing slash
  assert.equal(location.autoInfo(path.join(vault, '..', VAULT_FOLDER_NAME)).inUse, true); // ..
});

test('autoInfo: a saved path that no longer exists is not "in use"', (t) => {
  const { location, vault } = infoSetup(t);
  assert.deepEqual(location.autoInfo(vault), { path: vault, exists: false, inUse: false });
});

test('autoInfo: a file called "Password Vault" does not count as the folder', (t) => {
  const { documents, location, vault } = infoSetup(t);
  touch(documents, VAULT_FOLDER_NAME);
  assert.deepEqual(location.autoInfo(vault), { path: vault, exists: false, inUse: false });
});

test('paths compare case-insensitively on Windows and macOS only', (t) => {
  const win = infoSetup(t, 'win32').location;
  const mac = infoSetup(t, 'darwin').location;
  const linux = infoSetup(t, 'linux').location;
  assert.equal(win.samePath('/Users/Sam/Documents/Password Vault', '/users/sam/documents/password vault'), true);
  assert.equal(mac.samePath('/Users/Sam/Documents/Password Vault', '/users/sam/documents/password vault'), true);
  assert.equal(linux.samePath('/Users/Sam/Documents/Password Vault', '/users/sam/documents/password vault'), false);
  assert.equal(linux.samePath('/a/b', '/a/b/'), true);
  assert.equal(linux.samePath('/a/b', '/a/c'), false);
  assert.equal(linux.samePath(null, '/a'), false);
  assert.equal(linux.samePath('', ''), false);
});
