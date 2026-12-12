// ═══════════════════════════════
// CRYPTO - AES-256-GCM + PBKDF2
// No plaintext files are written for encrypted books.
//
// vault.enc comes in two layouts.
//
// Without a recovery key, the password's key encrypts the data directly:
//   [16-byte salt][12-byte IV][ciphertext]
//
// With a recovery key, a random data key encrypts the data, and that key is locked
// twice: once with the password's key, and once with the recovery file's public key.
//   ["PVLT"][version 2][16-byte salt][12-byte lock IV][48-byte password lock]
//   [2-byte length][public key][2-byte length][recovery lock]     <- header ends here
//   [12-byte IV][ciphertext]
// Only the recovery file holds the private key. The book can still lock a new data
// key for it (on a password change) using the public key, so the file keeps working.
// The whole header is authenticated with the data, so it can't be altered unnoticed.
// ═══════════════════════════════

// Derives a 256-bit AES-GCM key from a plaintext password and a 16-byte salt
// using PBKDF2-SHA-256 with 200,000 iterations. The key is non-extractable.
async function deriveKey(password, salt) {
	// Import the raw password bytes as a PBKDF2 base key
	var km = await crypto.subtle.importKey(
		'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']
	);

	// Stretch the base key into a final AES-GCM key using the provided salt
	return crypto.subtle.deriveKey(
		{ name: 'PBKDF2', salt: salt, iterations: 200000, hash: 'SHA-256' },
		km,
		{ name: 'AES-GCM', length: 256 },
		false, // non-extractable - the raw key bytes can never be read back out
		['encrypt', 'decrypt']
	);
}

var VAULT_MAGIC = [0x50, 0x56, 0x4c, 0x54]; // "PVLT"
var VAULT_VERSION_RECOVERY = 2;
var RECOVERY_FILE_TYPE = 'password-vault-recovery-key';
var RECOVERY_KEY_ALGORITHM = { name: 'RSA-OAEP', hash: 'SHA-256' };

// An error that says which part of unlocking it belongs to (see unlockFailureMessage)
function vaultError(stage, message) {
	var err = new Error(message);
	err.stage = stage;
	return err;
}

function joinBytes(parts) {
	var out = new Uint8Array(parts.reduce(function (n, p) { return n + p.length; }, 0));
	var at = 0;
	parts.forEach(function (p) { out.set(p, at); at += p.length; });
	return out;
}

// Does this vault.enc have a recovery key?
function hasRecoveryKey(bytes) {
	return bytes.length > 5 && VAULT_MAGIC.every(function (b, i) { return bytes[i] === b; }) && bytes[4] === VAULT_VERSION_RECOVERY;
}

// Splits the header of a vault that has a recovery key into its parts
function readVaultHeader(bytes) {
	var at = 5;

	function take(n) {
		if (at + n > bytes.length) throw vaultError('check', 'too short');
		var part = bytes.slice(at, at + n);
		at += n;
		return part;
	}

	function takeSized() {
		var size = take(2);
		return take(size[0] * 256 + size[1]);
	}

	var header = { salt: take(16), lockIv: take(12), passwordLock: take(48), publicKey: takeSized(), recoveryLock: takeSized() };
	header.length = at;
	return header;
}

