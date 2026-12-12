// ═══════════════════════════════
// VAULT / BOOKS - book lifecycle management
// Covers: selecting, activating, locking/relocking, deleting, renaming,
// encrypting, decrypting, and changing passwords for password books.
// ═══════════════════════════════ */


// Encrypted and not unlocked. A locked book can't be renamed, deleted or changed.
function isBookLocked(info) {
	return !!info && info.isEncrypted && !info.isUnlocked;
}

// Throws for a locked book. Call it in anything that changes a book: the book can be locked
// (by auto-lock, say) while a dialog that was opened on it is still waiting.
function requireUnlocked(info, action) {
	if (isBookLocked(info)) throw new Error('Unlock this book before ' + action + '.');
}

// Keeps what an open encrypted book needs in order to be saved again (see packVault).
// Pass null to wipe it.
function setBookKey(info, opened) {
	info.key = opened ? opened.key : null;
	info.salt = opened ? opened.salt : null;
	info.header = opened ? opened.header : null;
}

// A change can wait its turn behind another one, so it checks the book is still the kind
// it was asked for.
function requireEncrypted(info, action) {
	requireUnlocked(info, action);
	if (!info.isEncrypted) throw new Error('This book is no longer encrypted.');
}

// The old backup opens with the old password or recovery file. Failing to delete it must
// not look like the change itself failed, so it is reported on its own.
function dropOldBackup(bookName) {
	try {
		namedBookRemoveBackup(bookName);
	} catch (_) {
		showConfirm('Old Backup Not Deleted', 'vault.enc.bak in "' + bookName + '" could not be deleted. It still opens the way the book did before, so delete it yourself.', 'OK', { hideCancel: true });
	}
}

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
	setBookKey(info, null);
	info.collections = {};
	info.isUnlocked = false;
	notifyVaultCleared();

	// An Edit dialog opened on this book offers things a locked book doesn't allow
	if (editingBookName === bookName) {
		editBookOverlay.classList.remove('open');
		editBookBody.innerHTML = '';
	}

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
// A locked book is never deleted.
//
// A "book" is just a folder, and the folder may hold things that aren't ours.
// So this never deletes recursively: if anything other than vault files is in
// there, nothing is deleted at all and the user is told why. Only the app's own
// files are removed, followed by the (then empty) folder.
async function deleteBook(bookName) {
	var info = bookHandles[bookName];
	if (!info) return false;

	var refuseLocked = function () {
		showToast('Unlock "' + bookName + '" before deleting it.');
		return false;
	};

	if (isBookLocked(info)) return refuseLocked();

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

	var msg = 'Delete book "' + bookName + '" (' + collCount + ' collection' + (collCount !== 1 ? 's' : '') + ')?\n\nThis cannot be undone.';

	var confirmed = await showConfirm('Delete Book', msg);
	if (!confirmed) return false;

	// Let a change that is still being saved finish first
	if (info.pending) await info.pending;

	// It may have been locked while the confirmation was waiting
	if (isBookLocked(info)) return refuseLocked();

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
function doRenameBook(oldName, newName) {
	return inBookQueue(bookHandles[oldName], function () { return renameBook(oldName, newName); });
}

async function renameBook(oldName, newName) {
	var info = bookHandles[oldName];
	requireUnlocked(info, 'renaming it');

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

// Change password for an encrypted book. A recovery file, if there is one, keeps working.
function doChangeBookPassword(bookName, newPassword) {
	return inBookQueue(bookHandles[bookName], function () { return changeBookPassword(bookName, newPassword); });
}

async function changeBookPassword(bookName, newPassword) {
	var info  = bookHandles[bookName];
	requireEncrypted(info, 'changing its password');

	if (!isMultiBookMode) 
	{
        info.collections = collections;
    }

	// A copy, so that an entry saved meanwhile can't upset the check below. That save
	// runs after this one, so it isn't lost.
	var coll = JSON.parse(JSON.stringify(info.collections));
	var publicKey = info.header ? readVaultHeader(info.header).publicKey : null;

	// Repack encrypted data with new password
	var packed = await packVault({ collections: coll }, newPassword, publicKey);

	// It may have been locked while that was being worked out
	requireUnlocked(info, 'changing its password');

	// No .bak is made here (that copy would still open with the old password)
	await namedBookWriteBin(bookName, 'vault.enc', packed.bytes);

	// From here the file takes the new password, whatever else goes wrong, so later saves
	// must use the new key. (Never hand one back to a book that has been locked.)
	if (!isBookLocked(info)) setBookKey(info, packed);

	await verifyEncryptedBook(bookName, packed.key, coll);

	// Any earlier backup is protected by the OLD password, so it has to go
	dropOldBackup(bookName);
}

// Is this the password of an encrypted book? Reads vault.enc, so it works however the
// book was unlocked.
async function isBookPassword(bookName, password) {
	// Read outside the try: failing to read must not look like a wrong password
	var bytes = namedBookReadBin(bookName, 'vault.enc');

	try {
		await openVault(bytes, password);
		return true;
	} catch (err) {
		if (err.stage === 'check' || err.stage === 'damaged') throw new Error('vault.enc looks damaged.');
		return false;
	}
}

// Give an unlocked encrypted book a recovery key, replacing any it has, and write the
// recovery file to savePath. The password is asked for so that a typo can't become the
// new password. Nothing changes unless both files can be written.
// Resolves to where the file ended up (see stageRecoveryFile).
function doSetRecoveryKey(bookName, password, savePath) {
	return inBookQueue(bookHandles[bookName], function () { return setRecoveryKey(bookName, password, savePath); });
}

async function setRecoveryKey(bookName, password, savePath) {
	var info = bookHandles[bookName];
	var action = 'changing its recovery key';
	requireEncrypted(info, action);

	if (!(await isBookPassword(bookName, password))) throw new Error('That isn\u2019t this book\u2019s password.');
	requireUnlocked(info, action);
	var recovery = await createRecoveryKey(bookName);
	requireUnlocked(info, action);
	if (!isMultiBookMode) info.collections = collections;

	var packed = await packVault({ collections: info.collections }, password, recovery.publicKey);

	// Prove the file opens the new vault before either is written
	await openVaultWithRecovery(packed.bytes, recovery.fileText);
	requireUnlocked(info, action);

	var staged = stageRecoveryFile(savePath, recovery.fileText);
	try {
		namedBookWriteBin(bookName, 'vault.enc', packed.bytes);
	} catch (err) {
		staged.undo();
		throw err;
	}

	setBookKey(info, packed);
	var savedAt = staged.finish();

	// The backup still opens with any earlier recovery file
	dropOldBackup(bookName);
	return savedAt;
}

// Take the recovery key away: the book goes back to opening with its password only
function doRemoveRecoveryKey(bookName, password) {
	return inBookQueue(bookHandles[bookName], function () { return removeRecoveryKey(bookName, password); });
}

async function removeRecoveryKey(bookName, password) {
	var info = bookHandles[bookName];
	var action = 'removing its recovery key';
	requireEncrypted(info, action);

	if (!(await isBookPassword(bookName, password))) throw new Error('That isn\u2019t this book\u2019s password.');
	requireUnlocked(info, action);
	if (!isMultiBookMode) info.collections = collections;

	var packed = await packVault({ collections: info.collections }, password, null);
	requireUnlocked(info, action);

	namedBookWriteBin(bookName, 'vault.enc', packed.bytes);
	setBookKey(info, packed);
	dropOldBackup(bookName);
}

// Encrypt a plain book into vault.enc
function doEncryptBook(bookName, password) {
	return inBookQueue(bookHandles[bookName], function () { return encryptBook(bookName, password); });
}

async function encryptBook(bookName, password) {
	var info = bookHandles[bookName];
	if (info.isEncrypted) throw new Error('This book is already encrypted.');

	if (!isMultiBookMode) {
        info.collections = collections;
    }

	// Ensure data is loaded
	if (!info.isUnlocked) await loadPlainBook(bookName);

	// Encrypt collections
	var packed = await packVault({ collections: info.collections }, password, null);
	var newKey = packed.key;
	await namedBookWriteBin(bookName, 'vault.enc', packed.bytes);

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
	setBookKey(info, packed);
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
function doDecryptBook() {
	var bookName = editingBookName;
	return inBookQueue(bookHandles[bookName], function () { return decryptBook(bookName); });
}

async function decryptBook(bookName) {
	var info = bookHandles[bookName];

	// Locking empties info.collections, so carrying on would write no .txt files and then
	// delete vault.enc: the whole book would be lost
	requireEncrypted(info, 'removing encryption');

	// Write each collection back to .txt. files
	for (var filename in info.collections) {
		await namedBookWriteFile(bookName, filename, buildFileText(info.collections[filename]));
	}

	// Remove encrypted vault file and its backup (both hold the data under the old password)
	await namedBookDeleteFile(bookName, 'vault.enc');
	dropOldBackup(bookName);

	// Update State
	info.isEncrypted = false;
	setBookKey(info, null);

	// Update UI
	var btn = findByData(booksList, 'book', bookName);
	if (btn) {
		var lk = btn.querySelector('.book-lock');
		if (lk) lk.remove();

		var meta = btn.querySelector('.book-meta');
		var cnt  = Object.keys(info.collections).length;

		if (meta) meta.textContent = cnt + ' collection' + (cnt !== 1 ? 's' : '') + ' \xb7 plain text';
	}

	// Sync active state
	if (activeBookName === bookName || !isMultiBookMode) 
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

	showToast('"' + bookName + '" decrypted');

	// Close Modal Edit
	if (editingBookName === bookName) editBookOverlay.classList.remove('open');
}
