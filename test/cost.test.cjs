'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Cost = require('../js/analysis/cost.js');
const P = (rupees) => Math.round(rupees * 100);
// Fake finding: nums = { key: value | { value, ambiguous, converted, reason, method } }
function F(itemId, nums, facts) {
  return { id: 'F-' + itemId, itemId, facts: facts || {}, flags: [], numbers: Object.entries(nums || {}).map(([key, v]) => {
    const o = typeof v === 'object' && v !== null ? v : { value: v };
    return Object.assign({ id: key + '@1', key, kind: 'x', unit: null, ambiguous: false }, o);
  }) };
}
const calc = (id, docType, findings, user) => Cost.runAll({ docType, findings, user }).find((r) => r.id === id);
const rentalBase = (extra) => [F('rent_amount', { rent_monthly: P(14400) }), F('lock_in', { lock_in_months: 11 }), ...(extra || [])];
test('early exit: (11 - 6) x 14,400 = 72,000 with the balance penalty', () => {
  const r = calc('rental.early_exit', 'rental', rentalBase([F('early_exit_cost', {}, { penaltyKind: 'balance' })]));
  assert.equal(r.status, 'ok');
  assert.equal(r.value, P(72000));
  assert.match(r.formula, /\(11 - 6\) x Rs 14,400 = Rs 72,000/);
  assert.ok(Number.isInteger(r.value));
});
test('early exit: fixed, multiple, after the lock-in, user month', () => {
  assert.equal(calc('rental.early_exit', 'rental', rentalBase([F('early_exit_cost', { exit_penalty_amount: P(10000) }, { penaltyKind: 'fixed' })])).value, P(10000));
  assert.equal(calc('rental.early_exit', 'rental', rentalBase([F('early_exit_cost', { exit_penalty_multiple: 2 }, { penaltyKind: 'multiple' })])).value, P(28800));
  const f = rentalBase([F('early_exit_cost', {}, { penaltyKind: 'balance' })]);
  assert.equal(calc('rental.early_exit', 'rental', f, { month: 11 }).value, 0);
  assert.equal(calc('rental.early_exit', 'rental', f, { month: 2 }).value, P(9 * 14400));
});
test('early exit: deposit and notice terms are separate and only added with their facts', () => {
  const f = rentalBase([F('early_exit_cost', {}, { penaltyKind: 'balance', forfeitDeposit: true, inLieuOfNotice: true }), F('security_deposit', { deposit_amount: P(43200) }), F('notice_period', { notice_months: 2 })]);
  const r = calc('rental.early_exit', 'rental', f);
  assert.equal(r.value, P(72000 + 43200 + 28800));
  assert.match(r.formula, /deposit/);
  assert.match(r.formula, /N x rent/);
  const noDeposit = rentalBase([F('early_exit_cost', {}, { penaltyKind: 'balance', forfeitDeposit: true })]);
  assert.equal(calc('rental.early_exit', 'rental', noDeposit).reason, 'Deposit amount not stated');
  const noN = rentalBase([F('early_exit_cost', {}, { penaltyKind: 'balance', inLieuOfNotice: true })]);
  assert.equal(calc('rental.early_exit', 'rental', noN).reason, 'Notice period not stated');
});
test('early exit: cannot compute with a stated reason, never a guess', () => {
  assert.equal(calc('rental.early_exit', 'rental', rentalBase([])).reason, 'Penalty basis not stated');
  assert.equal(calc('rental.early_exit', 'rental', rentalBase([F('early_exit_cost', {}, { penaltyKind: 'conflict' })])).status, 'cannot_compute');
  const noRent = calc('rental.early_exit', 'rental', [F('lock_in', { lock_in_months: 11 })]);
  assert.equal(noRent.status, 'cannot_compute');
  assert.match(noRent.reason, /Needs monthly rent; not found in Rent amount/);
  const amb = calc('rental.early_exit', 'rental', [F('rent_amount', { rent_monthly: { value: 1, ambiguous: true } }), F('lock_in', { lock_in_months: 11 })]);
  assert.match(amb.reason, /Two different amounts for monthly rent/);
  const words = calc('rental.early_exit', 'rental', [F('rent_amount', { rent_monthly: { value: null, reason: 'WORDS_ONLY' } }), F('lock_in', { lock_in_months: 11 })]);
  assert.match(words.reason, /only in words/);
});
test('rent projection and deposit locked', () => {
  const r = calc('rental.rent_projection', 'rental', [F('rent_amount', { rent_monthly: P(10000) }), F('rent_escalation', { escalation_pct: 10 })]);
  assert.equal(r.value, 12 * P(10000) + 12 * P(11000) + 12 * P(12100));
  assert.equal(calc('rental.rent_projection', 'rental', [F('rent_amount', { rent_monthly: P(10000) })]).status, 'cannot_compute');
  assert.equal(calc('rental.deposit_locked', 'rental', [F('security_deposit', { deposit_multiple: 3 }), F('rent_amount', { rent_monthly: P(10000) })]).value, P(30000));
  assert.equal(calc('rental.deposit_locked', 'rental', []).status, 'cannot_compute');
});
test('effective rate reference vector P=28,000 n=6 U=1,180 gives i about 0.012442 and EAR about 16.00%', () => {
  const f = [F('loan_terms', { principal: P(28000), tenure_months: 6, emi_amount: P(28000 / 6) }), F('processing_fee', { processing_fee_amount: P(1180) })];
  const r = calc('credit.effective_rate', 'loan', f);
  assert.equal(r.status, 'ok');
  assert.ok(Math.abs(r.details.i - 0.012442) < 2e-5, String(r.details.i));
  assert.ok(Math.abs(r.value - 16.0) < 0.02, String(r.value));
  assert.ok(Math.abs(r.details.nominal * 100 - 14.93) < 0.03);
  assert.match(r.formula, /EAR = \(1 \+ i\)\^12 - 1/);
});
test('effective rate: PV round-trip, zero rate, advance EMI, flat derivation, refusals', () => {
  const Q = 26820; const E = 28000 / 6;
  const s = Cost.solveRate(Q, E, 6, false);
  let pv = 0; for (let k = 1; k <= 6; k++) pv += E / Math.pow(1 + s.i, k);
  assert.ok(Math.abs(pv - Q) < 0.01);
  assert.equal(Cost.solveRate(1200, 100, 12, false).i, 0);
  const adv = Cost.solveRate(Q, E, 6, true);
  assert.ok(adv.i > s.i);
  let pvAdv = 0; for (let k = 0; k < 6; k++) pvAdv += E / Math.pow(1 + adv.i, k);
  assert.ok(Math.abs(pvAdv - Q) < 0.01);
  assert.match(Cost.solveRate(30000, 1000, 6, false).error, /do not exceed/);
  assert.match(Cost.solveRate(500, 900, 12, false).error, /above 100 percent/);
  const flat = calc('credit.effective_rate', 'loan', [F('loan_terms', { principal: P(12000), tenure_months: 12 }), F('apr_effective_rate', { stated_rate_pct: { value: 12, method: 'flat' } }, { rateMethod: 'flat' })]);
  assert.equal(flat.status, 'ok');
  assert.equal(flat.details.derivedEmi, true);
  assert.ok(Math.abs(flat.details.emi - 1120) < 1e-6);
  assert.ok(flat.value > 12);
  const advR = calc('credit.effective_rate', 'loan', [F('loan_terms', { principal: P(28000), tenure_months: 6, emi_amount: P(28000 / 6) }, { emiInAdvance: true })]);
  assert.equal(advR.details.advance, true);
  const noMethod = calc('credit.effective_rate', 'loan', [F('loan_terms', { principal: P(12000), tenure_months: 12 }), F('apr_effective_rate', { stated_rate_pct: 12 })]);
  assert.match(noMethod.reason, /Rate method/);
  const feeNoAmount = calc('credit.effective_rate', 'loan', [F('loan_terms', { principal: P(12000), tenure_months: 12, emi_amount: P(1100) }), F('processing_fee', {})]);
  assert.equal(feeNoAmount.reason, 'Processing fee amount not stated');
  assert.equal(calc('credit.effective_rate', 'card_emi', [F('emi_terms', { principal: P(12000) })]).status, 'cannot_compute');
});
test('prepayment: B_n == 0, B_0 == P and strictly decreasing for reducing and zero-rate branches', () => {
  for (const r of [12, 18.5, 0]) {
    const P0 = 100000; const n = 24;
    assert.ok(Math.abs(Cost.outstanding(P0, n, r, 0) - P0) < 1e-6, 'B0 r=' + r);
    assert.ok(Math.abs(Cost.outstanding(P0, n, r, n)) < 0.01, 'Bn r=' + r);
    let prev = Infinity;
    for (let m = 0; m <= n; m++) { const b = Cost.outstanding(P0, n, r, m); assert.ok(b < prev, 'monotone r=' + r + ' m=' + m); prev = b; }
  }
});
test('prepayment cost: reducing, zero-rate, flat and unspecified refused, bounds', () => {
  const base = (rateFindings, month) => [F('loan_terms', { principal: P(12000), tenure_months: 12 }), F('prepayment_foreclosure', { prepayment_pct: 2 }), ...rateFindings];
  const red = calc('credit.prepayment_cost', 'loan', base([F('apr_effective_rate', { stated_rate_pct: 12 }, { rateMethod: 'reducing' })]), { month: 3 });
  assert.equal(red.status, 'ok');
  assert.equal(red.value, Math.round(Cost.outstanding(12000, 12, 12, 3) * 100 * 2 / 100));
  const zero = calc('credit.prepayment_cost', 'loan', base([F('apr_effective_rate', { stated_rate_pct: 0 })]), { month: 3 });
  assert.equal(zero.value, P(180));
  assert.match(zero.steps.join(' '), /0% interest/);
  assert.match(calc('credit.prepayment_cost', 'loan', base([F('apr_effective_rate', { stated_rate_pct: 12 }, { rateMethod: 'flat' })])).reason, /reducing balance/);
  assert.match(calc('credit.prepayment_cost', 'loan', base([F('apr_effective_rate', { stated_rate_pct: 12 })])).reason, /reducing balance/);
  assert.match(calc('credit.prepayment_cost', 'loan', base([F('apr_effective_rate', { stated_rate_pct: 0 })]), { month: 12 }).reason, /not before the end/);
  const mism = base([F('apr_effective_rate', { stated_rate_pct: 12 }, { rateMethod: 'reducing' })]);
  mism[0] = F('loan_terms', { principal: P(12000), tenure_months: 12, emi_amount: P(5000) });
  assert.match(calc('credit.prepayment_cost', 'loan', mism).reason, /does not match/);
});
test('notice buy-out needs the in-lieu fact, N and an annual CTC', () => {
  const f = [F('notice_period', { notice_duration: 3 }, { inLieuOfNotice: true }), F('ctc_amount', { ctc_annual: P(1200000) })];
  assert.equal(calc('employment.notice_buyout', 'employment', f).value, P(300000));
  assert.match(calc('employment.notice_buyout', 'employment', [F('notice_period', { notice_duration: 3 }), f[1]]).reason, /does not say notice can be bought out/);
  assert.match(calc('employment.notice_buyout', 'employment', [f[0]]).reason, /CTC is not stated as an annual figure/);
  const days = calc('employment.notice_buyout', 'employment', [F('notice_period', { notice_duration: { value: 1, converted: true, original: '30 days' } }, { inLieuOfNotice: true }), f[1]]);
  assert.match(days.steps.join(' '), /30 days \(at 30 days per month\) = 1 months/);
});
test('clawback exposure, co-pay example and renewal exposure', () => {
  const f = [F('joining_bonus_clawback', { joining_bonus_amount: P(100000), joining_bonus_clawback_months: 12 }), F('relocation_clawback', { relocation_amount: P(50000), relocation_clawback_months: 6 })];
  assert.equal(calc('employment.clawback_exposure', 'employment', f, { month: 6 }).value, P(100000));
  assert.equal(calc('employment.clawback_exposure', 'employment', f, { month: 3 }).value, P(150000));
  assert.equal(calc('employment.clawback_exposure', 'employment', [F('joining_bonus_clawback', { joining_bonus_amount: P(1) })]).status, 'cannot_compute');
  assert.equal(calc('employment.clawback_exposure', 'employment', []).status, 'cannot_compute');
  assert.equal(calc('insurance.copay_example', 'insurance', [F('co_pay', { copay_pct: 20 })]).value, P(20000));
  assert.equal(calc('insurance.copay_example', 'insurance', [F('co_pay', { copay_pct: 20 })], { claim: 50000 }).value, P(10000));
  assert.equal(calc('insurance.copay_example', 'insurance', []).status, 'cannot_compute');
  assert.equal(calc('renewal.exposure', 'tos', [F('auto_renewal', { renewal_fee_amount: P(4999), renewal_period_months: 12 })]).value, P(4999));
  assert.equal(calc('renewal.exposure', 'nda', []).status, 'cannot_compute');
});
test('user input validation keeps the previous value and reports a message', () => {
  const ok = Cost.validateUser({ month: 9, claim: 5000 });
  assert.deepEqual(ok.values, { month: 9, claim: 5000 });
  const bad = Cost.validateUser({ month: 0, claim: 2e9 }, { month: 9, claim: 5000 });
  assert.deepEqual(bad.values, { month: 9, claim: 5000 });
  assert.ok(bad.errors.month && bad.errors.claim);
  assert.ok(Cost.validateUser({ month: 1.5 }).errors.month);
  assert.ok(Cost.validateUser({ month: 121 }).errors.month);
  assert.equal(Cost.validateUser({}).values.month, 6);
});
test('calculators apply only to their document types', () => {
  assert.deepEqual(Cost.runAll({ docType: 'vendor', findings: [] }), []);
  assert.deepEqual(Cost.runAll({ docType: 'insurance', findings: [] }).map((r) => r.id), ['insurance.copay_example']);
});