function importDataKey(raw) {
	return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

// Encrypts obj with a key already in hand. Pass `header` for a vault with a recovery
// key, or else `salt`. Every call uses a new IV (reusing one breaks GCM security).
async function sealVault(obj, key, salt, header) {
	var iv = crypto.getRandomValues(new Uint8Array(12));
	var params = { name: 'AES-GCM', iv: iv };
	if (header) params.additionalData = header;

	var ct = await crypto.subtle.encrypt(params, key, new TextEncoder().encode(JSON.stringify(obj)));
	return joinBytes([header || salt, iv, new Uint8Array(ct)]);
}

// Decrypts either layout with a key already in hand; resolves to the plaintext bytes
async function decryptVaultData(bytes, key) {
	var start = 16;
	var params = { name: 'AES-GCM' };

	if (hasRecoveryKey(bytes)) {
		start = readVaultHeader(bytes).length;
		params.additionalData = bytes.slice(0, start);
	}

	// IV, then at least the 16 byte authentication tag
	if (bytes.length < start + 28) throw vaultError('check', 'too short');
	params.iv = bytes.slice(start, start + 12);

	return crypto.subtle.decrypt(params, key, bytes.slice(start + 12));
}

// Encrypts obj for a password, and also for a recovery key if its public key is given.
// Always makes a new salt and key. Resolves to the file bytes plus what is needed to
// save the book again: { bytes, key, salt, header }.
async function packVault(obj, password, publicKey) {
	var salt = crypto.getRandomValues(new Uint8Array(16));
	var passwordKey = await deriveKey(password, salt);

	if (!publicKey) {
		return { bytes: await sealVault(obj, passwordKey, salt), key: passwordKey, salt: salt, header: null };
	}

	var raw = crypto.getRandomValues(new Uint8Array(32));
	var start = new Uint8Array(VAULT_MAGIC.concat(VAULT_VERSION_RECOVERY));
	var lockIv = crypto.getRandomValues(new Uint8Array(12));
	var passwordLock = new Uint8Array(await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv: lockIv, additionalData: start }, passwordKey, raw
	));

	var recipient = await crypto.subtle.importKey('spki', publicKey, RECOVERY_KEY_ALGORITHM, false, ['encrypt']);
	var recoveryLock = new Uint8Array(await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, recipient, raw));

	var key = await importDataKey(raw);
	raw.fill(0);

	function size(part) { return new Uint8Array([part.length >> 8, part.length & 255]); }

	var header = joinBytes([start, salt, lockIv, passwordLock, size(publicKey), publicKey, size(recoveryLock), recoveryLock]);

	return { bytes: await sealVault(obj, key, null, header), key: key, salt: null, header: header };
}

// Serialises obj to JSON and encrypts it for a password (no recovery key)
async function packEncrypted(obj, password) {
	return (await packVault(obj, password, null)).bytes;
}

// The data key is right, so a failure from here on means the file is damaged
async function decryptOpened(bytes, key, salt, header) {
	try {
		return { plain: await decryptVaultData(bytes, key), key: key, salt: salt, header: header };
	} catch (err) {
		throw vaultError('damaged', err.message);
	}
}

// Opens either layout with the password. Resolves to { plain, key, salt, header }.
async function openVault(bytes, password) {
	if (!hasRecoveryKey(bytes)) {
		// 16 byte salt + 12 byte IV + at least the 16 byte authentication tag
		if (bytes.length < 44) throw vaultError('check', 'too short');

		var salt = bytes.slice(0, 16);
		var passwordKey = await deriveKey(password, salt);
		return { plain: await decryptVaultData(bytes, passwordKey), key: passwordKey, salt: salt, header: null };
	}

	var parts = readVaultHeader(bytes);
	var raw = new Uint8Array(await crypto.subtle.decrypt(
		{ name: 'AES-GCM', iv: parts.lockIv, additionalData: bytes.slice(0, 5) },
		await deriveKey(password, parts.salt),
		parts.passwordLock
	));
	var key = await importDataKey(raw);
	raw.fill(0);

	return decryptOpened(bytes, key, null, bytes.slice(0, parts.length));
}

// Opens a vault with the text of its recovery file instead of the password
async function openVaultWithRecovery(bytes, fileText) {
	var privateBytes;
	try {
		var file = JSON.parse(fileText);
		if (file.type !== RECOVERY_FILE_TYPE || file.version !== 1) throw new Error('other file');
		privateBytes = Uint8Array.from(atob(file.privateKey), function (c) { return c.charCodeAt(0); });
	} catch (_) {
		throw vaultError('recovery', 'That isn’t a Password Vault recovery file.');
	}

	if (!hasRecoveryKey(bytes)) throw vaultError('recovery', 'This book has no recovery key.');

	var parts = readVaultHeader(bytes);
	var key;
	try {
		var privateKey = await crypto.subtle.importKey('pkcs8', privateBytes, RECOVERY_KEY_ALGORITHM, false, ['decrypt']);
		var raw = new Uint8Array(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, parts.recoveryLock));
		key = await importDataKey(raw);
		raw.fill(0);
	} catch (_) {
		throw vaultError('recovery', 'That recovery file doesn’t open this book. It may belong to another book, or have been replaced.');
	}

	return decryptOpened(bytes, key, null, bytes.slice(0, parts.length));
}

// Makes a new recovery key: the public half goes into the book, the private half only
// into the file text. Resolves to { publicKey, fileText }.
async function createRecoveryKey(bookName) {
	var pair = await crypto.subtle.generateKey(
		{ name: 'RSA-OAEP', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
		true, ['encrypt', 'decrypt']
	);
	var publicKey = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
	var privateKey = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));

	var fileText = JSON.stringify({
		type: RECOVERY_FILE_TYPE,
		version: 1,
		warning: 'Anyone with this file and the password book can open it. Keep it safe, away from the book.',
		book: bookName,
		privateKey: btoa(String.fromCharCode.apply(null, privateKey))
	}, null, 2) + '\n';

	return { publicKey: publicKey, fileText: fileText };
}

