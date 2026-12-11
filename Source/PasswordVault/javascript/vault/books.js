// ═══════════════════════════════
// VAULT / BOOKS - book lifecycle management
// Covers: selecting, activating, locking/relocking, deleting, renaming,
// encrypting, decrypting, and changing passwords for password books.
// ═══════════════════════════════ */


// Handle a click on a book in the book picker
// Opens plain books straight away. An encrypted book is selected (shown locked, with an
// Unlock button) and the password prompt opens, unless options.prompt is false.
async function selectBook(bookName, btn, options) {
	
	// Lookup metadata for this book
	var info = bookHandles[bookName];
	// Abort if book doesn't exist
	if (!info) return;

	if (!isMultiBookMode && info.isUnlocked) return;

	// If already unlocked OR not encrypted, load immediately
	if (info.isUnlocked || !info.isEncrypted) {
		// If not unlocked yet (plain book), load its contents
		if (!info.isUnlocked) await loadPlainBook(bookName);
		// Make it active in UI
		activateBook(bookName, btn);
		return;
	}

	// Otherwise the book is encrypted and locked: select it, so Unlock and Edit are right
	// there even if the prompt is dismissed, and ask for the password
	showLockedBook(bookName);
	if (!(options && options.prompt === false)) promptUnlock(bookName);
}

// Ask for the password of a locked book
function promptUnlock(bookName) {
	unlockingBookName = bookName;
	openVaultUnlockModal(bookName);
}

// Select a book without showing any of its contents: used for locked books.
// Takes whatever book was on screen off the screen, decrypted data included.
function showLockedBook(bookName) {
	clearDecryptedView();

	activeBookName = null;
	collections = {};
	vaultKey = null;
	isEncryptedVault = false;
	activeFile = null;

	collList.innerHTML = '';
	leftHint.style.display = '';
	hideRightPanel();
	rightEmpty.style.display = '';
	newCollBtn.classList.add('hidden');
	setCollSectionCount(0, null);

	setSelectedBook(bookName);

	// Selecting it counts as the last book used, even if the prompt is dismissed
	if (isMultiBookMode) saveLastBook(_electronVaultPath, bookName);
}

// After a book is created from the New Book dialog: make it the open book, unlocked if it is
// encrypted (the password was just typed, so there is no prompt), on its first collection.
// The person made it to put passwords in it, so they land ready to add one.
async function openNewBook(bookName, collectionFile, password) {
	var info = bookHandles[bookName];
	if (!info) return;

	var btn = findByData(booksList, 'book', bookName);

	if (info.isEncrypted && !info.isUnlocked) {
		await unlockBookWithPassword(bookName, password, { quiet: true });
	} else {
		await selectBook(bookName, btn);
	}

	var collBtn = findByData(collList, 'file', collectionFile);
	if (collBtn) openCollection(collectionFile, collBtn);
}

// Open the book that was open when the app was last used (see saveLastBook in db.js).
// A plain book opens straight away. An encrypted one is selected but stays locked, with
// its Unlock button ready, so the app never opens on a password prompt.
// Nothing happens if it no longer exists, so the picker just shows "Select a book".
async function restoreLastBook() {
	var name = getLastBook(_electronVaultPath);
	if (!name || !bookHandles[name]) return;

	var btn = findByData(booksList, 'book', name);
	if (!btn) return;

	try {
		await selectBook(name, btn, { prompt: false });
	} catch (err) {
		// Couldn't read it: leave nothing selected rather than blocking start-up
	}
}

