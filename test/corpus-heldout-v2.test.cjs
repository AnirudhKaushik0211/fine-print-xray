'use strict';
// Structure test for the second held-out set (eval/corpus-heldout-v2). Checks hashes, counts and offsets only; prints no document text and runs no analysis.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const DIR = path.join(__dirname, '..', 'eval', 'corpus-heldout-v2');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const PER_TYPE = { rental: 2, employment: 2, loan: 2, card_emi: 2, insurance: 2, nda: 2, tos: 2, vendor: 2 };

test('manifest lists every heldout-v2 file with its SHA-256', () => {
  const m = JSON.parse(fs.readFileSync(path.join(DIR, 'MANIFEST.json'), 'utf8')).files;
  const all = fs.readdirSync(DIR).filter((f) => f !== 'MANIFEST.json').sort();
  assert.deepEqual(Object.keys(m).sort(), all);
  all.forEach((f) => assert.equal(sha(fs.readFileSync(path.join(DIR, f))), m[f], f));
});
test('16 documents with the per-type counts of the core held-out split (GATES.md section 2)', () => {
  const split = JSON.parse(fs.readFileSync(path.join(DIR, 'split.json'), 'utf8'));
  const ids = Object.keys(split);
  assert.equal(ids.length, 16);
  const per = {};
  ids.forEach((id) => {
    assert.equal(split[id], 'heldout-v2');
    const g = JSON.parse(fs.readFileSync(path.join(DIR, id + '.gold.json'), 'utf8'));
    per[g.type] = (per[g.type] || 0) + 1;
  });
  assert.deepEqual(per, PER_TYPE);
  const core = JSON.parse(fs.readFileSync(path.join(DIR, '..', 'corpus', 'split.json'), 'utf8'));
  ids.forEach((id) => assert.ok(!(id in core), id + ' must be a new id'));
});
test('gold offsets are in range and planted values equal their slices', () => {
  const split = JSON.parse(fs.readFileSync(path.join(DIR, 'split.json'), 'utf8'));
  Object.keys(split).forEach((id) => {
    const text = fs.readFileSync(path.join(DIR, id + '.txt'), 'utf8');
    const g = JSON.parse(fs.readFileSync(path.join(DIR, id + '.gold.json'), 'utf8'));
    g.pii.forEach((p) => assert.equal(text.slice(p.start, p.end), p.value, id));
    Object.values(g.items).forEach((it) => (it.spans || []).forEach((s) => assert.ok(s.start >= 0 && s.end <= text.length && s.end > s.start, id)));
    g.protected.forEach((s) => assert.ok(s.start >= 0 && s.end <= text.length && s.end > s.start, id));
  });
});
