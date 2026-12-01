'use strict';
// Addendum Tier 1 composer and export wiring: isolation, grounding, export sections, questions in every export, leak check, no entered city.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../js/analysis/addendum.js');
const P = require('../js/analysis/pipeline.js');
const R = require('../js/pii/redaction.js');
const report = require('../js/export/report.js');
const leak = require('../js/export/leakcheck.js');
const ICS = require('../js/export/ics.js');
const { checklists, doctypes, params } = require('./helpers/analysis-fixtures.cjs');
const { data, raw } = require('./helpers/addendum-fixtures.cjs');
const SAMPLES = path.join(__dirname, '..', 'data', 'samples');
const TYPES = ['rental', 'employment', 'loan', 'card_emi', 'insurance', 'nda', 'tos', 'vendor'];
async function build(type, city, extraText) {
  const original = fs.readFileSync(path.join(SAMPLES, type + '.txt'), 'utf8') + (extraText || '');
  const set = R.buildRedactionSet(original);
  const doc = R.applyRedactions(set);
  const res = await P.run({ redactedDoc: doc.text, checklists, doctypes, params, user: {}, docTypeOverride: type });
  const a = A.compute(res, data(), { city: city || '', today: { y: 2026, m: 12, d: 1 } });
  const view = Object.assign({}, res, { addendum: a });
  const originals = set.spans.filter((s) => s.active).map((s) => ({ value: original.slice(s.start, s.end), type: s.type, placeholder: s.placeholder }));
  return { original, set, doc, res, a, view, originals };
}
const inText = (res, s) => s && Number.isInteger(s.start) && Number.isInteger(s.end) && s.start >= 0 && s.end <= res.text.length && s.start < s.end;
for (const type of TYPES) {
  test('compute runs on the ' + type + ' sample and every span is inside the redacted text', async () => {
    const { res, a } = await build(type);
    for (const m of a.marks) assert.ok(inText(res, m));
    for (const v of a.vague) { assert.ok(inText(res, v.span) && inText(res, v.matchSpan)); assert.ok(v.matchSpan.start >= v.span.start && v.matchSpan.end <= v.span.end); }
    for (const o of a.overreach) assert.ok(inText(res, o.span) && inText(res, o.matchSpan));
    for (const f of res.findings) {
      const l = a.locations[f.id];
      assert.ok(l, 'location for ' + f.id);
      assert.ok(l.percent >= 0 && l.percent <= 100);
      assert.equal(l.buried, l.region !== 'body');
    }
    for (const q of a.questions.all) assert.ok(typeof q.text === 'string' && q.text.length > 10 && !/[{}]/.test(q.text));
    if (a.jurisdiction) for (const j of a.jurisdiction.items) assert.ok(inText(res, j.span));
    assert.ok(Array.isArray(a.sections));
  });
}
test('a module that throws is isolated: the others still run and nothing from the document is logged', async () => {
  const { res } = await build('rental');
  const d = data();
  d.vague = { schemaVersion: 1, markers: [{ id: 'bad', label: 'x', pattern: '(', flags: '', kind: 'open_ended', note: 'n', question: 'q' }] };
  const logged = [];
  const orig = console.warn;
  console.warn = (...x) => logged.push(x.join(' '));
  let a;
  try { a = A.compute(res, d, {}); } finally { console.warn = orig; }
  assert.deepEqual(a.vague, []);
  assert.ok(a.terms.length > 0 && a.questions.all.length > 0);
  assert.ok(logged.some((l) => /ADDENDUM_MODULE_FAILED vague/.test(l)));
  for (const l of logged) assert.ok(!/Licensee|Rs /.test(l), 'no document text in logs');
});
test('the tier hide rule: a feature listed in env.hidden produces no output', async () => {
  const { res } = await build('rental');
  const a = A.compute(res, data(), { hidden: { glossary: true, deadline: true, truecost: true, location: true, jurisdiction: true, vague: true, overreach: true, questions: true } });
  assert.deepEqual(a.marks, []);
  assert.equal(a.deadline, null);
  assert.equal(a.trueCost, null);
  assert.equal(a.questions, null);
  assert.deepEqual(a.locations, {});
});
test('a result that needs a type pick yields empty addendum data', () => {
  const a = A.compute({ needsTypePick: true, text: 'x' }, data(), {});
  assert.deepEqual(a.sections, []);
  assert.equal(a.questions, null);
});
test('the buried line appears when a high-severity finding sits in a schedule', async () => {
  const text = 'LOAN AGREEMENT\n\n1. The Lender sanctions a loan amount of Rs 28,000 to the Borrower, repayable in 6 equal monthly instalments of Rs 4,667.\n\nSCHEDULE I\n\nPrepayment or foreclosure of the loan attracts a charge of 4% of the outstanding principal.';
  const res = await P.run({ redactedDoc: text, checklists, doctypes, params, user: {}, docTypeOverride: 'loan' });
  const a = A.compute(res, data(), {});
  assert.match(a.buriedLine, /^Hidden in Schedule I \(\d+% through the document\)$/);
});
test('exports carry the addendum sections, all questions, and nothing outside placeholders', async () => {
  const { doc, view, a, originals, set, original } = await build('rental', 'Pune');
  const out = report.buildReport(doc, view);
  for (const k of ['markdown', 'html']) {
    assert.match(out[k].text, /Questions to ask before signing/, k);
    for (const q of a.questions.all) assert.ok(out[k].text.includes(report.escapeText(q.text)), k + ': ' + q.text);
    assert.match(out[k].text, /Terms explained/);
  }
  assert.equal((out.markdown.text.match(/^- \d+\. .*\?$/gm) || []).length >= a.questions.all.length, true);
  const o = set.spans.filter((s) => s.active).map((s) => ({ value: original.slice(s.start, s.end), type: s.type, placeholder: s.placeholder }));
  for (const k of ['markdown', 'html', 'summary']) {
    const r = leak.check({ text: out[k].text, regions: out[k].regions, originals: o, keptValues: [], city: 'Pune' });
    assert.equal(r.ok, true, k + ' ' + JSON.stringify(r.hits.slice(0, 3)));
    for (const v of o) assert.ok(!out[k].text.includes(v.value), k + ' leaks ' + v.type);
  }
  assert.ok(originals.length >= 3);
});
test('the entered city never appears in any export, even when the forum clause is distant', async () => {
  const { doc, view } = await build('rental', 'Pune');
  assert.ok(view.addendum.jurisdiction.items.some((x) => x.distant === true), 'the sample forum (Bengaluru) differs from Pune');
  const out = report.buildReport(doc, view);
  for (const k of ['markdown', 'html', 'summary']) assert.ok(!/Pune/.test(out[k].text), k);
  assert.match(out.markdown.text, /differs from the city you entered/);
  const r = leak.check({ text: out.markdown.text, regions: out.markdown.regions, originals: [], keptValues: [], city: 'Pune' });
  assert.equal(r.ok, true);
});
test('the short summary stays under the cap and includes top questions when they fit', async () => {
  const { doc, view } = await build('rental');
  const s = report.buildSummary(doc, view).text;
  assert.ok(s.length <= report.SUMMARY_MAX, String(s.length));
  assert.match(s, /Questions to ask: 1\. /);
});
test('an export without addendum data is unchanged in shape (no addendum headings)', async () => {
  const { doc, res } = await build('rental');
  const out = report.buildReport(doc, res);
  assert.ok(!/Questions to ask before signing/.test(out.markdown.text));
  assert.ok(!/Questions to ask:/.test(out.summary.text));
});
test('an .ics built from a computed deadline passes the leak check with the sample originals', async () => {
  const text = '\n\nThis agreement commences on 1 March 2026 for a term of 12 months. It renews automatically for 12 months unless you give 30 days notice before the end of the term.\n';
  const { a, originals } = await build('tos', 'Pune', text);
  assert.equal(a.deadline.status, 'ok', a.deadline.message);
  const ics = ICS.build({ cancelBy: a.deadline.cancelBy, typeLabel: a.deadline.typeLabel, formula: a.deadline.formula, now: new Date(Date.UTC(2026, 11, 1)), uid: 'abc' });
  const r = leak.check({ text: ICS.checkable(ics), regions: [], originals, keptValues: [], city: 'Pune' });
  assert.equal(r.ok, true, JSON.stringify(r.hits));
});
test('loaded data files are the ones the UI fetches (names and shapes)', () => {
  for (const f of ['glossary', 'vague', 'roles', 'places', 'overreach']) assert.equal(raw[f].schemaVersion, 1, f);
});
