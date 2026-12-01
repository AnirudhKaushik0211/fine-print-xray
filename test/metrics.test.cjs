'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../eval/metrics.cjs');
test('match rule: overlap of at least 50 percent of the shorter span', () => {
  assert.ok(M.spanMatch({ start: 0, end: 100 }, { start: 50, end: 60 }));
  assert.ok(M.spanMatch({ start: 0, end: 100 }, { start: 96, end: 106 }) === false);
  assert.ok(M.spanMatch({ start: 0, end: 10 }, { start: 5, end: 30 }));
  assert.ok(!M.spanMatch({ start: 0, end: 10 }, { start: 6, end: 30 }));
  assert.ok(!M.spanMatch({ start: 0, end: 10 }, { start: 10, end: 20 }));
});
test('wilson interval: known values and empty input', () => {
  const w = M.wilson(8, 10);
  assert.ok(Math.abs(w.lo - 0.4902) < 0.001 && Math.abs(w.hi - 0.9433) < 0.001);
  const all = M.wilson(10, 10);
  assert.equal(all.p, 1);
  assert.ok(all.lo > 0.69 && all.hi > 0.999);
  assert.equal(M.wilson(0, 0).p, null);
});
test('clause recall and precision count instances and findings separately', () => {
  const gold = { a: { present: true, spans: [{ start: 0, end: 50 }] }, b: { present: true, spans: [{ start: 100, end: 150 }] }, c: { present: false } };
  const ev = M.evalClauses(gold, [
    { itemId: 'a', source: 'rule', span: { start: 0, end: 50 } },
    { itemId: 'a', source: 'model', span: { start: 10, end: 40 } },
    { itemId: 'c', source: 'model', span: { start: 0, end: 50 } }
  ]);
  assert.deepEqual(ev.instances.map((i) => i.matched), [true, false]);
  assert.deepEqual(ev.findings.map((f) => f.tp), [true, true, false]);
});
test('missing-clause metric uses only gold-absent mandatory items', () => {
  const gold = { a: { present: false }, b: { present: false }, c: { present: true, spans: [] } };
  const r = M.evalMissing(gold, ['a', 'b', 'c'], ['a', 'c']);
  assert.deepEqual(r.absent, ['a', 'b']);
  assert.deepEqual(r.hit, ['a']);
  assert.deepEqual(r.reportedOk, ['a']);
});
test('pii recall needs 90 percent coverage; protected spans and false positives', () => {
  const planted = [{ type: 'PAN', form: 'labelled', start: 10, end: 20 }, { type: 'NAME', form: 'bare', start: 30, end: 40, expectedMiss: true }];
  const r = M.evalPii(planted, [{ start: 10, end: 19 }, { start: 30, end: 33 }]);
  assert.deepEqual(r.map((x) => x.redacted), [true, false]);
  assert.equal(M.evalPii([planted[0]], [{ start: 10, end: 18 }])[0].redacted, false);
  assert.equal(M.evalProtected([{ start: 0, end: 5 }, { start: 50, end: 60 }], [{ start: 4, end: 8 }]), 1);
  assert.equal(M.falsePositives([{ start: 10, end: 19 }, { start: 70, end: 75 }], planted), 1);
});
test('number exact match: money, percent, date; ambiguous values never match', () => {
  const f = [{ numbers: [{ key: 'rent', value: 3250000 }, { key: 'pct', value: 7.5 }, { key: 'start', value: 1, y: 2026, m: 4, d: 1 }, { key: 'dep', value: 5, ambiguous: true }, { key: 'zz', value: 1 }] }];
  const r = M.evalNumbers({ rent: 3250000, pct: 7.5, start: '2026-04-01', dep: 5, absent: 3 }, f);
  assert.deepEqual(r.items.map((x) => x.matched), [true, true, true, false, false]);
  assert.equal(r.extra, 1);
});
test('cost: tolerance of Rs 1 and 0.05 points, and refusal must return no value', () => {
  const results = [{ id: 'a', status: 'ok', value: 6500050 }, { id: 'b', status: 'ok', value: 16.34 }, { id: 'c', status: 'cannot_compute' }, { id: 'd', status: 'ok', value: 5 }];
  const gold = [
    { calculator: 'a', expect: { status: 'ok', valuePaise: 6500000 } }, { calculator: 'b', expect: { status: 'ok', valuePct: 16.3 } },
    { calculator: 'b', expect: { status: 'ok', valuePct: 16.2 } }, { calculator: 'c', expect: { status: 'cannot_compute' } },
    { calculator: 'd', expect: { status: 'cannot_compute' } }, { calculator: 'e', expect: { status: 'ok', valuePaise: 1 } }
  ];
  assert.deepEqual(M.evalCost(gold, results).map((x) => x.pass), [true, true, false, true, false, false]);
});
test('aggregate: lift and the rules-missed subset use the rules-only run as the reference', () => {
  const mk = (matched) => ({ matched, sources: [] });
  const doc = (rm, mm) => ({
    id: 'x', type: 't', pii: { items: [], protectedRedacted: 0, protectedTotal: 0, falsePositives: 0, exportBuilt: true },
    rules: { clauses: { instances: rm.map(mk), findings: [] }, missing: { absent: [], hit: [], reported: [], reportedOk: [] }, docType: { ok: true }, grounding: { checked: 1, violations: 0 }, numbers: { items: [], extra: 0 }, cost: [] },
    model: { clauses: { instances: mm.map(mk), findings: [] }, missing: { absent: [], hit: [], reported: [], reportedOk: [] }, docType: { ok: true }, grounding: { checked: 1, violations: 0 }, numbers: { items: [], extra: 0 }, cost: [] }
  });
  const a = M.aggregate([doc([true, false, false, false], [true, true, false, false])]);
  assert.equal(a.modes.rules.recall.p, 0.25);
  assert.equal(a.modes.model.recall.p, 0.5);
  assert.equal(a.lift.value, 0.25);
  assert.equal(a.lift.rulesMissed.k, 1);
  assert.equal(a.lift.rulesMissed.n, 3);
});
test('fBeta weights precision more at beta 0.5', () => {
  assert.ok(M.fBeta(0.9, 0.5, 0.5) > M.fBeta(0.5, 0.9, 0.5));
  assert.equal(M.fBeta(0, 0, 0.5), 0);
});
