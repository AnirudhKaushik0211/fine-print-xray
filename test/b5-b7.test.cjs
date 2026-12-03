'use strict';
// B5/B6/B7 (field-test fixes): quote relevance, long pre-existing waits, numbers first in Compare. Synthetic text only.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../js/analysis/rules.js');
const P = require('../js/analysis/pipeline.js');
const C = require('../js/analysis/compare.js');
const { segment } = require('../js/analysis/segment.js');
const { checklists } = require('./helpers/analysis-fixtures.cjs');
const { raw, analyse, rd } = require('./helpers/addendum-fixtures.cjs');
const cl = (rules) => ({ docType: 'x', items: [{ id: 'it', rules }] });
const run = (text) => R.run(text, segment(text), cl([{ id: 'a', pattern: '\\bco[- ]?pay(ment)?\\b', flags: 'i', confidence: 0.9 }]));
const quote = (text, c) => text.slice(segment(text).find((x) => x.id === c.clauseId).start, segment(text).find((x) => x.id === c.clauseId).end);

test('B5: a bare list heading is dropped when the item also has a body clause', () => {
  const text = 'Voluntary Co-pay III(10)\n\nThe insured shall bear a co-payment of 20% on every claim made under this policy.';
  const out = run(text);
  assert.equal(out.length, 1);
  assert.match(quote(text, out[0]), /co-payment of 20%/);
});
test('B5: a heading that is the only evidence is kept', () => {
  const text = 'Voluntary Co-pay III(10)\n\nThe premium is payable yearly in advance by the insured person.';
  const out = run(text);
  assert.equal(out.length, 1);
  assert.match(quote(text, out[0]), /^Voluntary Co-pay/);
});
test('B5: a page header or footer line is never a quote', () => {
  const text = 'SAMPLE POLICY | UIN : ABC123 | CIS / V.2 | co-pay 1 / 16\n\nThe insured shall bear a co-payment of 20% on every claim made under this policy.';
  const out = run(text);
  assert.equal(out.length, 1);
  assert.doesNotMatch(quote(text, out[0]), /\|/);
  const only = run('SAMPLE POLICY | UIN : ABC123 | co-pay 1 / 16\n\nThe premium is payable yearly in advance by the insured person.');
  assert.equal(only.length, 0);
});
test('B6: pre-existing disease waits of 24 to 48 months are read as waiting-period findings with their number', async () => {
  const text = [
    '7 Waiting period',
    '1. Initial waiting period: 30 days for all illnesses, except claims arising from an accident.',
    '2. Pre-existing diseases: Covered after 48 months of continuous cover under this policy.',
    'Expenses for a pre-existing disease shall be excluded until the expiry of 36 months of continuous coverage after inception.'
  ].join('\n\n');
  const res = await analyse(text, 'insurance');
  const w = res.findings.filter((f) => f.itemId === 'waiting_period');
  const months = w.map((f) => (f.numbers.find((n) => n.key === 'waiting_months') || {}).value).filter((v) => v !== undefined).sort((a, b) => a - b);
  assert.deepEqual(months, [1, 36, 48]);
  assert.ok(w.some((f) => f.flags.indexOf('waiting_period.long') >= 0));
});
// ---- model candidates ----
const item = (id) => checklists.insurance.items.find((i) => i.id === id);
function modelCase(text, itemId, confidence, more) {
  const clauses = segment(text);
  const analysis = { text, clauses };
  const cands = [{ itemId, clauseId: clauses[0].id, source: 'model', score: 0.7, confidence }].concat(more || []);
  return P.vetModelCandidates(analysis, checklists.insurance, cands, {});
}
test('B5: a low confidence model quote with no term of the item is dropped, so the item stays missing', () => {
  assert.equal(modelCase('The insurer may inspect the premises on reasonable notice at any time of day.', 'co_pay', 'low').length, 0);
  assert.equal(modelCase('The insured shall bear a co-payment of ten per cent on every claim.', 'co_pay', 'low').length, 0, 'low and alone: dropped even with a term');
});
test('B5: a medium model quote needs a term; a high one is a paraphrase and is kept', () => {
  const t = 'The insurer may inspect the premises on reasonable notice at any time of day.';
  assert.equal(modelCase(t, 'co_pay', 'medium').length, 0);
  assert.equal(modelCase(t, 'co_pay', 'high').length, 1);
  assert.equal(modelCase('The insured shall bear a co-payment of ten per cent on every claim.', 'co_pay', 'medium').length, 1);
});
test('B5: a boilerplate line is never a model finding, whatever its confidence', () => {
  assert.equal(modelCase('SUPER POLICY | UIN : ABC123 | co-payment 3 / 16', 'co_pay', 'high').length, 0);
});
test('B5: a low confidence quote is kept when the item has a stronger model quote too', () => {
  const text = 'The insured shall bear a co-payment of ten per cent on every claim.\n\nA co-payment also applies to claims made by senior citizens above sixty years.';
  const clauses = segment(text);
  const cands = [{ itemId: 'co_pay', clauseId: clauses[0].id, source: 'model', score: 0.7, confidence: 'medium' }, { itemId: 'co_pay', clauseId: clauses[1].id, source: 'model', score: 0.6, confidence: 'low' }];
  assert.equal(P.vetModelCandidates({ text, clauses }, checklists.insurance, cands, {}).length, 2);
});
// ---- B7 ----
test('B7: changes involving numbers are listed first; every change stays and ids keep document order', async () => {
  const A = await analyse('The tenant shall keep the flat clean and tidy at all times.\n\nThe monthly interest rate is 3.35% on the outstanding amount for the period.\n\nThe notice period is given in writing by either party.', 'rental');
  const B = await analyse('The tenant shall keep the flat clean and tidy at every time.\n\nThe monthly interest rate is 3.75% on the outstanding amount for the period.\n\nThe notice period is given in writing by both parties.', 'rental');
  const r = C.runSync({ A, B, side: raw.roles.types.rental[0].id, data: rd('compare.json'), roles: raw.roles });
  assert.equal(r.changes.length, 3);
  assert.equal(r.changes[0].numeric, true);
  assert.deepEqual(r.changes[0].numberChanges, ['3.35% -> 3.75%']);
  assert.deepEqual(r.changes.map((c) => c.numeric), [true, false, false]);
  assert.deepEqual(r.changes.slice(1).map((c) => c.id), ['chg-1', 'chg-3']);
  assert.equal(r.counts.numeric, 1);
});
test('B7: list renumbering is not a number change; an added clause with a figure is', () => {
  const info = (ch, a, b) => ch;
  const A = { text: '7. The Tenant shall keep the flat clean.', clauses: [{ id: 0, start: 0, end: 40 }], docType: { type: 'rental' }, findings: [], checklist: { items: [] } };
  const B = { text: '8. The Tenant shall keep the flat clean.\n\nA late fee of Rs 500 applies after the due date.', clauses: [{ id: 0, start: 0, end: 40 }, { id: 1, start: 42, end: 90 }], docType: { type: 'rental' }, findings: [], checklist: { items: [] } };
  const al = C.align(A, B, {});
  const r = C.buildChanges(al, A, B, 'tenant', rd('compare.json'), null);
  const byKind = Object.fromEntries(r.changes.map((c) => [c.kind, c.numeric]));
  assert.equal(byKind.added, true);
  assert.notEqual(byKind.cosmetic, true);
  assert.equal(r.changes[0].kind, 'added');
  void info;
});

