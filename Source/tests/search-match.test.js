const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript/core/utils.js'), 'utf8'), sandbox);
const { entryMatchesSearch } = sandbox;

const entry = {
  name: 'Fastmail',
  attrs: [
    { key: 'Username', val: 'sam@example.com' },
    { key: 'Password', val: 'Hunter2-correct-horse' },
    { key: 'Website', val: 'https://app.fastmail.com' },
    { key: 'Recovery codes', val: '4821 9937 0012' },
  ],
};

test('matches the entry name, field names and visible values', () => {
  assert.equal(entryMatchesSearch(entry, 'fastm'), true);   // name
  assert.equal(entryMatchesSearch(entry, 'userna'), true);  // field name
  assert.equal(entryMatchesSearch(entry, 'sam@'), true);    // visible value
  assert.equal(entryMatchesSearch(entry, 'app.fast'), true);
});

test('field names of hidden fields still match, since they are shown on screen', () => {
  assert.equal(entryMatchesSearch(entry, 'password'), true);
  assert.equal(entryMatchesSearch(entry, 'recovery'), true);
});

test('values of hidden fields are never searched', () => {
  assert.equal(entryMatchesSearch(entry, 'hunter'), false);
  assert.equal(entryMatchesSearch(entry, 'correct-horse'), false);
  assert.equal(entryMatchesSearch(entry, '4821'), false);
});

test('a visible value that happens to equal a hidden one still matches through its own field', () => {
  const both = { name: 'Router', attrs: [{ key: 'Notes', val: 'hunter2 is on the sticker' }, { key: 'PIN', val: '9999' }] };
  assert.equal(entryMatchesSearch(both, 'hunter2'), true);
  assert.equal(entryMatchesSearch(both, '9999'), false);
});

test('non-secret words that merely contain "pin" or "key" are searched normally', () => {
  const e = { name: 'Shop', attrs: [{ key: 'Shipping address', val: '12 Elm Street' }, { key: 'Monkey', val: 'banana' }] };
  assert.equal(entryMatchesSearch(e, 'elm street'), true);
  assert.equal(entryMatchesSearch(e, 'banana'), true);
});

test('odd values do not throw', () => {
  const e = { name: 'X', attrs: [{ key: 'Note', val: undefined }, { key: 'Num', val: 42 }] };
  assert.equal(entryMatchesSearch(e, '42'), true);
  assert.equal(entryMatchesSearch(e, 'zzz'), false);
});
