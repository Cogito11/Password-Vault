// ═══════════════════════════════
// APP - top-level event wiring
// Connects the sidebar, search, lock/unlock, and startup.
// All heavy logic lives in the module folders, this file only wires them up.
// ═══════════════════════════════

var sidebarNarrowQuery = window.matchMedia('(max-width: 760px)');

function isSidebarNarrow() {
	return sidebarNarrowQuery.matches;
}

function isSidebarOpen() {
	if (isSidebarNarrow()) return document.body.classList.contains('sidebar-open');
	return !document.body.classList.contains('sidebar-collapsed');
}

function updateSidebarToggleUi() {
	var open = isSidebarOpen();
	var label = open ? 'Collapse sidebar' : 'Show sidebar';

	if (!sidebarToggleBtn) return;
	sidebarToggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
	sidebarToggleBtn.setAttribute('aria-label', label);
	sidebarToggleBtn.title = label;
}

function toggleSidebar() {
	if (isSidebarNarrow()) {
		document.body.classList.toggle('sidebar-open');
	} else {
		document.body.classList.toggle('sidebar-collapsed');
		document.body.classList.remove('sidebar-open');
	}

	updateSidebarToggleUi();
}

function closeSidebarOverlay() {
	if (!isSidebarNarrow()) return;

	document.body.classList.remove('sidebar-open');
	updateSidebarToggleUi();
}

if (sidebarToggleBtn) sidebarToggleBtn.addEventListener('click', toggleSidebar);
if (sidebarCloseBtn) sidebarCloseBtn.addEventListener('click', closeSidebarOverlay);

if (sidebarNarrowQuery.addEventListener) {
	sidebarNarrowQuery.addEventListener('change', updateSidebarToggleUi);
} else {
	sidebarNarrowQuery.addListener(updateSidebarToggleUi);
}

updateSidebarToggleUi();

document.addEventListener('keydown', function (e) {
	if (e.key === 'Escape') closeSidebarOverlay();
});

// Re-render the active view, re-applying whatever is currently typed
// in the search box (if anything). Call this instead of renderPasswords()
// after any mutation, so edits/deletes don't reset an active filter.
function refreshActiveView() {
	if (!activeFile) return;

	var q = searchInput.value.toLowerCase();

	// Nothing typed -> plain unfiltered render
	if (!q) {
		renderPasswords();
		return;
	}

	var source = activeFile === '__all__' ? getAllStampedEntries() : collections[activeFile];

	// Hidden (secret) values are not searched, see entryMatchesSearch
	var filtered = source.filter(function (e) { return entryMatchesSearch(e, q); });

	renderPasswords(filtered);
}

// Typing in the search box: wait for a short pause before re-rendering, so a
// large collection isn't rebuilt on every single keystroke. Clearing the box
// re-renders straight away. The pending timer is cancelled when a book is locked
// (see clearDecryptedView), so a search can never run against a locked vault.
searchInput.addEventListener('input', function () {
	clearTimeout(searchDebounceTimer);
	if (!searchInput.value) {
		refreshActiveView();
		return;
	}
	searchDebounceTimer = setTimeout(refreshActiveView, SEARCH_DEBOUNCE_MS);
});

// Sort dropdown: start on the order used last, and redraw (keeping any search) when changed
sortSelect.value = getAppSettings().passwordSort;
sortSelect.addEventListener('change', function () {
	saveAppSettings({ passwordSort: sortSelect.value });
	refreshActiveView();
});

// Electron focus recovery
// After native OS dialogs the renderer loses keyboard focus.
// Re-acquire it on any mousedown inside a modal overlay.
document.querySelectorAll('.modal-overlay').forEach(function (overlay) {
	overlay.addEventListener('mousedown', function () { window.focus(); });
});

// Global Fallback: If any modal is open, force focus on click
document.addEventListener('mousedown', function () {
	if (document.querySelector('.modal-overlay.open')) window.focus();
}, true);

// Startup auto-load, try loading the vault folder when app starts
document.addEventListener('DOMContentLoaded', function () {
  setTimeout(tryAutoLoadDefault, 100); 
});

// If DOM already loaded (Edge Case), run immediately
if (document.readyState !== 'loading') {
	setTimeout(tryAutoLoadDefault, 0);
} 
