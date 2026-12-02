'use strict';
// Field-test fixes B1 to B4 (informal field test, 2026-12). Every fixture here is invented; none is copied from a public document.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/analysis/pipeline.js');
const N = require('../js/analysis/numbers.js');
const J = require('../js/analysis/jurisdiction.js');
const TC = require('../js/analysis/truecost.js');
const Missing = require('../js/analysis/missing.js');
const Summary = require('../js/analysis/summary.js');
const { checklists, doctypes, params, readJson } = require('./helpers/analysis-fixtures.cjs');
const run = (text, type) => P.run({ redactedDoc: text, checklists, doctypes, params, user: {}, docTypeOverride: type });
const itemsOf = (r) => r.findings.map((f) => f.itemId);
const missingIds = (r) => r.missing.items.map((m) => m.itemId);
const unclearIds = (r) => r.missing.unclear.map((m) => m.itemId);
const quote = (r, f) => r.text.slice(f.span.start, f.span.end);
const PAD = 'This agreement is made between the parties named in the schedule and applies to the facility described below. '.repeat(3);

// ---------------- B1: the whole text is searched before an item is called absent ----------------
test('B1: plural "late payment charges" with a rate on the overdue amount is found, not reported absent (loan)', async () => {
  const doc = ['KEY FACTS', PAD,
    '11. Contingent charges: late payment charges are payable at 2% p.m (24% p.a) on the overdue amount, counted day to day until the date of payment.'].join('\n\n');
  const r = await run(doc, 'loan');
  assert.ok(itemsOf(r).includes('late_fee'), 'late_fee found');
  assert.ok(itemsOf(r).includes('penal_interest'), 'penal_interest found');
  assert.ok(!missingIds(r).includes('late_fee') && !missingIds(r).includes('penal_interest'));
  const pen = r.findings.find((f) => f.itemId === 'penal_interest');
  assert.match(quote(r, pen), /overdue amount/);
  assert.equal(pen.source, 'rule');
  assert.equal(pen.confidence, 'low');
  assert.match(pen.ruleId, /^penal_interest\.family/);
});
test('B1: the rate may be printed before the label (table cells read in a different order)', async () => {
  const doc = ['KEY FACTS', PAD, '2% p.m (24% p.a) on overdue amount calculated on a daily basis from the due date.\nLate payment charges, if any, in case of delayed payment.'].join('\n\n');
  const r = await run(doc, 'loan');
  assert.ok(itemsOf(r).includes('penal_interest'));
  assert.ok(itemsOf(r).includes('late_fee'));
});
test('B1: a revised rate for a missed minimum payment is found as penal interest (card)', async () => {
  const doc = ['CARD TERMS', PAD, 'K. Overdue Finance Charges: from 1 January 2022 the cardholder will be charged a revised interest rate of 3.9% per month (46.8% per annum) if the minimum amount due is not paid by the due date twice in a 12-month period.'].join('\n\n');
  const r = await run(doc, 'card_emi');
  assert.ok(itemsOf(r).includes('penal_interest'));
  assert.ok(!missingIds(r).includes('penal_interest'));
});
test('B1: early exit within the lock-in with a payment of months of rent is found (rental)', async () => {
  const doc = ['RENT AGREEMENT', PAD, '11. Lock-in. Neither party shall terminate this agreement in the first 6 months. Should either party terminate within the lock-in period, that party shall pay to the other an amount equal to 3 months\u2019 rent.'].join('\n\n');
  const r = await run(doc, 'rental');
  assert.ok(itemsOf(r).includes('early_exit_cost'));
  assert.ok(itemsOf(r).includes('penalties_forfeiture'));
  assert.ok(!missingIds(r).includes('early_exit_cost') && !missingIds(r).includes('penalties_forfeiture'));
  const f = r.findings.find((x) => x.itemId === 'early_exit_cost');
  assert.equal(f.facts.penaltyKind, 'multiple');
});
test('B1: "amended only in writing" is listed as possibly present with its passage, not as not found (nda)', async () => {
  const doc = ['CONFIDENTIALITY AGREEMENT', PAD, '17. This agreement is the whole understanding of the parties. It may be amended only in writing by mutual agreement of the parties.'].join('\n\n');
  const r = await run(doc, 'nda');
  assert.ok(!missingIds(r).includes('unilateral_changes'), 'not in the not-found list');
  assert.ok(unclearIds(r).includes('unilateral_changes'));
  const m = r.missing.unclear.find((x) => x.itemId === 'unilateral_changes');
  assert.equal(m.wording, Missing.POSSIBLE_WORDING);
  assert.match(r.text.slice(m.closestPassage.span.start, m.closestPassage.span.end), /amended only in writing/);
  assert.equal(m.closestPassage.family, true);
  assert.ok(!itemsOf(r).includes('unilateral_changes'), 'no finding is invented for a mutual-amendment clause');
});
test('B1: an item with no family wording anywhere is still reported not found', async () => {
  const doc = ['PERSONAL LOAN', PAD, '1. The Lender sanctions a loan of Rs 50,000 repayable in 10 equal monthly instalments of Rs 5,400. GST at 18% applies on the processing fee.'].join('\n\n');
  const r = await run(doc, 'loan');
  assert.ok(missingIds(r).includes('penal_interest'));
  assert.ok(missingIds(r).includes('late_fee'));
  assert.ok(!unclearIds(r).includes('penal_interest'));
  assert.ok(missingIds(r).length >= 2);
});
test('B1: an item the item rules already found is left to them (no family candidate added)', async () => {
  const doc = ['LOAN', PAD, '5. A late payment fee of Rs 500 applies to each overdue instalment.'].join('\n\n');
  const r = await run(doc, 'loan');
  const lf = r.findings.filter((f) => f.itemId === 'late_fee');
  assert.ok(lf.length >= 1);
  assert.ok(lf.every((f) => !/family/.test(f.ruleId)));
});
test('B1: a weak "overdue ... interest" mention gives a check passage, and the "not found" wording is not used for it', async () => {
  const doc = ['LOAN', PAD, '9. If an instalment is overdue, the lender may recover interest as per its policy displayed on the website.'].join('\n\n');
  const r = await run(doc, 'loan');
  assert.ok(!missingIds(r).includes('penal_interest'));
  assert.ok(unclearIds(r).includes('penal_interest'));
  assert.notEqual(r.missing.unclear.find((m) => m.itemId === 'penal_interest').wording, Missing.RULES_ONLY_WORDING);
});

