// MODALS / EDIT-BOOK  —  edit password book modal
// Handles renaming, password changes, adding encryption, and removing it.
// A locked book offers none of these, nor deleting, until it is unlocked.

// Close handlers

editBookClose.addEventListener('click', function () { editBookOverlay.classList.remove('open'); });

editBookOverlay.addEventListener('click', function (e) {
	if (e.target === editBookOverlay) editBookOverlay.classList.remove('open');
});

editBookOverlay.addEventListener('keydown', function (e) {
	if (e.key !== 'Enter') return;

	if (e.target.tagName === 'INPUT') 
	{ 
		e.preventDefault(); 
		var target = e.target.id === 'ebRecPw' ? document.getElementById('ebRecSaveBtn') : saveEditBookBtn;
		target.click(); 
	}
});

// Open the edit-book modal for the given book. 
function openEditBookModal(bookName) {
	var info = bookHandles[bookName];

	if (!info) return;

	editingBookName = bookName;
	editBookInfo.textContent = '';
	saveEditBookBtn.disabled = false;
	saveEditBookBtn.textContent = 'Save Changes';
	// A locked book has nothing to save, so the whole footer goes
	saveEditBookBtn.parentElement.style.display = isBookLocked(info) ? 'none' : '';

	if (isBookLocked(info)) buildLockedBookBody(bookName);
	else buildEditBookBody(info.isEncrypted, bookName);
	editBookOverlay.classList.add('open');

	setTimeout(function () { var ni = document.getElementById('ebNameInput'); if (ni) { ni.focus(); ni.select(); } }, 100);
}

// A locked book: say why there is nothing to edit, and offer to unlock it.
function buildLockedBookBody(bookName) {
	var html = '<div style="background:var(--surface2);border:1px solid var(--border);border-radius:8px;padding:12px 14px;display:flex;gap:10px;align-items:flex-start;">';
	html += '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:14px;height:14px;stroke:var(--amber);flex-shrink:0;margin-top:1px;"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
	html += '<div style="font-family:var(--mono);font-size:11px;color:var(--text-muted);line-height:1.6;">\u201c' + esc(bookName) + '\u201d is locked. Unlock it to rename, delete or change it.</div>';
	html += '</div>';
	html += '<button type="button" class="mini-btn primary" id="ebUnlockBtn" style="align-self:flex-start;">Unlock\u2026</button>';

	editBookBody.innerHTML = html;

	document.getElementById('ebUnlockBtn').addEventListener('click', function () {
		editBookOverlay.classList.remove('open');
		promptUnlock(bookName);
	});
}

