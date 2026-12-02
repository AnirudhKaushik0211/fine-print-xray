'use strict';
// Carve and check-disjoint on synthetic data (protocol section 6.1), plus the real carve when the CUAD data is present.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../eval/clf/carve.cjs');
const D = require('../eval/clf/check-disjoint.cjs');
const { sha256Text, sha256Bytes } = require('../eval/lib/hash.cjs');
const { tryExternalDir } = require('../eval/lib/external-dir.cjs');
function synthetic() {
  const docs = [];
  for (let i = 0; i < 80; i++) docs.push({ title: 'COMPANY' + (i % 40) + '_01_01_2020-EX-10-AGREEMENT ' + i, context: 'context number ' + i + ' of a synthetic agreement' });
  docs.push({ title: 'Plain Corp - Services Agreement', context: 'plain one' });
  docs.push({ title: 'Plain Corp - Other Agreement', context: 'plain two' });
  docs.push({ title: 'DUPE_01-EX-1-A', context: 'identical text' });
  docs.push({ title: 'OTHERCO_01-EX-1-B', context: 'identical text' });
  return docs;
}
const SAMPLE = ['COMPANY0_01_01_2020-EX-10-AGREEMENT 0', 'COMPANY1_01_01_2020-EX-10-AGREEMENT 1'];
const OPTS = { minHeldout: 20, cDev: 6 };
test('company key: underscore prefix, " - " prefix, else whole title', () => {
  assert.equal(C.companyKey('Acme Inc_09_09_1999-EX-10-X'), 'ACME INC');
  assert.equal(C.companyKey('MetLife, Inc. - Remarketing Agreement'), 'METLIFE, INC.');
  assert.equal(C.companyKey('Whole Title Only'), 'WHOLE TITLE ONLY');
});
test('carve is deterministic and excludes SAMPLE titles', () => {
  const a = C.carve(synthetic(), SAMPLE, OPTS);
  const b = C.carve(synthetic(), SAMPLE, OPTS);
  assert.deepEqual(a, b);
  assert.ok(a.heldout.length >= 20);
  const ids = a.heldout.concat(a.train).map((r) => r.id);
  SAMPLE.forEach((s) => assert.ok(!ids.includes(s)));
  assert.equal(a.counts.pool, synthetic().length - SAMPLE.length);
  assert.equal(a.cDev.length, 6);
  assert.ok(Object.values(a.folds).every((f) => f >= 0 && f < 5));
});
test('carve keeps same-company documents and identical contexts on one side', () => {
  const a = C.carve(synthetic(), SAMPLE, OPTS);
  const side = {};
  a.heldout.forEach((r) => { side[r.id] = 'H'; });
  a.train.forEach((r) => { side[r.id] = 'T'; });
  assert.equal(side['Plain Corp - Services Agreement'], side['Plain Corp - Other Agreement']);
  assert.equal(side['DUPE_01-EX-1-A'], side['OTHERCO_01-EX-1-B']);
  const keyH = new Set(a.heldout.map((r) => C.companyKey(r.id)));
  a.train.forEach((r) => assert.ok(!keyH.has(C.companyKey(r.id))));
});
function fileOf(c) { return { heldout: c.heldout, train: c.train, folds: c.folds, cDev: c.cDev, sampleSha256: 'x' }; }
test('check-disjoint passes on a clean carve and names each kind of violation', () => {
  const docs = synthetic();
  const c = C.carve(docs, SAMPLE, OPTS);
  assert.deepEqual(D.verify(fileOf(c), docs, SAMPLE, 'x', OPTS), []);
  // a document in both sets
  const both = fileOf(c);
  both.train = both.train.concat([both.heldout[0]]);
  assert.ok(D.verify(both, docs, SAMPLE, 'x', OPTS).some((p) => /share/.test(p)));
  // a SAMPLE document smuggled into held-out
  const samp = fileOf(c);
  samp.heldout = samp.heldout.concat([{ id: SAMPLE[0], sha256_of_title: sha256Bytes(Buffer.from(SAMPLE[0])), sha256_of_context_utf8: sha256Bytes(Buffer.from(docs[0].context)) }]);
  assert.ok(D.verify(samp, docs, SAMPLE, 'x', OPTS).some((p) => /SAMPLE/.test(p)));
  // a changed hash
  const h = fileOf(c);
  h.heldout = h.heldout.map((r, i) => (i === 0 ? Object.assign({}, r, { sha256_of_context_utf8: '0'.repeat(64) }) : r));
  assert.ok(D.verify(h, docs, SAMPLE, 'x', OPTS).some((p) => /context hash differs/.test(p)));
  // a different SAMPLE hash
  assert.ok(D.verify(fileOf(c), docs, SAMPLE, 'y', OPTS).some((p) => /SAMPLE.json hash/.test(p)));
  // a moved document (still disjoint, but not what the carve produces)
  const mv = fileOf(c);
  const moved = mv.heldout.pop();
  mv.train = mv.train.concat([moved]);
  assert.ok(D.verify(mv, docs, SAMPLE, 'x', OPTS).length > 0);
});
test('carve.cjs reads titles and contexts only (no label access)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'eval', 'clf', 'carve.cjs'), 'utf8');
  assert.ok(!/\bqas\b|answers|loadDocs|unitsOf|CUAD_MAP/.test(src));
  assert.ok(/loadTitlesContexts/.test(src));
});
test('real carve: at least 150 held-out documents, disjoint, and HELDOUT.json matches a fresh carve (skipped without the CUAD data)', (t) => {
  if (!tryExternalDir() || !fs.existsSync(require('../eval/clf/cuad-adapter.cjs').cuadFile(tryExternalDir()))) { t.skip('CUAD data not present: ' + 'FPX_EXTERNAL_DIR unset and eval/external missing'); return; }
  const file = JSON.parse(fs.readFileSync(C.OUT, 'utf8'));
  assert.ok(file.heldout.length >= 150);
  assert.equal(file.sampleSha256, sha256Text(fs.readFileSync(C.SAMPLE, 'utf8')));
  assert.deepEqual(D.checkAll(), []);
});
