'use strict';
// IP and confidentiality overreach patterns (overreach.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../js/analysis/overreach.js');
const { raw, fake } = require('./helpers/addendum-fixtures.cjs');
const run = (text, type) => O.analyse(fake(text, type), raw.overreach);
test('shipped patterns validate; validation rejects bad severity and bad regex', () => {
  O.validate(raw.overreach);
  const bad = (o) => ({ schemaVersion: 1, patterns: [Object.assign({ id: 'a', docTypes: ['nda'], pattern: 'x', flags: 'i', severity: 'high', note: 'n', question: 'q' }, o)] });
  assert.throws(() => O.validate(bad({ severity: 'severe' })), /OVERREACH_INVALID/);
  assert.throws(() => O.validate(bad({ pattern: '(' })), /pattern/);
});
test('"whether or not during working hours" claims are flagged', () => {
  const f = run('All inventions made by the Employee, whether or not during working hours, are assigned to the Company.', 'employment');
  assert.ok(f.some((x) => x.id === 'outside_hours'));
  assert.equal(f.find((x) => x.id === 'outside_hours').confidence, 'high');
  assert.equal(f.find((x) => x.id === 'outside_hours').source, 'rule');
});
test('perpetual obligations are flagged', () => {
  assert.ok(run('The Receiving Party shall keep the information secret in perpetuity.', 'nda').some((x) => x.id === 'perpetual'));
  assert.ok(run('The licence is perpetual and irrevocable.', 'vendor').some((x) => x.id === 'perpetual'));
});
test('"any idea or invention" needs an assignment or ownership word in the same clause', () => {
  assert.ok(run('Any idea or invention you conceive shall belong to the Company.', 'employment').some((x) => x.id === 'any_invention'));
  assert.ok(!run('You may share any idea with your manager.', 'employment').some((x) => x.id === 'any_invention'));
});
test('post-termination obligations and assignment of prior inventions are flagged', () => {
  assert.ok(run('These duties shall survive after termination of this agreement.', 'employment').some((x) => x.id === 'post_termination'));
  assert.ok(run('The Employee assigns all prior inventions to the Company.', 'employment').some((x) => x.id === 'prior_inventions'));
  assert.ok(!run('The prior inventions are listed in the schedule for reference.', 'employment').some((x) => x.id === 'prior_inventions'), 'no assignment word, no flag');
});
test('only employment, vendor and nda documents are checked', () => {
  const t = 'Any invention shall belong to the Company in perpetuity.';
  assert.ok(run(t, 'vendor').length >= 2);
  assert.deepEqual(run(t, 'rental'), []);
  assert.deepEqual(run(t, 'tos'), []);
});
test('spans are clause spans and match spans lie inside them', () => {
  const text = 'Line one is fine.\nAny invention shall belong to the Company in perpetuity.';
  const f = run(text, 'employment');
  assert.ok(f.length);
  for (const x of f) { assert.ok(x.span.start === 18); assert.ok(x.matchSpan.start >= x.span.start && x.matchSpan.end <= x.span.end); }
});
test('clean employment text gives nothing', () => {
  assert.deepEqual(run('The Employee will be paid a monthly salary of Rs 50,000 on the last working day.', 'employment'), []);
});
