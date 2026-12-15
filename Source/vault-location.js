// Where the vault folder lives, and how it gets created.
//
// Kept free of Electron so it can be tested: main.js hands in `app` (for the
// Documents path) and `fs`. Nothing here talks to the config file; callers decide
// when a folder becomes "the" vault folder.

const path = require('path');

// The folder the app creates for you
const VAULT_FOLDER_NAME = 'Password Vault';

// What a brand-new vault folder starts with, so there is somewhere to put the first
// password: a book called "Passwords" holding a collection called "My Passwords".
// (A collection is a .txt file in the book's folder.)
const STARTER_BOOK_NAME = 'Passwords';
const STARTER_COLLECTION_FILE = 'My Passwords.txt';

// Folders that should never be treated as password books
function isIgnoredFolder(name) {
  return name.startsWith('.') || name === '$RECYCLE.BIN' || name === 'System Volume Information' || name === 'node_modules';
}

// The real location of p, following links as far down as it exists
function realLocation(fs, p) {
  let head = path.resolve(p);
  const tail = [];

  for (;;) {
    try { return path.join(fs.realpathSync(head), ...tail); }
    catch (e) {
      const up = path.dirname(head);
      if (up === head) return path.resolve(p);
      tail.unshift(path.basename(head));
      head = up;
    }
  }
}

// Is `target` the folder itself, or anywhere inside it?
function isInsideFolder(target, folder, { fs, platform = process.platform }) {
  const fold = (p) => (platform === 'win32' || platform === 'darwin') ? p.toLowerCase() : p;
  const rel = path.relative(fold(realLocation(fs, folder)), fold(realLocation(fs, target)));
  return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

// Checks where a recovery file is about to be saved. It may not go in the vault or book
// folder: whoever copied the books would get the key to them too.
// Returns { path } (with the file extension) or { error }.
function checkRecoveryPath(chosen, folders, { fs, platform = process.platform }) {
  let target = chosen;

  if (!/\.pvrecovery$/i.test(target)) {
    target += '.pvrecovery';
    // The save dialog didn't ask about replacing this one
    if (fs.existsSync(target)) return { error: path.basename(target) + ' already exists. Choose another name.' };
  }

  // Writing would replace a link with a real file, wherever the link itself is
  let linked = false;
  try { linked = fs.lstatSync(target).isSymbolicLink(); }
  catch (e) { /* nothing there yet */ }
  if (linked) return { error: path.basename(target) + ' is a shortcut. Choose another name.' };

  if (folders.some((folder) => folder && isInsideFolder(target, folder, { fs, platform }))) {
    return { error: 'Save the recovery file somewhere outside your vault folder, so a copy of your books doesn\u2019t include the key to them.' };
  }

  return { path: target };
}

function createVaultLocation({ app, fs, shell, platform = process.platform }) {
  // Where "create automatically" puts the vault folder: Documents/Password Vault
  function autoPath() {
    return path.join(app.getPath('documents'), VAULT_FOLDER_NAME);
  }

  // Are these the same folder? Trailing slashes and ".." don't matter, and on Windows and macOS
  // (where the file system ignores case by default) neither does capitalisation.
  function samePath(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
    const x = path.resolve(a);
    const y = path.resolve(b);
    return (platform === 'win32' || platform === 'darwin') ? x.toLowerCase() === y.toLowerCase() : x === y;
  }

  // What "Create automatically" would find where it puts the folder:
  //   exists  a "Password Vault" folder is already there (so it would be used, not created)
  //   inUse   and it is the vault folder the app is using right now
  // `currentVaultPath` is the saved vault folder, or null.
  function autoInfo(currentVaultPath) {
    const target = autoPath();

    let exists = false;
    try { exists = fs.statSync(target).isDirectory(); }
    catch (e) { /* not there, or not readable: treat as not there */ }

    return { path: target, exists, inUse: exists && samePath(target, currentVaultPath) };
  }

  // Create (or reuse) a "Password Vault" folder inside `parentDir`.
  // Never overwrites anything: an existing folder is reused as it is, and the starter
  // book is only added when the folder is empty (so an existing vault is left alone).
  // Returns { path, existed, starterBook, starterCollection }: the names of the book and collection
  // that were just added (both null if the folder already had things in it).
  // Throws an Error with a readable message.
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

    const starterBook = seedStarterBook(target);
    return { path: target, existed: !!existing, starterBook, starterCollection: starterBook ? STARTER_COLLECTION_FILE : null };
  }

  // Give an empty vault folder its first book and collection. Returns the book's name. Does nothing (and returns
  // null) if the folder has anything in it, and never overwrites. A failure here is not
  // worth failing the whole setup for: the book can be created from the app instead.
  function seedStarterBook(vaultDir) {
    try {
      const info = describe(vaultDir);
      if (!info || info.state !== 'empty') return null;

      const bookDir = path.join(vaultDir, STARTER_BOOK_NAME);
      fs.mkdirSync(bookDir);
      fs.writeFileSync(path.join(bookDir, STARTER_COLLECTION_FILE), '', { flag: 'wx' });
      return STARTER_BOOK_NAME;
    } catch (e) {
      return null;
    }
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
  //   'vault'        has books: sub-folders holding collections or an encrypted book
  //   'unrecognised' has other things, and nothing that looks like a vault
  //   null           it can't be read
  function describe(dir) {
    if (typeof dir !== 'string' || !dir) return null;

    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); }
    catch (e) { return null; }

    const visible = entries.filter(e => !isIgnoredFolder(e.name));
    if (visible.length === 0) return { state: 'empty', itemCount: 0 };

    // Books are sub-folders. Collections or a vault.enc sitting loose in this folder aren't
    // part of any book, so they don't make it a vault.
    const isVaultFile = e => e.isFile() && /\.(txt|enc)$/i.test(e.name);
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

    // Loose files and no book folders: someone's documents, not a vault
    if (recognised > 0) return { state: 'vault', itemCount: visible.length };

    // Only empty folders (e.g. books that haven't had a collection added yet) is still a fair vault
    const onlyEmptyFolders = folders.length === visible.length && nonEmpty === 0;
    return { state: onlyEmptyFolders ? 'vault' : 'unrecognised', itemCount: visible.length };
  }

  // Show a folder in the system file manager (Explorer, Finder, ...). Resolves to {} when it
  // opened, or { error } with something readable. shell.openPath resolves to '' on success
  // and to an error message otherwise.
  async function openFolder(dir) {
    if (typeof dir !== 'string' || !dir) return { error: 'No vault folder is set.' };

    let stat;
    try { stat = fs.statSync(dir); }
    catch (e) { return { error: 'The vault folder can\u2019t be found. It may have been moved or deleted.' }; }
    if (!stat.isDirectory()) return { error: 'The vault folder is not a folder.' };

    try {
      const failure = await shell.openPath(dir);
      return failure ? { error: failure } : {};
    } catch (e) {
      return { error: (e && e.message) || 'The folder could not be opened.' };
    }
  }

  return { autoPath, autoInfo, samePath, createIn, createAutomatically, describe, seedStarterBook, openFolder };
}

module.exports = { VAULT_FOLDER_NAME, STARTER_BOOK_NAME, STARTER_COLLECTION_FILE, isIgnoredFolder, checkRecoveryPath, createVaultLocation };
