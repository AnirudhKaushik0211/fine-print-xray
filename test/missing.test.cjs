'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Mi = require('../js/analysis/missing.js');
const { checklists } = require('./helpers/analysis-fixtures.cjs');
const cl = checklists.rental;
const long = 5000;
const calc = (findings, extra) => Mi.compute(Object.assign({ checklist: cl, findings, evidence: 'rules+model', textLength: long, typeConfidence: 'high' }, extra || {}));
test('an absent mandatory item is listed, ranked by missingRank', () => {
  const m = calc([]);
  const ids = m.items.map((i) => i.itemId);
  assert.ok(ids.includes('lock_in') && ids.includes('security_deposit'));
  assert.deepEqual(m.items.map((i) => i.rank), m.items.map((i) => i.rank).slice().sort((a, b) => a - b));
  assert.equal(m.mostImportant.itemId, 'rent_amount');
});
test('an item with a finding of any confidence or source is never missing', () => {
  for (const conf of ['high', 'medium', 'low']) {
    for (const source of ['rule', 'model']) {
      const m = calc([{ itemId: 'lock_in', confidence: conf, source }]);
      assert.ok(!m.items.some((i) => i.itemId === 'lock_in'), conf + source);
    }
  }
});
test('optional and riskOnly items are never missing', () => {
  const ids = calc([]).items.map((i) => i.itemId);
  assert.ok(!ids.includes('late_fee') && !ids.includes('lessor_entry') && !ids.includes('term_and_start'));
  const emp = Mi.compute({ checklist: checklists.employment, findings: [], evidence: 'rules+model', textLength: long, typeConfidence: 'high' });
  assert.ok(!emp.items.some((i) => ['non_compete', 'non_solicit', 'joining_bonus_clawback', 'relocation_clawback'].includes(i.itemId)));
});
test('rules-only wording differs from the model wording', () => {
  assert.match(calc([], { evidence: 'rules-only' }).items[0].wording, /keyword rules/);
  assert.equal(calc([]).items[0].wording, 'Not stated in this document');
  assert.equal(calc([], { evidence: 'rules-only' }).evidence, 'rules-only');
});
test('a short document or low type confidence adds the unreliable warning', () => {
  assert.equal(calc([]).warnings.length, 0);
  assert.equal(calc([], { textLength: 399 }).warnings.length, 1);
  assert.equal(calc([], { typeConfidence: 'low' }).warnings.length, 1);
});
test('the closest passage is attached to a missing item', () => {
  const m = calc([], { closest: { lock_in: { span: { start: 1, end: 9 }, score: 0.55 } } });
  assert.equal(m.items.find((i) => i.itemId === 'lock_in').closestPassage.score, 0.55);
});
