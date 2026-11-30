'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../js/core/dates.js');
const T = require('../js/core/text.js');
const { FpxError } = require('../js/core/errors.js');

test('day-first numeric dates', () => {
  const [a] = D.parseDates('from 01/04/2026');
  assert.deepEqual([a.y, a.m, a.d], [2026, 4, 1]);
  const [b] = D.parseDates('on 13/02/2026');
  assert.deepEqual([b.y, b.m, b.d], [2026, 2, 13]);
  assert.deepEqual(D.parseDates('12-03-2025').map((x) => [x.d, x.m]), [[12, 3]]);
  assert.deepEqual(D.parseDates('5.6.2025').map((x) => [x.d, x.m]), [[5, 6]]);
});
test('second number above 12 is invalid, not swapped', () => {
  assert.equal(D.parseDates('02/13/2026').length, 0);
  assert.equal(D.parseDates('31/02/2026').length, 0);
  assert.equal(D.parseDates('29/02/2024').length, 1);
  assert.equal(D.parseDates('29/02/2025').length, 0);
});
test('two-digit years are rejected', () => {
  assert.equal(D.parseDates('01/04/26').length, 0);
});
test('textual dates', () => {
  const g = (s) => D.parseDates(s).map((x) => [x.y, x.m, x.d]);
  assert.deepEqual(g('1 April 2026'), [[2026, 4, 1]]);
  assert.deepEqual(g('the 3rd day of March, 2026'), [[2026, 3, 3]]);
  assert.deepEqual(g('March 5, 2026'), [[2026, 3, 5]]);
  assert.deepEqual(g('5 Sep 2026'), [[2026, 9, 5]]);
  assert.deepEqual(g('Sept 5, 2026'), [[2026, 9, 5]]);
  assert.deepEqual(g('1 April 2026 and 02/05/2027'), [[2026, 4, 1], [2027, 5, 2]]);
});
test('integer calendar arithmetic', () => {
  assert.equal(D.toDays(1970, 1, 1), 0);
  assert.equal(D.diffDays({ y: 2026, m: 1, d: 1 }, { y: 2027, m: 1, d: 1 }), 365);
  assert.equal(D.diffDays({ y: 2024, m: 1, d: 1 }, { y: 2025, m: 1, d: 1 }), 366);
  assert.deepEqual(D.fromDays(D.toDays(2026, 4, 1)), { y: 2026, m: 4, d: 1 });
  assert.deepEqual(D.addMonths({ y: 2026, m: 1, d: 31 }, 1), { y: 2026, m: 2, d: 28 });
  assert.deepEqual(D.addMonths({ y: 2026, m: 4, d: 1 }, 11), { y: 2027, m: 3, d: 1 });
  assert.deepEqual(D.addMonths({ y: 2026, m: 4, d: 1 }, -4), { y: 2025, m: 12, d: 1 });
  assert.deepEqual(D.addDays({ y: 2026, m: 12, d: 31 }, 1), { y: 2027, m: 1, d: 1 });
});
test('display format is d Mon yyyy', () => {
  assert.equal(D.format({ y: 2026, m: 4, d: 1 }), '1 Apr 2026');
  assert.equal(D.format({ y: 2027, m: 12, d: 25 }), '25 Dec 2027');
});
test('normaliseText and offsets', () => {
  const n = T.normalise('  Hello\r\nWorld  \n\n\n\nNext\u00A0line\u200B!  ');
  assert.equal(n.text, 'Hello\nWorld\n\nNext line!');
  assert.equal(n.source[n.map[0]], 'H');
  assert.equal(T.toNormalised(n, n.source.indexOf('Next')), n.text.indexOf('Next'));
  assert.equal(T.normaliseText('a\u0000b\tc'), 'ab\tc');
  assert.equal(T.normaliseText('e\u0301'), '\u00E9');
  assert.equal(T.normaliseText('Rs. \u20B9 5 "q"'), 'Rs. \u20B9 5 "q"');
});
test('fnv1a known values', () => {
  assert.equal(T.fnv1a(''), '811c9dc5');
  assert.equal(T.fnv1a('a'), 'e40c292c');
  assert.equal(T.fnv1a('foobar'), 'bf9cf968');
});
test('FpxError carries code, message, recoverable', () => {
  const e = new FpxError('EMPTY');
  assert.equal(e.code, 'EMPTY');
  assert.equal(e.recoverable, true);
  assert.ok(e instanceof Error && e.message.length > 0);
  assert.equal(new FpxError('REDACTION_FAILED').recoverable, false);
  assert.equal(new FpxError('X', 'm', false).recoverable, false);
});