// Render the modal body HTML for a book that is open to changes (plain, or unlocked).
function buildEditBookBody(isEnc, bookName) {
	var html = '<div class="modal-field">';
	html += '<div class="modal-label">Book Name</div>';
	html += '<input class="modal-input" id="ebNameInput" type="text" value="' + esc(bookName) + '">';
	html += '</div>';

	if (isEnc) 
	{
		// Unlocked encrypted book - can change password or remove encryption
		html += '<div class="modal-field">';
		html += '<div class="modal-label">New Password <span style="color:var(--text-dim);font-size:9px;">(leave blank to keep current)</span></div>';
		html += '<input class="modal-input" id="ebNewPw" type="password" placeholder="New password..." autocomplete="new-password">';
		html += '<div class="pw-strength-track"><div class="pw-strength-bar" id="ebPwStrBar"></div></div>';
		html += '<div class="pw-strength-label" id="ebPwStrLabel"></div>';
		html += '</div>';
		html += '<div class="modal-field">';
		html += '<div class="modal-label">Confirm New Password</div>';
		html += '<input class="modal-input" id="ebNewPwConfirm" type="password" placeholder="Confirm..." autocomplete="new-password">';
		html += '</div>';
		html += '<button class="mini-btn" id="ebDecryptBtn" style="border-color:rgba(224,85,85,0.35);color:#e05555;align-self:flex-start;">Remove Encryption...</button>';
		html += '<div class="recovery-section" id="ebRecovery"></div>';
	} 
	else 
	{
		// Plain book - can add encryption
		html += '<div class="toggle-row">';
		html += '<div class="toggle-label-group">';
		html += '<div class="toggle-label"><svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> Encrypt this book</div>';
		html += '<div class="toggle-sub">Converts .txt files into a single encrypted binary</div>';
		html += '</div>';
		html += '<label class="toggle-switch"><input type="checkbox" id="ebEncToggle"><div class="toggle-track"></div><div class="toggle-thumb"></div></label>';
		html += '</div>';
		html += '<div class="encrypt-fields" id="ebEncFields">';
		html += '<div class="modal-field"><div class="modal-label">Password</div>';
		html += '<input class="modal-input" id="ebEncPw" type="password" placeholder="Enter password..." autocomplete="new-password">';
		html += '<div class="pw-strength-track"><div class="pw-strength-bar" id="ebEncPwStrBar"></div></div>';
		html += '<div class="pw-strength-label" id="ebEncPwStrLabel"></div>';
		html += '</div>';
		html += '<div class="modal-field"><div class="modal-label">Confirm Password</div>';
		html += '<input class="modal-input" id="ebEncPwConfirm" type="password" placeholder="Confirm..." autocomplete="new-password">';
		html += '</div></div>';
	}

	// Deleting lives here, not on the book rows: it takes a deliberate trip into Edit and then a confirmation
	html += '<div class="danger-zone">';
	html += '<div class="danger-zone-text">';
	html += '<div class="danger-zone-title">Delete this book</div>';
	html += '<div class="danger-zone-sub">Permanently removes the book and its collections. This can\u2019t be undone.</div>';
	html += '</div>';
	html += '<button type="button" class="mini-btn danger-zone-btn" id="ebDeleteBtn">Delete book\u2026</button>';
	html += '</div>';

	editBookBody.innerHTML = html;
	wireEditBookListeners(isEnc);
	renderRecoverySection();
}

// Says so if an old recovery file couldn't be replaced and the new one is beside it
function reportRecoveryFileName(chosen, savedAt) {
	if (savedAt === chosen) return;
	showConfirm('Recovery File Saved Under Another Name', 'The old file could not be replaced. Use this one instead:\n' + savedAt, 'OK', { hideCancel: true });
}

// The recovery file part of an unlocked encrypted book
function renderRecoverySection() {
	var box = document.getElementById('ebRecovery');
	if (!box) return;

	var has = !!bookHandles[editingBookName].header;

	var html = '<div class="modal-label">Recovery File</div>';
	html += '<div class="recovery-note">' + (has
		? 'This book has a recovery file that opens it without the password. Changing the password keeps it working, so replace it if someone else may have a copy. Forgot the password? Set a new one above and save it first.'
		: 'Save a file that opens this book if you forget the password. Anyone who has both the file and the book can open it, so keep the file somewhere safe.') + '</div>';
	html += '<input class="modal-input" id="ebRecPw" type="password" placeholder="Current password..." aria-label="Current password" autocomplete="current-password">';
	html += '<div class="recovery-actions">';
	html += '<button type="button" class="mini-btn primary" id="ebRecSaveBtn">' + (has ? 'Replace recovery file\u2026' : 'Create recovery file\u2026') + '</button>';
	if (has) html += '<button type="button" class="mini-btn" id="ebRecRemoveBtn">Remove</button>';
	html += '</div>';
	html += '<div class="recovery-status" id="ebRecStatus" role="status"></div>';

	box.innerHTML = html;
	wirePwToggle(document.getElementById('ebRecPw'));

	document.getElementById('ebRecSaveBtn').addEventListener('click', function () {
		runRecoveryChange(async function (bookName, password) {
			var choice = await window.electronAPI.chooseRecoveryPath(bookName, bookHandles[bookName].path);
			if (choice.canceled) return;
			if (choice.error) throw new Error(choice.error);

			var savedAt = await doSetRecoveryKey(bookName, password, choice.path);
			renderRecoverySection();
			showToast(has ? 'New recovery file saved. The old one no longer opens this book.' : 'Recovery file saved');
			reportRecoveryFileName(choice.path, savedAt);
		});
	});

	var removeBtn = document.getElementById('ebRecRemoveBtn');

	if (removeBtn) removeBtn.addEventListener('click', function () {
		runRecoveryChange(async function (bookName, password) {
			var confirmed = await showConfirm(
				'Remove Recovery File',
				'Stop the recovery file from opening "' + bookName + '"?\n\nAfter this, only the password will open it.',
				'Remove'
			);
			if (!confirmed) return;

			await doRemoveRecoveryKey(bookName, password);
			renderRecoverySection();
			showToast('This book now opens with its password only');
		});
	});
}

