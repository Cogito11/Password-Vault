const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { checkRecoveryPath } = require('../vault-location');

const source = (file) => fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript', file), 'utf8');

// crypto.js, vault-io.js and books.js over an in-memory folder, with one unlocked book
async function load() {
  const files = new Map();
  const vault = {
    joinPath: (...parts) => parts.join('/'),
    exists: (p) => files.has(p),
    readFile: (p) => files.get(p),
    readFileBin: (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); },
    writeFile: (p, data) => files.set(p, String(data)),
    writeFileBin: (p, data) => files.set(p, new Uint8Array(data)),
    deleteFile: (p) => files.delete(p),
    rename: (from, to) => { files.set(to, files.get(from)); files.delete(from); }
  };
  const box = {
    console, crypto: webcrypto, TextEncoder, TextDecoder, Uint8Array, atob, btoa,
    window: { vault },
    bookHandles: {},
    isMultiBookMode: true,
    activeBookName: 'Work',
    collections: {},
    editingBookName: 'Work',
    showToast: () => {},
    showConfirm: async () => true
  };
  vm.createContext(box);
  for (const file of ['storage/crypto.js', 'storage/vault-io.js', 'vault/books.js']) vm.runInContext(source(file), box);

  const info = { path: '/vault/Work', isEncrypted: true, isUnlocked: true, collections: { 'A.txt': [{ name: 'Mail', attrs: [] }] } };
  box.bookHandles.Work = info;
  const first = await box.packVault({ collections: info.collections }, 'first-password');
  files.set('/vault/Work/vault.enc', first.bytes);
  box.setBookKey(info, first);

  const data = () => files.get('/vault/Work/vault.enc');
  const open = async (promise) => JSON.parse(new TextDecoder().decode((await promise).plain));
  return {
    box, files, info, vault, data,
    withPassword: (pw, bytes = data()) => open(box.openVault(bytes, pw)),
    withFile: (text, bytes = data()) => open(box.openVaultWithRecovery(bytes, text)),
    enable: (to = '/usb/Work.pvrecovery', pw = 'first-password') => box.doSetRecoveryKey('Work', pw, to)
  };
}

test('a book with a recovery key opens with the password or the file', async () => {
  const t = await load();
  await t.enable();
  const file = t.files.get('/usb/Work.pvrecovery');

  assert.equal(t.box.hasRecoveryKey(t.data()), true);
  assert.equal((await t.withPassword('first-password')).collections['A.txt'][0].name, 'Mail');
  assert.equal((await t.withFile(file)).collections['A.txt'][0].name, 'Mail');
  await assert.rejects(t.withPassword('wrong-password'));
});

test('saving a book keeps both ways in, with a new IV every time', async () => {
  const t = await load();
  await t.enable();
  const before = t.data();

  t.box.collections = { 'A.txt': [{ name: 'Bank', attrs: [] }] };
  await t.box.reEncryptBook('Work');

  const headerLength = t.info.header.length;
  assert.deepEqual(t.data().slice(0, headerLength), before.slice(0, headerLength));
  assert.notDeepEqual(t.data().slice(headerLength, headerLength + 12), before.slice(headerLength, headerLength + 12));
  assert.equal((await t.withPassword('first-password')).collections['A.txt'][0].name, 'Bank');
  assert.equal((await t.withFile(t.files.get('/usb/Work.pvrecovery'))).collections['A.txt'][0].name, 'Bank');
});

test('a new password replaces the old one and the recovery file still works', async () => {
  const t = await load();
  await t.enable();
  const file = t.files.get('/usb/Work.pvrecovery');
  const oldKey = t.info.key;

  await t.box.doChangeBookPassword('Work', 'second-password');

  await assert.rejects(t.withPassword('first-password'));
  await t.withPassword('second-password');
  await t.withFile(file);
  // The data key changes too, so the old password can't be used to read later saves
  await assert.rejects(t.box.decryptVaultData(t.data(), oldKey));
});

test('a book opened with its recovery file can be saved and given a new password', async () => {
  const t = await load();
  await t.enable();
  const file = t.files.get('/usb/Work.pvrecovery');
  t.box.setBookKey(t.info, null);
  t.box.setBookKey(t.info, await t.box.openVaultWithRecovery(t.data(), file));

  await t.box.reEncryptBook('Work');
  await t.box.doChangeBookPassword('Work', 'second-password');
  await t.withPassword('second-password');
  await t.withFile(file);
});

test('replacing the recovery file stops the old one', async () => {
  const t = await load();
  await t.enable('/usb/old.pvrecovery');
  t.files.set('/vault/Work/vault.enc.bak', t.data());
  await t.enable('/usb/new.pvrecovery');

  await assert.rejects(t.withFile(t.files.get('/usb/old.pvrecovery')), /doesn.t open this book/);
  await t.withFile(t.files.get('/usb/new.pvrecovery'));
  assert.equal(t.files.has('/vault/Work/vault.enc.bak'), false);
});

