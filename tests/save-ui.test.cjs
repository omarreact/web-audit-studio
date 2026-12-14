const test = require('node:test'), assert = require('node:assert/strict');
const SaveUI = require('../assets/save-ui.js');

test('dockScale peaks at the pointer and fades to 1 at the radius', () => {
  assert.equal(SaveUI.dockScale(0, 120, 1.6), 1.6);
  assert.equal(SaveUI.dockScale(120, 120, 1.6), 1);
  assert.ok(Math.abs(SaveUI.dockScale(60, 120, 1.6) - 1.3) < 1e-9);
  assert.equal(SaveUI.dockScale(500, 120, 1.6), 1);
});
