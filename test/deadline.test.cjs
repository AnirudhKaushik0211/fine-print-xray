'use strict';
// Renewal and notice deadline (deadline.js): arithmetic, cannot-compute reasons, passed dates.
const test = require('node:test');
const assert = require('node:assert/strict');
const DL = require('../js/analysis/deadline.js');
const { fake } = require('./helpers/addendum-fixtures.cjs');
const run = (text, today) => DL.analyse(fake(text, 'tos'), { today: today || null });
test('start plus term, window in days: cancel-by and end date', () => {
  const r = run('The agreement commences on 1 March 2026 for a term of 12 months.\nIt renews automatically for 12 months unless you give 30 days notice before the end of the term.');
  assert.equal(r.status, 'ok');
  assert.equal(r.iso.endDate, '2027-02-28');
  assert.equal(r.iso.cancelBy, '2027-01-29');
  assert.equal(r.autoRenew, true);
  assert.equal(r.renewsForMonths, 12);
  assert.equal(r.message, 'Cancel by 29 Jan 2027 or it renews for 12 months.');
  assert.match(r.formula, /1 Mar 2026 \+ 12 months - 1 day = 28 Feb 2027/);
});
test('window in months uses month arithmetic with the day clamped', () => {
  const r = run('The licence commences on 15 June 2026 for a term of 11 months.\nThe licence renews automatically for 11 months at a time unless either party gives 2 months notice before the expiry of the term.');
  assert.equal(r.iso.endDate, '2027-05-14');
  assert.equal(r.iso.cancelBy, '2027-03-14');
  assert.equal(r.renewsForMonths, 11);
});
test('month-end clamping: 31 August plus 6 months ends on 27 February', () => {
  const r = run('This agreement takes effect on 31 August 2026 for a period of 6 months.\nIt is extended automatically for 6 months unless the client gives written notice at least 45 days before the end of the term.');
  assert.equal(r.iso.endDate, '2027-02-27');
  assert.equal(r.iso.cancelBy, '2027-01-13');
});
test('a stated expiry date replaces start plus term, and the formula says so', () => {
  const r = run('The policy expires on 31 March 2027.\nThe policy is renewed automatically for 12 months unless the insured informs the insurer at least 30 days before expiry.');
  assert.equal(r.status, 'ok');
  assert.equal(r.endDateSource, 'stated_expiry');
  assert.equal(r.iso.endDate, '2027-03-31');
  assert.equal(r.iso.cancelBy, '2027-03-01');
  assert.match(r.formula, /stated expiry date/);
});
test('years in the term are converted to months', () => {
  const r = run('The term starts on 1 January 2026 for a period of 2 years.\nThis renews automatically unless notice of 60 days is given before expiry.');
  assert.equal(r.iso.endDate, '2027-12-31');
  assert.equal(r.iso.cancelBy, '2027-11-01');
  assert.equal(r.renewsForMonths, null, 'no renewal period stated, so none is invented');
  assert.equal(r.message, 'Cancel by 1 Nov 2027 or it renews.');
});
test('no automatic renewal but a notice window: give notice to end the agreement', () => {
  const r = run('The lease commences on 1 April 2026 for a term of 12 months.\nEither party must give 1 month notice before the expiry of the term to end it.');
  assert.equal(r.status, 'ok');
  assert.equal(r.autoRenew, false);
  assert.equal(r.iso.cancelBy, '2027-02-28');
  assert.match(r.message, /^Give notice by 28 Feb 2027 to end the agreement at term/);
});
test('cannot compute: no start date and no expiry', () => {
  const r = run('The tenancy runs for a term of 12 months.\nIt renews automatically unless the tenant gives 30 days notice before the end of the term.');
  assert.equal(r.status, 'cannot_compute');
  assert.equal(r.missing, 'start_date_or_expiry');
  assert.equal(r.cancelBy, null);
  assert.equal(r.iso, undefined);
});
test('cannot compute: start date but no term', () => {
  const r = run('The agreement commences on 1 March 2026.\nIt renews automatically unless you give 30 days notice before the end of the term.');
  assert.equal(r.missing, 'term');
  assert.equal(r.status, 'cannot_compute');
});
test('cannot compute: renewal stated but no notice window', () => {
  const r = run('Membership starts on 1 September 2026 and runs for 12 months.\nIt renews automatically for another 12 months.\nThe document does not say how much notice is needed to stop the renewal.');
  assert.equal(r.status, 'cannot_compute');
  assert.equal(r.missing, 'notice_window');
  assert.match(r.message, /does not say how much notice/);
});
test('cannot compute: window longer than the term', () => {
  const r = run('The agreement commences on 1 March 2026 for a term of 2 months.\nIt renews automatically unless you give 90 days notice before the end of the term.');
  assert.equal(r.status, 'cannot_compute');
  assert.equal(r.missing, 'window_longer_than_term');
});
test('a negated renewal is not an auto-renewal; a document with neither says none', () => {
  const r = run('This agreement does not renew automatically. It commences on 1 March 2026 for a term of 12 months.');
  assert.equal(r.status, 'none');
  assert.equal(run('The rent is Rs 20,000 a month.').status, 'none');
});
test('a cancel-by date in the past is still shown, marked as passed', () => {
  const text = 'The agreement commences on 1 March 2026 for a term of 12 months.\nIt renews automatically unless you give 30 days notice before the end of the term.';
  const past = run(text, { y: 2027, m: 2, d: 1 });
  assert.equal(past.passed, true);
  assert.match(past.message, /This date has passed\.$/);
  assert.equal(run(text, { y: 2027, m: 1, d: 29 }).passed, false, 'the cancel-by day itself is not past');
  assert.equal(run(text, null).passed, false);
});
test('inputs carry spans that slice back to the value text', () => {
  const text = 'The agreement commences on 1 March 2026 for a term of 12 months.\nIt renews automatically for 12 months unless you give 30 days notice before the end of the term.';
  const r = run(text);
  const by = Object.fromEntries(r.inputs.map((i) => [i.key, i]));
  assert.equal(text.slice(by.start_date.span.start, by.start_date.span.end), '1 March 2026');
  assert.equal(text.slice(by.notice_window.span.start, by.notice_window.span.end), '30 days');
});