// ---------------- B2: forum card ----------------
const places = J.compile(readJson('places.json'));
test('B2: "governed by the laws of India and the courts of Delhi" and an arbitration clause are found; a lender-chosen arbitrator is said so', async () => {
  const doc = ['CARD AGREEMENT', PAD,
    '10.1 This agreement shall be governed by the laws of India and the courts of Delhi.',
    '10.2 Any dispute under this agreement shall be settled by arbitration under the Arbitration and Conciliation Act, 1996, by a sole arbitrator whose appointment shall be made at the instance and discretion of the Company.'].join('\n\n');
  const r = await run(doc, 'card_emi');
  const j = J.analyse(r, places, '');
  assert.equal(j.status, 'ok');
  assert.equal(j.items.length, 2);
  assert.match(j.items[0].text, /Delhi/);
  assert.equal(j.items[0].oneSidedArbitrator, undefined);
  assert.equal(j.items[1].oneSidedArbitrator, true);
  assert.match(j.items[1].text, /chosen by one side only/);
  assert.match(j.items[1].exportText, /one side choose the arbitrator/);
});
test('B2: an arbitrator appointed by agreement of both parties is not called one-sided', async () => {
  const doc = ['AGREEMENT', PAD, '10.2 Any dispute shall be settled by arbitration by a sole arbitrator appointed by mutual agreement of both parties, with the seat of arbitration at Mumbai.'].join('\n\n');
  const j = J.analyse(await run(doc, 'loan'), places, 'Pune');
  assert.equal(j.status, 'ok');
  assert.ok(j.items.every((i) => !i.oneSidedArbitrator));
});

