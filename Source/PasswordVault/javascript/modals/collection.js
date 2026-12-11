// MODALS / COLLECTION - new collection modal and add-entry modal
// Both share the same overlay, entryModalMode switches between them.

// The collection last added to from All Passwords, per book, so adding several passwords in
// a row from there doesn't mean choosing the collection every time
var lastEntryTarget = {};

function entryTargetKey() {
	return isMultiBookMode ? (activeBookName || '') : '';
}

// Open / close

newCollBtn.addEventListener('click', openModal);
newEntryBtn.addEventListener('click', openEntryModal);
modalClose.addEventListener('click', closeModal);
modalOverlay.addEventListener('click', function (e) { if (e.target === modalOverlay) closeModal(); });

// Open the modal in "new collection" mode. 
function openModal() {
	entryModalMode = 'collection';

	modalEntryList = [];
	
	collNameInput.value = '';
	entryNameInput.value = '';
	attrRows.innerHTML = '';
	modalEntries.innerHTML = '';
	entryCountLbl.textContent = '0 added';
	saveCollBtn.disabled = false;
	saveCollBtn.textContent = 'Save File';
	modalInfo.textContent = 'Name the collection and optionally add passwords.';
	
	document.getElementById('collModalTitle').textContent = 'New Collection';
	document.querySelector('#modalOverlay .modal-field').style.display = '';
	entryTargetField.style.display = 'none';
	
	addDefaultAttrRows();
	
	modalOverlay.classList.add('open');

	setTimeout(function () { window.focus(); collNameInput.focus(); }, 100);
}

// Open the modal in "add entry" mode. The passwords go into the collection picked in the
// dropdown: the open collection to start with, or (from All Passwords) the one used last.
function openEntryModal() {
	var files = Object.keys(collections).sort();

	// Nothing to add to (the button is hidden in this case, so this is only a safety net)
	if (!files.length) {
		showToast('Create a collection first');
		return;
	}

	entryModalMode = 'entry';

	modalEntryList = [];
	
	entryNameInput.value = '';
	attrRows.innerHTML = '';
	modalEntries.innerHTML = '';
	entryCountLbl.textContent = '0 added';
	saveCollBtn.disabled = true;
	saveCollBtn.textContent = 'Add to Collection';
	modalInfo.textContent = 'Add one or more passwords, then save.';
	
	document.getElementById('collModalTitle').textContent = 'New Password';
	document.querySelector('#modalOverlay .modal-field').style.display = 'none';

	entryTargetSelect.innerHTML = '';
	files.forEach(function (file) {
		var opt = document.createElement('option');
		opt.value = file;
		opt.textContent = file.replace(/\.txt$/i, '');
		entryTargetSelect.appendChild(opt);
	});

	var preferred = activeFile === '__all__' ? lastEntryTarget[entryTargetKey()] : activeFile;
	entryTargetSelect.value = files.indexOf(preferred) !== -1 ? preferred : files[0];
	entryTargetField.style.display = '';
	
	addDefaultAttrRows();
	
	modalOverlay.classList.add('open');
	
	setTimeout(function () { window.focus(); entryNameInput.focus(); }, 100);
}

function closeModal() {
	modalOverlay.classList.remove('open');
	document.querySelector('#modalOverlay .modal-field').style.display = '';
	entryTargetField.style.display = 'none';
}

// Attribute row builders 

function addDefaultAttrRows() {
	addAttrRow('Email', '', false);
	addAttrRow('Password', '', false);
}

addAttrBtn.addEventListener('click', function () { addAttrRow('', '', true); });

function addAttrRow(key, val, shouldFocus) {
	// Wrapper groups the row itself with its (initially hidden) generator panel,
	// so removing one attribute removes both together.
	var wrap = document.createElement('div');
	wrap.className = 'attr-row-block';

	var row = document.createElement('div');
	row.className = 'attr-row';

	row.innerHTML =
		'<input class="modal-input attr-key" type="text" placeholder="Key (e.g. Email)" value="' + esc(key) + '">' +
		genAttrValHTML(val) +
		'<button class="attr-row-del" title="Remove">' +
			'<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
		'</button>';

	wrap.appendChild(row);
	wrap.insertAdjacentHTML('beforeend', genPanelHTML());

	row.querySelector('.attr-row-del').addEventListener('click', function () { attrRows.removeChild(wrap); });

	wireAttrGenerator(wrap);

	attrRows.appendChild(wrap);

	if (shouldFocus) row.querySelector('.attr-key').focus();
}

// Keyboard shortcuts (Enter stages an entry)

entryNameInput.addEventListener('keydown', function (e) {
	if (e.key === 'Enter') 
	{
		e.preventDefault(); addEntryBtn.click(); 
	}
});

modalOverlay.addEventListener('keydown', function (e) {
	if (e.key !== 'Enter') return;

	var t = e.target;

	// Enter inside a multi-line value adds a line instead of submitting
	if (t.tagName === 'TEXTAREA') return;

	if (t.classList.contains('attr-key') || t.classList.contains('attr-val')) 
	{
		e.preventDefault();
		addEntryBtn.click();
	}
});

collNameInput.addEventListener('keydown', function (e) {
	if (e.key === 'Enter') 
	{ 
		e.preventDefault(); saveCollBtn.click(); 
	}
});

// Stage entry into the pending list

