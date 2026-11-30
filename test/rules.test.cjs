'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/analysis/rules.js');
const { segment } = require('../js/analysis/segment.js');
const { checklists, RENTAL } = require('./helpers/analysis-fixtures.cjs');
const cl = (rules) => ({ docType: 'x', items: [{ id: 'it', rules }] });
const run = (text, rules) => R.run(text, segment(text), cl(rules));
const rule = (id, pattern, extra) => Object.assign({ id, pattern, flags: 'i', confidence: 0.9 }, extra || {});
test('a rule match gives a candidate with an exact matchSpan', () => {
  const text = 'The lock-in period is eleven months from the start date.';
  const [c] = run(text, [rule('a', '\\block[- ]?in\\b')]);
  assert.equal(c.source, 'rule');
  assert.equal(text.slice(c.matchSpan.start, c.matchSpan.end).toLowerCase(), 'lock-in');
});
test('requires must also match and excludes veto', () => {
  const t = 'The tenant pays rent and a deposit of money.';
  assert.equal(run(t, [rule('a', 'rent', { requires: ['deposit'] })]).length, 1);
  assert.equal(run(t, [rule('a', 'rent', { requires: ['penalty'] })]).length, 0);
  assert.equal(run(t, [rule('a', 'rent', { excludes: ['deposit'] })]).length, 0);
});
test('set facts merge across rule hits and conflicts become "conflict"', () => {
  const t = 'The balance of the lock-in is payable and also a penalty of Rs 1,000 applies.';
  const [c] = run(t, [rule('a', 'balance of', { set: { penaltyKind: 'balance' } }), rule('b', 'penalty of', { set: { penaltyKind: 'fixed' } }), rule('c', 'payable', { set: { forfeitDeposit: true } })]);
  assert.equal(c.facts.penaltyKind, 'conflict');
  assert.equal(c.facts.forfeitDeposit, true);
});
test('the highest-confidence rule names the candidate; cap is three per item', () => {
  const t = Array.from({ length: 6 }, (_, i) => 'The tenant shall pay rent number ' + i + ' on time each month.').join('\n\n');
  const out = run(t, [rule('lo', 'rent', { confidence: 0.7 }), rule('hi', 'shall pay', { confidence: 0.95 })]);
  assert.equal(out.length, 3);
  assert.ok(out.every((c) => c.ruleId === 'hi' && c.score === 0.95));
});
test('shipped rental rules find the core items in the sample', () => {
  const found = new Set(R.run(RENTAL, segment(RENTAL), checklists.rental).map((c) => c.itemId));
  for (const id of ['rent_amount', 'lock_in', 'notice_period', 'security_deposit', 'rent_escalation', 'maintenance_charges', 'deposit_refund_timeline']) assert.ok(found.has(id), id);
  assert.ok(!found.has('renewal'));
});
