'use strict';
// Headline vs true cost (truecost.js): schedule against an independent amortisation loop, 0% card, rental, cannot compute.
const test = require('node:test');
const assert = require('node:assert/strict');
const TC = require('../js/analysis/truecost.js');
const { analyse } = require('./helpers/addendum-fixtures.cjs');
const { RENTAL } = require('./helpers/analysis-fixtures.cjs');
// Independent month-by-month loop: no closed forms.
function loop(P, n, N, t, y) {
  const cash = [];
  let bal = P;
  const emi = (p, months, rate) => { const i = rate / 1200; if (i === 0) return p / months; let e = p * i / (1 - Math.pow(1 + i, -months)); return e; };
  let e1 = emi(P, n, t);
  let e2 = null;
  for (let k = 1; k <= n; k++) {
    const rate = k <= N ? t : y;
    if (k === N + 1) e2 = emi(bal, n - N, y);
    const e = k <= N ? e1 : e2;
    bal = bal * (1 + rate / 1200) - e;
    cash.push(e);
  }
  return { cash, emiBefore: e1, emiAfter: e2, endBalance: bal };
}
test('teaser schedule matches an independent amortisation loop and ends at zero balance', () => {
  for (const [P, n, N, t, y] of [[100000, 12, 3, 0, 24], [250000, 36, 6, 9.5, 18], [50000, 24, 12, 1.5, 12.5]]) {
    const a = TC.teaserSchedule(P, n, N, t, y);
    const b = loop(P, n, N, t, y);
    assert.equal(a.flows.length, n);
    assert.ok(Math.abs(a.emiBefore - b.emiBefore) < 1e-6);
    assert.ok(Math.abs(a.emiAfter - b.emiAfter) < 1e-6);
    a.flows.forEach((x, i) => assert.ok(Math.abs(x - b.cash[i]) < 1e-6, 'flow ' + i));
    assert.ok(Math.abs(b.endBalance) < 1e-4, 'loan is repaid');
  }
});
test('solveFlows: the solved rate discounts the payments back to the amount received; equal payments give 0', () => {
  const { flows } = TC.teaserSchedule(100000, 12, 3, 6, 18);
  const sol = TC.solveFlows(95000, flows);
  const pv = flows.reduce((s, x, k) => s + x / Math.pow(1 + sol.i, k + 1), 0);
  assert.ok(Math.abs(pv - 95000) < 0.01);
  assert.equal(TC.solveFlows(1200, new Array(12).fill(100)).i, 0);
  assert.ok(TC.solveFlows(2000, new Array(12).fill(100)).error);
});
const TEASER = [
  'PERSONAL LOAN AGREEMENT',
  '1. The Lender sanctions a loan amount of Rs 1,00,000 to the Borrower, repayable in 12 equal monthly instalments of Rs 8,333.',
  '2. The rate is an introductory rate of 0% for the first 3 months and thereafter 24% per annum on a reducing balance.',
  '3. Penal interest of 2% per month applies on overdue instalments.'
].join('\n\n');
test('teaser card: EMI before and after, total interest and the true rate, with formula', async () => {
  const res = await analyse(TEASER, 'loan');
  const out = TC.analyse(res);
  const card = out.cards.find((c) => c.id === 'truecost.teaser');
  assert.ok(card, JSON.stringify(out.cards.map((c) => c.id + c.status + (c.reason || ''))));
  assert.equal(card.status, 'ok', card.reason);
  const b = loop(100000, 12, 3, 0, 24);
  assert.ok(Math.abs(card.emiBefore - b.emiBefore) < 1e-6);
  assert.ok(Math.abs(card.emiAfter - b.emiAfter) < 1e-6);
  assert.ok(Math.abs(card.totalInterest - (b.cash.reduce((s, x) => s + x, 0) - 100000)) < 1e-6);
  assert.match(card.headline, /EMI is Rs 8,333 for 3 months, then Rs /);
  assert.match(card.formula, /i2 = 24\/1200/);
  assert.match(card.steps[0], /recalculated when the rate changes/);
  assert.ok(card.truePct > 0 && card.truePct < 30);
  assert.ok(out.extras.find((x) => x.id === 'teaser_rate').found);
});
test('teaser where the tenure (not the EMI) is adjusted is "cannot compute"', async () => {
  const text = TEASER.replace('3. Penal', '3. When the rate changes the tenure shall be extended and the EMI stays the same.\n\n4. Penal');
  const out = TC.analyse(await analyse(text, 'loan'));
  const card = out.cards.find((c) => c.id === 'truecost.teaser');
  assert.equal(card.status, 'cannot_compute');
  assert.match(card.reason, /changes the tenure instead of the EMI/);
});
test('teaser with no amount financed is "cannot compute" and names the missing input', async () => {
  const text = 'LOAN\n\n1. An introductory rate of 0% applies for the first 3 months and thereafter 24% per annum.';
  const card = TC.analyse(await analyse(text, 'loan')).cards.find((c) => c.id === 'truecost.teaser');
  assert.equal(card.status, 'cannot_compute');
  assert.match(card.reason, /amount financed/);
});
const ZERO = [
  'CARD EMI',
  '1. The Lender sanctions a loan amount of Rs 28,000 to the Cardholder, repayable in 6 equal monthly instalments of Rs 4,667, at 0% interest (no cost EMI).',
  '2. A processing fee of Rs 1,180 is charged at the time of conversion.'
].join('\n\n');
test('0% EMI with a processing fee: stated 0% beside the true rate and the cost-calculator formula', async () => {
  const res = await analyse(ZERO, 'card_emi');
  const card = TC.analyse(res).cards.find((c) => c.id === 'truecost.rate');
  assert.equal(card.status, 'ok', card.reason);
  const eff = res.costs.find((c) => c.id === 'credit.effective_rate');
  assert.equal(eff.status, 'ok');
  assert.equal(card.truePct, eff.value);
  assert.match(card.headline, /^Stated: 0%\. True: \d+\.\d\d% a year once the Rs 1,180 of upfront charges is counted\.$/);
  assert.equal(card.formula, eff.formula);
  assert.ok(card.truePct > 10);
});
test('a stated rate is shown as stated', async () => {
  const text = 'LOAN\n\n1. The Lender sanctions a loan amount of Rs 28,000 to the Borrower, repayable in 6 equal monthly instalments of Rs 4,667.\n\n2. Interest is charged at 12% per annum on a reducing balance.';
  const card = TC.analyse(await analyse(text, 'loan')).cards.find((c) => c.id === 'truecost.rate');
  assert.equal(card.status, 'ok', card.reason);
  assert.match(card.headline, /^Stated: 12%\. True: /);
});
test('no stated rate and no 0% wording: cannot compute', async () => {
  const card = TC.analyse(await analyse('LOAN\n\n1. The Lender sanctions Rs 28,000 repayable in 6 monthly instalments of Rs 4,667.', 'loan')).cards.find((c) => c.id === 'truecost.rate');
  assert.equal(card.status, 'cannot_compute');
});
test('rental: rent plus maintenance is shown with the formula', async () => {
  const out = TC.analyse(await analyse(RENTAL, 'rental'));
  const c = out.cards[0];
  assert.equal(c.status, 'ok');
  assert.equal(c.monthly, 1440000 + 150000);
  assert.match(c.headline, /Stated rent: Rs 14,400\. Monthly cost with maintenance: Rs 15,900\./);
  assert.match(c.formula, /monthly cost = rent \+ maintenance = Rs 14,400 \+ Rs 1,500 = Rs 15,900/);
  assert.equal(out.extras.find((x) => x.id === 'maintenance_charges').found, true);
});
test('rental without a maintenance clause: stated figures only, with a note, no invented charge', async () => {
  const text = RENTAL.split('\n\n').filter((l) => !/Maintenance/.test(l)).join('\n\n');
  const out = TC.analyse(await analyse(text, 'rental'));
  assert.equal(out.cards[0].status, 'ok');
  assert.equal(out.cards[0].monthly, 1440000);
  assert.match(out.cards[0].headline, /No maintenance charge was found/);
  assert.equal(out.extras.find((x) => x.id === 'maintenance_charges').found, false);
});
test('rental with maintenance named but no amount: cannot compute', async () => {
  const text = RENTAL.replace('Maintenance charges of Rs 1,500 per month are payable by the Licensee.', 'Maintenance charges are payable by the Licensee.');
  const c = TC.analyse(await analyse(text, 'rental')).cards[0];
  assert.equal(c.status, 'cannot_compute');
  assert.match(c.reason, /no monthly amount/);
});
test('rental without a rent amount: cannot compute', async () => {
  const c = TC.analyse(await analyse('RENTAL\n\n1. The tenant lives in the flat.', 'rental')).cards[0];
  assert.equal(c.status, 'cannot_compute');
});
test('card annual fee card and late-fee extra', async () => {
  const text = ZERO + '\n\n3. An annual fee of Rs 999 is charged on the card.\n\n4. A late payment fee of Rs 500 applies if an instalment is missed.';
  const out = TC.analyse(await analyse(text, 'card_emi'));
  const af = out.cards.find((c) => c.id === 'truecost.annual_fee');
  assert.ok(af, 'annual fee card');
  assert.match(af.headline, /^Rs 999 a year on top of purchases\.$/);
  const lf = out.extras.find((x) => x.id === 'late_fee');
  assert.equal(lf.found, true);
  assert.match(lf.text, /Rs 500 per late payment/);
});
test('other document types get no cards', async () => {
  const out = TC.analyse(await analyse('NDA\n\n1. Confidential information stays secret for 3 years.', 'nda'));
  assert.deepEqual(out.cards, []);
  assert.deepEqual(out.extras, []);
});
