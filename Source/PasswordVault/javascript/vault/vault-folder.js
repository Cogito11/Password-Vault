// ═══════════════════════════════
// VAULT / VAULT-FOLDER - choosing, creating and changing the vault folder
// The one place that knows how to point the app at a folder. Used by the
// Vault Folder section in Settings, the "no vault folder" prompt and the
// empty-state button, so they all behave the same way.
// ═══════════════════════════════

var vaultFolderBusy = false;

// Last segment of a path, for messages
function folderLabel(p) {
	return String(p || '').split(/[\/\\]/).filter(Boolean).pop() || String(p || '');
}

// Wrap an action so only one runs at a time and a failure becomes a readable toast.
// The wrapped action resolves to true when the vault folder was changed, false if
// the person backed out (or it failed).
function guardedFolderAction(action) {
	return async function () {
		if (vaultFolderBusy) return false;
		vaultFolderBusy = true;

		try {
			return !!(await action());
		} catch (err) {
			showToast('Could not set up the vault folder: ' + ((err && err.message) || 'unknown error'));
			return false;
		} finally {
			vaultFolderBusy = false;
		}
	};
}

// Encrypted books that are unlocked right now (plain books hold nothing secret in memory)
function anyBookUnlocked() {
	return Object.keys(bookHandles).some(function (name) {
		return bookHandles[name].isEncrypted && bookHandles[name].isUnlocked;
	});
}

// Changing folders locks everything that is open, so say so first
async function confirmLeaveVault() {
	if (!anyBookUnlocked()) return true;

	return showConfirm(
		'Change vault folder?',
		'Every book that is currently unlocked will be locked again.',
		'Change folder'
	);
}

// What to tell the person after a vault folder was created (or an existing one reused).
// `lock` is what askToLockStarterBook returned.
function createdMessage(result, createdText, reusedText, lock) {
	if (result.starterBook) {
		return createdText + ', with a ' + (lock ? 'locked ' : '') + '\u201c' + result.starterBook + '\u201d book ready'
			+ (lock && lock.recoveryPath ? ' and a recovery file saved' : '');
	}
	return result.existed ? reusedText : createdText;
}

// A brand-new vault comes with an empty starter book. Ask whether to lock it before the vault is
// loaded. Resolves to { password, recoveryPath } to lock it, or null to leave it unlocked. An
// existing folder that was reused gets no starter book, so there is nothing to ask about.
function askToLockStarterBook(created) {
	if (!created || !created.starterBook) return Promise.resolve(null);
	return askLockStarterBook(created.starterBook, created.path);
}

// An error message as a sentence, so that more can follow it
function asSentence(message) {
	var text = String(message || 'unknown error').trim();
	return /[.!?]$/.test(text) ? text : text + '.';
}

// Make vaultPath THE vault folder: remember it, drop whatever was open, load it.
// `created` is the result of creating the folder: a brand-new vault opens on its starter book,
// locked (and given a recovery file) as `lock` says, when one is given.
async function useVaultFolder(vaultPath, message, created, lock) {
	await window.electronAPI.setDefaultPath(vaultPath);
	if (created && created.starterBook) saveLastBook(vaultPath, created.starterBook);

	resetVaultState();
	setNoFolderState(false);
	closeFolderSetupModal();

	await loadFromElectronPath(vaultPath);

	// Lock the starter book, and give it a recovery file, if that was asked for. It is still
	// empty, so nothing is at risk if this fails: say what did happen, and that Edit can do the rest.
	if (lock && created && created.starterBook && bookHandles[created.starterBook]) {
		var starter = created.starterBook;
		var locked = false;

		try {
			await doEncryptBook(starter, lock.password);
			locked = true;

			if (lock.recoveryPath) {
				var savedAt = await doSetRecoveryKey(starter, lock.password, lock.recoveryPath);
				reportRecoveryFileName(lock.recoveryPath, savedAt);
			}
		} catch (err) {
			message = locked
				? 'The vault folder was created and \u201c' + starter + '\u201d is locked, but its recovery file could not be saved: ' + asSentence(err && err.message) + ' You can create one from Edit.'
				: 'The vault folder was created, but \u201c' + starter + '\u201d could not be locked: ' + asSentence(err && err.message) + ' You can lock it from Edit.';
		}
	}

	// A brand-new vault opens straight on its starter collection. "All Passwords" has no
	// New Password button (it can't know which collection to add to), so landing there
	// would leave a first-time user with nothing to click.
	if (created && created.starterBook && activeBookName === created.starterBook) {
		var starterBtn = findByData(collList, 'file', created.starterCollection);
		if (starterBtn) openCollection(created.starterCollection, starterBtn);
	}

	if (message) showToast(message);
}

// "Create automatically": Documents/Password Vault
var createVaultFolderAutomatically = guardedFolderAction(async function () {
	// Already the vault folder in use: nothing to switch to (the option is greyed out, this is a safety net)
	var auto = await window.electronAPI.getAutoVaultInfo();
	if (auto.inUse) {
		showToast('That is already your vault folder');
		return false;
	}

	if (!(await confirmLeaveVault())) return false;

	var result = await window.electronAPI.createDefaultVault();
	if (result.error) throw new Error(result.error);

	var lock = await askToLockStarterBook(result);

	await useVaultFolder(result.path, createdMessage(result, 'Vault folder created: ' + folderLabel(result.path), 'Using your existing \u201c' + folderLabel(result.path) + '\u201d folder', lock), result, lock);
	return true;
});

