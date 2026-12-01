'use strict';
// Jargon decoder (glossary.js): data validation, matching, word boundaries, placeholders.
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../js/analysis/glossary.js');
const { raw } = require('./helpers/addendum-fixtures.cjs');
const compiled = G.compile(raw.glossary);
test('shipped glossary has about 50 terms and passes validation', () => {
  assert.ok(raw.glossary.terms.length >= 45 && raw.glossary.terms.length <= 60, String(raw.glossary.terms.length));
  G.validate(raw.glossary);
  for (const t of raw.glossary.terms) { assert.ok(t.meaning.length >= 20 && t.meaning.length <= 160, t.id); assert.ok(t.term.length >= 4, t.id); }
});
test('validation rejects duplicate ids, shared variants, short terms and bad meanings', () => {
  const base = (terms) => ({ schemaVersion: 1, terms });
  const t = (id, term, variants, meaning) => ({ id, term, variants, meaning });
  const m = 'A plain meaning that is long enough.';
  assert.throws(() => G.validate(base([t('a', 'alpha', [], m), t('a', 'beta', [], m)])), /duplicate id/);
  assert.throws(() => G.validate(base([t('a', 'alpha', ['gamma'], m), t('b', 'beta', ['Gamma'], m)])), /shared/);
  assert.throws(() => G.validate(base([t('a', 'abc', [], m)])), /too short/);
  assert.throws(() => G.validate(base([t('a', 'alpha', [], 'short')])), /meaning length/);
  assert.throws(() => G.validate(base([t('a', 'alpha', [], 'x'.repeat(161))])), /meaning length/);
});
test('marks terms and variants case-insensitively, with the right ids', () => {
  const text = 'The Tenant shall INDEMNIFY the Landlord. This is subject to Force Majeure and the indemnity above.';
  const marks = G.mark(compiled, text);
  assert.deepEqual(marks.map((x) => x.termId), ['indemnify', 'force_majeure', 'indemnify']);
  assert.equal(text.slice(marks[0].start, marks[0].end), 'INDEMNIFY');
  assert.equal(text.slice(marks[2].start, marks[2].end), 'indemnity');
});
test('terms are word-bounded', () => {
  const marks = G.mark(compiled, 'The alien lienholder waived nothing; a lien is different. Arbitrations. Subsurvival.');
  const found = marks.map((x) => x.termId);
  assert.ok(found.includes('lien'));
  assert.equal(found.filter((x) => x === 'lien').length, 1, 'only the standalone lien');
  assert.ok(!found.includes('survival'));
  assert.ok(!marks.some((x) => /alien/.test('alien') && x.start === 4));
});
test('hyphen and space forms both match, longest surface wins', () => {
  const a = G.mark(compiled, 'A lock-in period applies. A lock in also. Sole discretion decides.');
  assert.deepEqual(a.map((x) => x.termId), ['lock_in', 'lock_in', 'sole_discretion']);
  assert.equal('A lock-in period applies.'.slice(a[0].start, a[0].end), 'lock-in period');
});
test('a mark that overlaps a placeholder is dropped', () => {
  const text = 'Notice to [NAME_1] about arbitration.';
  assert.deepEqual(G.mark(compiled, text).map((x) => x.termId), ['arbitration']);
  const tricky = G.compile({ schemaVersion: 1, terms: [{ id: 'x', term: 'name', variants: [], meaning: 'A made up word for this test only.' }] });
  assert.equal(G.mark(tricky, 'Hello [NAME_1] and the name.').length, 1, 'the word inside the placeholder token is not marked');
});
test('termsFound lists each term once in first-appearance order; marksIn selects by span', () => {
  const text = 'Arbitration first. Then a lien. Arbitration again.';
  const marks = G.mark(compiled, text);
  const found = G.termsFound(compiled, marks);
  assert.deepEqual(found.map((x) => x.termId), ['arbitration', 'lien']);
  assert.equal(found[0].meaning, raw.glossary.terms.find((t) => t.id === 'arbitration').meaning);
  assert.equal(G.marksIn(marks, 0, 20).length, 1);
});
test('regex is rebuilt per run, so repeated calls give identical results', () => {
  const text = 'waiver waiver waiver';
  assert.equal(G.mark(compiled, text).length, 3);
  assert.equal(G.mark(compiled, text).length, 3);
});
