'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const R = require('../js/pii/redaction.js');
const guardMod = require('../js/pii/vendor/guard.js');
const protect = require('../js/pii/protect.js');
const extra = require('../js/pii/extra.js');
const A = require('./helpers/adversarial.cjs');

const spansOf = (t) => R.detectAll(t);
const textsOf = (t, type) => spansOf(t).filter((s) => !type || s.type === type).map((s) => t.slice(s.start, s.end));
const overlaps = (spans, a, b) => spans.some((s) => s.start < b && s.end > a);

test('GUARD_MIN matches the frozen floors in GATES.md section 4', () => {
  const gates = fs.readFileSync(path.join(__dirname, '..', 'docs', 'eval', 'GATES.md'), 'utf8');
  const line = gates.split('\n').find((l) => l.startsWith('PII parameters fixed now'));
  const parsed = {};
  for (const m of line.matchAll(/([A-Z_]+) ([0-9.]+)/g)) if (m[1] !== 'T' && m[1] !== 'M') parsed[m[1]] = parseFloat(m[2]);
  assert.deepEqual(R.GUARD_MIN, parsed);
  assert.deepEqual(Object.keys(R.GUARD_MIN).length, 9);
});

test('detectAll finds planted structured identifiers (lowercase PAN, lowercase IFSC, unknown-handle UPI)', () => {
  const t = [A.PLANTED.lowerPan, A.PLANTED.lowerIfsc, A.PLANTED.unknownUpi, A.PLANTED.phone, A.PLANTED.email].join('\n');
  const found = spansOf(t);
  const by = {};
  found.forEach((s) => { by[s.type] = t.slice(s.start, s.end); });
  assert.equal(by.PAN, 'abcpe1234f');
  assert.equal(by.IFSC, 'sbin0001234');
  assert.equal(by.UPI, 'rajesh@zzbank');
  assert.equal(by.PHONE, '9876543210');
  assert.equal(by.EMAIL, 'asha.rao@example.org');
});
test('guard findings below their GUARD_MIN are dropped', () => {
  const t = 'Reference 123456789012 attached.';
  assert.equal(spansOf(t).filter((s) => s.type === 'BANK_ACCOUNT').length, 0);
  assert.equal(spansOf('a/c no. 123456789012').filter((s) => s.type === 'BANK_ACCOUNT').length, 1);
});