// Runs the changes to one book one at a time, in the order they were asked for. Two at
// once could finish out of order and put back an old password or recovery key.
// A book with nothing in progress runs the task straight away.
function inBookQueue(info, task) {
	if (!info) return task();

	var run = info.pending ? info.pending.then(task) : task();
	var settled = run.then(function () {}, function () {});

	info.pending = settled;
	settled.then(function () { if (info.pending === settled) info.pending = null; });
	return run;
}

// Re-encrypts the active book's collections and writes the result back to vault.enc.
// Reuses the existing key and salt or header, with a fresh IV.
// Re-saves a book's encrypted vault using the key AND salt held in memory.
// The salt is taken from memory (stored when the book was unlocked / created)
// rather than re-read from the file on every save: if vault.enc were ever
// damaged, reading the salt back from it would write a vault that can never be
// opened again with the user's password.
function reEncryptBook(bookName) {
	var info = bookHandles[bookName];

	// The active book's collections live in the global; other books keep theirs on the handle
	var activeName = isMultiBookMode ? activeBookName : vaultName();
	var coll = (bookName === activeName) ? collections : (info && info.collections);

	// The key is read when the save runs, so it follows a password change ahead of it
	return inBookQueue(info, async function () {
		var bk = info && info.key;
		var salt = info && info.salt;
		var header = info && info.header;

		if (!bk || !(salt || header)) throw new Error('This book is locked. Unlock it and try again.');

		var out = await sealVault({ collections: coll }, bk, salt, header);

		// Keep the previous version as vault.enc.bak in case this one is ever damaged
		await namedBookWriteBin(bookName, 'vault.enc', out, { backup: true });
	});
}

// Re-saves the active book (kept as the single entry point for existing callers)
async function reEncryptVault() {
	await reEncryptBook(isMultiBookMode ? activeBookName : vaultName());
}

// Decrypts a vault.enc file and checks it contains exactly the expected collections.
// Used before deleting the plaintext originals, so a bad write can never cost data.
async function verifyEncryptedBook(bookName, key, expectedCollections) {
	var buf = namedBookReadBin(bookName, 'vault.enc');
	if (buf.length < 44) throw new Error('Verification failed: the encrypted file is too short.');

	var pt = await decryptVaultData(buf, key);
	var payload = JSON.parse(new TextDecoder().decode(pt));

	if (JSON.stringify(payload.collections) !== JSON.stringify(expectedCollections)) {
		throw new Error('Verification failed: the encrypted copy does not match your data.');
	}
}

// Explains why unlocking failed. Decrypting with a wrong password and decrypting a
// damaged file fail in exactly the same way, so those two can't be told apart. But
// everything around that CAN be: the file missing or unreadable, too short to be a
// vault at all, or decrypting fine but holding unreadable contents. Reporting those
// as "wrong password" would make someone with a damaged vault believe they had
// forgotten their password.
//   stage: 'read' | 'check' | 'decrypt' | 'parse' (how far unlocking got)
function unlockFailureMessage(stage, err, hasBackup) {
	var backupHint = hasBackup ? " A backup copy (vault.enc.bak) is in this book's folder." : '';
	var text = ((err && err.code) || '') + ' ' + ((err && err.message) || '');

	if (stage === 'read') {
		if (/ENOENT/.test(text)) return "vault.enc was not found in this book's folder." + backupHint;
		if (/EACCES|EPERM/.test(text)) return "vault.enc can't be opened (permission denied).";
		return "Couldn't read vault.enc" + (err && err.message ? ': ' + err.message : '.');
	}

	if (stage === 'check') return 'vault.enc looks damaged (the file is too short to be a vault).' + backupHint;
	if (stage === 'parse') return "The password worked, but the vault's contents are damaged." + backupHint;
	if (stage === 'damaged') return 'vault.enc looks damaged: its contents could not be decrypted.' + backupHint;
	if (stage === 'recovery') return err.message;

	// stage === 'decrypt'
	return 'Incorrect password \u2014 please try again.' +
		(hasBackup ? " If you're sure it's right, the file may be damaged: a backup copy (vault.enc.bak) is in this book's folder." : '');
}