// Make a book the active one
// Syncs global state, builds sidebar, opens the All Passwords view
function activateBook(bookName, btn) {
	// Remove active state from all book buttons
	booksList.querySelectorAll('.book-btn').forEach(function (b) { b.classList.remove('active'); });
	
	// Highlight selected button
	if (btn) btn.classList.add('active');

	// Set global active book state
	activeBookName = bookName;

	// Remember it so the next launch opens this book again
	if (isMultiBookMode) saveLastBook(_electronVaultPath, bookName);

	var info = bookHandles[bookName];

	// Load book specific data into globals
	collections = info.collections;
	vaultKey = info.key;
	isEncryptedVault = info.isEncrypted;

	// Build sidebar from sorted collection names
	var results = Object.keys(collections).sort().map(function (k) {
		return { name: k, entries: collections[k] };
	});

	// Update header subtitles: which book is selected, and how many
	// collections it has (buildSidebar doesn't touch these in multi-book
	// mode, since that branch is single-book-only)
	setSelectedBook(bookName);
	setCollSectionCount(results.length, bookName);

	buildSidebar(results);

	// Show new collection button
	newCollBtn.classList.remove('hidden');

	// Open the "All Passwords" view straight away instead of leaving the
	// right panel empty until a collection is picked.
	var allBtn = collList.querySelector('.all-btn');
	if (allBtn) 
	{
		openAllCollections(allBtn);
	} 
	else 
	{
		activeFile = null;
		hideRightPanel();
		rightEmpty.style.display = '';
	}
}

// Relock a book, wipe key and sensitive data from memory
// If it was the book on screen it stays selected, now showing as locked
function relockBook(bookName, options) {
	var info = bookHandles[bookName];
	// Only applies to encrypted books
	if (!info || !info.isEncrypted) return;

	// Clear sensitive data
	info.key = null;
	info.salt = null;
	info.collections = {};
	info.isUnlocked = false;
	notifyVaultCleared();

	// Update UI button (add lock icon if missing)
	var btn = findByData(booksList, 'book', bookName);
	if (btn) {
		if (!btn.querySelector('.book-lock')) {
			var lk = document.createElement('span');
			lk.className = 'book-lock';
			lk.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
			btn.appendChild(lk);
		}
	}

	// Update metadata label
	var meta = document.getElementById('book-meta-' + bookName);
	if (meta) meta.textContent = 'Encrypted';

	// If this book was on screen (or it is the only book), keep it selected but show it locked
	if (activeBookName === bookName || selectedBookName === bookName || !isMultiBookMode) {
		showLockedBook(bookName);
	}

	// Notify user (callers locking several books at once show one summary instead)
	if (!(options && options.silent)) showToast(bookName + ' locked');
}

// Permanently delete a book and the files this app created in it.
// Resolves to true if the book was deleted. Called from the Edit Book modal.
//
// A "book" is just a folder, and the folder may hold things that aren't ours.
// So this never deletes recursively: if anything other than vault files is in
// there, nothing is deleted at all and the user is told why. Only the app's own
// files are removed, followed by the (then empty) folder.
async function deleteBook(bookName) {
	var info = bookHandles[bookName];
	if (!info) return false;

	var contents;
	try {
		contents = inspectBookFolder(info.path);
	} catch (err) {
		showToast('Error: ' + err.message);
		return false;
	}

	if (contents.others.length) {
		var shown = contents.others.slice(0, 5).join(', ') + (contents.others.length > 5 ? ', \u2026' : '');
		await showConfirm(
			'Book Not Deleted',
			'Other files were found in this book, so it was not deleted.\n\nMove or remove them first, then try again:\n' + shown,
			'OK',
			{ hideCancel: true }
		);
		return false;
	}

	var collCount = Object.keys(info.collections || {}).length;

	// Build confirmation message based on state
	var msg = 'Delete book "' + bookName + '"';
	if (info.isEncrypted && !info.isUnlocked) {
		msg += '?\n\nThis book is locked. All its data will be permanently deleted.';
	} else {
		msg += ' (' + collCount + ' collection' + (collCount !== 1 ? 's' : '') + ')?\n\nThis cannot be undone.';
	}

	var confirmed = await showConfirm('Delete Book', msg);
	if (!confirmed) return false;

	try {
		// Remove our own files, then the folder itself (fails safely if it isn't empty)
		contents.removable.forEach(function (name) {
			window.vault.deleteFile(window.vault.joinPath(info.path, name));
		});
		window.vault.rmdir(info.path);

		// Remove from memory
		delete bookHandles[bookName];
		forgetLastBook(_electronVaultPath, bookName);
		notifyVaultCleared();

		// Remove button from UI
		var btn = findByData(booksList, 'book', bookName);
		if (btn) btn.remove();

		// Update counts
		if (isMultiBookMode) 
		{
			var remaining = Object.keys(bookHandles).length;
			setBooksPanelCount(remaining);
		} 
		else 
		{
			resetVaultState();
		}

		// Reset UI if deleted book was active
		if (activeBookName === bookName) {
			clearDecryptedView();

			activeBookName = null;
			collections = {};
			vaultKey = null;
			isEncryptedVault = false;
			activeFile = null;

			collList.innerHTML = '';

			leftHint.style.display = '';
			hideRightPanel();
			rightEmpty.style.display = '';

			newCollBtn.classList.add('hidden');
			setCollSectionCount(0, null);
		}

		// The book may have been selected without being open (a locked one)
		if (selectedBookName === bookName) setSelectedBook(null);

		showToast('"' + bookName + '" deleted');
		return true;
	} catch (err) {
		showToast('Error: ' + err.message);
		return false;
	}
}

