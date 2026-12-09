// ═══════════════════════════════
// VAULT / QUICK SEARCH - answers the tray popup (see tray.js)
//
// Searches every book that is open to us right now: plain text books, and
// encrypted books that have been unlocked. Locked books are only counted.
// Secret values are never part of a search result, nor searched.
// ═══════════════════════════════

var QUICK_SEARCH_LIMIT = 30;
var QUICK_PREVIEW_LENGTH = 80;

// [{ name, collections }] for every unlocked book
function quickSearchBooks() {
	return Object.keys(bookHandles).filter(function (name) {
		return bookHandles[name].isUnlocked;
	}).map(function (name) {
		// The book on screen (always the case with a single book) is edited
		// through the `collections` global
		var onScreen = !isMultiBookMode || name === activeBookName;
		return { name: name, collections: onScreen ? collections : bookHandles[name].collections };
	});
}

var quickSearchLoads = {}; // book path -> pending load

// Plain text books are normally read when first clicked. They aren't locked, so
// the popup shouldn't have to wait for that.
function loadPlainBooksForSearch() {
	return Promise.all(Object.keys(bookHandles).map(function (name) {
		var info = bookHandles[name];
		if (info.isEncrypted || info.isUnlocked) return null;

		if (!quickSearchLoads[info.path]) {
			quickSearchLoads[info.path] = loadPlainBook(name)
				.catch(function () { /* unreadable folder: leave it out */ })
				.then(function () { delete quickSearchLoads[info.path]; });
		}
		return quickSearchLoads[info.path];
	}));
}

// Every word typed has to appear somewhere in the entry: its name, collection,
// field names, or the values of fields that aren't secret.
function quickSearch(books, query, limit) {
	var q = String(query || '').trim().toLowerCase();
	var terms = q.split(/\s+/).filter(Boolean);
	var matches = [];
	var entryCount = 0;

	books.forEach(function (book) {
		Object.keys(book.collections).forEach(function (file) {
			var collName = file.replace(/\.txt$/i, '');

			book.collections[file].forEach(function (entry, index) {
				entryCount++;
				if (!terms.length) return;

				var haystack = [entry.name, collName].concat(entry.attrs.map(function (a) {
					return isSecretKey(a.key) ? a.key : a.key + ' ' + a.val;
				})).join('\n').toLowerCase();

				if (!terms.every(function (t) { return haystack.indexOf(t) !== -1; })) return;

				var name = entry.name.toLowerCase();
				matches.push({
					rank: name.indexOf(q) === 0 ? 0 : name.indexOf(q) !== -1 ? 1 : 2,
					book: book.name,
					collection: file,
					collectionName: collName,
					index: index,
					name: entry.name,
					entry: entry
				});
			});
		});
	});

	matches.sort(function (a, b) { return a.rank - b.rank || a.name.localeCompare(b.name); });

	return {
		entryCount: entryCount,
		total: matches.length,
		matches: matches.slice(0, limit || QUICK_SEARCH_LIMIT).map(function (m) {
			return {
				book: m.book,
				collection: m.collection,
				collectionName: m.collectionName,
				index: m.index,
				name: m.name,
				attrs: m.entry.attrs.map(function (a) {
					var secret = isSecretKey(a.key);
					return {
						key: a.key,
						secret: secret,
						preview: secret ? '' : String(a.val).split('\n')[0].slice(0, QUICK_PREVIEW_LENGTH)
					};
				})
			};
		})
	};
}

// The value behind one field of a search result, or null if the book has since
// been locked or the entry has changed place
function quickResolve(books, ref) {
	if (!ref) return null;
	var book = books.filter(function (b) { return b.name === ref.book; })[0];
	var list = book && Object.prototype.hasOwnProperty.call(book.collections, ref.collection) && book.collections[ref.collection];
	var entry = list && list[ref.index];
	var attr = entry && entry.name === ref.name && entry.attrs[ref.attrIndex];
	if (!attr || attr.key !== ref.key) return null;
	return String(attr.val == null ? '' : attr.val);
}

async function handleTrayRequest(type, payload) {
	// If the idle time already ran out, lock first. Otherwise using the popup is
	// activity like any other.
	checkIdle();
	noteActivity();

	var settings = getAppSettings();

	if (type === 'copy') {
		var value = quickResolve(quickSearchBooks(), payload);
		if (value === null) return { ok: false };
		return { ok: true, value: value, clearSeconds: settings.clearClipboardEnabled ? settings.clearClipboardSeconds : 0 };
	}

	await loadPlainBooksForSearch();

	var result = quickSearch(quickSearchBooks(), payload && payload.query);
	result.theme = settings.theme;
	result.hasVault = Object.keys(bookHandles).length > 0;
	result.lockedBooks = Object.keys(bookHandles).filter(function (name) {
		return bookHandles[name].isEncrypted && !bookHandles[name].isUnlocked;
	}).length;
	return result;
}

if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.onTrayRequest === 'function') {
	window.electronAPI.onTrayRequest(handleTrayRequest);
	window.electronAPI.onTrayLockAll(function () { lockAllBooks('tray'); });
}
