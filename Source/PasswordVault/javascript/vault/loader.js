// ═══════════════════════════════
// VAULT / LOADER
// Handles opening, scanning, and loading vault folders (Electron only).
// Supports:
// - Single-book vaults (one folder of .txt files)
// - Multi-book vaults (subfolders = separate vaults)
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
		statusTxt.textContent = 'Loading vault folder…';

		// Load vault contents from disk
		await loadFromElectronPath(storedPath);
	} 
	else 
	{
		// No vault folder yet: first launch, or it was disconnected in Settings
		statusTxt.textContent = 'No vault folder set';
		setNoFolderState(true);
		openFolderSetupModal('none');
		refreshVaultFolderSettings();
	}
}

// Plain-text folder load 
// Loads a SINGLE vault folder that contains plain `.txt` files.
// FLOW:
// 1. Scan folder via Electron
// 2. Parse each .txt file
// 3. Store results in `collections`
// 4. Build sidebar UI
async function loadPlainFolder() {
    isEncryptedVault = false;
    vaultKey = null;

    // readVaultFiles returns the array directly, not { txtFiles: [...] }
    var txtFiles = await window.electronAPI.readVaultFiles(_electronVaultPath);

    var results = (txtFiles || []).map(function (f) {
        return { name: f.name, entries: parseFile(f.text) };
    });

    results.sort(function (a, b) { return a.name.localeCompare(b.name); });

    collections = {};
    collList.innerHTML = '';
    leftHint.style.display = 'none';

    results.forEach(function (r) { collections[r.name] = r.entries; });

    buildSidebar(results);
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
// Loads a vault from a filesystem path using Electron (Node fs).
// Determines if Multi-book vault (subfolders), Single-book vault (flat .txt files) or Empty vault
async function loadVaultFolderContents(vaultPath) {
	try {

		// Ask Electron to scan folder structure + contents
		var data = await window.electronAPI.scanVaultStructure(vaultPath);

		// If folder missing or unreadable
		if (!data) 
		{
			statusTxt.textContent = 'Vault folder not found: ' + vaultPath;
			setNoFolderState(true);
			openFolderSetupModal('missing', vaultPath);
			return;
		}

		setNoFolderState(false);

		// MULTI-BOOK MODE
		if (data.subBooks && data.subBooks.length > 0) 
		{
			// Multi-book mode
			_electronVaultPath = vaultPath;
			isMultiBookMode = true;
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

			// Render multi-book UI
			enterMultiBookMode(subBooks);

			// Pick up where the last session left off
			await restoreLastBook();

		// Single Book Mode
		} 
		else if (data.subBooks.length === 0 && data.hasTxt && data.hasTxt.length > 0) 
		{
			
			_electronVaultPath = vaultPath;
			isMultiBookMode = false;
			isEncryptedVault = false;

			bookHandles = {};
			bookHandles[data.name] = {
				path: vaultPath,
				isEncrypted: false,
    			isUnlocked: true,
				key: null,
				collections: {}
			};

			// Parse all files
			var txtFiles = await window.electronAPI.readVaultFiles(vaultPath);

			var results = txtFiles.map(function (f) {
				return { name: f.name, entries: parseFile(f.text) };
			});

			results.sort(function (a, b) { 
				return a.name.localeCompare(b.name); 
			});

			// Store collections
			collections = {};
			results.forEach(function (r) { 
				collections[r.name] = r.entries; 
			});

			// Build UI
			buildSidebar(results);


			// Update UI label

		// Single Encrypted Book
		} 
		else if (data.subBooks.length === 0 && data.hasEnc) 
		{

			_electronVaultPath = vaultPath;
			isMultiBookMode = false;
			isEncryptedVault = true;

			bookHandles = {};
			bookHandles[data.name] = {
				path: vaultPath,
				isEncrypted: true,
				isUnlocked: false,
				key: null,
				collections: {}
			};

			// Show the book in the sidebar - collections load after unlock
			booksPanel.classList.add('visible');
			booksList.innerHTML = '';
			addBookBtn(data.name, true);
			setSelectedBook(data.name);
			dot.classList.add('on');
			statusTxt.textContent = 'Encrypted book — unlock to load collections';
			leftHint.style.display = '';

		// Empty Vault
		} 
		else 
		{

			// No files or books, treat as empty multi-book container
			_electronVaultPath = vaultPath;
			isMultiBookMode = true;
			bookHandles = {};

			enterMultiBookMode([]);
		}
	} catch (err) {
		statusTxt.textContent = 'Could not load the vault folder: ' + err.message;
	}
}

// Plain book load 
// Loads a SINGLE book inside a multi-book vault.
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

	statusTxt.textContent =
		total + ' password book' +
		(total !== 1 ? 's' : '') +
		' found';
}
