'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../js/analysis/segment.js');

const texts = (t) => S.segment(t).map((c) => t.slice(c.start, c.end));
test('clauses are ordered, trimmed, non-overlapping and within the hard cap', () => {
  const t = 'The tenant shall pay rent on the first day of each month.  The landlord may enter with notice.\n\nA third paragraph that is long enough to stand alone.';
  const cs = S.segment(t);
  let prev = 0;
  cs.forEach((c, i) => {
    assert.equal(c.id, i);
    assert.ok(c.start >= prev && c.end > c.start);
    assert.equal(t.slice(c.start, c.end), t.slice(c.start, c.end).trim());
    assert.ok(c.end - c.start <= S.HARD_CAP);
    prev = c.end;
  });
  assert.equal(cs.length, 3);
});
test('heading merges into the following clause', () => {
  const t = 'Security Deposit\nThe tenant shall pay a deposit of Rs 50,000 which is refundable.';
  assert.deepEqual(texts(t), [t]);
  const t2 = 'Security Deposit\n\nThe tenant shall pay a deposit of Rs 50,000 which is refundable.';
  assert.equal(texts(t2).length, 2);
});
test('numbered markers start new clauses', () => {
  const t = '1. The tenant pays rent monthly in advance.\n2. The landlord returns the deposit at exit.\n(a) Interest is not payable on the deposit.';
  const c = texts(t);
  assert.equal(c.length, 3);
  assert.ok(c[1].startsWith('2.') && c[2].startsWith('(a)'));
});
test('sentence split before a placeholder (review rev 3 finding 9)', () => {
  const t = 'The deposit is Rs 50,000 and is held by the landlord. [NAME_1] shall return the deposit within 30 days.';
  const c = texts(t);
  assert.equal(c.length, 2);
  assert.ok(c[1].startsWith('[NAME_1] shall'));
});
test('abbreviations and decimals do not split', () => {
  const t = 'The fee is Rs. 1,00,000.00 payable by Mr. Rao to Acme Pvt. Ltd. every year. Interest is 1.5 p.a. Next term applies.';
  const c = texts(t);
  assert.equal(c.length, 2);
  assert.ok(c[0].endsWith('every year.'));
  assert.ok(c[1].startsWith('Interest is 1.5 p.a. Next'));
});
test('semicolon followed by uppercase splits; lowercase does not', () => {
  const a = texts('Rent is payable monthly in advance; Deposit is refundable on exit of the tenant.');
  assert.equal(a.length, 2);
  const b = texts('Rent is payable monthly in advance; deposit is refundable on exit of the tenant.');
  assert.equal(b.length, 1);
});
test('long clause splits at a provided-that point and never exceeds 600', () => {
  const part = 'The licensee shall pay the licence fee on the first of each month without any deduction whatsoever';
  const t = part + ', provided that ' + part + ' ' + part + ', subject to ' + part + ' and so on ' + part + '.';
  assert.ok(t.length > 450);
  const c = texts(t);
  assert.ok(c.length >= 2);
  c.forEach((x) => assert.ok(x.length <= 450 + 1, 'len ' + x.length));
  assert.ok(c.some((x) => x.startsWith('provided that') || x.startsWith('subject to')));
});
test('long text without spaces is hard split under the cap', () => {
  const t = 'x'.repeat(1300);
  const c = S.segment(t);
  assert.ok(c.length >= 3);
  c.forEach((x) => assert.ok(x.end - x.start <= 450));
  assert.equal(c.reduce((a, x) => a + (x.end - x.start), 0), 1300);
});
test('embedding limit keeps the first 1,500 clauses', () => {
  const many = Array.from({ length: 1600 }, (_, i) => ({ id: i, start: i, end: i + 1 }));
  const r = S.limitForEmbedding(many);
  assert.equal(r.clauses.length, 1500);
  assert.equal(r.truncated, true);
  assert.equal(S.limitForEmbedding(many.slice(0, 10)).truncated, false);
});
test('empty and whitespace input gives no clauses', () => {
  assert.deepEqual(S.segment(''), []);
  assert.deepEqual(S.segment('  \n\n  '), []);
});