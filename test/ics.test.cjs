'use strict';
// Client-side .ics (ics.js): RFC 5545 structure, CRLF, folding, escaping, no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ICS = require('../js/export/ics.js');
const leak = require('../js/export/leakcheck.js');
const opts = (o) => Object.assign({ cancelBy: { y: 2027, m: 1, d: 29 }, typeLabel: 'Terms of service', formula: 'End date = start + term - 1 day = 1 Mar 2026 + 12 months - 1 day = 28 Feb 2027; cancel-by = end date - 30 days = 29 Jan 2027',
  now: new Date(Date.UTC(2026, 11, 1, 10, 5, 9)), uid: '123e4567-e89b-12d3-a456-426614174000' }, o || {});
test('calendar structure: required properties, all-day event, alarm 7 days before', () => {
  const s = ICS.build(opts());
  const lines = s.split('\r\n');
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.ok(lines.includes('VERSION:2.0'));
  assert.ok(lines.includes('PRODID:-//Fine Print X-ray//EN'));
  assert.ok(lines.includes('CALSCALE:GREGORIAN'));
  assert.ok(lines.includes('UID:123e4567-e89b-12d3-a456-426614174000@fine-print-xray.invalid'));
  assert.ok(lines.includes('DTSTAMP:20261201T100509Z'));
  assert.ok(lines.includes('DTSTART;VALUE=DATE:20270129'));
  assert.ok(lines.includes('DTEND;VALUE=DATE:20270130'));
  assert.ok(lines.includes('SUMMARY:Notice deadline: Terms of service renewal'));
  assert.ok(lines.includes('TRIGGER:-P7D'));
  assert.ok(lines.includes('ACTION:DISPLAY'));
  assert.equal(lines.filter((l) => l === 'BEGIN:VEVENT').length, 1);
  assert.equal(lines[lines.length - 2], 'END:VCALENDAR');
  assert.equal(lines[lines.length - 1], '', 'ends with CRLF');
});
test('DTEND rolls over month and year ends', () => {
  assert.ok(ICS.build(opts({ cancelBy: { y: 2027, m: 12, d: 31 } })).includes('DTEND;VALUE=DATE:20280101'));
  assert.ok(ICS.build(opts({ cancelBy: { y: 2028, m: 2, d: 28 } })).includes('DTEND;VALUE=DATE:20280229'));
});
test('every line uses CRLF and is at most 75 octets; folded lines unfold to the original', () => {
  const long = 'x'.repeat(300);
  const s = ICS.build(opts({ formula: long }));
  assert.ok(!/(?<!\r)\n/.test(s), 'bare LF found');
  for (const l of s.split('\r\n')) assert.ok(Buffer.byteLength(l, 'utf8') <= 75, l.length + ' ' + l.slice(0, 20));
  assert.ok(s.replace(/\r\n /g, '').includes('x'.repeat(300)));
  const multi = ICS.fold('DESCRIPTION:' + 'é'.repeat(60));
  for (const l of multi.split('\r\n')) assert.ok(Buffer.byteLength(l, 'utf8') <= 75);
  assert.equal(multi.replace(/\r\n /g, ''), 'DESCRIPTION:' + 'é'.repeat(60));
});
test('text values escape backslash, semicolon, comma and newline', () => {
  assert.equal(ICS.escapeText('a\\b;c,d\ne'), 'a\\\\b\\;c\\,d\\ne');
  const s = ICS.build(opts({ typeLabel: 'Loan; "special", terms' }));
  assert.ok(s.includes('SUMMARY:Notice deadline: Loan\\; "special"\\, terms renewal'));
});
test('an invalid or missing date throws and nothing is built', () => {
  assert.throws(() => ICS.build(opts({ cancelBy: { y: 2027, m: 2, d: 30 } })), /ICS_NO_DATE/);
  assert.throws(() => ICS.build(opts({ cancelBy: null })), /ICS_NO_DATE/);
});
test('the description holds authored text and the formula, and no quoted document text', () => {
  const s = ICS.build(opts()).replace(/\r\n /g, '');
  assert.match(s, /DESCRIPTION:Last day to give notice before this agreement renews or ends\. Working: End date/);
  assert.match(s, /Not legal advice/);
});
test('checkable() drops the random UID and the timestamp, and the result passes the leak check', () => {
  const s = ICS.build(opts());
  const c = ICS.checkable(s);
  assert.ok(!/UID:|DTSTAMP:/.test(c));
  assert.ok(c.includes('DTSTART;VALUE=DATE:20270129'));
  const r = leak.check({ text: c, regions: [], originals: [], keptValues: [] });
  assert.equal(r.ok, true, JSON.stringify(r.hits));
});
test('newUid returns a usable id and file constants are fixed', () => {
  assert.match(ICS.newUid(), /^[0-9a-f-]{16,}$/);
  assert.equal(ICS.FILE_NAME, 'fine-print-xray-deadline.ics');
});
test('ics.js has no network or storage calls', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'export', 'ics.js'), 'utf8');
  assert.ok(!/\b(fetch|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage)\b/.test(src));
});
