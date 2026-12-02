'use strict';
// Unit tests for the core fixes of 2026-12 (run-2 preparation). Every case was found on the DEV split or written as a new dev-only case.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const N = require('../js/analysis/numbers.js');
const red = require('../js/pii/redaction.js');
const seg = require('../js/analysis/segment.js');
const dt = require('../js/analysis/doctype.js');
const cost = require('../js/analysis/cost.js');
const checklistLib = require('../js/analysis/checklist.js');
const pipeline = require('../js/analysis/pipeline.js');
const rj = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const checklists = {};
fs.readdirSync(path.join(ROOT, 'data', 'checklists')).filter((f) => f.endsWith('.json')).forEach((f) => { checklists[f.replace('.json', '')] = rj('data/checklists/' + f); });
const loaded = checklistLib.loadAll(checklists, {});
const doctypes = rj('data/doctypes.json');
const params = rj('data/model-params.json');
const run = (text) => pipeline.run({ redactedDoc: text, checklists: loaded, doctypes, params, user: {}, embedder: null, runId: 1 });
const addr = (t) => red.buildRedactionSet(t).spans.filter((s) => s.active && s.type === 'ADDRESS').map((s) => t.slice(s.start, s.end));

test('money basis is read only when it qualifies the amount', () => {
  assert.equal(N.extractMoney('annual CTC is Rs 14,40,000 (cost to company), payable monthly')[0].basis, 'any');
  assert.equal(N.extractMoney('Rs 28,000 monthly')[0].basis, 'monthly');
  assert.equal(N.extractMoney('Rs 1,20,000 a year')[0].basis, 'annual');
});
test('an annual CTC followed by "payable monthly" is still read as the annual figure', async () => {
  const text = 'EMPLOYMENT OFFER\nDear Employee,\n1. Your annual CTC is Rs 14,40,000 (cost to company), payable monthly.\n2. Either party may end the employment by giving 2 months notice.\n3. You will be on probation for 6 months.\n';
  const res = await run(text);
  const f = res.findings.filter((x) => x.itemId === 'ctc_amount')[0];
  assert.ok(f);
  assert.equal(f.numbers.filter((n) => n.key === 'ctc_annual')[0].value, 144000000);
});
test('a numbered line stays one clause when it fits, so the amount and the rule share a clause', () => {
  const text = '1. You will receive a joining bonus of Rs 2,00,000. If you resign within 12 months of joining, you shall repay the entire joining bonus.\n2. Second line here is long enough to stand alone as a clause.';
  const cl = seg.segment(text);
  assert.equal(cl.length, 2);
  assert.ok(text.slice(cl[0].start, cl[0].end).includes('Rs 2,00,000') && text.slice(cl[0].start, cl[0].end).includes('repay'));
});
test('renews automatically is recognised as auto-renewal', async () => {
  const text = 'SUBSCRIPTION TERMS OF SERVICE\n1. Your subscription renews automatically for a further 12 months at Rs 11,988 per year unless you cancel at least 7 days before the renewal date.\n2. We may change these terms at any time.\n3. You may cancel within 14 days for a refund.\n';
  const res = await run(text);
  const f = res.findings.filter((x) => x.itemId === 'auto_renewal')[0];
  assert.ok(f);
  const calc = cost.runAll({ docType: res.docType.type, findings: res.findings, user: {} }).filter((c) => c.id === 'renewal.exposure')[0];
  assert.equal(calc.status, 'ok');
  assert.equal(calc.value, 1198800);
});
test('document type: a membership terms document with no "terms of service" wording is read as tos', () => {
  const text = 'FITTRACK MEMBERSHIP CONDITIONS\nMember: Mr. Test Person\n1. Membership continues from period to period. Unless you tell us before the period ends, we charge Rs 999 per month and the plan then runs for another period.\n2. We hand your workout history to our advertising partners. We may change these conditions whenever we wish.\n3. Our app is for people aged 18 and above.';
  assert.equal(dt.detectRulesOnly(text, doctypes, params).type, 'tos');
});
test('document type: a contract that calls the employee the "staff member" is employment, not tos', () => {
  const text = 'EMPLOYMENT CONTRACT\nBetween Acme LLP and the person named below.\n1. The staff member joins on 1 September 2026. Monthly pay is Rs 95,000 before deductions.\n2. The first 6 months are a trial stretch.\n3. To leave, the staff member must resign and tell the firm three months ahead.\n';
  assert.equal(dt.detectRulesOnly(text, doctypes, params).type, 'employment');
});
test('address forms: label variants and unit-style addresses without a PIN code', () => {
  assert.deepEqual(addr('Name: x\nAddress of the Premises: Flat 201, Maple Court, Wakad, Pune\n1. Rent is Rs 5,000.'), ['Flat 201, Maple Court, Wakad, Pune']);
  assert.equal(addr('Site Address: 9 Mill Road, Indore 452001\n').length, 1);
  assert.equal(addr('The licensed premises, being Plot 8, Sector 12, Noida, are let.').length, 1);
  assert.equal(addr('Address: 12, Rose Lane, Pune\n').length, 1);
});
test('address heuristics do not touch money, percent or durations', () => {
  const t = 'Rent is Rs 50,000 per month for 11 months at 5% increase. Deposit of Rs 1,50,000.';
  assert.equal(addr(t).length, 0);
});
test('loan paraphrase: amount handed over, N equal monthly sums, and the effective rate computes', async () => {
  const text = 'LOAN CONTRACT\nThe lender and the borrower agree as follows.\n1. The lender hands over Rs 3,00,000 to the customer, to be returned in 24 equal monthly sums of Rs 14,000.\n2. The borrower shall repay the loan by the due date. Interest on the loan is charged by the lender.\n';
  const res = await run(text);
  const f = res.findings.filter((x) => x.itemId === 'loan_terms')[0];
  assert.ok(f);
  const v = (k) => (f.numbers.filter((n) => n.key === k)[0] || {}).value;
  assert.equal(v('principal'), 30000000);
  assert.equal(v('tenure_months'), 24);
  assert.equal(v('emi_amount'), 1400000);
  const er = cost.runAll({ docType: 'loan', findings: res.findings, user: {} }).filter((c) => c.id === 'credit.effective_rate')[0];
  assert.equal(er.status, 'ok');
  // Independent check: 14,000 x (1 - 1.00926^-24) / 0.00926 = 3,00,044, so i is just above 0.926 percent a month and EAR = 1.00926^12 - 1 = 11.70 percent.
  assert.ok(er.value > 11.6 && er.value < 11.8, String(er.value));
});
test('number fallback: a clause without the spec keyword gives its only number, and two different values are ambiguous', () => {
  const spec = { key: 'notice_months', kind: 'duration', pick: 'first', unit: 'months', near: 'notice' };
  const one = 'Whoever wishes to end it must tell the other side 3 months in advance.';
  const refs1 = N.extractAll(one);
  assert.equal(pipeline.selectNumber(spec, refs1, { start: 0, end: one.length }, one, true).value, 3);
  assert.equal(pipeline.selectNumber(spec, refs1, { start: 0, end: one.length }, one, false), null);
  const two = 'Whoever wishes to end it after 12 months must tell the other side 3 months ahead.';
  const r2 = pipeline.selectNumber(spec, N.extractAll(two), { start: 0, end: two.length }, two, true);
  assert.equal(r2.ambiguous, true);
});
test('cost: an ambiguous input refuses instead of guessing', () => {
  const findings = [{ id: 'f1', itemId: 'co_pay', numbers: [{ key: 'copay_pct', value: 10, ambiguous: true }], facts: {} }];
  const r = cost.runAll({ docType: 'insurance', findings, user: {} })[0];
  assert.equal(r.status, 'cannot_compute');
  assert.equal(r.value, undefined);
});
test('missing: with the model on, an item whose closest passage scores at least U is listed as unclear, not as not stated', () => {
  const missing = require('../js/analysis/missing.js');
  const checklist = { items: [{ id: 'a', title: 'A', mustState: true, missingRank: 1, severity: 'high', text: { missing: 'm', whyMatters: 'w' } },
    { id: 'b', title: 'B', mustState: true, missingRank: 2, severity: 'high', text: { missing: 'm', whyMatters: 'w' } }] };
  const out = missing.compute({ checklist, findings: [], evidence: 'rules+model', textLength: 1000, typeConfidence: 'high', unclearAt: 0.65,
    closest: { a: { clauseId: 1, score: 0.7, span: { start: 0, end: 5 } }, b: { clauseId: 2, score: 0.55, span: { start: 6, end: 9 } } } });
  assert.deepEqual(out.items.map((i) => i.itemId), ['b']);
  assert.deepEqual(out.unclear.map((i) => i.itemId), ['a']);
  const ro = missing.compute({ checklist, findings: [], evidence: 'rules-only', textLength: 1000, typeConfidence: 'high', unclearAt: 0.65, closest: {} });
  assert.equal(ro.items.length, 2);
});
test('match: the z-score gate drops a clause that does not stand out from the rest of the document', () => {
  const M = require('../js/analysis/match.js');
  const v = (a, b) => Float32Array.from([a, b]);
  const n = (x) => { const l = Math.hypot(x[0], x[1]); return v(x[0] / l, x[1] / l); };
  const clauses = [0.9, 0.88, 0.87, 0.86].map((c, i) => ({ clause: { id: i }, vec: n([c, Math.sqrt(1 - c * c)]) }));
  const ex = { item: [v(1, 0)], other: [v(0, 1)] };
  const off = M.scoreVectors(clauses, ex, {}, { T: 0.6, M: 0, Z: 0 });
  const on = M.scoreVectors(clauses, ex, {}, { T: 0.6, M: 0, Z: 3 });
  assert.ok(off.candidates.some((c) => c.itemId === 'item'));
  assert.ok(!on.candidates.some((c) => c.itemId === 'item'));
});
