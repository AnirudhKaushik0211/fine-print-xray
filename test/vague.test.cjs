'use strict';
// Vague-language flags (vague.js): each marker, subject attribution, no role, validation.
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../js/analysis/vague.js');
const { raw, fake } = require('./helpers/addendum-fixtures.cjs');
const run = (text, type) => V.analyse(fake(text, type || 'rental'), { vague: raw.vague, roles: raw.roles });
test('shipped marker file validates and every question placeholder is {role}', () => {
  V.validate(raw.vague);
  assert.ok(raw.vague.markers.length >= 10);
});
test('validation rejects a bad kind, a bad pattern and an unknown placeholder', () => {
  const m = (o) => ({ schemaVersion: 1, markers: [Object.assign({ id: 'a', label: 'a', pattern: 'x', flags: 'i', kind: 'open_ended', note: 'n', question: 'q' }, o)] });
  assert.throws(() => V.validate(m({ kind: 'weird' })), /kind/);
  assert.throws(() => V.validate(m({ pattern: '(' })), /pattern/);
  assert.throws(() => V.validate(m({ question: 'Hello {name}?' })), /placeholder/);
});
const CASES = {
  sole_discretion: 'The Landlord may revise the charges at its sole discretion.',
  as_determined_by: 'Repairs are charged as determined by the Landlord.',
  deems_fit: 'The Company may act as it deems fit.',
  may_at_any_time: 'The Landlord may, at any time, enter the flat.',
  from_time_to_time: 'Charges may change from time to time.',
  including_not_limited: 'Costs including, but not limited to, repairs.',
  reasonable: 'Pay within a reasonable time.',
  substantially: 'The flat must be substantially as shown.',
  as_applicable: 'Taxes as applicable are extra.',
  other_charges: 'Rent plus other applicable charges.'
};
for (const [id, sentence] of Object.entries(CASES)) {
  test('marker ' + id + ' fires with a grounded span', () => {
    const f = run(sentence);
    assert.ok(f.some((x) => x.markerId === id), id + ' not found in: ' + sentence);
    const hit = f.find((x) => x.markerId === id);
    assert.ok(hit.matchSpan.start >= hit.span.start && hit.matchSpan.end <= hit.span.end);
    assert.ok(hit.span.start >= 0 && hit.span.end <= sentence.length);
  });
}
test('discretion marker names the role holding it (subject before a modal verb)', () => {
  const f = run('The Landlord may revise the charges at its sole discretion.');
  assert.equal(f[0].favours, 'landlord');
  assert.equal(f[0].favoursLabel, 'Landlord');
  assert.equal(f[0].text, 'This gives the Landlord room to decide; it favours them.');
  assert.match(f[0].question, /the Landlord/);
});
test('role named after the marker wins ("sole discretion of the Tenant")', () => {
  const f = run('The Landlord and the rent are fixed, but renewal is at the sole discretion of the Tenant.');
  assert.equal(f.find((x) => x.markerId === 'sole_discretion').favours, 'tenant');
});
test('employment roles: Company holds the discretion', () => {
  const f = run('The Company may, at any time, change your role as it deems fit.', 'employment');
  assert.equal(f.find((x) => x.markerId === 'may_at_any_time').favours, 'employer');
  assert.equal(f.find((x) => x.markerId === 'deems_fit').favours, 'employer');
});
test('no identifiable role gives favours null and the ask-for-a-definition text', () => {
  const f = run('Charges are revised at the sole discretion of management.');
  assert.equal(f[0].favours, null);
  assert.equal(f[0].text, V.NO_ROLE_TEXT);
  assert.match(f[0].question, /other side/);
});
test('open-ended and undefined-standard markers never name a party', () => {
  const f = run('The Landlord shall act reasonably and may add other charges from time to time.');
  assert.ok(f.length >= 3);
  for (const x of f) { assert.equal(x.favours, null); assert.equal(x.text, V.NO_ROLE_TEXT); }
});
test('clean text gives no flags, and word boundaries hold', () => {
  assert.deepEqual(run('The rent is Rs 20,000 a month. The deposit is refunded within 30 days.'), []);
  assert.deepEqual(run('This is unreasonable and substantial.'), []);
});
test('flags are ordered by position and the clause span is a real clause', () => {
  const text = 'Pay a reasonable fee.\nCharges as applicable.';
  const r = fake(text, 'rental');
  const f = V.analyse(r, { vague: raw.vague, roles: raw.roles });
  assert.deepEqual(f.map((x) => x.markerId), ['reasonable', 'as_applicable']);
  assert.ok(r.clauses.some((c) => c.start === f[1].span.start && c.end === f[1].span.end));
});