// Rename a book folder and update all references
async function doRenameBook(oldName, newName) {
	var info = bookHandles[oldName];

	// Direct filesystem rename
	var basePath = isMultiBookMode
		? _electronVaultPath
		: info.path.substring(0, Math.max(info.path.lastIndexOf('/'), info.path.lastIndexOf('\\')));
	var newPath = window.vault.joinPath(basePath, newName);

	window.vault.rename(info.path, newPath);

	if (!isMultiBookMode) 
	{
		// The book IS the vault folder here, so the saved path has to follow the rename
		// or the next launch would look for the old name
		_electronVaultPath = newPath;
		await window.electronAPI.setDefaultPath(newPath);
		refreshVaultFolderSettings();
	}

	bookHandles[newName] = info;
	bookHandles[newName].path = newPath;
	delete bookHandles[oldName];

	// Update UI button and rebind events
	var btn = findByData(booksList, 'book', oldName);
	if (btn) {
		btn.dataset.book = newName;

		var nameEl = btn.querySelector('.book-name');
		if (nameEl) nameEl.textContent = newName;

		var metaEl = btn.querySelector('.book-meta');
		if (metaEl && metaEl.id) metaEl.id = 'book-meta-' + newName;

		// Clone node to reset all event listeners cleanly
		var newBtn = btn.cloneNode(true);
		btn.parentNode.replaceChild(newBtn, btn);

		// Reattach the click (the row's only behaviour)
		newBtn.addEventListener('click', (function (n, b) { return function () { selectBook(n, b); }; })(newName, newBtn));
	}

	// Keep remembering it as the last open book under its new name
	renameLastBook(_electronVaultPath, oldName, newName);

	// Update active book name if needed
	if (activeBookName === oldName) {
		activeBookName = newName;
		setCollSectionCount(Object.keys(collections).length, newName);
	}
	if (selectedBookName === oldName) setSelectedBook(newName);
	editingBookName = newName;
}

// Change password for an encrypted book
async function doChangeBookPassword(bookName, newPassword) {
	var info  = bookHandles[bookName];

	if (!isMultiBookMode) 
	{
        info.collections = collections;
    }

	// Repack encrypted data with new password
	var bytes = await packEncrypted({ collections: info.collections }, newPassword);
	var salt = bytes.slice(0, 16);
	var newKey = await deriveKey(newPassword, salt);

	// No .bak is made here (that copy would still open with the old password)
	await namedBookWriteBin(bookName, 'vault.enc', bytes);
	await verifyEncryptedBook(bookName, newKey, info.collections);

	// Any earlier backup is protected by the OLD password, so it has to go
	namedBookRemoveBackup(bookName);

	// Store the new key and salt
	info.key = newKey;
	info.salt = salt;
}