test('removing the recovery key goes back to the original format', async () => {
  const t = await load();
  await t.enable();
  t.files.set('/vault/Work/vault.enc.bak', t.data());
  await t.box.doRemoveRecoveryKey('Work', 'first-password');

  assert.equal(t.box.hasRecoveryKey(t.data()), false);
  assert.equal(t.info.header, null);
  assert.equal(t.files.has('/vault/Work/vault.enc.bak'), false);
  await t.withPassword('first-password');
  await assert.rejects(t.withFile(t.files.get('/usb/Work.pvrecovery')), /no recovery key/);
});

test('a mistyped password changes nothing', async () => {
  const t = await load();
  const before = t.data();
  await assert.rejects(t.enable('/usb/Work.pvrecovery', 'typo-password'), /password/);
  assert.equal(t.data(), before);
  assert.equal(t.files.has('/usb/Work.pvrecovery'), false);

  await t.enable();
  await assert.rejects(t.box.doRemoveRecoveryKey('Work', 'typo-password'), /password/);
  assert.equal(t.box.hasRecoveryKey(t.data()), true);
});

test('if the book cannot be written, an existing recovery file is left as it was', async () => {
  const t = await load();
  await t.enable();
  const before = t.files.get('/usb/Work.pvrecovery');
  const vaultBytes = t.data();
  t.vault.writeFileBin = () => { throw new Error('disk full'); };

  await assert.rejects(t.enable(), /disk full/);
  assert.equal(t.files.get('/usb/Work.pvrecovery'), before);
  assert.equal(t.data(), vaultBytes);

  await assert.rejects(t.enable('/usb/second.pvrecovery'), /disk full/);
  assert.equal(t.files.has('/usb/second.pvrecovery'), false);
});

test('a book locked while the change is being worked out is not written', async () => {
  for (const change of ['enable', 'password', 'remove']) {
    const t = await load();
    await t.enable();
    const before = t.data();
    const fileBefore = t.files.get('/usb/Work.pvrecovery');

    const pack = t.box.packVault;
    t.box.packVault = async (...args) => {
      const packed = await pack(...args);
      t.info.isUnlocked = false;
      t.info.collections = {};
      t.box.setBookKey(t.info, null);
      return packed;
    };

    const run = change === 'enable' ? t.enable()
      : change === 'password' ? t.box.doChangeBookPassword('Work', 'second-password')
      : t.box.doRemoveRecoveryKey('Work', 'first-password');

    await assert.rejects(run, /Unlock/, change);
    assert.equal(t.data(), before, change);
    assert.equal(t.files.get('/usb/Work.pvrecovery'), fileBefore, change);
    assert.equal(t.info.key, null, change);
  }
});

test('altering any part of the header or data is noticed', async () => {
  const t = await load();
  await t.enable();
  const file = t.files.get('/usb/Work.pvrecovery');
  const good = t.data();
  const headerLength = t.info.header.length;

  // magic, version, salt, lock IV, password lock, public key, recovery lock, data IV, data
  for (const at of [0, 4, 6, 25, 40, 120, headerLength - 5, headerLength + 3, good.length - 1]) {
    const bad = good.slice();
    bad[at] ^= 1;
    const results = await Promise.allSettled([t.withPassword('first-password', bad), t.withFile(file, bad)]);
    assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected'], 'byte ' + at);
  }

  for (const length of [0, 5, 30, headerLength, headerLength + 12]) {
    await assert.rejects(t.withPassword('first-password', good.slice(0, length)), 'cut to ' + length);
  }
});

test('files that are not this book\'s recovery file are refused with a reason', async () => {
  const t = await load();
  await t.enable();
  const other = await load();
  await other.enable();

  await assert.rejects(t.withFile(other.files.get('/usb/Work.pvrecovery')), /doesn.t open this book/);
  for (const junk of ['', 'hello', '{}', 'null', '{"type":"password-vault-recovery-key","version":1}']) {
    await assert.rejects(t.withFile(junk), /recovery file|doesn.t open/, junk);
  }
});

test('the recovery file holds no password and the book no private key', async () => {
  const t = await load();
  await t.enable();
  const file = JSON.parse(t.files.get('/usb/Work.pvrecovery'));
  const privateKey = Buffer.from(file.privateKey, 'base64');

  assert.ok(!JSON.stringify(file).includes('first-password'));
  assert.equal(Buffer.from(t.data()).indexOf(privateKey.subarray(privateKey.length - 64)), -1);
});