// Checks the typed password, then runs a change to the recovery key with the dialog's
// other buttons off, so nothing else can change the book in the middle of it.
async function runRecoveryChange(work) {
	var bookName = editingBookName;
	var password = document.getElementById('ebRecPw').value;

	var say = function (message) {
		var status = document.getElementById('ebRecStatus');
		if (status && editBookOverlay.classList.contains('open') && editingBookName === bookName) status.textContent = message;
		else if (message) showToast(message); // the dialog was closed meanwhile
	};

	if (!password) { say('Enter the book\u2019s current password first.'); return; }

	var buttons = ['saveEditBookBtn', 'ebRecSaveBtn', 'ebRecRemoveBtn', 'ebDecryptBtn', 'ebDeleteBtn'];
	var setBusy = function (busy) {
		buttons.forEach(function (id) {
			var button = document.getElementById(id);
			if (button) button.disabled = busy;
		});
	};

	setBusy(true);
	say('');

	try {
		if (!(await isBookPassword(bookName, password))) say('That isn\u2019t this book\u2019s password.');
		else await work(bookName, password);
	} catch (err) {
		say(err.message);
	}

	setBusy(false);
	if (editBookOverlay.classList.contains('open')) validateEditBook();
}

// Attach event listeners to the dynamically injected fields.
function wireEditBookListeners(isEnc) {
	var nameInput = document.getElementById('ebNameInput');
	if (nameInput) nameInput.addEventListener('input', validateEditBook);

	// Delete asks for its own confirmation; the modal closes only if the book is really gone
	var deleteBtn = document.getElementById('ebDeleteBtn');
	if (deleteBtn) deleteBtn.addEventListener('click', async function () {
		if (await deleteBook(editingBookName)) editBookOverlay.classList.remove('open');
	});

	if (isEnc) 
	{
		var newPwEl = document.getElementById('ebNewPw');
		var strBar = document.getElementById('ebPwStrBar');
		var strLabel = document.getElementById('ebPwStrLabel');

		if (newPwEl) 
		{
			wirePwToggle(newPwEl);
			newPwEl.addEventListener('input', function () {
				updatePwStrength(this.value, strBar, strLabel);
				validateEditBook();
			});
		}

		var conf = document.getElementById('ebNewPwConfirm');
		if (conf) { wirePwToggle(conf); conf.addEventListener('input', validateEditBook); }

		var decBtn = document.getElementById('ebDecryptBtn');

		if (decBtn) 
		{
			decBtn.addEventListener('click', async function () {
				var confirmed = await showConfirm(
					'Remove Encryption',
					'Remove encryption from "' + editingBookName + '"?\n\nAll collections will be written as plain .txt files.',
					'Remove'
				);

				if (!confirmed) return;
				
				try {
					await doDecryptBook();
				} catch (err) {
					editBookInfo.textContent = 'Error: ' + err.message;
					showToast(err.message); // the dialog is already gone if the book was locked
				}
			});
		}
	}

	if (!isEnc) {
		var encToggle = document.getElementById('ebEncToggle');
		var encFields = document.getElementById('ebEncFields');

		if (encToggle) encToggle.addEventListener('change', function () {
			encFields.classList.toggle('show', this.checked);
			validateEditBook();
		});

		var encPwEl = document.getElementById('ebEncPw');
		var encStrBar = document.getElementById('ebEncPwStrBar');
		var encStrLbl = document.getElementById('ebEncPwStrLabel');

		if (encPwEl) {
			wirePwToggle(encPwEl);
			encPwEl.addEventListener('input', function () {
				updatePwStrength(this.value, encStrBar, encStrLbl);
				validateEditBook();
			});
		}

		var encConf = document.getElementById('ebEncPwConfirm');
		if (encConf) { wirePwToggle(encConf); encConf.addEventListener('input', validateEditBook); }
	}
}

