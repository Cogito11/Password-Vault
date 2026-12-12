const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// books.js with a locked book loaded, recording anything that would touch the disk
function load() {
  const touched = [];
  const toasts = [];
  const record = (name) => (...args) => touched.push([name, ...args]);
  const locked = { path: '/vault/Work', isEncrypted: true, isUnlocked: false, key: null, collections: {} };
  const sandbox = {
    console,
    bookHandles: { Work: locked },
    editingBookName: 'Work',
    isMultiBookMode: true,
    _electronVaultPath: '/vault',
    window: { vault: { rename: record('rename'), deleteFile: record('deleteFile'), rmdir: record('rmdir'), writeFileBin: record('writeFileBin') } },
    namedBookWriteFile: record('write'),
    namedBookWriteBin: record('writeBin'),
    namedBookDeleteFile: record('delete'),
    namedBookRemoveBackup: record('removeBackup'),
    showToast: (m) => toasts.push(m)
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript/storage/crypto.js'), 'utf8'), sandbox);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript/vault/books.js'), 'utf8'), sandbox);
  return { sandbox, touched, toasts, locked };
}

test('only an encrypted book that has not been unlocked counts as locked', () => {
  const { sandbox } = load();
  assert.equal(sandbox.isBookLocked({ isEncrypted: true, isUnlocked: false }), true);
  assert.equal(sandbox.isBookLocked({ isEncrypted: true, isUnlocked: true }), false);
  assert.equal(sandbox.isBookLocked({ isEncrypted: false, isUnlocked: false }), false);
});

test('a locked book cannot be deleted', async () => {
  const { sandbox, touched, toasts, locked } = load();
  assert.equal(await sandbox.deleteBook('Work'), false);
  assert.deepEqual(touched, []);
  assert.equal(sandbox.bookHandles.Work, locked);
  assert.match(toasts[0], /Unlock/);
});

test('a book locked while the delete confirmation is open is not deleted', async () => {
  const { sandbox, touched, locked } = load();
  locked.isUnlocked = true;
  sandbox.inspectBookFolder = () => ({ removable: ['vault.enc'], others: [] });
  sandbox.showConfirm = async () => { locked.isUnlocked = false; return true; };
  assert.equal(await sandbox.deleteBook('Work'), false);
  assert.deepEqual(touched, []);
});

test('a locked book cannot be renamed, decrypted or given a new password', async () => {
  const { sandbox, touched } = load();
  await assert.rejects(sandbox.doRenameBook('Work', 'Home'), /Unlock/);
  await assert.rejects(sandbox.doDecryptBook(), /Unlock/);
  await assert.rejects(sandbox.doChangeBookPassword('Work', 'new-password'), /Unlock/);
  assert.deepEqual(touched, []);
});
