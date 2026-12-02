'use strict';
// README keeps the honest conclusion of the model-lift gate (G6 failed in both held-out runs, so rules suffice).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('README keeps the sentence that rules suffice because G6 failed', () => {
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  assert.ok(readme.includes('The gate for model lift (G6) failed in both held-out runs, so the honest conclusion is that rules suffice.'));
});