test('B7: a figure replaced by another figure comes before a clause that only mentions a figure', async () => {
  const A = await analyse('The tenant shall keep the flat clean and tidy at all times.\n\nThe monthly interest rate is 3.35% on the outstanding amount for the period.', 'rental');
  const B = await analyse('The tenant shall keep the flat clean and tidy at all times.\n\nThe monthly interest rate is 3.75% on the outstanding amount for the period.\n\nA late fee of Rs 500 applies after the due date of rent each month.', 'rental');
  const r = C.runSync({ A, B, side: raw.roles.types.rental[0].id, data: rd('compare.json'), roles: raw.roles });
  assert.deepEqual(r.changes.map((c) => c.kind), ['changed', 'added']);
  assert.ok(r.changes.every((c) => c.numeric));
  assert.equal(r.changes.length, 2);
});
test('B6: the Aha text takes the waiting figure from the finding that carries the long-wait warning', async () => {
  const text = '1. Initial waiting period: 30 days for all illnesses, except claims arising from an accident.\n\n2. Pre-existing diseases: Covered after 48 months of continuous cover under this policy.';
  const res = await analyse(text, 'insurance');
  const w = res.summary.top.find((t) => t.itemId === 'waiting_period');
  assert.match(w.text, /48 months/);
});
test('B5: a clause that carries a page-footer line is kept; a clause that is mostly footer is dropped', () => {
  const body = 'The insured shall bear a co-payment of 20% on every claim made under this policy.';
  const kept = run(body + '\nSAMPLE INSURER LTD | Registered Office: 1 Road, Mumbai | CIN: U123 |');
  assert.equal(kept.length, 1);
  assert.equal(R.isBoilerplateClause(body + '\nSAMPLE INSURER LTD | Registered Office: 1 Road, Mumbai | CIN: U123 |'), false);
  assert.equal(R.isBoilerplateClause('co-pay\nSAMPLE INSURER LTD | Registered Office: 1 Road, Mumbai | CIN: U123 |'), true);
});