// ---------------- B3: amounts, empty sentences, example amounts ----------------
test('B3: a currency glyph that ends a header line does not take the row number on the next line', () => {
  const t = 'Instalment Opening principal ( ) \u20B9 Principal ( ) \u20B9 Instalment ( ) \u20B9\n1 6,867.00 1,303.03 1,478.00';
  assert.deepEqual(N.extractMoney(t), []);
  const same = N.extractMoney('5 instalments of \u20B9 1,478 each');
  assert.equal(same.length, 1);
  assert.equal(same[0].value, 147800);
  assert.equal(N.extractMoney('Sanctioned amount ( )\u20B9 6,867')[0].value, 686700);
});
test('B3: the final instalment in "(last ...)" is flagged and the regular amount is the EMI', async () => {
  const refs = N.extractMoney('5 instalments of \u20B91,478 (last \u20B91,482); first instalment on the 5th');
  assert.equal(refs.length, 2);
  assert.ok(!refs[0].isLast);
  assert.equal(refs[1].isLast, true);
  const doc = ['LOAN KEY FACTS', PAD,
    '2 Sanctioned loan amount ( ) \u20B9 6,867\n4 Loan term 5 months\n5 Instalment details: 5 instalments of \u20B91,478 (last \u20B91,482); first instalment on the 5th of the month',
    'Annex C Repayment schedule\nInstalment Opening principal ( ) \u20B9 Principal ( ) \u20B9 Instalment ( ) \u20B9\n1 6,867.00 1,303.03 1,478.00\n2 5,563.97 1,340.80 1,478.00'].join('\n\n');
  const r = await run(doc, 'loan');
  const emis = r.findings.flatMap((f) => f.numbers.filter((n) => n.key === 'emi_amount' && !n.ambiguous).map((n) => n.value));
  assert.ok(emis.length >= 1 && emis.every((v) => v === 147800), JSON.stringify(emis));
  assert.ok(!emis.includes(100));
});
test('B3: a found-text with no figure is never an empty sentence such as "The loan is."', async () => {
  const doc = ['CARD TERMS', PAD, '4. The first EMI is payable in advance.', '5. The rate of interest applies to the amount financed and is shown on the statement.'].join('\n\n');
  const r = await run(doc, 'card_emi');
  // Found items rank below missing ones in the shared top three, so rank the found items alone.
  const top = Summary.build({ checklist: r.checklist, findings: r.findings, missing: { items: [], mostImportant: null }, costs: [] }).top;
  const texts = top.map((t) => t.text);
  assert.ok(texts.length > 0);
  for (const t of texts) assert.ok(!/\b(?:is|are|of|at|with|over|for|to)\.$/.test(t), t);
  assert.ok(texts.some((x) => /no figure could be read/.test(x)), texts.join(' | '));
});
test('B3: an EMI amount inside a closure example is not read as the EMI', async () => {
  const doc = ['CARD TERMS', PAD, '6. Closure example: after Statement 4 the EMI service is closed and the Principal Outstanding remaining on the EMI service of INR 12345.67 will appear on the next statement.'].join('\n\n');
  const r = await run(doc, 'card_emi');
  const f = r.findings.filter((x) => x.itemId === 'emi_terms');
  assert.ok(f.length >= 1);
  assert.ok(f.every((x) => x.numbers.every((n) => n.key !== 'emi_amount')));
  const real = await run(['CARD TERMS', PAD, '6. Your EMI is Rs 2,150 per month for 12 months on the amount financed of Rs 24,000.'].join('\n\n'), 'card_emi');
  assert.ok(real.findings.some((x) => x.numbers.some((n) => n.key === 'emi_amount' && n.value === 215000)));
});
test('B3: a fee quoted per day is not used as the one-time upfront fee in the rate calculation', async () => {
  const doc = ['LOAN KEY FACTS', PAD, '2 Sanctioned loan amount Rs 10,000\n\n4 Loan term 5 months\n\n5 Instalment details: 5 instalments of Rs 2,200\n\n8 A processing fee of Rs 3.50 per day is retained if you exit within the cooling-off period.'].join('\n\n');
  const r = await run(doc, 'loan');
  const er = r.costs.find((c) => c.id === 'credit.effective_rate');
  assert.notEqual(er.status, 'ok');
  assert.match(er.reason, /per day/);
});