// Encrypt a plain book into vault.enc
async function doEncryptBook(bookName, password) {
	var info = bookHandles[bookName];

	if (!isMultiBookMode) {
        info.collections = collections;
    }

	// Ensure data is loaded
	if (!info.isUnlocked) await loadPlainBook(bookName);

	// Encrypt collections
	var bytes = await packEncrypted({ collections: info.collections }, password);
	var salt = bytes.slice(0, 16);
	var newKey = await deriveKey(password, salt);
	await namedBookWriteBin(bookName, 'vault.enc', bytes);

	// Prove the encrypted copy opens and matches BEFORE the plaintext originals
	// are touched. If it doesn't, remove the bad file and leave everything as it was.
	try {
		await verifyEncryptedBook(bookName, newKey, info.collections);
	} catch (err) {
		try { namedBookDeleteFile(bookName, 'vault.enc'); } catch (_) { /* nothing to clean up */ }
		throw new Error(err.message + ' Your original files were not changed.');
	}

	// Delete all plaintext files for security
	var toDelete = (await namedBookListFiles(bookName))
		.filter(function (e) { return e.isFile && e.name.toLowerCase().endsWith('.txt'); })
		.map(function (e) { return e.name; });
	for (var fname of toDelete) {
		await namedBookDeleteFile(bookName, fname);
	}

	// Update State
	info.key = newKey;
	info.salt = salt;
	info.isEncrypted = true;
	info.isUnlocked = true;

	// Update UI
	var cnt = Object.keys(info.collections).length;

	var btn = findByData(booksList, 'book', bookName);
	if (btn) {
		var meta = btn.querySelector('.book-meta');
		if (meta) meta.textContent = cnt + ' collection' + (cnt !== 1 ? 's' : '') + ' \xb7 encrypted';
	}

	// Sync active state
	if (activeBookName === bookName || !isMultiBookMode) 
	{
		isEncryptedVault = true;
		vaultKey = info.key;
	}

	// The Lock button appears for a book that is now encrypted
	updateBookActions();
	showToast('"' + bookName + '" encrypted');
}

// Decrypt a book back to plaintext files
async function doDecryptBook() {
	var info = bookHandles[editingBookName];

	// Write each collection back to .txt. files
	for (var filename in info.collections) {
		await namedBookWriteFile(editingBookName, filename, buildFileText(info.collections[filename]));
	}

	// Remove encrypted vault file and its backup (both hold the data under the old password)
	await namedBookDeleteFile(editingBookName, 'vault.enc');
	namedBookRemoveBackup(editingBookName);

	// Update State
	info.isEncrypted = false;
	info.key = null;
	info.salt = null;

	// Update UI
	var btn = findByData(booksList, 'book', editingBookName);
	if (btn) {
		var lk = btn.querySelector('.book-lock');
		if (lk) lk.remove();

		var meta = btn.querySelector('.book-meta');
		var cnt  = Object.keys(info.collections).length;

		if (meta) meta.textContent = cnt + ' collection' + (cnt !== 1 ? 's' : '') + ' \xb7 plain text';
	}

	// Sync active state
	if (activeBookName === editingBookName || !isMultiBookMode) 
	{
		isEncryptedVault = false;
		vaultKey = null;
	}

	// There is nothing to lock any more
	updateBookActions();

	if (!isMultiBookMode)
	{
		info.isUnlocked  = true;
		info.isEncrypted = false;
		var results = Object.keys(collections).sort().map(function (k) {
			return { name: k, entries: collections[k] };
		});
		buildSidebar(results);
	}

	showToast('"' + editingBookName + '" decrypted');

	// Close Modal Edit
	editBookOverlay.classList.remove('open');
}
