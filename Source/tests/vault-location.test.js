const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createVaultLocation, isIgnoredFolder, VAULT_FOLDER_NAME } = require('../vault-location');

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
  assert.deepEqual(result, { path: path.join(documents, VAULT_FOLDER_NAME), existed: false });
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
  assert.deepEqual(location.createIn(parent), { path: path.join(parent, VAULT_FOLDER_NAME), existed: false });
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

  const single = path.join(root, 'single');
  touch(single, 'Banking.txt');
  assert.equal(location.describe(single).state, 'vault');

  const encrypted = path.join(root, 'encrypted');
  touch(encrypted, 'vault.enc');
  assert.equal(location.describe(encrypted).state, 'vault');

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
