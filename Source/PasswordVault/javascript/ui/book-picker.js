// ═══════════════════════════════
// UI / BOOK-PICKER - the password book dropdown in the sidebar header
// The button shows the selected book; the dropdown holds the book list (#booksList), so
// picking a book works exactly as it did when the list sat in the sidebar. Under it, a
// small strip holds the selected book's Edit and Lock / Unlock buttons.
//
// "Selected" and "open" are different: an encrypted book can be selected while it is
// locked. Then nothing is decrypted on screen, and the strip offers Unlock.
// ═══════════════════════════════

var LOCKED_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
var UNLOCKED_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>';

// Encrypted and not unlocked
function isBookLocked(info) {
	return !!info && info.isEncrypted && !info.isUnlocked;
}

// Select a book (or null for none): picker label and highlight, strip, and what the
// empty right-hand panel says. Call it whenever the selected book, or its lock state, changes.
function setSelectedBook(bookName) {
	selectedBookName = (bookName && bookHandles[bookName]) ? bookName : null;

	booksList.querySelectorAll('.book-btn').forEach(function (b) {
		b.classList.toggle('active', !!selectedBookName && b.dataset.book === selectedBookName);
	});

	updateBookActions();
	refreshRightEmptyState();
}

// Redraw the picker button and the Edit / Lock strip for the selected book
function updateBookActions() {
	var info = selectedBookName ? bookHandles[selectedBookName] : null;
	var encrypted = !!(info && info.isEncrypted);
	var locked = isBookLocked(info);

	if (info) {
		bookNameEl.textContent = selectedBookName;
	} else {
		bookNameEl.textContent = (isMultiBookMode && Object.keys(bookHandles).length === 0) ? 'No books yet' : 'Select a book';
	}

	// A small padlock on the picker shows whether the book is locked
	bookPickerState.hidden = !encrypted;
	bookPickerState.classList.toggle('locked', locked);
	bookPickerState.innerHTML = locked ? LOCKED_ICON : UNLOCKED_ICON;

	if (info) {
		bookPickerBtn.setAttribute('aria-label', 'Password book: ' + selectedBookName + (encrypted ? (locked ? ', locked' : ', unlocked') : '') + '. Switch book');
	} else {
		bookPickerBtn.removeAttribute('aria-label');
	}

	// Edit is for every book; Lock / Unlock only for encrypted ones (Edit then fills the row)
	bookStrip.hidden = !info;
	bookStrip.classList.toggle('single', !encrypted);
	bookLockBtn.hidden = !encrypted;

	if (encrypted) {
		bookLockIcon.innerHTML = locked ? UNLOCKED_ICON : LOCKED_ICON;
		bookLockText.textContent = locked ? 'Unlock' : 'Lock';
		bookLockBtn.classList.toggle('primary', locked);
		bookLockBtn.title = locked ? 'Enter the password to open this book' : 'Lock this book and wipe its key from memory';
	}
}

// What the right-hand panel says while there is no collection open
var noFolderState = false;

function setNoFolderState(on) {
	noFolderState = !!on;
	refreshRightEmptyState();
}

function refreshRightEmptyState() {
	var info = selectedBookName ? bookHandles[selectedBookName] : null;
	var title = 'Select a collection';
	var text = 'Choose a file on the left to view its passwords.';
	var showChoose = false;
	var showUnlock = false;

	if (noFolderState) {
		title = 'No vault folder set';
		text = 'Password Vault saves your passwords to your vault folder.';
		showChoose = true;
	} else if (isBookLocked(info)) {
		title = '\u201c' + selectedBookName + '\u201d is locked';
		text = 'Unlock this book to see its collections.';
		showUnlock = true;
	} else if (!selectedBookName && isMultiBookMode && _electronVaultPath) {
		if (Object.keys(bookHandles).length === 0) {
			title = 'No password books yet';
			text = 'Open the book dropdown and choose New to create your first book.';
		} else {
			title = 'Select a password book';
			text = 'Choose a book from the dropdown to see its collections.';
		}
	}

	rightEmptyTitle.textContent = title;
	rightEmptyText.textContent = text;
	rightEmptyChooseBtn.hidden = !showChoose;
	rightEmptyUnlockBtn.hidden = !showUnlock;
}

(function () {
	var picker = document.getElementById('bookPicker');
	var btn = document.getElementById('bookPickerBtn');

	function isOpen() { return picker.classList.contains('open'); }

	// Is there a vault loaded to pick from? (booksPanel is shown whenever there is)
	function canOpen() { return booksPanel.classList.contains('visible'); }

	function rows() {
		return Array.prototype.slice.call(booksList.querySelectorAll('.book-btn'));
	}

	function openPicker() {
		if (isOpen() || !canOpen()) return;

		picker.classList.add('open');
		btn.setAttribute('aria-expanded', 'true');

		// Start on the open book so the arrow keys continue from there
		var start = booksList.querySelector('.book-btn.active') || rows()[0];
		if (start) start.focus();
	}

	window.closeBookPicker = function (returnFocus) {
		if (!isOpen()) return;

		picker.classList.remove('open');
		btn.setAttribute('aria-expanded', 'false');
		if (returnFocus) btn.focus();
	};

	btn.addEventListener('click', function () {
		if (isOpen()) closeBookPicker(); else openPicker();
	});

	// Clicking anywhere else closes it
	document.addEventListener('click', function (e) {
		if (isOpen() && !picker.contains(e.target)) closeBookPicker();
	});

	// Any click on a book row closes it: choosing a book, or starting to edit, delete
	// or lock one. Capture phase, because the row's own buttons stop their clicks
	// from bubbling.
	booksList.addEventListener('click', function (e) {
		if (e.target.closest('.book-btn')) closeBookPicker();
	}, true);

	// "New" opens a dialog, so get the dropdown out of its way
	newBookBtn.addEventListener('click', function () { closeBookPicker(); });

	// Edit / Lock / Unlock act on the selected book
	bookEditBtn.addEventListener('click', function () {
		if (selectedBookName) openEditBookModal(selectedBookName);
	});

	bookLockBtn.addEventListener('click', function () {
		var info = selectedBookName ? bookHandles[selectedBookName] : null;
		if (!info || !info.isEncrypted) return;

		if (info.isUnlocked) relockBook(selectedBookName);
		else promptUnlock(selectedBookName);
	});

	rightEmptyUnlockBtn.addEventListener('click', function () {
		if (selectedBookName) promptUnlock(selectedBookName);
	});

	// Keyboard: Escape closes (and doesn't also close the sidebar overlay on narrow
	// windows), the arrow keys move between books
	document.addEventListener('keydown', function (e) {
		if (!isOpen()) return;

		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			closeBookPicker(true);
			return;
		}

		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;

		var list = rows();
		if (!list.length) return;

		var i = list.indexOf(document.activeElement && document.activeElement.closest('.book-btn'));
		var next = e.key === 'ArrowDown' ? i + 1 : i - 1;
		if (i === -1) next = e.key === 'ArrowDown' ? 0 : list.length - 1;

		e.preventDefault();
		list[Math.max(0, Math.min(list.length - 1, next))].focus();
	}, true);
})();
