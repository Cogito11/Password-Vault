const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// popup.js against just enough of a page to see when it asks for results
function load() {
  const searches = [];
  const on = {};
  const element = () => ({
    value: 'mail', textContent: '', scrollTop: 0, classList: { toggle() {} },
    addEventListener() {}, appendChild() {}, focus() {}, select() {},
  });
  const sandbox = {
    setTimeout, clearTimeout,
    document: { getElementById: element, createElement: element, addEventListener() {}, visibilityState: 'visible' },
    window: {
      trayPopup: {
        search: async (q) => { searches.push(q); return null; },
        onShown: (cb) => { on.shown = cb; },
        onHidden: (cb) => { on.hidden = cb; },
        onClear: (cb) => { on.clear = cb; },
      },
    },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'PasswordVault/javascript/popup.js'), 'utf8'), sandbox);
  return { searches, on };
}

test('a hidden popup never fetches results, even when told something was locked', () => {
  const { searches, on } = load();
  on.clear();
  assert.equal(searches.length, 0);

  on.shown();
  assert.equal(searches.length, 1);
  on.clear();
  assert.equal(searches.length, 2, 'a visible one refreshes');

  on.hidden();
  on.clear();
  assert.equal(searches.length, 2);
});
