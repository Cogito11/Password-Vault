const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript/core/utils.js'), 'utf8'), sandbox);
const { sortEntries } = sandbox;

const stored = ['server 10', 'Amazon', 'Server 2', 'éclair', 'bank', 'Zoo'].map((name) => ({ name, attrs: [] }));
const names = (list) => Array.from(list, (e) => e.name);

test('A-Z ignores case and accents and counts numbers', () => {
  assert.deepEqual(names(sortEntries(stored, 'az')), ['Amazon', 'bank', 'éclair', 'Server 2', 'server 10', 'Zoo']);
});

test('Z-A is the reverse', () => {
  assert.deepEqual(names(sortEntries(stored, 'za')), ['Zoo', 'server 10', 'Server 2', 'éclair', 'bank', 'Amazon']);
});

test('collection order is the stored order', () => {
  assert.deepEqual(names(sortEntries(stored, 'collection')), names(stored));
});

test('sorting never reorders the stored list and keeps the same entry objects', () => {
  const before = names(stored);
  const sorted = sortEntries(stored, 'az');
  assert.deepEqual(names(stored), before);
  assert.notEqual(sorted, stored);
  assert.equal(sorted[0], stored[1]);
});
