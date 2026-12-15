
// ═══════════════════════════════
// VAULT / LOADER
// Handles opening, scanning, and loading vault folders (Electron only).
// A vault folder holds its books as sub-folders: each one is a password book, plain text
// (a .txt file per collection) or encrypted (vault.enc).
// ═══════════════════════════════


// Load the vault folder on start up
// Runs once when the app starts. 
// PURPOSE:
// - Check if the user has a saved vault folder
// - If yes then load it
// - If not then offer to set one up (see vault-folder.js)
async function tryAutoLoadDefault() {

	// Prevent running multiple times
	if (_autoLoadDone) return;
	_autoLoadDone = true;

	// Ask Electron (main process) for the stored vault folder
	var storedPath = await window.electronAPI.getDefaultPath();

	if (storedPath) 
	{
		// Load vault contents from disk
		await loadFromElectronPath(storedPath);
	} 
	else 
	{
		// No vault folder yet: first launch, or it was disconnected in Settings
		setNoFolderState(true);
		openFolderSetupModal('none');
		refreshVaultFolderSettings();
	}
}

// Electron path-mode load 
// Loads the vault folder at vaultPath, then refreshes the Vault Folder section in
// Settings (which shows whether the folder could be loaded).
async function loadFromElectronPath(vaultPath) {
	try {
		await loadVaultFolderContents(vaultPath);
	} finally {
		refreshVaultFolderSettings();
	}
}

// CORE LOADER FUNCTION 
// Loads a vault from a filesystem path using Electron (Node fs): every sub-folder is a book.
// A vault with no books yet is fine, it just starts empty. Files sitting directly in the
// vault folder aren't part of any book and are ignored.
async function loadVaultFolderContents(vaultPath) {
	try {

		// Ask Electron to scan the folder structure
		var data = await window.electronAPI.scanVaultStructure(vaultPath);

		// If folder missing or unreadable
		if (!data) 
		{
			setNoFolderState(true);
			openFolderSetupModal('missing', vaultPath);
			return;
		}

		setNoFolderState(false);

		_electronVaultPath = vaultPath;
		bookHandles = {};

		// Convert scan results into internal structure
		var subBooks = data.subBooks.map(function (b) {
			return { 
				name: b.name, 
				path: b.path, 
				isEncrypted: b.isEncrypted
			};
		});

		// Initialize each "book"
		subBooks.forEach(function (b) {
			bookHandles[b.name] = {
				path: b.path,
				isEncrypted: b.isEncrypted,
				isUnlocked: false,
				key: null,
				collections: {}
			};
		});

		// Render the books
		showVaultBooks(subBooks);

		// Pick up where the last session left off
		await restoreLastBook();

	} catch (err) {
		showToast('Could not load the vault folder: ' + err.message);
	}
}

// Plain book load 
// Loads the files of one plain text book.
// Only used for NON-encrypted books.
async function loadPlainBook(bookName) {
	var info = bookHandles[bookName];

	// Read files on demand via IPC — no sync fs blocking
	var txtFiles = await window.electronAPI.readBookFiles(info.path);

	var results = txtFiles.map(function (f) {
		return { name: f.name, entries: parseFile(f.text) };
	});

	results.sort(function (a, b) { return a.name.localeCompare(b.name); });

	info.collections = {};
	results.forEach(function (r) {
		info.collections[r.name] = r.entries;
	});

  	info.isUnlocked = true;

  	var meta = document.getElementById('book-meta-' + bookName);
  	if (meta) 
	{
		meta.textContent =
		results.length + ' collection' +
		(results.length !== 1 ? 's' : '') +
		' \xb7 plain text';
  	}
}

// Vault folder re-scan
// Re-scans the vault folder to detect: New books added and Removed books
// IMPORTANT: Preserves unlock state of already-open books.
async function rescanVaultFolder() {

	var subBooks = [];

	// Re-scan folder using Electron
	var data = await window.electronAPI.scanVaultStructure(_electronVaultPath);

	if (data) 
	{
		data.subBooks.forEach(function (b) {
			subBooks.push({
				name: b.name,
				path: b.path,
				isEncrypted: b.isEncrypted
			});
		});
	}

	// Preserve existing unlock state
	var oldHandles = bookHandles;
	bookHandles = {};

	subBooks.forEach(function (b) {

		var existing = oldHandles[b.name];

		// Reuse existing state if present
		bookHandles[b.name] = existing || {
			path: b.path,
			isEncrypted: b.isEncrypted,
			isUnlocked: false,
			key: null,
			collections: {}
		};
	});

	// Rebuild UI list
	booksList.innerHTML = '';

	subBooks.sort(function (a, b) {
		return a.name.localeCompare(b.name);
	});

	subBooks.forEach(function (b) {
		var info = bookHandles[b.name];
 
		// The lock icon belongs on books that are encrypted AND still locked
		var showStaticLock = info.isEncrypted && !info.isUnlocked;
		addBookBtn(b.name, showStaticLock);
 
		if (info.isEncrypted && info.isUnlocked) {
			// addBookBtn always writes the generic 'Encrypted' meta label.
			// Override it with the real collection count, same as unlock.js does right after a successful unlock.
			var meta = document.getElementById('book-meta-' + b.name);
			if (meta) {
				var cnt = Object.keys(info.collections || {}).length;
				meta.textContent = cnt + ' collection' + (cnt !== 1 ? 's' : '') + ' \xb7 encrypted';
			}
		}
	});

	// Update UI counters
	var total = subBooks.length;

	setBooksPanelCount(total);

}
