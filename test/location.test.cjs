'use strict';
// "Where it was hiding" (location.js): regions, decoys, footnotes, sections, pages, small print, descriptions.
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../js/analysis/location.js');
const DOC = [
  'RENTAL AGREEMENT',
  '1. The tenant shall pay rent of Rs 20,000.',
  'Clause 7 Exit',
  'The tenant forfeits the deposit on early exit.',
  'Schedule of payments shall be as follows.',
  'Annex the documents the Client wishes to share.',
  'SCHEDULE I',
  'A charge of Rs 500 applies for each late payment.',
  'ANNEXURE B',
  'The licensee may be moved to another flat at any time.',
  'IN WITNESS WHEREOF the parties sign.',
  'Signed at the place above.',
  '____________',
  'Note: figures are estimates.',
  '(1) Footnote text about taxes.',
  '* Starred footnote text.',
  'APPENDIX 2',
  'Extra costs may apply.'
].join('\n');
const at = (needle) => { const i = DOC.indexOf(needle); assert.ok(i >= 0, needle); return { start: i, end: i + needle.length }; };
const loc = L.makeLocator(DOC, null);
test('body text before any heading is body, with the numbered section', () => {
  const l = loc.locate(at('The tenant shall pay rent'));
  assert.equal(l.region, 'body');
  assert.equal(l.buried, false);
  assert.equal(l.section, '1');
  assert.equal(l.page, null);
});
test('a "Clause N" heading gives the section', () => {
  assert.equal(loc.locate(at('The tenant forfeits')).section, 'Clause 7');
});
test('sentence-like lines that begin with a region word are body text', () => {
  assert.equal(loc.locate(at('Schedule of payments shall be as follows.')).region, 'body');
  assert.equal(loc.locate(at('Annex the documents the Client wishes to share.')).region, 'body');
  assert.equal(L.headingOf('Schedule of payments shall be as follows.'), null);
  assert.equal(L.headingOf('Annex the documents the Client wishes to share.'), null);
});
test('a schedule heading starts a region that the next heading ends', () => {
  const s = loc.locate(at('A charge of Rs 500'));
  assert.equal(s.region, 'schedule');
  assert.equal(s.regionLabel, 'Schedule I');
  assert.equal(s.buried, true);
  const a = loc.locate(at('The licensee may be moved'));
  assert.equal(a.region, 'annexure');
  assert.equal(a.regionLabel, 'Annexure B');
});
test('a signature line returns to body; footnotes and notes are footnotes', () => {
  assert.equal(loc.locate(at('Signed at the place above.')).region, 'body');
  assert.equal(loc.locate(at('Note: figures are estimates.')).region, 'footnote');
  assert.equal(loc.locate(at('(1) Footnote text about taxes.')).region, 'footnote');
  assert.equal(loc.locate(at('* Starred footnote text.')).region, 'footnote');
});
test('appendix region and keyword mapping (exhibit counts as appendix)', () => {
  assert.equal(loc.locate(at('Extra costs may apply.')).region, 'appendix');
  assert.equal(L.headingOf('EXHIBIT A').region, 'appendix');
  assert.equal(L.headingOf('Annexure III').label, 'Annexure III');
});
test('a long numbered sub-clause is not a footnote', () => {
  const long = '(1) ' + 'The tenant must keep the premises clean and pay all dues on time and not sublet. '.repeat(3);
  const l = L.makeLocator('Body line.\n' + long, null).locate({ start: 12, end: 20 });
  assert.equal(l.region, 'body');
});
test('percent position is rounded from the span start', () => {
  const l = loc.locate({ start: Math.floor(DOC.length / 2), end: Math.floor(DOC.length / 2) + 4 });
  assert.equal(l.percent, Math.round(100 * Math.floor(DOC.length / 2) / DOC.length));
});
test('page numbers come from layout.pageStarts through toOriginal (placeholder shift)', () => {
  // R is 10 characters shorter than T before offset 40 (a placeholder replaced 20 characters by 10).
  const toOriginal = (s, e) => [s >= 40 ? s + 10 : s, e >= 40 ? e + 10 : e];
  const env = { layout: { pageStarts: [0, 50, 100], sizeRuns: null }, toOriginal };
  const text = 'x'.repeat(200);
  const lc = L.makeLocator(text, env);
  assert.equal(lc.locate({ start: 5, end: 10 }).page, 1);
  assert.equal(lc.locate({ start: 41, end: 45 }).page, 2, 'R offset 41 is T offset 51');
  assert.equal(lc.locate({ start: 120, end: 130 }).page, 3);
  assert.equal(lc.locate({ start: 120, end: 130 }).pages, 3);
  assert.equal(L.pageOf([0, 50, 100], 49), 1);
  assert.equal(L.pageOf([0, 50, 100], 50), 2);
  assert.equal(L.pageOf(null, 5), null);
});
test('small print: at least half the characters below 0.8 of the median size', () => {
  const text = 'a'.repeat(100);
  const runs = [{ start: 0, end: 60, size: 11 }, { start: 60, end: 100, size: 7 }];
  assert.equal(L.medianSize(runs), 11);
  const env = { layout: { pageStarts: null, sizeRuns: runs }, toOriginal: (s, e) => [s, e] };
  const lc = L.makeLocator(text, env);
  assert.equal(lc.locate({ start: 62, end: 98 }).region, 'small_print');
  assert.equal(lc.locate({ start: 45, end: 65 }).region, 'body', '5 of 20 small is under half');
  assert.equal(lc.locate({ start: 0, end: 50 }).region, 'body');
});
test('descriptions read as plain sentences', () => {
  const l = { page: 14, pages: 16, section: null, percent: 91, region: 'annexure', regionLabel: 'Annexure B', buried: true };
  assert.equal(L.hidingLine(l), 'Hidden in Annexure B, page 14 of 16 (91% through the document)');
  assert.equal(L.describe(l), 'Annexure B, page 14 of 16, 91% through the document');
  assert.equal(L.describe({ page: null, pages: null, section: '7.2', percent: 10, region: 'body', regionLabel: null, buried: false }), 'Clause 7.2, 10% through the document');
});
