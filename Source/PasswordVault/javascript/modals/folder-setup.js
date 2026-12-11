// ═══════════════════════════════
// MODALS / FOLDER-SETUP - the "No vault folder set" prompt
// Shown at launch when there is no vault folder, or when the saved one can't be
// found (moved, renamed, deleted, drive unplugged). The three options are the
// shared actions from vault/vault-folder.js, so they behave exactly like the
// buttons in Settings.
// ═══════════════════════════════

(function () {
	var overlay = document.getElementById('folderSetupOverlay');
	var titleEl = document.getElementById('folderSetupTitle');
	var leadEl = document.getElementById('folderSetupLead');
	var missingBox = document.getElementById('folderSetupMissing');
	var missingPathEl = document.getElementById('folderSetupMissingPath');
	var infoEl = document.getElementById('folderSetupInfo');
	var autoBtn = document.getElementById('folderOptAuto');
	var autoPathEl = document.getElementById('folderOptAutoPath');
	var autoTag = document.getElementById('folderOptAutoTag');
	var createBtn = document.getElementById('folderOptCreate');
	var existingBtn = document.getElementById('folderOptExisting');
	var retryBtn = document.getElementById('folderSetupRetry');
	var laterBtn = document.getElementById('folderSetupLater');
	var closeBtn = document.getElementById('folderSetupClose');

	var DEFAULT_INFO = 'You can change this later in Settings.';
	var MISSING_INFO = 'Nothing on disk has been changed.';
	var options = [autoBtn, createBtn, existingBtn];
	var missingPath = null;

	function setBusy(busy) {
		options.concat([retryBtn]).forEach(function (b) { b.disabled = busy; });
	}

	// @param {'none'|'missing'} mode
	// @param {string} [path] - the saved folder that couldn't be found (mode 'missing')
	window.openFolderSetupModal = function (mode, path) {
		var missing = mode === 'missing';
		missingPath = missing ? path : null;

		titleEl.textContent = missing ? 'Vault folder not found' : 'No vault folder set';
		leadEl.textContent = missing
			? 'Password Vault can\u2019t find the folder it saves your passwords to. It may have been moved, renamed or deleted, or its drive may be disconnected.'
			: 'Password Vault saves your passwords to your vault folder. Choose how you\u2019d like to set one up.';
		missingBox.hidden = !missing;
		missingPathEl.textContent = missing ? path : '';
		retryBtn.hidden = !missing;
		infoEl.textContent = missing ? MISSING_INFO : DEFAULT_INFO;
		infoEl.classList.remove('error');

		// A vault folder that is just on an unplugged drive is fixed by plugging it in, not by
		// starting a new one, so don't steer people towards "create" in that case
		autoTag.hidden = missing;

		// Show exactly where "Create automatically" will put it
		window.electronAPI.getAutoVaultPath().then(function (p) {
			autoPathEl.textContent = p || '';
		}).catch(function () { autoPathEl.textContent = ''; });

		if (!overlay.classList.contains('open')) {
			overlay.classList.add('open');
			setTimeout(function () { window.focus(); (missing ? retryBtn : autoBtn).focus(); }, 50);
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

	// "Not now" just leaves the app with the empty state, which has its own button
	laterBtn.addEventListener('click', closeFolderSetupModal);
	closeBtn.addEventListener('click', closeFolderSetupModal);
	overlay.addEventListener('click', function (e) { if (e.target === overlay) closeFolderSetupModal(); });
})();
