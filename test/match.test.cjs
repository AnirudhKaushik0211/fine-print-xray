'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../js/analysis/match.js');
const { segment } = require('../js/analysis/segment.js');
const { bowEmbedder, bowVec } = require('./helpers/analysis-fixtures.cjs');
const vec = (...a) => Float32Array.from(a);
const cv = (id, v) => ({ clause: { id }, vec: v });
const ex = { a: [vec(1, 0, 0)], b: [vec(0, 1, 0)] };
test('threshold T and margin M decide candidates', () => {
  const near = vec(0.8, 0.6, 0);
  const strong = vec(0.9, 0.1, 0.42);
  const clauses = [cv(1, vec(1, 0, 0)), cv(2, vec(0.58, 0.5, 0.64)), cv(3, near)];
  const out = M.scoreVectors(clauses, ex, {}, { T: 0.6, M: 0.03 });
  const forA = out.candidates.filter((c) => c.itemId === 'a').map((c) => c.clauseId);
  assert.ok(forA.includes(1));
  assert.ok(!forA.includes(2));
  assert.ok(forA.includes(3));
  assert.ok(strong.length === 3);
});
test('a clause that fits two items equally is not assigned (margin)', () => {
  const both = vec(0.7071, 0.7071, 0);
  const out = M.scoreVectors([cv(1, both)], ex, {}, { T: 0.6, M: 0.03 });
  assert.equal(out.candidates.length, 0);
  const loose = M.scoreVectors([cv(1, both)], ex, {}, { T: 0.6, M: 0 });
  assert.equal(loose.candidates.length, 2);
});
test('items with a rule candidate get no model candidate; top 2 per item; confidence labels', () => {
  const clauses = [1, 2, 3].map((i) => cv(i, vec(1 - i * 0.05, 0, Math.sqrt(1 - (1 - i * 0.05) ** 2))));
  const out = M.scoreVectors(clauses, ex, { b: true }, { T: 0.5, M: 0 });
  assert.equal(out.candidates.filter((c) => c.itemId === 'a').length, 2);
  assert.ok(!out.candidates.some((c) => c.itemId === 'b'));
  assert.equal(out.candidates[0].confidence, 'high');
});
test('near-miss closest passage for items with no candidate', () => {
  const out = M.scoreVectors([cv(7, vec(0.55, 0, 0.8353))], ex, {}, { T: 0.6, M: 0.03 });
  assert.equal(out.candidates.length, 0);
  assert.equal(out.closest.a.clauseId, 7);
  assert.ok(!out.closest.b);
});
test('run() embeds exemplars and clauses and finds a clause equal to an exemplar', async () => {
  const checklist = { docType: 'x', items: [
    { id: 'lock', exemplars: ['Neither party may end this agreement during the first eleven months.', 'The tenant is bound to stay for a minimum period of eleven months.', 'No termination is permitted before completion of the initial term.', 'The occupant must remain for the minimum stay period.'] },
    { id: 'pay', exemplars: ['The licensee shall pay a monthly licence fee on the fifth day.', 'Rent is payable every month in advance by bank transfer.', 'The tenant pays rent each month through bank transfer.', 'Monthly licence fee must be paid by the due date.'] }] };
  const text = 'Neither party may end this agreement during the first eleven months.\n\nThe weather in the mountains is pleasant during the autumn season every year.';
  const out = await M.run(text, segment(text), checklist, {}, bowEmbedder(), { T: 0.6, M: 0.03 });
  assert.deepEqual(out.candidates.map((c) => c.itemId), ['lock']);
  assert.equal(out.candidates[0].source, 'model');
  assert.ok(bowVec('a', 8).length === 8);
});
