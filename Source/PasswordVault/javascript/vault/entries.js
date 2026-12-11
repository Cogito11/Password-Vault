// ═══════════════════════════════
// VAULT / ENTRIES - append staged entries to an existing collection
// ═══════════════════════════════ 

// Saves all entries currently staged in `modalEntryList` into the active collection (activeFile).
// FLOW:
// 1. Validate state
// 2. Merge new entries with existing ones
// 3. Persist to disk (encrypted or plain)
// 4. Update UI (sidebar counts, main panel)
// 5. Close modal + show feedback
async function saveNewEntries() {

	// The collection picked in the dropdown (the open collection unless it was changed)
	var target = entryTargetSelect.value;

	// Guard clause: do nothing if
	// - no entries staged
	// - or the chosen collection doesn't exist (anymore)
	if (!modalEntryList.length || !target || !collections[target]) return;

	// Current entries for this collection file (kept so a failed save can be undone)
	var existing = collections[target];

	try {
		// Merge existing + new entries
		// This does NOT merge duplicates, duplicates are allowed
		var combined = existing.concat(modalEntryList);

		// Update in-memory state
		collections[target] = combined;
		
		// If in multi-book mode, sync this collection back into the active book
		if (isMultiBookMode && activeBookName) {
			bookHandles[activeBookName].collections = collections;
		}

		// Persist changes to disk
		if (bookIsEncrypted()) {
			// Re-encrypt entire vault (since encrypted files are stored as one enc file)
			await reEncryptVault();
		} else {
			// Write updated plain-text file
			await bookWriteFile(target, buildFileText(combined));
		}

		// UI Updates

		// Update sidebar count for the collection that got the passwords
		var sideBtn = findByData(collList, 'file', target);
		
		if (sideBtn) {
			sideBtn.querySelector('.coll-n').textContent = combined.length + ' password' + (combined.length !== 1 ? 's' : '');
		}

		// Update "All" collections total count
		var allBtnEl = collList.querySelector('.all-btn');
		
		if (allBtnEl) {
			// Sum all entries across all collections
			var total = Object.keys(collections).reduce(function (s, k) { return s + collections[k].length; }, 0);
			allBtnEl.querySelector('.coll-n').textContent = total + ' passwords total';
		}

		// Close the modal after saving
		closeModal();

		// Remember where from All Passwords, so the next add starts there
		lastEntryTarget[entryTargetKey()] = target;

		// Show success feedback, naming the collection when it isn't the one being looked at
		var added = modalEntryList.length;
		var where = target === activeFile ? '' : ' to \u201c' + target.replace(/\.txt$/i, '') + '\u201d';
		showToast(added + ' password' + (added === 1 ? '' : 's') + ' added' + where);

		// Nothing needs the staged entries any more, don't keep their values around
		modalEntryList = [];

		// Re-render what is on screen (All Passwords, or the collection that was added to).
		// Adding to a different collection than the open one changes nothing visible.
		if (activeFile === '__all__' || activeFile === target) refreshActiveView();

	} catch (err) {

		// The save failed: restore the previous list so memory matches what's on disk
		collections[target] = existing;
		if (isMultiBookMode && activeBookName) bookHandles[activeBookName].collections = collections;

		// Show error message inside modal
		modalInfo.textContent = 'Error: ' + err.message;

		// Temporarily highlight error in red
		modalInfo.style.color = '#e05555';
		
		// Reset color after 3 seconds
		setTimeout(function () { modalInfo.style.color = ''; }, 3000);
	}
}