test('a recovery file cannot be saved in the vault or book folder', () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'pv-rec-')));
  const vault = path.join(root, 'vault');
  const outside = path.join(root, 'outside');
  fs.mkdirSync(vault);
  fs.mkdirSync(outside);
  const check = (file, folders = [vault], platform = 'linux') => checkRecoveryPath(file, folders, { fs, platform });

  assert.ok(check(path.join(vault, 'a.pvrecovery')).error);
  assert.ok(check(path.join(vault, 'Work', 'a.pvrecovery')).error);
  assert.ok(check(path.join(vault, '..vault', 'a.pvrecovery')).error);
  // A book folder that doesn't exist yet counts too
  assert.ok(check(path.join(outside, 'New', 'a.pvrecovery'), [vault, path.join(outside, 'New')]).error);
  // ...and so does a link that leads into the vault
  if (process.platform !== 'win32') {
    fs.symlinkSync(vault, path.join(outside, 'link'));
    assert.ok(check(path.join(outside, 'link', 'a.pvrecovery')).error);
    // A link in the vault that leads out would be replaced by the file itself
    fs.symlinkSync(path.join(outside, 'elsewhere'), path.join(vault, 'b.pvrecovery'));
    assert.match(check(path.join(vault, 'b.pvrecovery')).error, /shortcut/);
  }

  assert.equal(check(path.join(outside, 'a.pvrecovery'), [vault, '', null]).path, path.join(outside, 'a.pvrecovery'));
  assert.equal(check(path.join(outside, 'a')).path, path.join(outside, 'a.pvrecovery'));
  fs.writeFileSync(path.join(outside, 'a.pvrecovery'), '');
  assert.match(check(path.join(outside, 'a')).error, /already exists/);

  fs.rmSync(root, { recursive: true, force: true });
});

test('a password change asked for during a recovery change is not undone by it', async () => {
  const t = await load();
  const enabled = t.enable();
  const changed = t.box.doChangeBookPassword('Work', 'second-password');
  const saved = t.box.reEncryptBook('Work');
  await Promise.all([enabled, changed, saved]);

  await assert.rejects(t.withPassword('first-password'));
  await t.withPassword('second-password');
  await t.withFile(t.files.get('/usb/Work.pvrecovery'));
  assert.equal(t.info.pending, null);
});

test('a change that fails does not stop the ones waiting behind it', async () => {
  const t = await load();
  const wrong = t.enable('/usb/Work.pvrecovery', 'typo-password');
  const changed = t.box.doChangeBookPassword('Work', 'second-password');

  await assert.rejects(wrong, /password/);
  await changed;
  await t.withPassword('second-password');
});

test('a recovery change waiting behind the removal of encryption is refused', async () => {
  const t = await load();
  t.info.isEncrypted = false;
  await assert.rejects(t.enable(), /no longer encrypted/);
  assert.equal(t.files.has('/usb/Work.pvrecovery'), false);
});

test('a backup that cannot be deleted does not bring back the old key', async () => {
  for (const change of ['replace', 'remove', 'password']) {
    const t = await load();
    await t.enable('/usb/old.pvrecovery');
    const oldFile = t.files.get('/usb/old.pvrecovery');
    t.files.set('/vault/Work/vault.enc.bak', t.data());
    t.vault.deleteFile = () => { throw new Error('EBUSY'); };

    if (change === 'replace') await t.enable('/usb/new.pvrecovery');
    else if (change === 'remove') await t.box.doRemoveRecoveryKey('Work', 'first-password');
    else await t.box.doChangeBookPassword('Work', 'second-password');

    await t.box.reEncryptBook('Work');

    if (change === 'password') await assert.rejects(t.withPassword('first-password'), change);
    else await assert.rejects(t.withFile(oldFile), change);
  }
});

test('an old recovery file is only replaced once the book has been written', async () => {
  const t = await load();
  await t.enable();
  const oldFile = t.files.get('/usb/Work.pvrecovery');

  const write = t.vault.writeFileBin;
  let during;
  t.vault.writeFileBin = (p, bytes) => {
    during = [t.files.get('/usb/Work.pvrecovery'), t.files.get('/usb/Work.new.pvrecovery')];
    write(p, bytes);
  };

  assert.equal(await t.enable(), '/usb/Work.pvrecovery');
  assert.equal(during[0], oldFile);
  assert.equal(during[1], t.files.get('/usb/Work.pvrecovery'));
  assert.equal(t.files.has('/usb/Work.new.pvrecovery'), false);
});

test('if the old recovery file cannot be replaced, the new one is kept beside it', async () => {
  const t = await load();
  await t.enable();
  t.files.set('/usb/Work.new.pvrecovery', 'left from before');
  t.vault.rename = () => { throw new Error('EPERM'); };

  const savedAt = await t.enable();
  assert.equal(savedAt, '/usb/Work.new-2.pvrecovery');
  await t.withFile(t.files.get(savedAt));
  assert.equal(t.files.get('/usb/Work.new.pvrecovery'), 'left from before');
});
