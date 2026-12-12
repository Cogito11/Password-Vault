// MODALS / UNLOCK - vault unlock modal
// Handles both single-book and multi-book unlock flows.

// Show/Hide toggle for the password field
wirePwToggle(vaultUnlockPw);

// Open the vault-unlock modal, pre-filling the book name label.
function openVaultUnlockModal(bookName) {
	// bookName is null in single-book mode
	vaultUnlockBookName.textContent = (bookName !== null) ? bookName : vaultName();

	vaultUnlockPw.value = '';
	vaultUnlockError.style.display = 'none';
	vaultUnlockBtn.disabled = false;
	vaultUnlockBtn.textContent = 'Unlock';
	vaultUnlockInfo.textContent = '';
	vaultRecoveryBtn.disabled = false;
	showRecoveryOption(bookName);
	vaultUnlockOverlay.classList.add('open');

	setTimeout(function () { window.focus(); vaultUnlockPw.focus(); }, 100);
}

function vaultEncPath(bookName) {
	return window.vault.joinPath(isMultiBookMode ? bookHandles[bookName].path : _electronVaultPath, 'vault.enc');
}

// Only a book that has a recovery key offers to open with one
function showRecoveryOption(bookName) {
	var has = false;
	try { has = hasRecoveryKey(new Uint8Array(window.vault.readFileBin(vaultEncPath(bookName)))); }
	catch (_) { /* unlocking will report what is wrong with it */ }

	vaultRecoveryBtn.style.display = has ? '' : 'none';
}

// Close handlers

vaultUnlockClose.addEventListener('click', function () {
	vaultUnlockOverlay.classList.remove('open');
	unlockingBookName = null;
});

vaultUnlockOverlay.addEventListener('click', function (e) {
	if (e.target !== vaultUnlockOverlay) return;

	vaultUnlockOverlay.classList.remove('open');
	unlockingBookName = null;
});

vaultUnlockPw.addEventListener('keydown', function (e) {
	if (e.key === 'Enter') vaultUnlockBtn.click();
});

// Decrypt a book with its password, or with options.recovery (the text of its recovery
// file) instead, and open it. Throws if that fails; err.stage says how far
// it got ('read', 'check', 'decrypt' or 'parse') so the caller can explain what went wrong.
// Used by the unlock prompt, and right after a book is created (its password is already known).
// options.quiet skips the "unlocked" toast.
async function unlockBookWithPassword(bookName, pw, options) {
	var quiet = !!(options && options.quiet);

	// How far unlocking got, so a failure can be explained accurately
	var stage = 'read';

	try {
		// Read vault.enc
		var buf = new Uint8Array(window.vault.readFileBin(vaultEncPath(bookName)));

		stage = 'decrypt';
		var opened = options && typeof options.recovery === 'string'
			? await openVaultWithRecovery(buf, options.recovery)
			: await openVault(buf, pw);
		var key = opened.key;

		stage = 'parse';
		var payload = JSON.parse(new TextDecoder().decode(opened.plain));

		vaultUnlockOverlay.classList.remove('open');

		if (isMultiBookMode) 
		{
			var info = bookHandles[bookName];
			setBookKey(info, opened);
			info.collections = payload.collections || {};
			info.isUnlocked = true;

			var meta = document.getElementById('book-meta-' + bookName);
			if (meta) 
			{
				var cnt = Object.keys(info.collections).length;
				meta.textContent = cnt + ' collection' + (cnt !== 1 ? 's' : '') + ' \xb7 encrypted';
			}

			var bookBtn = findByData(booksList, 'book', bookName);
			if (bookBtn) 
			{
				var lk = bookBtn.querySelector('.book-lock');
				if (lk) lk.remove();
			}

			activateBook(bookName, bookBtn);
			if (!quiet) showToast(bookName + ' unlocked');
			unlockingBookName = null;

		} 
		else 
		{
			// Single-book mode
			vaultKey = key;
			isEncryptedVault = true;
			collections = payload.collections || {};

			var info = bookHandles[vaultName()];
			if (info) 
			{
				setBookKey(info, opened);
				info.collections = collections;
				info.isUnlocked = true;

				var bookBtn = findByData(booksList, 'book', vaultName());
				if (bookBtn) 
				{
					var lk = bookBtn.querySelector('.book-lock');
					if (lk) lk.remove();
				}
			}

			var results = Object.keys(collections).sort().map(function (k) {
				return { name: k, entries: collections[k] };
			});

			buildSidebar(results);
			if (!quiet) showToast(vaultName() + ' unlocked');
		}
		
	} catch (err) {
		err.stage = err.stage || stage;
		throw err;
	}
}

// Unlock attempt, with the typed password or (when given) the text of a recovery file

async function attemptUnlock(recoveryText) {
	var bookName = unlockingBookName;
	var label = vaultUnlockBookName.textContent;
	var pw = vaultUnlockPw.value;

	vaultUnlockBtn.disabled = true;
	vaultRecoveryBtn.disabled = true;
	vaultUnlockBtn.textContent = 'Unlocking\u2026';
	vaultUnlockError.style.display = 'none';

	try {
		if (recoveryText === undefined) {
			await unlockBookWithPassword(bookName, pw);
		} else {
			// No new password is asked for: the file may just be how they get in
			await unlockBookWithPassword(bookName, null, { recovery: recoveryText, quiet: true });
			showToast(label + ' unlocked with its recovery file. You can set a new password in Edit.');
		}
	} catch (err) {
		var stage = err.stage || 'read';

		// Mention the backup copy if there is one
		var hasBackup = false;
		try {
			var folder = isMultiBookMode && bookHandles[bookName] ? bookHandles[bookName].path : _electronVaultPath;
			hasBackup = !!folder && window.vault.exists(window.vault.joinPath(folder, 'vault.enc.bak'));
		} catch (_) { /* can't tell, so don't mention it */ }

		vaultUnlockError.textContent = unlockFailureMessage(stage, err, hasBackup);
		vaultUnlockError.style.display = 'block';
		vaultUnlockBtn.disabled = false;
		vaultRecoveryBtn.disabled = false;
		vaultUnlockBtn.textContent = 'Unlock';
	}
}

vaultUnlockBtn.addEventListener('click', function () {
	if (vaultUnlockPw.value) attemptUnlock();
});

vaultRecoveryBtn.addEventListener('click', function () { vaultRecoveryFile.click(); });

vaultRecoveryFile.addEventListener('change', async function () {
	var file = vaultRecoveryFile.files[0];
	if (!file) return;

	var text = '';
	try {
		// A recovery file is a few KB, so don't read something huge
		if (file.size < 100000) text = await file.text();
	} catch (_) { /* reported below as not being a recovery file */ }

	vaultRecoveryFile.value = ''; // so that the same file can be picked again

	// The prompt may have been closed meanwhile
	if (vaultUnlockOverlay.classList.contains('open')) attemptUnlock(text);
});
