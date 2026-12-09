// ═══════════════════════════════
// TRAY POPUP - quick search and copy
//
// The window is hidden, not closed, between uses, so what was typed, the scroll
// position and the highlighted field are all still there next time. Results are
// not: they're removed when it hides and fetched again when it's shown, so a
// hidden popup holds nothing from the vault.
// Everything is built with textContent; vault text is never treated as HTML.
// ═══════════════════════════════

(function () {
	var api = window.trayPopup;
	var input = document.getElementById('tpSearch');
	var list = document.getElementById('tpList');
	var statusEl = document.getElementById('tpStatus');
	var lockedEl = document.getElementById('tpLocked');

	var DEBOUNCE_MS = 100;
	var timer = null;
	// Tracked from the main process's messages: with background throttling off,
	// the page still reports itself visible after the window is hidden
	var shown = false;
	var latest = 0;        // only the newest search may draw
	var rows = [];         // [{ el, ref, id }] for each field on screen
	var selectedId = null;
	var copiedId = null;
	var scrollTop = 0;

	function make(tag, className, text) {
		var el = document.createElement(tag);
		el.className = className;
		if (text !== undefined) el.textContent = text;
		return el;
	}

	function setStatus(text, warn) {
		statusEl.textContent = text;
		statusEl.classList.toggle('warn', !!warn);
	}

	function clearResults() {
		clearTimeout(timer);
		latest++;
		rows = [];
		list.textContent = '';
	}

	function emptyMessage(data) {
		if (!data) return 'Password Vault isn’t ready yet. Try again in a moment.';
		if (!data.hasVault) return 'No password folder is open. Open the app to choose one.';
		if (!input.value.trim()) {
			return data.entryCount
				? 'Type to search ' + data.entryCount + ' password' + (data.entryCount === 1 ? '' : 's') + '.'
				: data.lockedBooks ? 'Unlock a book in the app to search it.' : 'There are no passwords to search yet.';
		}
		return 'No matches in your unlocked books.';
	}

	function select(id) {
		selectedId = id;
		rows.forEach(function (row) { row.el.classList.toggle('selected', row.id === id); });
	}

	function markCopied() {
		rows.forEach(function (row) {
			var isCopied = row.id === copiedId;
			row.el.classList.toggle('copied', isCopied);
			row.el.querySelector('.tp-copy').textContent = isCopied ? 'COPIED' : 'COPY';
		});
	}

	function render(data) {
		list.textContent = '';
		rows = [];

		lockedEl.textContent = data && data.lockedBooks
			? data.lockedBooks + ' locked book' + (data.lockedBooks === 1 ? '' : 's') + ' not searched'
			: '';
		if (data && data.theme) document.documentElement.setAttribute('data-theme', data.theme);

		if (!data || !data.matches.length) {
			var empty = make('div', 'tp-empty', emptyMessage(data));
			if (!input.value.trim()) {
				empty.classList.add('tp-welcome');
				empty.prepend(document.getElementById('tpMagnifier').content.cloneNode(true));
			}
			list.appendChild(empty);
			return;
		}

		data.matches.forEach(function (match) {
			var card = make('div', 'tp-entry');
			var title = make('div', 'tp-title');
			title.appendChild(make('div', 'tp-name', match.name));
			title.appendChild(make('div', 'tp-where', match.book + ' › ' + match.collectionName));
			card.appendChild(title);

			match.attrs.forEach(function (attr, attrIndex) {
				var ref = {
					book: match.book, collection: match.collection, index: match.index,
					name: match.name, attrIndex: attrIndex, key: attr.key
				};
				var row = { ref: ref, id: JSON.stringify(ref), el: make('button', 'tp-attr') };
				row.el.type = 'button';
				row.el.title = 'Copy ' + attr.key;
				row.el.appendChild(make('span', 'tp-key', attr.key));
				row.el.appendChild(make('span', 'tp-val', attr.secret ? '••••••••' : attr.preview));
				row.el.appendChild(make('span', 'tp-copy', 'COPY'));
				row.el.addEventListener('click', function () { copy(row); });
				rows.push(row);
				card.appendChild(row.el);
			});

			list.appendChild(card);
		});

		if (data.total > data.matches.length) {
			list.appendChild(make('div', 'tp-empty', (data.total - data.matches.length) + ' more. Keep typing to narrow it down.'));
		}

		var stillThere = rows.some(function (row) { return row.id === selectedId; });
		select(stillThere ? selectedId : rows.length ? rows[0].id : null);
		markCopied();
	}

	async function search() {
		clearTimeout(timer);
		if (!shown) return;
		var mine = ++latest;
		var data = null;
		try { data = await api.search(input.value); } catch (_) { /* shown as "not ready" */ }
		if (mine !== latest) return;
		render(data);
		list.scrollTop = scrollTop;
	}

	async function copy(row) {
		select(row.id);
		var result = null;
		try { result = await api.copy(row.ref); } catch (_) { /* reported below */ }

		if (!result || !result.ok) {
			setStatus('Couldn’t copy. The entry changed or its book was locked.', true);
			search();
			return;
		}

		copiedId = row.id;
		markCopied();
		setStatus('Copied ' + row.ref.key + (result.clearSeconds ? ' — clipboard clears in ' + result.clearSeconds + 's' : ''));
	}

	input.addEventListener('input', function () {
		scrollTop = 0;
		selectedId = null;
		copiedId = null;
		setStatus('');
		clearTimeout(timer);
		timer = setTimeout(search, DEBOUNCE_MS);
	});

	list.addEventListener('scroll', function () {
		if (rows.length) scrollTop = list.scrollTop;
	});

	document.addEventListener('keydown', function (e) {
		if (e.key === 'Escape') {
			e.preventDefault();
			api.hide();
			return;
		}

		var at = rows.findIndex(function (row) { return row.id === selectedId; });

		if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && rows.length) {
			e.preventDefault();
			var next = Math.min(rows.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)));
			select(rows[next].id);
			rows[next].el.scrollIntoView({ block: 'nearest' });
		} else if (e.key === 'Enter' && e.target === input && at !== -1) {
			// A focused button handles Enter itself
			e.preventDefault();
			copy(rows[at]);
		}
	});

	document.getElementById('tpClose').addEventListener('click', function () { api.hide(); });
	document.getElementById('tpOpen').addEventListener('click', function () { api.openApp(); });

	api.onShown(function () {
		shown = true;
		input.focus();
		input.select(); // typing starts a new search; the old one stays until then
		search();
	});
	api.onHidden(function () {
		shown = false;
		clearResults();
		setStatus('');
	});
	api.onClear(function () {
		clearResults();
		setStatus('');
		search();
	});
})();