addEntryBtn.addEventListener('click', function () {
	var name = entryNameInput.value.trim();
	
	if (!name) 
	{
		entryNameInput.focus();
		entryNameInput.style.borderColor = '#e05555';
		setTimeout(function () { entryNameInput.style.borderColor = ''; }, 1200);
		return;
	}

	var attrs = [];
	attrRows.querySelectorAll('.attr-row').forEach(function (row) {
		var k = row.querySelector('.attr-key').value.trim();
		var v = row.querySelector('.attr-val').value; // exactly as typed: a password may start or end with a space
		if (k) attrs.push({ key: k, val: v });
	});

	modalEntryList.push({ name: name, attrs: attrs });
	renderModalEntries();

	entryNameInput.value = '';
	attrRows.innerHTML = '';
	addDefaultAttrRows();
	entryNameInput.focus();
	updateSaveBtn();
});

// Pending-entry list

function renderModalEntries() {
	modalEntries.innerHTML = '';
	entryCountLbl.textContent = modalEntryList.length + ' added';

	modalEntryList.forEach(function (entry, idx) {
		var card = document.createElement('div');
		card.className = 'modal-entry-card';

		var attrsHtml = entry.attrs.map(function (a) {
			return '<div class="modal-entry-attr">' +
				'<span class="modal-entry-attr-key">' + esc(a.key) + '</span>' +
				'<span class="modal-entry-attr-val">' + esc(a.val || '\u2014') + '</span>' +
			'</div>';
		}).join('');

		card.innerHTML =
			'<div class="modal-entry-head">' +
				'<span class="modal-entry-name">' + esc(entry.name) + '</span>' +
				'<span style="font-family:var(--mono);font-size:9px;color:var(--text-dim);margin-right:6px;">' + entry.attrs.length + ' attr</span>' +
				'<button class="modal-entry-del" data-idx="' + idx + '" title="Remove">' +
					'<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
				'</button>' +
			'</div>' +
			(attrsHtml ? '<div class="modal-entry-attrs">' + attrsHtml + '</div>' : '');

		card.querySelector('.modal-entry-del').addEventListener('click', function (e) {
			modalEntryList.splice(parseInt(e.currentTarget.dataset.idx), 1);
			renderModalEntries();
			updateSaveBtn();
		});

		modalEntries.appendChild(card);
	});
}

function updateSaveBtn() {
	var count = modalEntryList.length + ' password' + (modalEntryList.length === 1 ? '' : 's') + ' ready.';
	var info = count;
	var ready;

	if (entryModalMode === 'entry') 
	{
		ready = modalEntryList.length > 0;
	} 
	else 
	{
		var typed = collNameInput.value.trim();
		ready = !!typed;

		if (typed) 
		{
			var san = sanitizeName(typed);

			if (san.error) 
			{
				ready = false;
				info = san.error;
			} 
			else if (collectionNameTaken(san.name + '.txt')) 
			{
				ready = false;
				info = 'A collection named "' + san.name + '" already exists.';
			} 
			else if (san.changed) 
			{
				info = 'Will be saved as "' + san.name + '". ' + count;
			}
		}
	}

	saveCollBtn.disabled = !ready;
	modalInfo.textContent = info;
}

collNameInput.addEventListener('input', updateSaveBtn);

// Save

saveCollBtn.addEventListener('click', async function () {
	if (entryModalMode === 'entry')
	{
		await saveNewEntries();
	} 
	else 
	{
		await saveNewCollection();
	}
});

// Save a brand-new collection file with all staged entries.
async function saveNewCollection() {
	if (!collNameInput.value.trim()) return;

	var san = sanitizeName(collNameInput.value);
	var problem = san.error || (collectionNameTaken(san.name + '.txt') ? 'A collection named "' + san.name + '" already exists.' : null);

	if (problem) 
	{
		modalInfo.textContent = problem;
		modalInfo.style.color = '#e05555';
		setTimeout(function () { window.focus(); modalInfo.style.color = ''; }, 3000);
		return;
	}

	var filename = san.name + '.txt';

	var newEntries = modalEntryList.slice();

	try {
		collections[filename] = newEntries;
		if (isMultiBookMode && activeBookName) bookHandles[activeBookName].collections = collections;

		if (bookIsEncrypted()) 
		{
			await reEncryptVault();
		} 
		else 
		{
			await bookWriteFile(filename, buildFileText(newEntries));
		}

		var allBtnEl = collList.querySelector('.all-btn');
		if (allBtnEl) 
		{
			var total = Object.keys(collections).reduce(function (s, k) { return s + collections[k].length; }, 0);
			allBtnEl.querySelector('.coll-n').textContent = total + ' passwords total';
		}

		if (isMultiBookMode && activeBookName) 
		{
			var meta = document.getElementById('book-meta-' + activeBookName);
			if (meta) 
			{
				var cnt = Object.keys(collections).length;
				meta.textContent = cnt + ' collection' + (cnt !== 1 ? 's' : '') + (bookIsEncrypted() ? ' \xb7 encrypted' : ' \xb7 plain text');
			}
		}

		addCollBtn(filename, newEntries.length);
		closeModal();
		showToast(filename + (bookIsEncrypted() ? ' saved (encrypted)' : ' saved'));

		// Nothing needs the staged entries any more, don't keep their values around
		modalEntryList = [];

		var newBtn = findByData(collList, 'file', filename);
		if (newBtn) openCollection(filename, newBtn);
		
	} catch (err) {
		delete collections[filename];
		if (isMultiBookMode && activeBookName) bookHandles[activeBookName].collections = collections;
		modalInfo.textContent = 'Error: ' + err.message;
		modalInfo.style.color = '#e05555';
		setTimeout(function () { modalInfo.style.color = ''; }, 3000);
	}
}
