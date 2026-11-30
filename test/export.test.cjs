'use strict';
// Export tests (design 17): escaping, placeholders only, fixed names, summary length, regions, leak check.
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/analysis/pipeline.js');
const R = require('../js/pii/redaction.js');
const report = require('../js/export/report.js');
const leak = require('../js/export/leakcheck.js');
const { checklists, doctypes, params, RENTAL, LOAN } = require('./helpers/analysis-fixtures.cjs');
const PLANTED = ['Priya Sharma', '9876543210', 'priya.sharma@example.com', 'BNZPM2501F'];
const ORIGINAL = RENTAL.replace('[NAME_1]', 'Mr. Priya Sharma').replace('[NAME_2]', 'Ms. Anita Rao').replace('1. The Licensee shall pay',
  '1. The Licensee Ms. Anita Rao (phone 9876543210, email priya.sharma@example.com, PAN BNZPM2501F, reachable via Mr. Priya Sharma) shall pay')
  .replace('on or before the 5th day of each month.', 'on or before the 5th day of each month (the fee is < Rs 5 & > Rs 3 for "script" <script>alert(1)</script>).');
async function build(original, extra) {
  const set = R.buildRedactionSet(original);
  const doc = R.applyRedactions(set);
  const res = await P.run({ redactedDoc: doc.text, checklists, doctypes, params, user: {} });
  return { set, doc, res, out: report.buildReport(doc, res, extra) };
}
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
test('exports hold placeholders and no planted original', async () => {
  const { doc, out } = await build(ORIGINAL);
  assert.ok(doc.counts.details >= 3);
  for (const k of ['markdown', 'html', 'summary']) {
    for (const p of PLANTED) assert.ok(!out[k].text.includes(p), k + ' leaks ' + p);
  }
  assert.match(out.markdown.text, /\[(NAME|PHONE|EMAIL|PAN)_\d+\]/);
  assert.match(out.html.text, /\[(NAME|PHONE|EMAIL|PAN)_\d+\]/);
});
test('Markdown and HTML escape special characters in quotes', async () => {
  const { out } = await build(ORIGINAL);
  assert.ok(!out.html.text.includes('<script>alert'), 'raw script tag in HTML');
  assert.ok(out.html.text.includes('&lt;script&gt;'));
  assert.ok(!out.markdown.text.includes('<script>'));
  assert.ok(out.markdown.text.includes('&lt;script&gt;'));
  assert.ok(out.markdown.text.includes('&amp;'));
  assert.ok(out.html.text.includes('&quot;script&quot;') || !out.html.text.includes('"script"'));
});
test('quote regions map the exported text back to slices of R', async () => {
  const { doc, out } = await build(ORIGINAL);
  for (const k of ['markdown', 'html']) {
    assert.ok(out[k].regions.length > 0);
    for (const r of out[k].regions) {
      assert.equal(unesc(out[k].text.slice(r.exportStart, r.exportEnd)), doc.text.slice(r.rStart, r.rEnd), k);
    }
  }
});
test('file names are fixed and never taken from the upload', () => {
  assert.deepEqual(report.FILE_NAMES, { markdown: 'fine-print-xray-report.md', html: 'fine-print-xray-report.html' });
});
test('HTML has exactly one style element equal to REPORT_CSS, no style attributes, CSP meta only outside frames', async () => {
  const file = (await build(ORIGINAL)).out.html.text;
  assert.equal((file.match(/<style>/g) || []).length, 1);
  assert.ok(file.includes('<style>' + report.REPORT_CSS + '</style>'));
  assert.ok(!/\sstyle=/.test(file));
  assert.ok(!/<script/i.test(file.replace(/&lt;script&gt;/g, '')));
  assert.ok(file.includes('Content-Security-Policy'));
  const framed = (await build(ORIGINAL, { forFrame: true })).out.html.text;
  assert.ok(!framed.includes('Content-Security-Policy'));
});
test('short summary is at most 1200 characters, has no quotes, keeps the disclaimer', async () => {
  for (const t of [ORIGINAL, LOAN]) {
    const { res, out } = await build(t);
    assert.ok(out.summary.text.length <= 1200, String(out.summary.text.length));
    assert.ok(out.summary.text.includes('Not legal advice.'));
    assert.ok(out.summary.text.includes('Personal details removed.'));
    for (const f of res.findings.slice(0, 5)) assert.ok(!out.summary.text.includes(res.text.slice(f.span.start, f.span.end)));
  }
});
test('report builder takes only the redacted doc and the result', () => {
  assert.equal(report.buildReport.length, 3);
});
test('leak check: word boundaries, digit runs, mixed literals', () => {
  const orig = (value, type) => [{ value, type, placeholder: '[' + type + '_1]' }];
  const none = () => [];
  assert.equal(leak.check({ text: 'Courts of Rajasthan apply.', originals: orig('Raj', 'NAME'), detect: none }).ok, true);
  const hit = leak.check({ text: 'Signed by raj today.', originals: orig('Raj', 'NAME'), detect: none });
  assert.equal(hit.ok, false);
  assert.equal(hit.hits[0].placeholderId, '[NAME_1]');
  assert.equal(hit.hits[0].step, 1);
  assert.equal(leak.check({ text: 'Call 98765 43210 now', originals: orig('9876543210', 'PHONE'), detect: none }).ok, false);
  assert.equal(leak.check({ text: 'Call 19876543210 now', originals: orig('9876543210', 'PHONE'), detect: none }).ok, true);
  assert.equal(leak.check({ text: 'pan bnzpm2501f here', originals: orig('BNZPM2501F', 'PAN'), detect: none }).ok, false);
  assert.equal(leak.check({ text: 'short ab', originals: orig('ab', 'NAME'), detect: none }).ok, true);
});
test('leak check: masked context never holds the value, results carry no values', () => {
  const text = 'Line one\nPlease contact Priya Sharma about the deposit today.';
  const r = leak.check({ text, originals: [{ value: 'Priya Sharma', type: 'NAME', placeholder: '[NAME_1]' }], detect: () => [] });
  assert.equal(r.hits.length, 1);
  assert.equal(r.hits[0].line, 2);
  assert.ok(r.hits[0].context.includes('[?]'));
  assert.ok(!r.hits[0].context.includes('Priya'));
  assert.ok(!JSON.stringify(r).includes('Priya Sharma'));
});
test('leak check: re-detection finds a name the placeholder step missed and maps the hit to R', async () => {
  const doc = { text: 'Intro line.\nName: Priya Sharma lives here.', counts: { details: 0, occurrences: 0 }, typeCounts: {} };
  const rStart = doc.text.indexOf('Priya');
  const exportText = '# t\n\n> Name: Priya Sharma lives here.\n';
  const exportStart = exportText.indexOf('Name:');
  const region = { exportStart, exportEnd: exportStart + 'Name: Priya Sharma lives here.'.length, rStart: doc.text.indexOf('Name:'), rEnd: doc.text.length };
  const r = leak.check({ text: exportText, regions: [region], originals: [] });
  const h = r.hits.find((x) => x.step === 2 && x.type === 'NAME');
  assert.ok(h, JSON.stringify(r.hits));
  assert.equal(h.authored, false);
  assert.equal(doc.text.slice(h.rStart, h.rEnd), 'Priya Sharma');
  assert.equal(h.rStart, rStart);
  const kept = leak.check({ text: exportText, regions: [region], originals: [], keptValues: ['Priya Sharma'] });
  assert.equal(kept.ok, true);
  assert.equal(kept.keptByUser, 1);
});
test('leak check: placeholders and protected money, percent and durations do not block', () => {
  const text = '> [NAME_1] pays Rs 24,000 per month for 11 months at 18.5% p.a. within 30 days.';
  assert.equal(leak.check({ text, originals: [] }).ok, true);
});
test('leak check: a city is checked in authored text only', () => {
  const text = 'Report for Pune.\n\n> The courts at Pune decide.\n';
  const qStart = text.indexOf('The courts');
  const region = { exportStart: qStart, exportEnd: text.indexOf('decide.') + 7, rStart: 0, rEnd: 10 };
  const r = leak.check({ text, regions: [region], originals: [], city: 'Pune', detect: () => [] });
  assert.equal(r.hits.length, 1);
  assert.equal(r.hits[0].authored, true);
  assert.equal(r.hits[0].line, 1);
});