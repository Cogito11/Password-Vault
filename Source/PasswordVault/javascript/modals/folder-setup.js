// ═══════════════════════════════
// MODALS / FOLDER-SETUP - choosing the vault folder
// One dialog for three situations:
//   'none'     no vault folder is set (first launch, or it was disconnected)
//   'missing'  the saved folder can't be found (moved, deleted, drive unplugged)
//   'change'   a working vault folder is being replaced, from Settings
// The options are the shared actions from vault/vault-folder.js. "Create automatically"
// adapts to what is already in the default location (see showAutoOption).
// ═══════════════════════════════

(function () {
	var overlay = document.getElementById('folderSetupOverlay');
	var titleEl = document.getElementById('folderSetupTitle');
	var leadEl = document.getElementById('folderSetupLead');
	var currentBox = document.getElementById('folderSetupMissing');
	var currentLabelEl = document.getElementById('folderSetupMissingLabel');
	var currentPathEl = document.getElementById('folderSetupMissingPath');
	var infoEl = document.getElementById('folderSetupInfo');
	var autoBtn = document.getElementById('folderOptAuto');
	var autoTitle = document.getElementById('folderOptAutoTitle');
	var autoSub = document.getElementById('folderOptAutoSub');
	var autoPathEl = document.getElementById('folderOptAutoPath');
	var autoTag = document.getElementById('folderOptAutoTag');
	var autoIcon = document.getElementById('folderOptAutoIcon');
	var createBtn = document.getElementById('folderOptCreate');
	var existingBtn = document.getElementById('folderOptExisting');
	var retryBtn = document.getElementById('folderSetupRetry');
	var laterBtn = document.getElementById('folderSetupLater');
	var closeBtn = document.getElementById('folderSetupClose');

	var DEFAULT_INFO = 'You can change this later in Settings.';
	var MISSING_INFO = 'Nothing on disk has been changed.';
	var CHANGE_INFO = 'Your current folder and its passwords are left untouched.';
	var options = [autoBtn, createBtn, existingBtn];
	var missingPath = null;

	// The "Create automatically" option can be in one of three states, depending on what is
	// in the default location (Documents/Password Vault):
	//   nothing there      -> create it
	//   already there      -> offer to switch to it (nothing is created)
	//   it is the vault in use right now -> greyed out, with a message saying so
	var autoState = { inUse: false };

	// One icon per state: a bolt for "quick create", arrows for "switch to it", a tick for "already this one"
	var SVG = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
	var ICON_CREATE = SVG + '<path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>';
	var ICON_SWITCH = SVG + '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/></svg>';
	var ICON_IN_USE = SVG + '<path d="M20 6 9 17l-5-5"/></svg>';

	function showAutoOption(auto, mode) {
		autoState.inUse = !!auto.inUse;
		autoPathEl.textContent = auto.path || '';

		if (auto.inUse) {
			autoTitle.textContent = 'Create automatically';
			autoSub.textContent = 'Your vault folder is already the \u201cPassword Vault\u201d folder in your Documents.';
			autoIcon.innerHTML = ICON_IN_USE;
			autoTag.textContent = 'In use';
			autoTag.classList.add('muted');
			autoTag.hidden = false;
		} else if (auto.exists) {
			autoTitle.textContent = 'Use existing Password Vault folder';
			autoSub.textContent = 'A \u201cPassword Vault\u201d folder already exists in your Documents. Switch to it to keep using what\u2019s inside.';
			autoIcon.innerHTML = ICON_SWITCH;
			autoTag.textContent = 'Found';
			autoTag.classList.remove('muted');
			autoTag.hidden = false;
		} else {
			autoTitle.textContent = 'Create automatically';
			autoSub.textContent = 'Makes a \u201cPassword Vault\u201d folder in your Documents.';
			autoIcon.innerHTML = ICON_CREATE;
			autoTag.textContent = 'Easiest';
			autoTag.classList.remove('muted');
			// A vault folder that is just on an unplugged drive is fixed by plugging it in, not by
			// starting a new one, so don't steer people towards "create" in that case
			autoTag.hidden = mode === 'missing';
		}

		setBusy(false);
	}

	// Buttons are locked while an action runs; the in-use option stays locked regardless
	function setBusy(busy) {
		options.concat([retryBtn]).forEach(function (b) { b.disabled = busy; });
		if (autoState.inUse) autoBtn.disabled = true;
		autoBtn.setAttribute('aria-disabled', autoBtn.disabled ? 'true' : 'false');
	}

	// @param {'none'|'missing'|'change'} mode
	// @param {string} [path] - the folder being shown: the one that couldn't be found ('missing')
	//                          or the current one ('change')
	window.openFolderSetupModal = function (mode, path) {
		var missing = mode === 'missing';
		var change = mode === 'change';
		missingPath = missing ? path : null;

		titleEl.textContent = missing ? 'Vault folder not found' : change ? 'Change vault folder' : 'No vault folder set';
		leadEl.textContent = missing
			? 'Password Vault can\u2019t find the folder it saves your passwords to. It may have been moved, renamed or deleted, or its drive may be disconnected.'
			: change
				? 'Choose a different folder for your passwords. Your current folder and everything in it stays where it is.'
				: 'Password Vault saves your passwords to your vault folder. Choose how you\u2019d like to set one up.';

		currentBox.hidden = !(missing || change);
		currentBox.classList.toggle('neutral', change);
		currentLabelEl.textContent = missing ? 'Looking for' : 'Current folder';
		currentPathEl.textContent = (missing || change) ? path : '';

		retryBtn.hidden = !missing;
		laterBtn.textContent = change ? 'Cancel' : 'Not now';
		infoEl.textContent = missing ? MISSING_INFO : change ? CHANGE_INFO : DEFAULT_INFO;
		infoEl.classList.remove('error');

		// What is in the default location decides how the first option reads. Until we know, it
		// shows the plain "create" wording; the answer arrives a moment later.
		showAutoOption({ path: '', exists: false, inUse: false }, mode);
		window.electronAPI.getAutoVaultInfo().then(function (auto) {
			showAutoOption(auto || {}, mode);

			// If that option was just greyed out while it had focus, hand focus to the next one
			// rather than dropping it on the page behind
			if (autoState.inUse && overlay.classList.contains('open') && (document.activeElement === document.body || document.activeElement === autoBtn)) {
				createBtn.focus();
			}
		}).catch(function () { /* leave the plain wording */ });

		if (!overlay.classList.contains('open')) {
			overlay.classList.add('open');
			setTimeout(function () {
				window.focus();
				// Start on the most useful enabled option
				(missing ? retryBtn : (autoState.inUse ? createBtn : autoBtn)).focus();
			}, 50);
		}
	};

	window.closeFolderSetupModal = function () {
		overlay.classList.remove('open');
		setBusy(false);
	};

	// Run one of the shared actions with the buttons locked. The modal closes itself
	// when the vault folder changes (useVaultFolder); backing out of a picker leaves it open.
	function bindOption(btn, action) {
		btn.addEventListener('click', async function () {
			setBusy(true);
			try { await action(); } finally { setBusy(false); }
		});
	}

	bindOption(autoBtn, createVaultFolderAutomatically);
	bindOption(createBtn, createVaultFolderAtChosenLocation);
	bindOption(existingBtn, chooseExistingVaultFolder);

	// A drive that was unplugged: look again without re-choosing anything
	retryBtn.addEventListener('click', async function () {
		var path = missingPath;
		if (!path) return;

		setBusy(true);
		try {
			await loadFromElectronPath(path);

			if (_electronVaultPath === path) {
				closeFolderSetupModal();
			} else {
				infoEl.textContent = 'Still can\u2019t find it.';
				infoEl.classList.add('error');
			}
		} finally {
			setBusy(false);
		}
	});

	// "Not now" / "Cancel" just close it: the empty state has its own button, and Settings its own
	laterBtn.addEventListener('click', closeFolderSetupModal);
	closeBtn.addEventListener('click', closeFolderSetupModal);
	overlay.addEventListener('click', function (e) { if (e.target === overlay) closeFolderSetupModal(); });
})();
