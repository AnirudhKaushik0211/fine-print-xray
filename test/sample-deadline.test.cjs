'use strict';
// Bundled sample rental_renewal: it is offered in the sample list, its personal details are redacted, and its renewal deadline and the
// .ics reminder are computed correctly. The dates are checked against arithmetic done by hand in this file, not by deadline.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../js/analysis/pipeline.js');
const R = require('../js/pii/redaction.js');
const A = require('../js/analysis/addendum.js');
const ICS = require('../js/export/ics.js');
const leak = require('../js/export/leakcheck.js');
const { checklists, doctypes, params } = require('./helpers/analysis-fixtures.cjs');
const { data } = require('./helpers/addendum-fixtures.cjs');
const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'data', 'samples', 'rental_renewal.txt');
const PLANTED = ['Anand Testwala', 'Meera Demokar', '9876543210', 'anand.testwala@example.com', 'Sample Heights'];

async function build() {
  const original = fs.readFileSync(FILE, 'utf8');
  const set = R.buildRedactionSet(original);
  const doc = R.applyRedactions(set);
  const res = await P.run({ redactedDoc: doc.text, checklists, doctypes, params, user: {} });
  const a = A.compute(res, data(), { today: { y: 2026, m: 12, d: 1 } });
  const originals = set.spans.filter((s) => s.active).map((s) => ({ value: original.slice(s.start, s.end), type: s.type, placeholder: s.placeholder }));
  return { original, doc, res, a, originals };
}

test('rental_renewal is offered in the sample list as a rental sample', () => {
  const app = fs.readFileSync(path.join(ROOT, 'js', 'ui', 'app.js'), 'utf8');
  assert.match(app, /EXTRA_SAMPLES = \[\{ id: 'rental_renewal', type: 'rental'/);
});

test('rental_renewal is not part of any eval corpus', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  for (const f of walk(path.join(ROOT, 'eval'))) {
    const t = fs.readFileSync(f, 'utf8');
    assert.ok(!/rental_renewal|Testwala|Demokar/.test(t), f);
  }
});

test('rental_renewal: invented details are hidden and the type is rental without an override', async () => {
  const { doc, res } = await build();
  assert.ok(doc.counts.details >= 4, String(doc.counts.details));
  for (const p of PLANTED) assert.ok(!doc.text.includes(p), p);
  assert.equal(res.docType.type, 'rental');
  assert.ok(!res.needsTypePick);
});

test('rental_renewal: cancel-by date matches the hand calculation', async () => {
  const { a } = await build();
  // By hand: commences 1 May 2026, term 11 months -> last day of the term is 31 Mar 2027 (1 Apr 2027 minus one day).
  // Notice at least 30 days before expiry -> 31 Mar 2027 minus 30 days: March has 31 days, so 31 - 30 = 1 Mar 2027.
  const end = new Date(Date.UTC(2026, 4 + 11, 1) - 86400000);
  const cancelBy = new Date(end.getTime() - 30 * 86400000);
  assert.equal(end.toISOString().slice(0, 10), '2027-03-31');
  assert.equal(cancelBy.toISOString().slice(0, 10), '2027-03-01');
  const d = a.deadline;
  assert.equal(d.status, 'ok');
  assert.equal(d.iso.endDate, '2027-03-31');
  assert.equal(d.iso.cancelBy, '2027-03-01');
  assert.equal(d.autoRenew, true);
  assert.equal(d.renewsForMonths, 11);
  assert.equal(d.message, 'Cancel by 1 Mar 2027 or it renews for 11 months.');
  assert.equal(d.formula, 'End date = start + term - 1 day = 1 May 2026 + 11 months - 1 day = 31 Mar 2027; cancel-by = end date - 30 days = 1 Mar 2027');
});

test('rental_renewal: the .ics is an all-day event on 1 Mar 2027 and passes the leak check', async () => {
  const { a, originals } = await build();
  const d = a.deadline;
  const s = ICS.build({ cancelBy: d.cancelBy, typeLabel: d.typeLabel, formula: d.formula, now: new Date(Date.UTC(2026, 11, 1, 9, 0, 0)), uid: '00000000-0000-4000-8000-000000000001' });
  const lines = s.split('\r\n');
  assert.ok(lines.includes('DTSTART;VALUE=DATE:20270301'));
  assert.ok(lines.includes('DTEND;VALUE=DATE:20270302'), 'all-day event ends the next day');
  assert.ok(lines.includes('TRIGGER:-P7D'));
  const unfolded = s.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('1 May 2026 + 11 months - 1 day = 31 Mar 2027'));
  for (const p of PLANTED) assert.ok(!unfolded.includes(p), p);
  assert.ok(leak.check({ text: ICS.checkable(s), regions: [], originals, keptValues: [] }).ok);
});
