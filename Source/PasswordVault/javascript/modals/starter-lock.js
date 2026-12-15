// ═══════════════════════════════
// MODALS / STARTER-LOCK - "Lock this Password Book?"
// Shown while a new vault folder is being set up, once its starter book exists. The book
// is still empty, so this is the cheapest moment to decide whether it should be encrypted.
// Locking is on to begin with; a recovery file is an extra, off to begin with.
//
// askLockStarterBook(bookName, vaultPath) resolves to
//   { password, recoveryPath }  lock the book with this password. recoveryPath is where the
//                               recovery file goes (already chosen), or null for no file
//   null                        leave the book unlocked (including closing the dialog, or
//                               pressing Escape)
// ═══════════════════════════════

(function () {
	var overlay = document.getElementById('starterLockOverlay');
	var leadEl = document.getElementById('starterLockLead');
	var toggle = document.getElementById('starterLockToggle');
	var fields = document.getElementById('starterLockFields');
	var pwInput = document.getElementById('starterLockPw');
	var confirmInput = document.getElementById('starterLockPwConfirm');
	var strBar = document.getElementById('starterLockStrBar');
	var strLabel = document.getElementById('starterLockStrLabel');
	var recoveryToggle = document.getElementById('starterLockRecovery');
	var infoEl = document.getElementById('starterLockInfo');
	var continueBtn = document.getElementById('starterLockContinue');
	var closeBtn = document.getElementById('starterLockClose');

	var MIN_PASSWORD_LENGTH = 6;
	var settle = null;        // resolves the pending askLockStarterBook promise
	var askedBook = null;     // the book being asked about
	var askedVaultPath = null; // its vault folder: the recovery file may not be saved inside it
	var choosing = false;     // the save-location dialog is open

	wirePwToggle(pwInput);
	wirePwToggle(confirmInput);

	// Enable Continue only when what is on screen can be acted on
	function validate() {
		infoEl.style.color = '';

		if (!toggle.checked) {
			infoEl.textContent = 'You can lock or unlock it later with Edit.';
			continueBtn.disabled = false;
			return;
		}

		var pw = pwInput.value;
		var message = null;
		if (!pw) message = 'Enter an encryption password.';
		else if (pw.length < MIN_PASSWORD_LENGTH) message = 'Password too short (min ' + MIN_PASSWORD_LENGTH + ' chars).';
		else if (pw !== confirmInput.value) message = confirmInput.value ? 'Passwords do not match.' : 'Confirm your password.';

		infoEl.textContent = message || (recoveryToggle.checked
			? 'Next, you choose where to save the recovery file.'
			: 'AES-256-GCM encrypted \u2014 one binary file, no readable text on disk.');
		continueBtn.disabled = !!message;
	}

	// Close the dialog and hand the answer back. Nothing typed stays in the fields.
	function finish(answer) {
		overlay.classList.remove('open');
		pwInput.value = '';
		confirmInput.value = '';

		var resolve = settle;
		settle = null;
		if (resolve) resolve(answer);
	}

	window.askLockStarterBook = function (bookName, vaultPath) {
		return new Promise(function (resolve) {
			// Only one question at a time: a second ask leaves its book unlocked
			if (settle) { resolve(null); return; }
			settle = resolve;
			askedBook = bookName;
			askedVaultPath = vaultPath || null;

			leadEl.textContent = 'Your vault starts with a \u201c' + bookName + '\u201d book. Lock it with a password and it is encrypted on disk, so only someone who knows the password can read it.';

			// Locking is the suggestion; the recovery file is an extra
			toggle.checked = true;
			recoveryToggle.checked = false;
			fields.classList.add('show');
			pwInput.value = '';
			confirmInput.value = '';
			updatePwStrength('', strBar, strLabel);
			validate();

			overlay.classList.add('open');
			setTimeout(function () { window.focus(); pwInput.focus(); }, 100);
		});
	};

	toggle.addEventListener('change', function () {
		fields.classList.toggle('show', this.checked);
		validate();
		if (this.checked) pwInput.focus();
	});

	recoveryToggle.addEventListener('change', validate);

	pwInput.addEventListener('input', function () {
		updatePwStrength(pwInput.value, strBar, strLabel);
		validate();
	});
	confirmInput.addEventListener('input', validate);

	[pwInput, confirmInput].forEach(function (input) {
		input.addEventListener('keydown', function (e) {
			if (e.key === 'Enter') { e.preventDefault(); if (!continueBtn.disabled) continueBtn.click(); }
		});
	});

	// Ask where the recovery file goes. Resolves to the path, or null when the person backed
	// out or the place isn't allowed: the dialog then stays open, with what was typed.
	async function chooseRecoveryFile() {
		try {
			var choice = await window.electronAPI.chooseRecoveryPath(askedBook, askedVaultPath);
			if (choice.canceled) return null;
			if (choice.error) throw new Error(choice.error);
			return choice.path;
		} catch (err) {
			infoEl.textContent = (err && err.message) || 'Could not choose that location.';
			infoEl.style.color = '#e05555';
			return null;
		}
	}

	continueBtn.addEventListener('click', async function () {
		if (continueBtn.disabled || choosing) return;

		if (!toggle.checked) { finish(null); return; }

		var recoveryPath = null;
		if (recoveryToggle.checked) {
			choosing = true;
			continueBtn.disabled = true;
			recoveryPath = await chooseRecoveryFile();
			choosing = false;

			if (!recoveryPath) {
				// Keep an error message on screen; otherwise just get back to the form
				var error = infoEl.style.color !== '';
				var shown = infoEl.textContent;
				validate();
				if (error) { infoEl.textContent = shown; infoEl.style.color = '#e05555'; }
				return;
			}
		}

		finish({ password: pwInput.value, recoveryPath: recoveryPath });
	});

	// Closing is "don't lock it": the book is already created, and can be locked later from Edit
	closeBtn.addEventListener('click', function () { if (!choosing) finish(null); });
	overlay.addEventListener('click', function (e) { if (e.target === overlay && !choosing) finish(null); });
})();
