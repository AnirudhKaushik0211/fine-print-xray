'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../js/analysis/numbers.js');

const money = (s) => N.extractMoney(s).map((r) => r.value);
test('Indian and Western money grouping', () => {
  assert.deepEqual(money('Rs 98,76,54,321'), [9876543210 * 10 + 0 === 98765432100 ? 98765432100 : 0]);
  assert.deepEqual(money('Rs. 1,50,000/-'), [15000000]);
  assert.deepEqual(money('INR 12,000'), [1200000]);
  assert.deepEqual(money('\u20B9 45,000.50'), [4500050]);
  assert.deepEqual(money('1,234,567 rupees'), [123456700]);
  assert.deepEqual(money('12,00,000 /-'), [120000000]);
  assert.deepEqual(money('Rs 5000'), [500000]);
});
test('lakh, crore and thousand scales', () => {
  assert.deepEqual(money('Rs 2 lakh'), [20000000]);
  assert.deepEqual(money('Rs 1.5 lakhs'), [15000000]);
  assert.deepEqual(money('Rs 1.5 crore'), [1500000000]);
  assert.deepEqual(money('Rs 5k'), [500000]);
  assert.deepEqual(money('Rs 3 thousand'), [300000]);
  assert.deepEqual(money('50 lakh /-'), [500000000]);
});
test('bare "Cr." and bare numbers are not money', () => {
  assert.deepEqual(money('5 Cr. balance'), []);
  assert.deepEqual(money('call 9876543210'), []);
  assert.deepEqual(money('Rs 99999999999999'), []);
});
test('digits win over words; words only gives WORDS_ONLY', () => {
  assert.deepEqual(money('Rs 12,000 (Rupees twelve thousand only)'), [1200000]);
  const w = N.extractMoney('a fee of Rupees twelve thousand only is due');
  assert.equal(w.length, 1);
  assert.equal(w[0].value, null);
  assert.equal(w[0].reason, 'WORDS_ONLY');
});
test('money basis', () => {
  assert.equal(N.extractMoney('Rs 5,000 per month')[0].basis, 'monthly');
  assert.equal(N.extractMoney('Rs 60,000 p.a.')[0].basis, 'annual');
  assert.equal(N.extractMoney('Rs 5,000 only')[0].basis, 'any');
});
test('percent with basis and method', () => {
  const [a] = N.extractPercent('interest at 18.5% p.a. on reducing balance');
  assert.equal(a.value, 18.5);
  assert.equal(a.bps, 1850);
  assert.equal(a.basis, 'annual');
  assert.equal(a.method, 'reducing');
  const [b] = N.extractPercent('flat rate of 12 per cent per month');
  assert.equal(b.basis, 'monthly');
  assert.equal(b.method, 'flat');
  const [c] = N.extractPercent('a charge of 2 percent');
  assert.equal(c.basis, 'unspecified');
  assert.equal(c.method, 'unspecified');
  assert.equal(N.extractPercent('0.5%')[0].value, 0.5);
});
test('durations', () => {
  const d = (s) => N.extractDuration(s).map((r) => [r.value, r.unit, r.months]);
  assert.deepEqual(d('three (3) months'), [[3, 'months', 3]]);
  assert.deepEqual(d('one year'), [[1, 'years', 12]]);
  assert.deepEqual(d('30 days'), [[30, 'days', null]]);
  assert.deepEqual(d('11 months from'), [[11, 'months', 11]]);
  assert.deepEqual(d('twenty-four months'), [[24, 'months', 24]]);
  assert.deepEqual(d('2 weeks'), [[2, 'weeks', null]]);
  assert.deepEqual(d('a 12-month lease'), [[12, 'months', 12]]);
  assert.deepEqual(d('ninety days'), [[90, 'days', null]]);
});
test('multiples of rent', () => {
  const [a] = N.extractMultiple('a deposit of 3 months rent');
  assert.deepEqual([a.value, a.base], [3, 'rent']);
  const [b] = N.extractMultiple('two months\u2019 monthly salary');
  assert.deepEqual([b.value, b.base], [2, 'salary']);
  const [c] = N.extractMultiple('1.5 months of the CTC');
  assert.deepEqual([c.value, c.base], [1.5, 'CTC']);
  const all = N.extractAll('deposit of 3 months rent').filter((r) => r.kind === 'duration');
  assert.equal(all.length, 0);
});
test('extractAll orders refs and includes dates', () => {
  const kinds = N.extractAll('Rs 5,000 for 12 months from 01/04/2026 at 10%').map((r) => r.kind);
  assert.deepEqual(kinds, ['money', 'duration', 'date', 'percent']);
});
test('pick: first, max, min, sum, ambiguity', () => {
  const text = 'Rs 5,000 now and Rs 7,000 later, Rs 5,000 again';
  const refs = N.extractAll(text);
  assert.equal(N.pick(refs, { kind: 'money', pick: 'first' }).value, 500000);
  assert.equal(N.pick(refs, { kind: 'money', pick: 'first' }).ambiguous, true);
  assert.equal(N.pick(refs, { kind: 'money', pick: 'first', ambiguityCheck: false }).ambiguous, undefined);
  assert.equal(N.pick(refs, { kind: 'money', pick: 'max' }).value, 700000);
  assert.equal(N.pick(refs, { kind: 'money', pick: 'min' }).value, 500000);
  assert.equal(N.pick(refs, { kind: 'money', pick: 'sum' }).value, 1700000);
  assert.equal(N.pick(refs, { kind: 'money', pick: 'last' }).start, text.lastIndexOf('Rs'));
  assert.equal(N.pick(refs, { kind: 'money', start: 0, end: 10 }).value, 500000);
  assert.equal(N.pick(refs, { kind: 'money', start: 0, end: 10 }).ambiguous, undefined);
  assert.equal(N.pick(refs, { kind: 'percent' }), null);
  assert.equal(N.pick(refs, { kind: 'money', near: [15, 30] }).value, 700000);
});
test('same amounts are not ambiguous; durations default to no ambiguity check', () => {
  const refs = N.extractAll('Rs 5,000 and again Rs 5,000; 3 months or 6 months');
  assert.equal(N.pick(refs, { kind: 'money' }).ambiguous, undefined);
  assert.equal(N.pick(refs, { kind: 'duration' }).ambiguous, undefined);
});
test('extractors never throw on odd input', () => {
  for (const s of ['', 'Rs', 'Rs.', '%', '/-', 'Rupees only', 'Rs 1,,,2', '\u20B9']) assert.doesNotThrow(() => N.extractAll(s));
});
test('formatMoney uses Indian grouping', () => {
  assert.equal(N.formatMoney(98765432100), 'Rs 98,76,54,321');
  assert.equal(N.formatMoney(15000000), 'Rs 1,50,000');
  assert.equal(N.formatMoney(50000), 'Rs 500');
  assert.equal(N.formatMoney(4500050), 'Rs 45,000.50');
  assert.equal(N.formatMoney(null), null);
});
test('number words 1 to 999 in durations and percent', () => {
  const d = (s) => N.extractDuration(s).map((r) => r.value);
  assert.deepEqual(d('forty-five days'), [45]);
  assert.deepEqual(d('twenty days notice'), [20]);
  assert.deepEqual(d('one hundred and eighty days'), [180]);
  assert.deepEqual(d('twenty four months'), [24]);
  assert.deepEqual(d('sixty (60) days'), [60]);
  const p = (s) => N.extractPercent(s).map((r) => r.value);
  assert.deepEqual(p('twelve percent per annum'), [12]);
  assert.deepEqual(p('seven per cent'), [7]);
  assert.deepEqual(p('7.5 per cent p.a.'), [7.5]);
  assert.deepEqual(p('twenty-four per cent'), [24]);
});
test('compound and short Indian scales are read in full, never half', () => {
  assert.deepEqual(money('Rs 1 lakh 50 thousand'), [15000000]);
  assert.deepEqual(money('Rs 2 lakh and 25 thousand'), [22500000]);
  assert.deepEqual(money('Rs 5L'), [50000000]);
  assert.deepEqual(money('Rs 1.5 L'), [15000000]);
  assert.deepEqual(money('Rs.1,50,000'), [15000000]);
  assert.deepEqual(money('Rs. 2.5 Lakh only'), [25000000]);
  assert.deepEqual(money('INR 2.5 Cr'), [2500000000]);
  assert.deepEqual(money('Rs. 10,00,00,000'), [10000000000]);
});
