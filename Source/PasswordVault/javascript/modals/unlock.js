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
	vaultUnlockOverlay.classList.add('open');

	setTimeout(function () { window.focus(); vaultUnlockPw.focus(); }, 100);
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

// Decrypt a book with its password and open it. Throws if that fails; err.stage says how far
// it got ('read', 'check', 'decrypt' or 'parse') so the caller can explain what went wrong.
// Used by the unlock prompt, and right after a book is created (its password is already known).
// options.quiet skips the "unlocked" toast.
async function unlockBookWithPassword(bookName, pw, options) {
	var quiet = !!(options && options.quiet);

	// How far unlocking got, so a failure can be explained accurately
	var stage = 'read';

	try {
		// Read vault.enc
		var encPath = isMultiBookMode
			? window.vault.joinPath(bookHandles[bookName].path, 'vault.enc')
			: window.vault.joinPath(_electronVaultPath, 'vault.enc');

		var buf = new Uint8Array(window.vault.readFileBin(encPath));

		stage = 'check';
		// 16 byte salt + 12 byte IV + at least the 16 byte authentication tag
		if (buf.length < 44) throw new Error('too short');

		var salt = buf.slice(0, 16);
		var iv = buf.slice(16, 28);
		var ct = buf.slice(28);

		stage = 'decrypt';
		var key = await deriveKey(pw, salt);
		var pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: iv }, key, ct);

		stage = 'parse';
		var payload = JSON.parse(new TextDecoder().decode(pt));

		vaultUnlockOverlay.classList.remove('open');

		if (isMultiBookMode) 
		{
			var info = bookHandles[bookName];
			info.key = key;
			info.salt = salt;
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
				info.key = key;
				info.salt = salt;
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
		err.stage = stage;
		throw err;
	}
}

// Unlock attempt

vaultUnlockBtn.addEventListener('click', async function () {
	var pw = vaultUnlockPw.value;
	if (!pw) return;

	vaultUnlockBtn.disabled = true;
	vaultUnlockBtn.textContent = 'Unlocking\u2026';
	vaultUnlockError.style.display = 'none';

	try {
		await unlockBookWithPassword(unlockingBookName, pw);
	} catch (err) {
		var stage = err.stage || 'read';

		// Mention the backup copy if there is one
		var hasBackup = false;
		try {
			var folder = isMultiBookMode && bookHandles[unlockingBookName] ? bookHandles[unlockingBookName].path : _electronVaultPath;
			hasBackup = !!folder && window.vault.exists(window.vault.joinPath(folder, 'vault.enc.bak'));
		} catch (_) { /* can't tell, so don't mention it */ }

		vaultUnlockError.textContent = unlockFailureMessage(stage, err, hasBackup);
		vaultUnlockError.style.display = 'block';
		vaultUnlockBtn.disabled = false;
		vaultUnlockBtn.textContent = 'Unlock';
	}
});
