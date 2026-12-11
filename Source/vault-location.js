// Where the vault folder lives, and how it gets created.
//
// Kept free of Electron so it can be tested: main.js hands in `app` (for the
// Documents path) and `fs`. Nothing here talks to the config file; callers decide
// when a folder becomes "the" vault folder.

const path = require('path');

// The folder the app creates for you
const VAULT_FOLDER_NAME = 'Password Vault';

// Folders that should never be treated as password books
function isIgnoredFolder(name) {
  return name.startsWith('.') || name === '$RECYCLE.BIN' || name === 'System Volume Information' || name === 'node_modules';
}

function createVaultLocation({ app, fs }) {
  // Where "create automatically" puts the vault folder: Documents/Password Vault
  function autoPath() {
    return path.join(app.getPath('documents'), VAULT_FOLDER_NAME);
  }

  // Create (or reuse) a "Password Vault" folder inside `parentDir`.
  // Never overwrites anything: an existing folder is reused as it is.
  // Returns { path, existed }; throws an Error with a readable message.
  function createIn(parentDir) {
    if (typeof parentDir !== 'string' || !parentDir) throw new Error('No location was chosen.');

    let parentStat;
    try { parentStat = fs.statSync(parentDir); }
    catch (e) { throw new Error('That location no longer exists.'); }
    if (!parentStat.isDirectory()) throw new Error('That location is not a folder.');

    const target = path.join(parentDir, VAULT_FOLDER_NAME);

    let existing = null;
    try { existing = fs.statSync(target); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }

    if (existing && !existing.isDirectory()) {
      throw new Error('A file named \u201c' + VAULT_FOLDER_NAME + '\u201d already exists in that location.');
    }

    // Not recursive: the parent was checked above, so this only ever creates the one folder
    if (!existing) fs.mkdirSync(target);

    return { path: target, existed: !!existing };
  }

  // "Create automatically": Documents/Password Vault, making Documents itself if a
  // minimal system doesn't have one yet
  function createAutomatically() {
    const parent = app.getPath('documents');
    fs.mkdirSync(parent, { recursive: true });
    return createIn(parent);
  }

  // Does this folder look like somewhere passwords are kept? Used before a folder the
  // user picked is adopted, because every sub-folder of the vault folder shows up as
  // a password book (so picking e.g. Documents would list all of its folders).
  //   'empty'        nothing in it
  //   'vault'        has collections / an encrypted book, directly or in a sub-folder
  //   'unrecognised' has other things, and nothing that looks like a vault
  //   null           it can't be read
  function describe(dir) {
    if (typeof dir !== 'string' || !dir) return null;

    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch (e) { return null; }

    const visible = entries.filter(e => !isIgnoredFolder(e.name));
    if (visible.length === 0) return { state: 'empty', itemCount: 0 };

    const isVaultFile = e => e.isFile() && /\.(txt|enc)$/i.test(e.name);
    if (visible.some(isVaultFile)) return { state: 'vault', itemCount: visible.length };

    const folders = visible.filter(e => e.isDirectory());
    let recognised = 0;
    let nonEmpty = 0;

    folders.slice(0, 200).forEach(f => {
      let inner;
      try { inner = fs.readdirSync(path.join(dir, f.name), { withFileTypes: true }); }
      catch (e) { return; }

      const innerVisible = inner.filter(e => !e.name.startsWith('.'));
      if (innerVisible.length) nonEmpty++;
      if (innerVisible.some(isVaultFile)) recognised++;
    });

    // Loose files and no folders: someone's documents, not a vault
    if (recognised > 0) return { state: 'vault', itemCount: visible.length };

    // Only empty folders (e.g. books that haven't had a collection added yet) is still a fair vault
    const onlyEmptyFolders = folders.length === visible.length && nonEmpty === 0;
    return { state: onlyEmptyFolders ? 'vault' : 'unrecognised', itemCount: visible.length };
  }

  return { autoPath, createIn, createAutomatically, describe };
}

module.exports = { VAULT_FOLDER_NAME, isIgnoredFolder, createVaultLocation };