// Pick a location, then create a "Password Vault" folder inside it
var createVaultFolderAtChosenLocation = guardedFolderAction(async function () {
	var parent = await window.vault.openFolder();
	if (!parent) return false;

	if (!(await confirmLeaveVault())) return false;

	var result = await window.electronAPI.createVaultFolderIn(parent);
	if (result.error) throw new Error(result.error);

	var lock = await askToLockStarterBook(result);

	await useVaultFolder(result.path, createdMessage(result, 'Vault folder created in ' + folderLabel(parent), 'Using the existing \u201c' + folderLabel(result.path) + '\u201d folder in ' + folderLabel(parent), lock), result, lock);
	return true;
});

// Use a folder that already exists (an existing vault folder, or an empty one)
var chooseExistingVaultFolder = guardedFolderAction(async function () {
	var chosen = await window.vault.openFolder();
	if (!chosen) return false;

	var name = folderLabel(chosen);

	if (chosen === _electronVaultPath) {
		showToast('\u201c' + name + '\u201d is already your vault folder');
		return false;
	}

	// Every sub-folder of the vault folder becomes a password book, so a folder full of
	// unrelated things (Documents, Downloads...) is almost never what was meant.
	var info = await window.electronAPI.describeFolder(chosen);

	if (info && info.state === 'unrecognised') {
		var go = await showConfirm(
			'Use this folder?',
			'\u201c' + name + '\u201d doesn\u2019t look like a vault folder. Every folder inside it would show up as a password book.\n\nTip: to start fresh, use \u201cCreate new folder\u201d instead.',
			'Use anyway'
		);
		if (!go) return false;
	}

	if (!(await confirmLeaveVault())) return false;

	await useVaultFolder(chosen, 'Vault folder set to \u201c' + name + '\u201d');
	return true;
});

// Forget the vault folder. Nothing on disk is touched.
var disconnectVaultFolder = guardedFolderAction(async function () {
	var ok = await showConfirm(
		'Disconnect vault folder?',
		'Password Vault will forget this folder and lock any open books. Your passwords stay on disk, untouched, and you can connect the folder again at any time.',
		'Disconnect'
	);
	if (!ok) return false;

	await window.electronAPI.setDefaultPath(null);

	resetVaultState();
	setNoFolderState(true);
	refreshVaultFolderSettings();
	showToast('Vault folder disconnected');
	return false; // nothing new is loaded
});


// ═══════════════════════════════
// Vault Folder section in Settings, and the empty-state button
// ═══════════════════════════════

var vaultFolderCard = document.getElementById('vaultFolderCard');
var vaultFolderPathEl = document.getElementById('vaultFolderPath');
var vaultFolderStatusEl = document.getElementById('vaultFolderStatus');
var vaultFolderOpenBtn = document.getElementById('vaultFolderOpen');
var vaultFolderChangeBtn = document.getElementById('vaultFolderChange');
var vaultFolderDisconnectBtn = document.getElementById('vaultFolderDisconnect');

// Open the folder choices for whatever the situation is: no folder yet, a saved folder that can't
// be found, or a working folder that is being replaced
async function openChangeFolderModal() {
	var stored = null;
	try { stored = await window.electronAPI.getDefaultPath(); } catch (_) { /* treat as none */ }

	if (!stored) openFolderSetupModal('none');
	else if (_electronVaultPath === stored) openFolderSetupModal('change', stored);
	else openFolderSetupModal('missing', stored);
}

// Show the saved folder, and whether it could actually be loaded
async function refreshVaultFolderSettings() {
	if (!vaultFolderCard) return;

	var stored = null;
	try { stored = await window.electronAPI.getDefaultPath(); } catch (_) { /* leave it as "not set" */ }

	var state = !stored ? 'none' : (_electronVaultPath === stored ? 'ok' : 'missing');

	vaultFolderCard.dataset.state = state;
	vaultFolderPathEl.textContent = stored || 'No vault folder set';
	vaultFolderPathEl.title = stored || '';
	vaultFolderStatusEl.textContent =
		state === 'ok' ? 'Active' :
		state === 'missing' ? 'Can\u2019t be found or read. It may have been moved, renamed or deleted.' :
		'Choose or create a folder to start saving passwords.';

	vaultFolderOpenBtn.hidden = !stored;
	vaultFolderDisconnectBtn.hidden = !stored;
}

// Show the vault folder in the file manager (the main process opens the saved folder itself)
vaultFolderOpenBtn.addEventListener('click', async function () {
	try {
		var result = await window.electronAPI.openVaultFolder();
		if (result && result.error) showToast('Could not open the vault folder: ' + result.error);
	} catch (err) {
		showToast('Could not open the vault folder: ' + ((err && err.message) || 'unknown error'));
	}
});

// Change folder opens the same choices as the first-run prompt: create one automatically, pick
// a location to create it in, or use an existing folder
vaultFolderChangeBtn.addEventListener('click', openChangeFolderModal);
vaultFolderDisconnectBtn.addEventListener('click', disconnectVaultFolder);

// "Set up vault folder" in the empty state opens the choices directly
rightEmptyChooseBtn.addEventListener('click', openChangeFolderModal);