const PROTECTED = [
  ['The rent is Rs 98,76,54,321 per year.', 'Rs 98,76,54,321'],
  ['Interest is charged at 18.5% p.a. on the balance.', '18.5% p.a.'],
  ['The lease runs for 12 months from 01/04/2026.', '12 months from 01/04/2026'],
  ['Deposit of Rs. 1,50,000/- is payable.', 'Rs. 1,50,000/-'],
  ['A fee of INR 12,00,000 applies.', 'INR 12,00,000'],
  ['Pay \u20B9 45,000 on signing.', '\u20B9 45,000'],
  ['A bonus of Rs 2 lakh is due.', 'Rs 2 lakh'],
  ['A cost of Rs 1.5 crore is payable.', 'Rs 1.5 crore'],
  ['Penalty of Rs 5,000 per day of delay.', 'Rs 5,000'],
  ['Payment of Rs 9876543210 within 30 days.', 'Rs 9876543210'],
  ['Payment of Rs 9876543210 within 30 days.', '30 days'],
  ['Pay 12,50,000/- before the due date.', '12,50,000/-'],
  ['Pay 50 lakh /- as premium.', '50 lakh /-'],
  ['Late fee of 2% per month applies.', '2% per month'],
  ['Flat rate of 12 per cent per annum.', '12 per cent'],
  ['The charge is 0.5 percent of the amount.', '0.5 percent'],
  ['Notice of 30 days must be given.', '30 days'],
  ['Notice of three (3) months must be given.', 'three (3) months'],
  ['Lock-in of one year applies.', 'one year'],
  ['Term of twenty-four months applies.', 'twenty-four months'],
  ['Cure within ninety days of notice.', 'ninety days'],
  ['A refund within 2 weeks of exit.', '2 weeks'],
  ['The deposit equals 3 months rent.', '3 months rent'],
  ['A security of 2 months\u2019 salary is held.', '2 months\u2019 salary'],
  ['The term starts on 01/04/2026 and ends later.', '01/04/2026'],
  ['Rent is due before 5 April 2026.', '5 April 2026'],
  ['Effective from 1 January 2027 the fee rises.', '1 January 2027'],
  ['The lease commencing March 5, 2026 binds both.', 'March 5, 2026'],
  ['Payment due by 15-08-2026 without fail.', '15-08-2026'],
  ['Valid until 31.12.2026 only.', '31.12.2026'],
  ['This is dated 3rd day of May, 2026 at Pune.', '3rd day of May, 2026'],
  ['Rs 12,000 (Rupees twelve thousand only) is the fee.', 'Rs 12,000 (Rupees twelve thousand only)'],
  ['The fee is Rupees twelve thousand only each year.', 'Rupees twelve thousand only'],
  ['Late interest of Rs 4,50,000.50 accrues.', 'Rs 4,50,000.50'],
  ['Mr. Rao agrees to pay Rs 7,50,000 within 30 days to Mr. Mehta.', 'Rs 7,50,000'],
  ['Tenant: Ramesh Kumar will pay Rs 25,000 per month for 11 months.', 'Rs 25,000 per month'],
  ['Tenant: Ramesh Kumar will pay Rs 25,000 per month for 11 months.', '11 months'],
  ['Address: Flat 302, MG Road, Bengaluru 560001, for a term of 11 months', '11 months'],
  ['Landlord Name: Asha Rao pays 1,00,000 rupees in advance.', '1,00,000 rupees'],
  ['Policy No: ABC1234567 premium Rs 18,500 p.a. renews on 01/01/2027.', 'Rs 18,500 p.a.'],
  ['Policy No: ABC1234567 premium Rs 18,500 p.a. renews on 01/01/2027.', '01/01/2027'],
  ['EMI of Rs 4,166 for 60 months at 10.5% reducing balance.', 'Rs 4,166'],
  ['EMI of Rs 4,166 for 60 months at 10.5% reducing balance.', '60 months'],
  ['EMI of Rs 4,166 for 60 months at 10.5% reducing balance.', '10.5%'],
  ['Call 9876543210 or pay Rs 555555 within 15 days.', 'Rs 555555'],
  ['Rent Rs 500000 payable at Bengaluru, Karnataka.', 'Rs 500000'],
  ['The amount of INR 1234567 is due, signed Mr. Anil Rao.', 'INR 1234567'],
  ['Fee: Rs 99,999 and a deposit of 3 months rent on 02/03/2026.', '02/03/2026']
];
test('protected spans are never redacted (table of at least 40 strings)', () => {
  assert.ok(PROTECTED.length >= 40);
  for (const [t, p] of PROTECTED) {
    const at = t.indexOf(p);
    assert.ok(at >= 0, 'fixture: ' + p);
    const found = spansOf(t);
    assert.ok(!overlaps(found, at, at + p.length), 'redacted inside protected "' + p + '" in "' + t + '": ' + JSON.stringify(found.map((s) => [s.type, t.slice(s.start, s.end)])));
  }
});
test('protected spans are untouched in the redacted text', () => {
  const t = 'Tenant: Ramesh Kumar will pay Rs 25,000 per month for 11 months from 01/04/2026 at 18.5% p.a.';
  const set = R.buildRedactionSet(t);
  const doc = R.applyRedactions(set);
  for (const s of ['Rs 25,000 per month', '11 months from 01/04/2026', '18.5% p.a.']) assert.ok(doc.text.includes(s), s);
  assert.ok(!doc.text.includes('Ramesh'));
});

