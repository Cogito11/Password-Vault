// ═══════════════════════════════
// STATE - The single source of truth for all global variables
// Import order: this file must load before every other JS file.
// ═══════════════════════════════

// Vault / folder Values
var collections = {}; // the collections of the book on screen (the same object as bookHandles[activeBookName].collections)
var activeFile = null;

// The vault folder is always opened by absolute path and read / written through
// the Node fs bridge (window.vault).
var _electronVaultPath = null;

// Books. A vault folder holds its books as sub-folders.
var bookHandles = {};   // bookName -> { path, isEncrypted, isUnlocked, key, salt, collections }
var activeBookName = null; // book whose collections are on screen (unlocked)
var selectedBookName = null; // book chosen in the book picker. Same as activeBookName, except an encrypted
                             // book can be selected while still locked (nothing decrypted is on screen)
var unlockingBookName = null; // book name currently pending unlock

// Startup / default folder
var _autoLoadDone = false;

// New collection / entry modal
var modalEntryList = []; // [{ name, attrs: [{ key, val }] }]
var entryModalMode = 'collection'; // 'collection' | 'entry'

// Edit entry modal
var editingIdx = -1;

// Rename collection modal
var renamingFile = null; // current filename (with .txt) being renamed

// Edit book modal
var editingBookName = null;

// New book modal
var chosenParentPath   = null; // folder the new book will be created in
