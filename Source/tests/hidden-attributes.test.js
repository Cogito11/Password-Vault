const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sandbox = { console };
vm.createContext(sandbox);
for (const file of ['core/utils.js', 'storage/vault-io.js', 'vault/quick-search.js']) {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript', file), 'utf8'), sandbox);
}
const { buildFileText, parseFile, isSecretAttr, entryMatchesSearch, quickSearch } = sandbox;

const plain = (x) => JSON.parse(JSON.stringify(x));
const entry = (...attrs) => ({ name: 'Mail', attrs });

test('a chosen setting beats the guess from the name, which applies otherwise', () => {
  assert.equal(isSecretAttr({ key: 'Password' }), true);
  assert.equal(isSecretAttr({ key: 'Password', secret: false }), false);
  assert.equal(isSecretAttr({ key: 'Nickname' }), false);
  assert.equal(isSecretAttr({ key: 'Nickname', secret: true }), true);
});

test('choices are written as tags and read back', () => {
  const entries = [entry(
    { key: 'Recovery email', val: 'a@b.c', secret: true },
    { key: 'PIN hint', val: 'moved', secret: false },
    { key: 'Password', val: 'pw' },
    { key: 'Notes: private', val: 'one\ntwo', secret: true }
  )];
  const text = buildFileText(entries);
  assert.match(text, /^ {4}\[hidden\] Recovery email: a@b\.c$/m);
  assert.match(text, /^ {4}\[shown\] PIN hint: moved$/m);
  assert.match(text, /^ {4}Password: pw$/m);
  assert.deepEqual(plain(parseFile(text)), entries);
});

test('names that look like tags, or merely start with a bracket, are kept as they are', () => {
  const entries = [entry(
    { key: '[hidden] not a tag', val: '1' },
    { key: '[shown]', val: '2' },
    { key: '[hidden] both', val: '3', secret: false },
    { key: '[Work] Email', val: '4' },
    { key: '\\[hidden] backslash', val: '5' }
  )];
  const text = buildFileText(entries);
  assert.match(text, /^ {4}\[Work\] Email: 4$/m);
  assert.deepEqual(plain(parseFile(text)), entries);
});

test('a file without tags parses exactly as before', () => {
  const text = 'Mail (2 attributes)\n    Password: pw\n    [Work] Email: x\n\nEnd';
  assert.deepEqual(plain(parseFile(text)), [entry({ key: 'Password', val: 'pw' }, { key: '[Work] Email', val: 'x' })]);
});

test('search and the tray popup follow the choice', () => {
  const e = entry({ key: 'Nickname', val: 'zebra', secret: true }, { key: 'Password', val: 'giraffe', secret: false });
  assert.equal(entryMatchesSearch(e, 'zebra'), false);
  assert.equal(entryMatchesSearch(e, 'giraffe'), true);

  const books = [{ name: 'Work', collections: { 'A.txt': [e] } }];
  assert.equal(quickSearch(books, 'zebra').total, 0);
  const attrs = plain(quickSearch(books, 'giraffe').matches[0].attrs);
  assert.deepEqual(attrs, [
    { key: 'Nickname', secret: true, preview: '' },
    { key: 'Password', secret: false, preview: 'giraffe' }
  ]);
});