test('protect.findProtected: veto only for money and quantities', () => {
  const t = 'pay Rs 5,000 within 30 days from 01/04/2026 and 123456';
  const p = protect.findProtected(t);
  assert.deepEqual(p.map((x) => [x.kind, x.veto]), [['money', true], ['duration', true], ['date', false]]);
  assert.equal(protect.findProtected('Born on 01/04/1990').length, 0);
  assert.equal(protect.findProtected('DOB: 01/04/1990').length, 0);
  assert.equal(protect.findProtected('dated 01/04/1990').length, 1);
});
test('numeric structured findings are vetoed only by unambiguous money; bare numbers do not veto', () => {
  assert.equal(textsOf('pay 9876543210/- now', 'PHONE').length, 0);
  assert.equal(textsOf('payment of 9876543210 per cent', 'PHONE').length, 0);
  assert.deepEqual(textsOf('Phone 9876543210 within 30 days', 'PHONE'), ['9876543210']);
  assert.deepEqual(textsOf(A.PLANTED.phone, 'PHONE'), ['9876543210']);
  assert.equal(textsOf('12,50,000/- and 9876543210 elsewhere', 'PHONE').length, 1);
});
test('trim-and-split removes protected parts and trims punctuation', () => {
  const t = 'Flat 302, MG Road, Rs 5,000, Bengaluru 560001';
  const cand = { type: 'ADDRESS', start: 0, end: t.length, key: 'ADDRESS:k', source: 'auto', reason: 'x' };
  const parts = protect.trimAndSplit(t, cand, protect.findProtected(t));
  assert.deepEqual(parts.map((p) => t.slice(p.start, p.end)), ['Flat 302, MG Road', 'Bengaluru 560001']);
  assert.ok(parts.every((p) => p.key === 'ADDRESS:k' && p.type === 'ADDRESS'));
  const none = protect.trimAndSplit('ab, 11 months', { type: 'NAME', start: 0, end: 13, key: 'k' }, protect.findProtected('ab, 11 months'));
  assert.equal(none.length, 0);
});
test('address stops before a duration; PIN code ends the address', () => {
  const t = 'Address: Flat 302, MG Road, Bengaluru 560001, for a term of 11 months from 01/04/2026.';
  assert.deepEqual(textsOf(t, 'ADDRESS'), ['Flat 302, MG Road, Bengaluru 560001']);
  const t2 = 'The premises are at Plot 5, Indiranagar, Bengaluru 560038. Rent is Rs 500000 per year.';
  const a2 = textsOf(t2, 'ADDRESS');
  assert.equal(a2.length, 1);
  assert.ok(a2[0].endsWith('Bengaluru 560038'));
  const t3 = 'The deposit is Rs 560001 and the rent 560002 months';
  assert.equal(textsOf(t3, 'ADDRESS').length, 0);
});
test('label then value on the next line gives the same result as the same line', () => {
  assert.deepEqual(textsOf('Landlord Name: Ramesh Kumar\nRent due.', 'NAME'), ['Ramesh Kumar']);
  assert.deepEqual(textsOf('Landlord Name:\nRamesh Kumar\nRent due.', 'NAME'), ['Ramesh Kumar']);
  assert.deepEqual(textsOf('Landlord Name:\n\nRamesh Kumar', 'NAME'), []);
  assert.deepEqual(textsOf('Policy No:\nABC1234567', 'ID_NUMBER'), ['ABC1234567']);
  assert.deepEqual(textsOf('Policy No: ABC1234567', 'ID_NUMBER'), ['ABC1234567']);
});
test('NAME heuristics and deny list', () => {
  assert.deepEqual(textsOf('Mr. Ramesh Kumar signed.', 'NAME'), ['Ramesh Kumar']);
  assert.deepEqual(textsOf('Rahul S/o Mohan Lal lives here.', 'NAME').sort(), ['Mohan Lal']);
  assert.deepEqual(textsOf('Signed by Priya Nair on the date.', 'NAME'), ['Priya Nair']);
  assert.deepEqual(textsOf('Yours sincerely,\nPriya Nair', 'NAME'), ['Priya Nair']);
  assert.deepEqual(textsOf('This Agreement is made by and between Asha Rao (hereinafter the Lessor) and Vikram Shah (hereinafter the Lessee).', 'NAME').sort(), ['Asha Rao', 'Vikram Shah']);
  assert.equal(textsOf('Tenant: Acme Pvt Ltd', 'NAME').length, 0);
  assert.equal(textsOf('Borrower: Mehta Insurance Company', 'NAME').length, 0);
  assert.equal(textsOf('Company Name: Acme Traders', 'NAME').length, 0);
  assert.equal(textsOf('the Tenant shall pay rent', 'NAME').length, 0);
});
test('name propagation: same key, parts propagate unless in the stop list', () => {
  const t = 'Mr. Ramesh Kumar is the owner. Later Ramesh agrees. Kumar signs. Grant Mathew lives in Pune. Also Grant visits.\nLandlord: Grant Mathew';
  const set = R.buildRedactionSet(t);
  const names = set.spans.filter((s) => s.type === 'NAME');
  const kumar = names.filter((s) => s.key === extra.keyFor('NAME', 'Ramesh Kumar'));
  assert.deepEqual(kumar.map((s) => t.slice(s.start, s.end)), ['Ramesh Kumar', 'Ramesh', 'Kumar']);
  const doc = R.applyRedactions(set);
  assert.ok(doc.text.includes('Later [NAME_1] agrees. [NAME_1] signs.'));
  assert.ok(doc.text.includes('Also Grant visits'), 'stop-list part "Grant" is not propagated');
  assert.equal(doc.counts.details, 2);
});
test('DOB only after a label; obligation dates are never DOB', () => {
  assert.deepEqual(textsOf('Date of Birth: 12/03/1985 and start 01/04/2026', 'DOB'), ['12/03/1985']);
  assert.deepEqual(textsOf('DOB 5 March 1990', 'DOB'), ['5 March 1990']);
  assert.deepEqual(textsOf('Born on March 5, 1990 in Pune', 'DOB'), ['March 5, 1990']);
  assert.equal(textsOf('Rent starts on 01/04/2026 and ends 31/03/2027', 'DOB').length, 0);
  const d = R.applyRedactions(R.buildRedactionSet('Born on 12/03/1985. Lease from 01/04/2026.')).text;
  assert.equal(d, 'Born on [DOB_1]. Lease from 01/04/2026.');
});
test('ID_NUMBER needs a label and a plausible token', () => {
  assert.deepEqual(textsOf('Passport No: K1234567', 'ID_NUMBER'), ['K1234567']);
  assert.deepEqual(textsOf('Employee ID EMP004521 joined', 'ID_NUMBER'), ['EMP004521']);
  assert.equal(textsOf('Policy Number clauses apply for 3 years', 'ID_NUMBER').length, 0);
  assert.equal(textsOf('Agreement No: 12', 'ID_NUMBER').length, 0);
});
test('overlap resolution: longest first, guard before heuristic on ties', () => {
  const t = 'Address: Flat 5, Park Street, Kolkata 700016';
  const s = spansOf(t);
  for (let i = 1; i < s.length; i++) assert.ok(s[i].start >= s[i - 1].end);
});

