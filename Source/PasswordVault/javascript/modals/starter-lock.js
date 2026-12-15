// ═══════════════════════════════
// MODALS / STARTER-LOCK - "Lock this Password Book?"
// Shown while a new vault folder is being set up, once its starter book exists. The book
// is still empty, so this is the cheapest moment to decide whether it should be encrypted.
// askLockStarterBook(bookName) resolves to the password to lock the book with, or to null
// when it should stay unlocked (including closing the dialog, or pressing Escape).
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
	var infoEl = document.getElementById('starterLockInfo');
	var continueBtn = document.getElementById('starterLockContinue');
	var closeBtn = document.getElementById('starterLockClose');

	var MIN_PASSWORD_LENGTH = 6;
	var settle = null; // resolves the pending askLockStarterBook promise

	wirePwToggle(pwInput);
	wirePwToggle(confirmInput);

	// Enable Continue only when what is on screen can be acted on
	function validate() {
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

		infoEl.textContent = message || 'AES-256-GCM encrypted \u2014 one binary file, no readable text on disk.';
		continueBtn.disabled = !!message;
	}

	// Close the dialog and hand the answer back. Nothing typed stays in the fields.
	function finish(password) {
		overlay.classList.remove('open');
		pwInput.value = '';
		confirmInput.value = '';

		var resolve = settle;
		settle = null;
		if (resolve) resolve(password);
	}

	window.askLockStarterBook = function (bookName) {
		return new Promise(function (resolve) {
			// Only one question at a time: a second ask leaves its book unlocked
			if (settle) { resolve(null); return; }
			settle = resolve;

			leadEl.textContent = 'Your vault starts with a \u201c' + bookName + '\u201d book. Lock it with a password and it is encrypted on disk, so only someone who knows the password can read it.';

			toggle.checked = !!getAppSettings().defaultBookEncrypted;
			fields.classList.toggle('show', toggle.checked);
			pwInput.value = '';
			confirmInput.value = '';
			updatePwStrength('', strBar, strLabel);
			validate();

			overlay.classList.add('open');
			setTimeout(function () { window.focus(); (toggle.checked ? pwInput : continueBtn).focus(); }, 100);
		});
	};

	toggle.addEventListener('change', function () {
		fields.classList.toggle('show', this.checked);
		validate();
		if (this.checked) pwInput.focus();
	});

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

	continueBtn.addEventListener('click', function () {
		if (continueBtn.disabled) return;
		finish(toggle.checked ? pwInput.value : null);
	});

	// Closing is "don't lock it": the book is already created, and can be locked later from Edit
	closeBtn.addEventListener('click', function () { finish(null); });
	overlay.addEventListener('click', function (e) { if (e.target === overlay) finish(null); });
})();