// ---------------- B4: the rate the document prints ----------------
const RATE_DOC = ['CARD TERMS', PAD, '7. The current rate of finance charges is upto 3.75% per month [45% per annum] from the transaction date and is subject to change. A revised interest rate of 4.1% per month applies if the minimum amount due is not paid.'].join('\n\n');
test('B4: a printed monthly rate with its annual figure gives the monthly rate, the annual equivalent and the compounded rate', async () => {
  const r = await run(RATE_DOC, 'card_emi');
  const c = r.costs.find((x) => x.id === 'credit.printed_rate');
  assert.equal(c.status, 'ok');
  assert.equal(c.unit, 'percent');
  assert.ok(Math.abs(c.value - (Math.pow(1.0375, 12) - 1) * 100) < 1e-9);
  assert.ok(Math.abs(c.value - 55.545) < 0.01);
  assert.ok(c.steps.some((s) => /3\.75% a month/.test(s)));
  assert.ok(c.steps.some((s) => /45% a year/.test(s) && /equals 12 x the monthly rate/.test(s)));
  assert.ok(c.steps.some((s) => /55\.55%/.test(s)));
  assert.equal(c.details.monthly, 3.75);
  assert.equal(c.headline, true);
  assert.equal(r.summary.headline.kind, 'rate');
  assert.equal(r.summary.headline.result.id, 'credit.printed_rate');
});
test('B4: the penal/revised rate is not taken as the stated rate', async () => {
  const r = await run(['CARD TERMS', PAD, '7. A revised interest rate of 4.1% per month applies if the minimum amount due is not paid.'].join('\n\n'), 'card_emi');
  assert.equal(r.costs.find((x) => x.id === 'credit.printed_rate'), undefined);
});
test('B4: an annual-only printed rate is divided by 12 and says so', async () => {
  const r = await run(['LOAN TERMS', PAD, '3. The interest rate is 24% per annum on the amount financed.'].join('\n\n'), 'loan');
  const c = r.costs.find((x) => x.id === 'credit.printed_rate');
  assert.equal(c.status, 'ok');
  assert.equal(c.details.monthly, 2);
  assert.ok(Math.abs(c.value - (Math.pow(1.02, 12) - 1) * 100) < 1e-9);
  assert.ok(c.steps.some((s) => /annual \/ 12/.test(s)));
});
test('B4: worked examples appear when the amount and tenure exist, and say so when they do not', async () => {
  const withInputs = await run(['LOAN TERMS', PAD, '2. Loan amount Rs 12,000 repayable over 12 months.\n3. The interest rate is 2% per month [24% per annum].'].join('\n\n'), 'loan');
  const a = withInputs.costs.find((x) => x.id === 'credit.printed_rate');
  assert.ok(a.steps.some((s) => /one month of charges on Rs 12,000 at 2% is Rs 240/.test(s)), a.steps.join(' | '));
  assert.ok(a.steps.some((s) => /EMI would be Rs 1,13\d/.test(s)), a.steps.join(' | '));
  const without = await run(RATE_DOC, 'card_emi');
  assert.ok(without.costs.find((x) => x.id === 'credit.printed_rate').steps.some((s) => /No loan amount is printed/.test(s)));
});
test('B4: with no printed rate, nothing is added and the existing "cannot compute" cards stay', async () => {
  const r = await run(['LOAN', PAD, '1. The Lender sanctions a loan to the Borrower on the terms in the schedule.'].join('\n\n'), 'loan');
  assert.deepEqual(r.costs.map((c) => c.id), ['credit.effective_rate', 'credit.prepayment_cost']);
  assert.ok(r.costs.every((c) => c.status === 'cannot_compute'));
});
test('B4: when the payments solve a rate, that stays the headline and the printed-rate card is not a second headline', async () => {
  const r = await run(['LOAN', PAD, '1. Loan amount Rs 10,000 over 6 months, 6 equal monthly instalments of Rs 1,800. The interest rate is 2% per month.'].join('\n\n'), 'loan');
  const eff = r.costs.find((c) => c.id === 'credit.effective_rate');
  const pr = r.costs.find((c) => c.id === 'credit.printed_rate');
  assert.equal(eff.status, 'ok');
  assert.equal(pr.headline, false);
  assert.equal(r.summary.headline.result.id, 'credit.effective_rate');
});
test('B4: the Costs-tab true-rate card uses the printed rate instead of "No stated interest rate found"', async () => {
  const r = await run(RATE_DOC, 'card_emi');
  const card = TC.analyse(r).cards.find((c) => c.id === 'truecost.rate');
  assert.equal(card.status, 'ok');
  assert.match(card.headline, /3\.75% a month \(45% a year as printed\)/);
  assert.match(card.headline, /55\.55% a year/);
  const none = TC.analyse(await run(['CARD', PAD, '1. Fees may apply.'].join('\n\n'), 'card_emi')).cards.find((c) => c.id === 'truecost.rate');
  assert.equal(none.status, 'cannot_compute');
});