test('placeholders are reused, with counts.details vs counts.occurrences', () => {
  const t = 'Call 9876543210 now. Again 98765 43210 or +91 9876543210. Mail a@b.org and A@B.ORG. PAN abcpe1234f.';
  const set = R.buildRedactionSet(t);
  const doc = R.applyRedactions(set);
  assert.equal((doc.text.match(/\[PHONE_1\]/g) || []).length, 3);
  assert.equal(doc.text.includes('[PHONE_2]'), false);
  assert.equal((doc.text.match(/\[EMAIL_1\]/g) || []).length, 2);
  assert.deepEqual(doc.counts, { details: 3, occurrences: 6 });
  assert.deepEqual(doc.typeCounts.PHONE, { details: 1, occurrences: 3 });
  assert.deepEqual(doc.typeCounts.EMAIL, { details: 1, occurrences: 2 });
});
test('placeholders number per type in order of first occurrence', () => {
  const t = 'Mail one@x.org then two@y.org then one@x.org. Phone 9876543210 and 9123456780.';
  const doc = R.applyRedactions(R.buildRedactionSet(t));
  assert.equal(doc.text, 'Mail [EMAIL_1] then [EMAIL_2] then [EMAIL_1]. Phone [PHONE_1] and [PHONE_2].');
});
test('restore, undo and renumber', () => {
  const t = 'Mail one@x.org then two@y.org then one@x.org.';
  const set = R.buildRedactionSet(t);
  const first = set.spans[0];
  R.restore(set, first.id);
  assert.equal(R.applyRedactions(set).text, 'Mail one@x.org then [EMAIL_1] then [EMAIL_2].');
  R.undoRestore(set, first.id);
  assert.equal(R.applyRedactions(set).text, 'Mail [EMAIL_1] then [EMAIL_2] then [EMAIL_1].');
  R.restore(set, first.id, { all: true });
  assert.equal(R.applyRedactions(set).text, 'Mail one@x.org then [EMAIL_1] then one@x.org.');
  R.undoRestore(set, first.id, { all: true });
  assert.equal(R.applyRedactions(set).text, 'Mail [EMAIL_1] then [EMAIL_2] then [EMAIL_1].');
  assert.throws(() => R.restore(set, 'nope'), { code: 'BAD_SELECTION' });
});
test('seedKeys keep placeholder numbers stable across documents', () => {
  const a = R.buildRedactionSet('Mail one@x.org and two@y.org.');
  const seed = Array.from(a.keyToPlaceholder.entries());
  const b = R.buildRedactionSet('Mail two@y.org and three@z.org.', { seedKeys: seed });
  assert.equal(R.applyRedactions(b).text, 'Mail [EMAIL_2] and [EMAIL_3].');
});
test('manual add: validation, propagation, merge, remove', () => {
  const t = 'Contact Zorro Q about the lease. Zorro Q will reply. Rent Rs 5,000.';
  const set = R.buildRedactionSet(t);
  const at = t.indexOf('Zorro Q');
  assert.throws(() => R.addManual(set, 3, 3, 'NAME'), { code: 'BAD_SELECTION' });
  assert.throws(() => R.addManual(set, 0, 5, 'BOGUS'), { code: 'BAD_SELECTION' });
  assert.throws(() => R.addManual(set, -1, 4, 'NAME'), { code: 'BAD_SELECTION' });
  assert.throws(() => R.addManual(set, 0, 301, 'NAME'), { code: 'BAD_SELECTION' });
  const m = R.addManual(set, at - 1, at + 8, 'NAME');
  assert.equal(t.slice(m.start, m.end), 'Zorro Q');
  assert.equal(m.source, 'manual');
  assert.equal(R.applyRedactions(set).text, 'Contact [NAME_1] about the lease. [NAME_1] will reply. Rent Rs 5,000.');
  const merged = R.addManual(set, at + 3, at + 20, 'ADDRESS', false);
  assert.equal(set.spans.filter((s) => s.start < merged.end && s.end > merged.start).length, 1);
  assert.equal(t.slice(merged.start, merged.end).startsWith('Zorro Q'), true);
  R.removeSpan(set, merged.id);
  assert.equal(set.spans.some((s) => s.id === merged.id), false);
  assert.throws(() => R.removeSpan(set, 'zzz'), { code: 'BAD_SELECTION' });
  assert.ok(R.coverage(set) > 0 && R.coverage(set) < 1);
});
test('segment map: toOriginal and selectionToT', () => {
  const t = 'Name: Mr. Asha Rao pays 9876543210 today.';
  const set = R.buildRedactionSet(t);
  const doc = R.applyRedactions(set);
  assert.equal(doc.text, 'Name: Mr. [NAME_1] pays [PHONE_1] today.');
  const lit = doc.text.indexOf('pays');
  assert.deepEqual(R.toOriginal(doc, lit, lit + 4), [t.indexOf('pays'), t.indexOf('pays') + 4]);
  const ph = doc.text.indexOf('[PHONE_1]');
  assert.deepEqual(R.toOriginal(doc, ph + 2, ph + 5), [t.indexOf('9876543210'), t.indexOf('9876543210') + 10]);
  const sel = R.selectionToT(doc, doc.text.indexOf('Mr.'), doc.text.indexOf('[NAME_1]') + 3);
  assert.deepEqual(sel, [t.indexOf('Mr.'), t.indexOf('Asha Rao') + 8]);
  const nm = doc.text.indexOf('[NAME_1]');
  assert.throws(() => R.selectionToT(doc, nm + 1, nm + 4), { code: 'ALREADY_REDACTED' });
  assert.throws(() => R.selectionToT(doc, 5, 5), { code: 'BAD_SELECTION' });
  assert.throws(() => R.selectionToT(doc, 0, 9999), { code: 'BAD_SELECTION' });
});
test('placeholder-like text in the document is harmless', () => {
  const t = 'Template says [NAME_1] and [PHONE_9]. Real phone 9876543210 here.';
  const doc = R.applyRedactions(R.buildRedactionSet(t));
  assert.equal(doc.text, 'Template says [NAME_1] and [PHONE_9]. Real phone [PHONE_1] here.');
  const ph = doc.text.lastIndexOf('[PHONE_1]');
  assert.deepEqual(R.toOriginal(doc, ph, ph + 9), [t.indexOf('9876543210'), t.indexOf('9876543210') + 10]);
});
test('fails closed when any detection stage throws', () => {
  const real = guardMod.detect;
  try {
    guardMod.detect = () => { throw new Error('boom'); };
    assert.throws(() => R.detectAll('Call 9876543210'), { code: 'REDACTION_FAILED' });
    const set = R.buildRedactionSet('Call 9876543210');
    assert.equal(set.redactionFailed, true);
    assert.deepEqual(set.spans, []);
  } finally { guardMod.detect = real; }
  const realFind = protect.findProtected;
  try {
    protect.findProtected = () => { throw new Error('bug'); };
    assert.equal(R.buildRedactionSet('Call 9876543210').redactionFailed, true);
  } finally { protect.findProtected = realFind; }
  const realExtra = extra.detect;
  try {
    extra.detect = () => { throw new Error('bug'); };
    assert.equal(R.buildRedactionSet('Call 9876543210').redactionFailed, true);
  } finally { extra.detect = realExtra; }
  assert.equal(R.buildRedactionSet('Call 9876543210').redactionFailed, false);
});
test('export-style leak check: protected money passes, stray phone is flagged', () => {
  assert.equal(R.detectAll('Rs 9876543210 within 30 days').length, 0);
  assert.equal(R.detectAll('Call 9876543210 for details').length, 1);
  assert.equal(R.detectAll('12,50,000/-').length, 0);
  assert.equal(R.detectAll('pay 9876543210/- now').length, 0);
});
test('detectAll without protectSpans does not veto', () => {
  assert.equal(R.detectAll('pay 9876543210/- now', { protectSpans: false }).filter((s) => s.type === 'PHONE').length, 1);
});
test('empty and plain text produce no spans and one literal segment', () => {
  const doc = R.applyRedactions(R.buildRedactionSet('The tenant pays rent monthly.'));
  assert.equal(doc.text, 'The tenant pays rent monthly.');
  assert.equal(doc.segments.length, 1);
  assert.deepEqual(doc.counts, { details: 0, occurrences: 0 });
});test('a name before "residing at" keeps its own token; the PIN-code address starts after the marker', () => {
  const t = 'This licence is made between Mr. Asha Kumar Rao, residing at Flat 12, Lotus Heights, MG Road, Pune 411001 (the Licensor) and the Licensee.';
  assert.deepEqual(textsOf(t, 'NAME'), ['Asha Kumar Rao']);
  assert.deepEqual(textsOf(t, 'ADDRESS'), ['Flat 12, Lotus Heights, MG Road, Pune 411001']);
  const pin = extra.detect(t).filter((s) => s.type === 'ADDRESS' && s.reason === 'pin-code');
  assert.deepEqual(pin.map((s) => t.slice(s.start, s.end)), ['Flat 12, Lotus Heights, MG Road, Pune 411001']);
  assert.equal(pin[0].key, extra.keyFor('ADDRESS', 'Flat 12, Lotus Heights, MG Road, Pune 411001'));
  const d = R.applyRedactions(R.buildRedactionSet(t)).text;
  assert.match(d, /\[NAME_1\]/);
  assert.match(d, /\[ADDRESS_1\]/);
  assert.ok(!/Asha|Kumar|Lotus|411001/.test(d), d);
  const t2 = 'between Mr. Asha Kumar Rao, residing at Flat 12, Lotus Heights, MG Road, Pune 411001 (the Licensor)';
  assert.deepEqual(textsOf(t2, 'NAME'), ['Asha Kumar Rao']);
  assert.deepEqual(textsOf(t2, 'ADDRESS'), ['Flat 12, Lotus Heights, MG Road, Pune 411001']);
});
test('with no detected name before "residing at", the merged PIN-code address stays whole and hides the name', () => {
  const t = 'This licence is made between Asha Kumar Rao, residing at Lotus Heights, MG Road, Pune 411001 (the Licensor) and the Licensee.';
  assert.equal(textsOf(t, 'NAME').length, 0);
  const a = textsOf(t, 'ADDRESS');
  assert.equal(a.length, 1);
  assert.ok(a[0].includes('Asha Kumar Rao') && a[0].endsWith('Pune 411001'), a[0]);
  const d = R.applyRedactions(R.buildRedactionSet(t)).text;
  assert.ok(!/Asha|Kumar|Rao/.test(d), d);
});