// Update a password-strength bar and label.
function updatePwStrength(pw, bar, label) {
	var s = 0;
	if (pw.length >= 8) s++;
	if (pw.length >= 14) s++;
	if (/[A-Z]/.test(pw)) s++;
	if (/[0-9]/.test(pw)) s++;
	if (/[^A-Za-z0-9]/.test(pw)) s++;

	var pcts = ['0%', '18%', '36%', '58%', '80%', '100%'];
	var colors = ['var(--text-dim)', '#e05555', '#e8a230', '#a8c84a', '#52c07a', '#52c07a'];
	var labels = ['', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'];

	if (bar) 
	{ 
		bar.style.width = pcts[s]; 
		bar.style.background = colors[s]; 
	}
	
	if (label) 
	{ 
		label.textContent = labels[s]; 
	}
}

// True if renaming this book to newName would collide with another book or folder,
// ignoring case ("Work" and "work" are the same folder on Windows and macOS).
// Changing only the capitalisation of this book's own name is fine.
function bookRenameConflict(info, oldName, newName) {
	if (nameKey(newName) === nameKey(oldName)) return false;

	// Other books we already know about
	var known = Object.keys(bookHandles).some(function (n) { return n !== oldName && nameKey(n) === nameKey(newName); });
	if (known) return true;

	// Folders that exist on disk but aren't loaded (added outside the app)
	var base = isMultiBookMode
		? _electronVaultPath
		: info.path.substring(0, Math.max(info.path.lastIndexOf('/'), info.path.lastIndexOf('\\')));

	try {
		return window.vault.readDir(base).some(function (e) { return nameKey(e.name) === nameKey(newName); });
	} catch (_) {
		return false;
	}
}

// Enable/disable the Save button based on current field values. 
function validateEditBook() {
	var info = bookHandles[editingBookName];
	if (!info) return;

	saveEditBookBtn.disabled = false;
	editBookInfo.textContent = '';

	// Name: must be usable, and must not collide with another book
	var nameField = document.getElementById('ebNameInput');
	if (nameField) 
	{
		var san = sanitizeName(nameField.value);

		if (san.error) 
		{
			editBookInfo.textContent = san.error;
			saveEditBookBtn.disabled = true;
			return;
		}

		if (san.name !== editingBookName && bookRenameConflict(info, editingBookName, san.name)) 
		{
			editBookInfo.textContent = 'A book named "' + san.name + '" already exists.';
			saveEditBookBtn.disabled = true;
			return;
		}

		if (san.changed) editBookInfo.textContent = 'Will be renamed to "' + san.name + '".';
	}

	if (info.isEncrypted && info.isUnlocked) 
	{
		var newPw = (document.getElementById('ebNewPw') || {}).value || '';
		var conf  = (document.getElementById('ebNewPwConfirm') || {}).value || '';

		if (newPw && newPw.length < 6) 
		{
			editBookInfo.textContent = 'Password too short (min 6 chars).';
			saveEditBookBtn.disabled = true;
			return;
		}

		if (newPw && newPw !== conf) 
		{
			editBookInfo.textContent = 'Passwords do not match.';
			saveEditBookBtn.disabled = true;
			return;
		}
	}

	if (!info.isEncrypted) 
	{
		var tog = document.getElementById('ebEncToggle');
		if (tog && tog.checked) 
		{
			var pw = (document.getElementById('ebEncPw') || {}).value || '';
			var pc = (document.getElementById('ebEncPwConfirm') || {}).value || '';

			if (!pw)
			{ 
				saveEditBookBtn.disabled = true; 
				editBookInfo.textContent = 'Enter an encryption password.'; 
				return; 
			}

			if (pw.length < 6) 
			{ 
				saveEditBookBtn.disabled = true; 
				editBookInfo.textContent = 'Password too short (min 6 chars).'; 
				return; 
			}
			
			if (pw !== pc)
			{ 
				saveEditBookBtn.disabled = true; 
				editBookInfo.textContent = pc ? 'Passwords do not match.' : 'Confirm your password.'; 
				return; 
			}
		}
	}
}

// Save

saveEditBookBtn.addEventListener('click', async function () {
	var info = bookHandles[editingBookName];
	if (!info) return;

	var showProblem = function (msg) {
		editBookInfo.textContent = msg;
		saveEditBookBtn.disabled = false;
		saveEditBookBtn.textContent = 'Save Changes';
	};

	// ---- Check EVERYTHING before changing anything, so a problem with (say) the
	// ---- new name can't leave the encryption half-changed.
	var nameInput = document.getElementById('ebNameInput');
	var san = sanitizeName(nameInput ? nameInput.value : '');
	if (san.error) { showProblem(san.error); return; }

	var bookName = editingBookName; // the dialog may be on another book after a wait
	var newName = san.name;
	var renaming = newName !== bookName;

	if (renaming && bookRenameConflict(info, editingBookName, newName)) 
	{
		showProblem('A book named "' + newName + '" already exists.');
		return;
	}

	var newPw = '';
	var encPw = '';
	var changingPassword = false;
	var encrypting = false;

	if (info.isEncrypted && info.isUnlocked) 
	{
		newPw = (document.getElementById('ebNewPw') || {}).value || '';
		var conf = (document.getElementById('ebNewPwConfirm') || {}).value || '';

		if (newPw) 
		{
			if (newPw.length < 6) { showProblem('Password too short (min 6 chars).'); return; }
			if (newPw !== conf) { showProblem('Passwords do not match.'); return; }
			changingPassword = true;
		}
	} 
	else if (!info.isEncrypted) 
	{
		var tog = document.getElementById('ebEncToggle');

		if (tog && tog.checked) 
		{
			encPw = (document.getElementById('ebEncPw') || {}).value || '';
			var encConf = (document.getElementById('ebEncPwConfirm') || {}).value || '';

			if (encPw.length < 6) { showProblem('Password too short (min 6 chars).'); return; }
			if (encPw !== encConf) { showProblem('Passwords do not match.'); return; }
			encrypting = true;
		}
	}

	saveEditBookBtn.disabled = true;
	saveEditBookBtn.textContent = 'Saving...';

	var encryptionApplied = false;

	try {
		// Step 1 - encryption changes
		if (changingPassword) 
		{
			await doChangeBookPassword(bookName, newPw);
			encryptionApplied = true;
			showToast('Password changed');
		} 
		else if (encrypting) 
		{
			await doEncryptBook(bookName, encPw);
			encryptionApplied = true;
		}

		// Step 2 - rename
		if (renaming) await doRenameBook(bookName, newName);

		editBookOverlay.classList.remove('open');
		showToast('Book updated');

	} catch (err) {
		// Be accurate about what did happen if only part of the edit went through
		editBookInfo.textContent = 'Error: ' + err.message + (encryptionApplied ? ' (The encryption change was already saved.)' : '');
		editBookInfo.style.color = '#e05555';
		setTimeout(function () { window.focus(); editBookInfo.style.color = ''; }, 3000);
	}

	saveEditBookBtn.disabled = false;
	saveEditBookBtn.textContent = 'Save Changes';
});
