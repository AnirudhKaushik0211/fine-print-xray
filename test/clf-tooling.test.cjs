'use strict';
// Eval tooling around the classifier: embedding cache, timing rule, gate maths, verify-weights, and the run-heldout refusal rules with fakes.
// Nothing here runs the held-out run or reads a label of a held-out document.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const E = require('../eval/clf/embed-cache.cjs');
const G = require('../eval/clf/gates.cjs');
const V = require('../eval/clf/verify-weights.cjs');
const R = require('../eval/clf/run-heldout.cjs');
const { sha256Text } = require('../eval/lib/hash.cjs');
const gatesFile = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'eval', 'ai-gates.json'), 'utf8'));
const params = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'model-params.json'), 'utf8'));
// ---- embedding cache ----
test('cache stores Float32 vectors keyed by sha256 of the clause text and reuses them', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpx-clf-'));
  try {
    let calls = 0;
    const fake = { embed: async (texts) => { calls += texts.length; return texts.map((t) => Float32Array.from({ length: 384 }, (_, i) => (i === 0 ? t.length : 0.5))); } };
    const a = await E.vectorsFor(['alpha clause', 'beta clause', 'alpha clause'], dir, fake);
    assert.equal(calls, 2);
    assert.equal(a[0][0], 12);
    assert.equal(a[2], a[0]);
    const key = E.keyOf('alpha clause');
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.equal(fs.statSync(path.join(dir, key.slice(0, 2), key + '.f32')).size, 384 * 4);
    const b = await E.vectorsFor(['beta clause', 'alpha clause'], dir, null);
    assert.equal(calls, 2);
    assert.deepEqual(Array.from(b[1].slice(0, 3)), [12, 0.5, 0.5]);
    await assert.rejects(E.vectorsFor(['never embedded'], dir, null), (e) => e.code === 'CACHE_MISS');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('timing guard rule: projection over 4 hours keeps the first 200 training documents, otherwise all', () => {
  const ids = Array.from({ length: 305 }, (_, i) => 'd' + i);
  assert.equal(E.projectionRule(3.99, ids).length, 305);
  assert.equal(E.projectionRule(4, ids).length, 305);
  const cut = E.projectionRule(4.01, ids);
  assert.equal(cut.length, 200);
  assert.deepEqual(cut, ids.slice(0, 200));
  assert.equal(E.GUARD_DOCS, 20);
});
test('prepareDoc uses the shipping clause set: redacted text, at least 25 letters, offsets in R', () => {
  const p = E.prepareDoc('Agreement between the Client (email ramesh.iyer@example.com) and the Vendor of this service.\n\nShort.\n\nThe Vendor shall deliver the work product within thirty days of the order.');
  assert.ok(p.usable.length >= 1);
  p.usable.forEach((c) => { assert.equal(c.text, p.rdoc.text.slice(c.start, c.end)); assert.ok((c.text.match(/[A-Za-z]/g) || []).length >= 25); });
  assert.ok(!p.usable.some((c) => /ramesh\.iyer@example\.com/.test(c.text)));
});
// ---- gates ----
const unit = (item, gold, r, z, c) => ({ docId: 'x', docType: 'vendor', itemId: item, goldPresent: gold, rules: { detected: r, loc: r && gold ? true : null }, zero: { detected: z, loc: z && gold ? true : null }, clf: { detected: c, loc: c && gold ? true : null } });
test('gate maths on a hand-built set: recall, precision, recovery, false flags per document, ship rule', () => {
  const us = [];
  for (let i = 0; i < 10; i++) us.push(unit('non_compete', true, i < 4, i < 5, i < 7)); // gold 10: rules 4, zero 5, clf 7
  for (let i = 0; i < 10; i++) us.push(unit('non_solicit', false, false, i < 2, i < 1)); // no gold: clf has 1 false detection, zero 2
  const m = G.compute(us, 20, gatesFile.A);
  assert.equal(m.pooled.recall.rules.p, 0.4);
  assert.equal(m.pooled.recall.clf.p, 0.7);
  assert.equal(m.pooled.precision.clf.k, 7);
  assert.equal(m.pooled.precision.clf.n, 8);
  assert.equal(m.pooled.precision.rules.p, 1);
  assert.equal(m.pooled.recovered.p, 0.5); // 6 rules-missed gold units, 3 found by the classifier
  const byId = {}; m.gates.forEach((g) => { byId[g.id] = g; });
  assert.ok(Math.abs(byId.A1.value - 0.3) < 1e-12 && byId.A1.pass);
  assert.ok(Math.abs(byId.A2.value - 0.5) < 1e-12 && byId.A2.pass);
  assert.ok(Math.abs(byId.A3a.value - 0.875) < 1e-12 && byId.A3a.pass);
  assert.ok(Math.abs(byId.A3b.value - (-0.125)) < 1e-12 && !byId.A3b.pass);
  assert.ok(Math.abs(byId.A3c.value - 1 / 20) < 1e-12 && byId.A3c.pass);
  assert.equal(byId.A4.value, 1);
  assert.ok(byId.A5a.pass && byId.A5a.value > 0);
  assert.equal(m.ships, false);
  assert.match(m.shipText, /A3b failed/);
  assert.equal(m.modelAdded.detections, 4);
  assert.equal(m.modelAdded.false, 1);
  assert.equal(m.perItem.filter((r) => r.itemId === 'non_compete')[0].inconclusive, true);
  assert.equal(m.weakSpots.length, 2);
});
test('gate pass marks are inclusive at the boundary and the ship text says when lift was missed', () => {
  const us = [];
  for (let i = 0; i < 100; i++) us.push(unit('liability_cap', true, i < 50, i < 50, i < 55)); // lift exactly +0.05 (A1 fails), recovery 5/50
  const m = G.compute(us, 100, gatesFile.A);
  assert.equal(m.gates.filter((g) => g.id === 'A1')[0].pass, false);
  assert.equal(m.ships, true);
  assert.match(m.shipText, /did not reach the lift mark/);
});
test('AUC: perfect, inverted, ties count half, null without both classes', () => {
  assert.equal(G.auc([0.9, 0.8, 0.2, 0.1], [1, 1, 0, 0]), 1);
  assert.equal(G.auc([0.1, 0.2, 0.8, 0.9], [1, 1, 0, 0]), 0);
  assert.equal(G.auc([0.5, 0.5], [1, 0]), 0.5);
  assert.equal(G.auc([0.5, 0.4], [1, 1]), null);
});
// ---- verify-weights ----
const goodW = () => JSON.stringify({ schemaVersion: 1, modelSha256: params.modelSha256, heads: { 'vendor.liability_cap': { tau: 0.5, bias: 0.1, w: new Array(384).fill(0.01) } } });
test('verify-weights passes a good candidate and names each failure', () => {
  const text = goodW();
  const h = sha256Text(text);
  const base = { text, modelSha256: params.modelSha256, heads: gatesFile.A.heads, structureOnly: false, freezeMessage: 'FPX-P2-FREEZE\nweights ' + h, resultsTexts: ['{"weightsSha256":"' + h + '"}'] };
  assert.deepEqual(V.verify(base), []);
  assert.match(V.verify(Object.assign({}, base, { freezeMessage: 'FPX-P2-FREEZE' }))[0], /not recorded in the P2 freeze/);
  assert.match(V.verify(Object.assign({}, base, { freezeMessage: null }))[0], /not found/);
  assert.match(V.verify(Object.assign({}, base, { resultsTexts: ['{}'] }))[0], /results file/);
  assert.deepEqual(V.verify(Object.assign({}, base, { freezeMessage: null, structureOnly: true })), []);
  assert.match(V.verify(Object.assign({}, base, { modelSha256: 'b'.repeat(64), structureOnly: true }))[0], /validate failed/);
  const other = JSON.stringify({ schemaVersion: 1, modelSha256: params.modelSha256, heads: { 'vendor.not_an_item': { tau: 0.5, bias: 0, w: new Array(384).fill(0) } } });
  assert.match(V.verify(Object.assign({}, base, { text: other, structureOnly: true }))[0], /not in the eight/);
  const big = JSON.stringify({ schemaVersion: 1, modelSha256: params.modelSha256, heads: {}, pad: 'x'.repeat(100000) });
  assert.match(V.verify(Object.assign({}, base, { text: big, structureOnly: true }))[0], /limit/);
});
test('the data/clf-weights.json in the repo passes the structural check', () => {
  const file = path.join(__dirname, '..', 'data', 'clf-weights.json');
  assert.deepEqual(V.verify(V.gather(file, true)), []);
});
// ---- run-heldout refusals (fakes only; the run itself is never started here) ----
const okCtx = () => ({ resultsExists: false, heldoutSha: 'h', sampleSha: 's', gates: { heldoutSha: 'h', sampleSha: 's', modelSha: 'm' }, weightsSha: 'w'.repeat(64),
  freezeMessage: 'FPX-P2-FREEZE\nw'.repeat(1) + 'w'.repeat(63), weightsProblem: null, changedFiles: [], disjointProblems: [], modelSha: 'm' });
test('run-heldout refuses on each pre-registered condition and passes when none holds', () => {
  assert.deepEqual(R.refusals(okCtx()), []);
  const cases = [
    [{ resultsExists: true }, /results file exists/],
    [{ heldoutSha: 'other' }, /HELDOUT/],
    [{ sampleSha: 'other' }, /SAMPLE/],
    [{ weightsSha: 'z'.repeat(64) }, /weights hash differs/],
    [{ freezeMessage: null }, /FPX-P2-FREEZE commit was not found/],
    [{ weightsProblem: 'CLF_INVALID: tau' }, /weights file/],
    [{ changedFiles: ['js/ui/app.js'] }, /changed since/],
    [{ disjointProblems: ['held-out and train share X'] }, /check-disjoint/],
    [{ modelSha: 'different' }, /model hash/]
  ];
  cases.forEach(([over, re]) => {
    const why = R.refusals(Object.assign(okCtx(), over));
    assert.ok(why.some((w) => re.test(w)), JSON.stringify(over) + ' -> ' + JSON.stringify(why));
  });
  assert.equal(R.refusals(Object.assign(okCtx(), { resultsExists: true, heldoutSha: 'x', changedFiles: ['a'] })).length, 3);
});
test('run-heldout requires the explicit single-run flags and leaves exactly one results file in the tree', () => {
  const { spawnSync } = require('node:child_process');
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'eval', 'clf', 'run-heldout.cjs')], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage/);
  assert.deepEqual(fs.readdirSync(path.join(__dirname, '..', 'eval', 'clf', 'results')).filter((f) => ['clf-cv2-dev.json', 'clf-cv2.json', 'clf-cv2.lock'].indexOf(f) < 0), ['clf-heldout.json']); // run 2 outputs (AMENDMENT 8: dev tuning, scoring result, single-run marker) are allowed
  assert.equal(fs.existsSync(R.OUT_FILE), true);
});
