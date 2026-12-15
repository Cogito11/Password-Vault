const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript', file), 'utf8');

function run(files, sandbox) {
  vm.createContext(sandbox);
  for (const f of files) vm.runInContext(read(f), sandbox);
  return sandbox;
}

// ── loadVaultFolderContents (loader.js) ────────────────────────────────────

function loadLoader(scan) {
  const calls = [];
  const sandbox = run(['vault/loader.js'], {
    console,
    bookHandles: { stale: {} },
    _electronVaultPath: null,
    window: { electronAPI: { scanVaultStructure: async () => scan } },
    setNoFolderState: (on) => calls.push(['noFolder', on]),
    openFolderSetupModal: (kind) => calls.push(['setup', kind]),
    showVaultBooks: (books) => calls.push(['show', books.map((b) => b.name)]),
    restoreLastBook: async () => calls.push(['restore']),
    showToast: (m) => calls.push(['toast', m]),
  });
  return { sandbox, calls };
}

test('every sub-folder of the vault folder becomes a locked or plain book handle', async () => {
  const { sandbox, calls } = loadLoader({
    path: '/v',
    subBooks: [{ name: 'Personal', path: '/v/Personal', isEncrypted: false }, { name: 'Work', path: '/v/Work', isEncrypted: true }],
  });
  await sandbox.loadVaultFolderContents('/v');

  assert.deepEqual(Object.keys(sandbox.bookHandles), ['Personal', 'Work']);
  assert.equal(sandbox.bookHandles.Work.isEncrypted, true);
  assert.equal(sandbox.bookHandles.Work.isUnlocked, false);
  assert.equal(sandbox.bookHandles.Work.key, null);
  assert.equal(sandbox.bookHandles.Personal.path, '/v/Personal');
  assert.equal(sandbox._electronVaultPath, '/v');

  // show the books, then pick up where the last session left off
  assert.deepEqual(calls.map((c) => c[0]), ['noFolder', 'show', 'restore']);
  assert.deepEqual(calls.find((c) => c[0] === 'show'), ['show', ['Personal', 'Work']]);
});

test('a vault folder with no books loads as an empty vault', async () => {
  const { sandbox, calls } = loadLoader({ path: '/v', subBooks: [] });
  await sandbox.loadVaultFolderContents('/v');

  assert.deepEqual(Object.keys(sandbox.bookHandles), []);
  assert.deepEqual(calls.find((c) => c[0] === 'show'), ['show', []]);
  assert.equal(calls.some((c) => c[0] === 'toast'), false);
});

test('a missing vault folder offers set-up instead of loading', async () => {
  const { sandbox, calls } = loadLoader(null);
  await sandbox.loadVaultFolderContents('/gone');
  assert.deepEqual(calls, [['noFolder', true], ['setup', 'missing']]);
});
