'use strict';
// Rules-only output must stay byte-identical to the P0 baseline (design section 10, step 0). Deeper scan off, embedder null.
// Reads consumed held-out splits as plain text on purpose: this test does not install eval/lib/heldout-guard.cjs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const B = require('../eval/clf/baseline.cjs');
// The P0 file (B.OUT) is the pre-registration record and stays unchanged. Later rules-only changes are recorded in the CURRENT file,
// which names the P0 file by sha256 and lists every changed document with its old and new hashes; this test checks against it.
const CURRENT = path.join(__dirname, '..', 'eval', 'clf', 'BASELINE-RULES-ONLY-CURRENT.json');
const base = JSON.parse(fs.readFileSync(CURRENT, 'utf8'));
const p0 = JSON.parse(fs.readFileSync(B.OUT, 'utf8'));
test('baseline file lists every location with a non-empty count and a real test count', () => {
  assert.equal(base.schemaVersion, 1);
  ['eval/corpus/dev', 'eval/corpus/heldout', 'eval/corpus-heldout-v2', 'eval/corpus-addendum', 'data/samples'].forEach((k) => assert.ok(base.counts[k] > 0, k));
  assert.ok(Number.isInteger(base.testCount) && base.testCount > 100);
  assert.equal(Object.keys(base.docs).length, Object.keys(base.counts).reduce((s, k) => s + base.counts[k], 0));
});
test('the CURRENT file is based on the unchanged P0 file and differs from it only in the listed documents', () => {
  const crypto = require('node:crypto');
  assert.equal(base.basedOn.path, 'eval/clf/BASELINE-RULES-ONLY.json');
  assert.equal(base.basedOn.sha256, crypto.createHash('sha256').update(fs.readFileSync(B.OUT)).digest('hex'));
  assert.deepEqual(base.counts, p0.counts);
  const diff = Object.keys(p0.docs).filter((k) => base.docs[k].pipeline !== p0.docs[k].pipeline || base.docs[k].exportStrings !== p0.docs[k].exportStrings);
  assert.deepEqual(diff, base.changedDocs.map((d) => d.id));
  base.changedDocs.forEach((d) => { assert.deepEqual(d.old, p0.docs[d.id]); assert.deepEqual(d.new, base.docs[d.id]); });
});
test('pipeline JSON and default export strings hash the same as in the CURRENT baseline for every listed document', async () => {
  const now = await B.compute();
  assert.deepEqual(now.counts, base.counts);
  const bad = Object.keys(base.docs).filter((k) => !now.docs[k] || now.docs[k].pipeline !== base.docs[k].pipeline || now.docs[k].exportStrings !== base.docs[k].exportStrings);
  assert.deepEqual(bad, []);
  assert.equal(Object.keys(now.docs).length, Object.keys(base.docs).length);
});
test('DOM snapshot file exists with the two allowed exceptions and three samples', () => {
  const dom = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'eval', 'clf', 'BASELINE-DOM.json'), 'utf8'));
  assert.deepEqual(dom.allowed, ['[data-ext-tab="ask"]', '[data-ext="ask"]']);
  assert.deepEqual(Object.keys(dom.samples).sort(), ['rental', 'tos', 'vendor']);
});
test('the listing step finds every location with existing files', () => {
  const list = B.listFiles();
  assert.ok(Object.keys(list).length === 5);
  Object.keys(list).forEach((k) => assert.ok(list[k].length > 0 && list[k].every((f) => fs.existsSync(f))));
});

