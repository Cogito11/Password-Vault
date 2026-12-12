// ═══════════════════════════════
// DOM - all getElementById references
// Import order: load after the HTML is parsed (bottom of <body> or DOMContentLoaded).
// ═══════════════════════════════

// Status bar
var toast = document.getElementById('toast');

// Left panel - book / collection list
var colHeadLabel = document.getElementById('colHeadLabel');
var bookNameEl = document.getElementById('bookNameEl');
var bookPickerBtn = document.getElementById('bookPickerBtn');
var bookPickerState = document.getElementById('bookPickerState');
var bookStrip = document.getElementById('bookStrip');
var bookEditBtn = document.getElementById('bookEditBtn');
var bookLockBtn = document.getElementById('bookLockBtn');
var bookLockIcon = document.getElementById('bookLockIcon');
var bookLockText = document.getElementById('bookLockText');
var booksPanel = document.getElementById('booksPanel');
var booksList = document.getElementById('booksList');
var booksPanelCount = document.getElementById('booksPanelCount');
var collSectionHead = document.getElementById('collSectionHead');
var collList = document.getElementById('collList');
var leftHint = document.getElementById('leftHint');
var newBookBtn = document.getElementById('newBookBtn');
var newCollBtn = document.getElementById('newCollBtn');
var sidebarPanel = document.getElementById('sidebarPanel');
var sidebarToggleBtn = document.getElementById('sidebarToggleBtn');
var sidebarCloseBtn = document.getElementById('sidebarCloseBtn');

// Right panel - password entries 
var rightEmpty = document.getElementById('rightEmpty');
var rightEmptyTitle = document.getElementById('rightEmptyTitle');
var rightEmptyText = document.getElementById('rightEmptyText');
var rightEmptyChooseBtn = document.getElementById('rightEmptyChooseBtn');
var rightEmptyUnlockBtn = document.getElementById('rightEmptyUnlockBtn');
var rightPanel = document.getElementById('rightPanel');
var panelTitle = document.getElementById('panelTitle');
var panelCount = document.getElementById('panelCount');
var pwList = document.getElementById('pwList');
var searchInput = document.getElementById('searchInput');
var sortSelect = document.getElementById('sortSelect');
var newEntryBtn = document.getElementById('newEntryBtn');

// Modal: New Collection / Add Entry
var modalOverlay = document.getElementById('modalOverlay');
var modalClose = document.getElementById('modalClose');
var collNameInput = document.getElementById('collNameInput');
var entryTargetField = document.getElementById('entryTargetField');
var entryTargetSelect = document.getElementById('entryTargetSelect');
var entryCountLbl = document.getElementById('entryCountLabel');
var modalEntries = document.getElementById('modalEntries');
var entryNameInput = document.getElementById('entryNameInput');
var attrRows = document.getElementById('attrRows');
var addAttrBtn = document.getElementById('addAttrBtn');
var addEntryBtn = document.getElementById('addEntryBtn');
var saveCollBtn = document.getElementById('saveCollBtn');
var modalInfo = document.getElementById('modalInfo');

// Modal: Rename Collection 
var renameCollOverlay = document.getElementById('renameCollOverlay');
var renameCollClose = document.getElementById('renameCollClose');
var renameCollInput = document.getElementById('renameCollInput');
var renameCollInfo = document.getElementById('renameCollInfo');
var renameCollSaveBtn = document.getElementById('renameCollSaveBtn');

// Modal: Edit Entry
var editModalOverlay = document.getElementById('editModalOverlay');
var editModalClose = document.getElementById('editModalClose');
var editEntryName = document.getElementById('editEntryName');
var editAttrRows = document.getElementById('editAttrRows');
var editAddAttrBtn = document.getElementById('editAddAttrBtn');
var saveEditBtn = document.getElementById('saveEditBtn');
var editModalInfo = document.getElementById('editModalInfo');

// Modal: Edit Book 
var editBookOverlay = document.getElementById('editBookOverlay');
var editBookClose = document.getElementById('editBookClose');
var editBookBody = document.getElementById('editBookBody');
var editBookInfo = document.getElementById('editBookInfo');
var saveEditBookBtn = document.getElementById('saveEditBookBtn');

// Modal: Vault Unlock
var vaultUnlockOverlay = document.getElementById('vaultUnlockOverlay');
var vaultUnlockClose = document.getElementById('vaultUnlockClose');
var vaultUnlockBookName = document.getElementById('vaultUnlockBookName');
var vaultUnlockPw = document.getElementById('vaultUnlockPw');
var vaultUnlockBtn = document.getElementById('vaultUnlockBtn');
var vaultRecoveryBtn = document.getElementById('vaultRecoveryBtn');
var vaultRecoveryFile = document.getElementById('vaultRecoveryFile');
var vaultUnlockError = document.getElementById('vaultUnlockError');
var vaultUnlockInfo = document.getElementById('vaultUnlockInfo');

// Modal: New Password Book
var bookModalOverlay = document.getElementById('bookModalOverlay');
var bookModalClose = document.getElementById('bookModalClose');
var bookNameInput = document.getElementById('bookNameInput');
var bookLocationDisp = document.getElementById('bookLocationDisplay');
var pickLocationBtn = document.getElementById('pickLocationBtn');
var encryptToggle = document.getElementById('encryptToggle');
var encryptFields = document.getElementById('encryptFields');
var bookPw = document.getElementById('bookPw');
var bookPwConfirm = document.getElementById('bookPwConfirm');
var recoveryToggle = document.getElementById('recoveryToggle');
var pwStrBar = document.getElementById('pwStrBar');
var pwStrLabel = document.getElementById('pwStrLabel');
var saveBookBtn = document.getElementById('saveBookBtn');
var bookModalInfo = document.getElementById('bookModalInfo');
