'use strict';
// Training code (eval/clf/training.cjs) on a synthetic fixture: determinism, hand-computed AP and threshold choice, rounding, disabling.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../eval/clf/training.cjs');
const { sha256Text } = require('../eval/lib/hash.cjs');
function rng(seed) { let a = seed; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// 60 documents, 6 clauses each, dimension 5. A clause is positive when feature 0 is large; every third document has rules-detected set.
function synthetic(seed) {
  const r = rng(seed);
  const d = 5; const nDocs = 60; const per = 6;
  const n = nDocs * per;
  const X = new Float32Array(n * d); const docOf = new Int32Array(n); const y = new Uint8Array(n);
  const docs = [];
  for (let i = 0; i < nDocs; i++) {
    let gold = false;
    const hasPos = r() < 0.5;
    for (let k = 0; k < per; k++) {
      const row = i * per + k;
      const pos = hasPos && k === 2;
      for (let j = 0; j < d; j++) X[row * d + j] = (r() - 0.5) * 0.4;
      if (pos) { X[row * d] += 1.5; y[row] = 1; gold = true; }
      docOf[row] = i;
    }
    docs.push({ fold: i % 5, goldPresent: gold, rulesDetected: i % 3 === 0 });
  }
  return { data: { X, d, n, docOf }, head: { key: 'vendor.liability_cap', y, docs } };
}
test('averagePrecision matches a hand-computed value; ties are ordered by index; null without positives', () => {
  assert.ok(Math.abs(T.averagePrecision([0.9, 0.8, 0.7, 0.6], [1, 0, 1, 0]) - (1 + 2 / 3) / 2) < 1e-12);
  assert.equal(T.averagePrecision([0.5, 0.4], [0, 0]), null);
  assert.equal(T.averagePrecision([0.5, 0.5], [1, 0]), 1);
  assert.equal(T.averagePrecision([0.5, 0.5], [0, 1]), 0.5);
});
test('chooseTau takes the lowest threshold with precision >= 0.60 and >= 10 model-added detections', () => {
  const units = [];
  // 12 documents the rules missed: maxP 0.93, nine with gold (precision 0.75); 6 with maxP 0.55, two with gold; rules-detected ones are ignored.
  for (let i = 0; i < 12; i++) units.push({ goldPresent: i < 9, rulesDetected: false, maxP: 0.93 });
  for (let i = 0; i < 6; i++) units.push({ goldPresent: i < 2, rulesDetected: false, maxP: 0.55 });
  for (let i = 0; i < 5; i++) units.push({ goldPresent: true, rulesDetected: true, maxP: 0.99 });
  const c = T.chooseTau(units);
  // at tau 0.55 there are 18 detections with 11 true (0.611) which passes; at 0.50 the same units
  assert.equal(c.tau, 0.05);
  const at = (t) => c.table.filter((x) => x.tau === t)[0];
  assert.equal(at(0.6).detections, 12);
  assert.equal(at(0.6).tp, 9);
  assert.equal(at(0.55).detections, 18);
  assert.equal(c.rulesMissedGoldPresent, 11);
  const strict = T.chooseTau(units.map((u) => Object.assign({}, u, { goldPresent: u.maxP > 0.9 && u.goldPresent })));
  assert.equal(strict.tau, 0.6);
  const few = T.chooseTau(units.slice(0, 9));
  assert.equal(few.tau, null);
});
test('fitLogistic is deterministic, rounds to 4 decimals and learns the signal', () => {
  const { data, head } = synthetic(7);
  const rows = Int32Array.from(Array.from({ length: data.n }, (_, i) => i));
  const a = T.fitLogistic(data.X, data.d, head.y, rows, 0.01);
  const b = T.fitLogistic(data.X, data.d, head.y, rows, 0.01);
  assert.deepEqual(a, b);
  a.w.concat([a.b]).forEach((x) => assert.equal(x, Math.round(x * 10000) / 10000));
  assert.ok(a.w[0] > 1, 'weight on the signal feature is large: ' + a.w[0]);
  assert.ok(Math.abs(a.w[1]) < a.w[0] / 2);
});
test('posWeight is min(10, sqrt(neg/pos))', () => {
  const y = new Uint8Array(1000); y[0] = 1;
  const all = Int32Array.from(Array.from({ length: 1000 }, (_, i) => i));
  assert.equal(T.posWeightOf(y, all), 10);
  for (let i = 1; i < 40; i++) y[i] = 1;
  assert.ok(Math.abs(T.posWeightOf(y, all) - Math.sqrt(960 / 40)) < 1e-12);
  assert.equal(T.posWeightOf(new Uint8Array(5), Int32Array.from([0, 1, 2])), 1);
});
test('trainHead is deterministic: same data and seed give the same weights hash; the head is enabled with a grid threshold', async () => {
  const run = async () => {
    const s = synthetic(11);
    return T.trainHead(s.data, s.head, T.localFitter(s.data, [s.head]), {});
  };
  const a = await run();
  const b = await run();
  assert.equal(sha256Text(JSON.stringify(a)), sha256Text(JSON.stringify(b)));
  assert.equal(a.report.enabled, true, JSON.stringify(a.report));
  assert.ok(T.GRID.indexOf(a.head.tau) >= 0);
  assert.ok(T.LAMBDAS.indexOf(a.report.lambda) >= 0);
  assert.equal(Object.keys(a.report.apByLambda).length, 4);
  assert.ok(a.report.oof.precision >= 0.6 && a.report.oof.detections >= 10);
  assert.equal(a.head.w.length, 5);
  const c = await (async () => { const s = synthetic(12); return T.trainHead(s.data, s.head, T.localFitter(s.data, [s.head]), {}); })();
  assert.notEqual(sha256Text(JSON.stringify(a.head)), sha256Text(JSON.stringify(c.head)));
});
test('a head with fewer than 2 positive clauses, or no reachable threshold, is disabled with a reason', async () => {
  const s = synthetic(5);
  s.head.y.fill(0); s.head.y[0] = 1;
  const none = await T.trainHead(s.data, s.head, T.localFitter(s.data, [s.head]), {});
  assert.equal(none.head, null);
  assert.match(none.report.reason, /fewer than 2 positive/);
  // labels unrelated to the features and no gold anywhere: no threshold can reach precision 0.60
  const u = synthetic(6);
  u.head.docs.forEach((dd) => { dd.goldPresent = false; });
  const cold = await T.trainHead(u.data, u.head, T.localFitter(u.data, [u.head]), {});
  assert.equal(cold.head, null);
  assert.equal(cold.report.enabled, false);
  assert.match(cold.report.reason, /no threshold/);
});
test('the 4-decimal rounding keeps -0 out of the file', () => {
  assert.equal(Object.is(T.round4(-0.00001), 0), true);
  assert.equal(T.round4(0.12345678), 0.1235);
});
