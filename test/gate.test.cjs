'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const G = require('../eval/gate.cjs');
const M = require('../eval/metrics.cjs');
const gates = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'eval', 'gates.json'), 'utf8'));
const w = (k, n) => M.wilson(k, n);
function metrics(over) {
  const mode = (o) => Object.assign({ recall: w(90, 100), precision: w(90, 100), modelPrecision: w(8, 10), missingRecall: w(9, 10), missingPrecision: w(9, 10), docType: w(15, 16),
    grounding: w(10, 10), numbers: w(96, 100), numbersExtra: 0, costCompute: w(5, 5), costRefuse: w(3, 3) }, o);
  const base = {
    docs: 16, modes: { rules: mode({ recall: w(60, 100), precision: w(95, 100), docType: w(13, 16) }), model: mode({}) }, lift: { value: 0.3, rulesMissed: w(5, 10) },
    pii: { structured: w(50, 50), structuredLeaks: 0, structuredPerType: {}, heuristicPerType: { NAME: w(10, 10), ADDRESS: w(10, 10), DOB: w(10, 10), ID_NUMBER: w(10, 10) },
      nameFormLeaks: 0, nameForms: 5, knownMiss: [{ type: 'NAME', form: 'bare', redacted: false, leaked: true }], protectedRedacted: 0, protectedTotal: 40, falsePositivesPerDoc: 0.5, exportsBuilt: 16 }
  };
  return Object.assign(base, over || {});
}
const verdicts = (m, o) => Object.fromEntries(G.evaluate(m, gates, o || { statics: { G16: 'pass', G17: 'pass', G19: 'pass' } }).map((v) => [v.id, v.verdict]));
test('every pre-registered gate gets a verdict and a good run passes all measured gates', () => {
  const v = verdicts(metrics());
  assert.deepEqual(Object.keys(v), gates.gates.map((g) => g.id));
  Object.keys(v).forEach((id) => assert.ok(['PASS', 'REPORT ONLY'].includes(v[id]), id + ' ' + v[id]));
});
test('thresholds are read from gates.json and compared as >= on unrounded values', () => {
  const v = verdicts(metrics({ modes: { rules: metrics().modes.rules, model: Object.assign({}, metrics().modes.model, { recall: w(79, 100), precision: w(85, 100) }) } }));
  assert.equal(v.G2, 'FAIL');
  assert.equal(v.G3, 'PASS');
});
test('G6 needs both the lift and the rules-missed recall; lift under 0.10 states that rules suffice', () => {
  assert.equal(verdicts(metrics({ lift: { value: 0.05, rulesMissed: w(5, 10) } })).G6, 'FAIL');
  assert.equal(verdicts(metrics({ lift: { value: 0.3, rulesMissed: w(2, 10) } })).G6, 'FAIL');
  const low = G.evaluate(metrics({ lift: { value: 0.05, rulesMissed: w(5, 10) } }), gates, {}).find((x) => x.id === 'G6');
  assert.match(low.note, /rules suffice/);
});
test('missing model mode makes every model gate NOT MEASURED, never dropped', () => {
  const m = metrics();
  m.modes.model = null;
  const v = verdicts(m);
  ['G2', 'G3', 'G6', 'G7', 'G8', 'G9', 'G10'].forEach((id) => assert.equal(v[id], 'NOT MEASURED', id));
  assert.equal(v.G4, 'PASS');
});
test('G11a fails on one unredacted identifier or one leak; G11b fails below 0.90 per type or on a name leak', () => {
  assert.equal(verdicts(metrics({ pii: Object.assign({}, metrics().pii, { structured: w(49, 50) }) })).G11a, 'FAIL');
  assert.equal(verdicts(metrics({ pii: Object.assign({}, metrics().pii, { structuredLeaks: 1 }) })).G11a, 'FAIL');
  assert.equal(verdicts(metrics({ pii: Object.assign({}, metrics().pii, { heuristicPerType: Object.assign({}, metrics().pii.heuristicPerType, { DOB: w(8, 10) }) }) })).G11b, 'FAIL');
  assert.equal(verdicts(metrics({ pii: Object.assign({}, metrics().pii, { nameFormLeaks: 1 }) })).G11b, 'FAIL');
});
test('G12 fails on any protected span redacted or more than 2 false positives per document', () => {
  assert.equal(verdicts(metrics({ pii: Object.assign({}, metrics().pii, { protectedRedacted: 1 }) })).G12, 'FAIL');
  assert.equal(verdicts(metrics({ pii: Object.assign({}, metrics().pii, { falsePositivesPerDoc: 2.1 }) })).G12, 'FAIL');
});
test('G1 fails on any ungrounded item; G14 and G15 need 100 percent', () => {
  const m = metrics();
  m.modes.model = Object.assign({}, m.modes.model, { grounding: w(9, 10) });
  assert.equal(verdicts(m).G1, 'FAIL');
  const c = metrics();
  c.modes.model = Object.assign({}, c.modes.model, { costCompute: w(4, 5), costRefuse: w(2, 3) });
  const v = verdicts(c);
  assert.equal(v.G14, 'FAIL');
  assert.equal(v.G15, 'FAIL');
});
test('static gates are NOT MEASURED unless a result is supplied; the node runtime is labelled', () => {
  assert.equal(verdicts(metrics(), { statics: {} }).G16, 'NOT MEASURED');
  const g2 = G.evaluate(metrics(), gates, { runtimeLabel: 'node-ort, not the shipping runtime' }).find((x) => x.id === 'G2');
  assert.match(g2.value, /not the shipping runtime/);
});
test('markdown table has one row per gate', () => {
  const md = G.toMarkdown(G.evaluate(metrics(), gates, {}));
  assert.equal(md.split('\n').length, 2 + gates.gates.length);
});
