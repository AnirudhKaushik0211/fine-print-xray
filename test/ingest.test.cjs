'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ingestText, ingestFile } = require('../js/ingest/ingest.js');
const pdf = require('../js/ingest/pdf.js');
const zip = require('../js/ingest/zip.js');
const A = require('./helpers/adversarial.cjs');

async function code(promiseOrFn) {
  try { await (typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn); } catch (e) { return e.code; }
  return null;
}
const LONG = 'The tenant shall pay rent monthly. '.repeat(20);

test('paste: validation and limits', async () => {
  assert.equal(await code(() => ingestText('')), 'EMPTY');
  assert.equal(await code(() => ingestText('   \n\t ')), 'EMPTY');
  assert.equal(await code(() => ingestText(null)), 'EMPTY');
  assert.equal(await code(() => ingestText('a'.repeat(200001))), 'TOO_LONG');
  assert.equal(ingestText('a'.repeat(200000)).text.length, 200000);
  const e = (() => { try { ingestText('a'.repeat(200001)); } catch (x) { return x; } })();
  assert.equal(e.recoverable, true);
});
test('paste: short document warns, normal one does not', () => {
  assert.equal(ingestText('Rent is Rs 5,000.').warnings.length, 1);
  assert.match(ingestText('Rent is Rs 5,000.').warnings[0], /very short/);
  const r = ingestText(LONG);
  assert.deepEqual(r.warnings, []);
  assert.equal(r.source, 'paste');
  assert.deepEqual(r.layout, { pageStarts: null, sizeRuns: null });
});
test('paste: text is normalised', () => {
  const r = ingestText('  Line one\r\nLine two  \n\n\n\n\u00A0Line three\u200B');
  assert.equal(r.text, 'Line one\nLine two\n\n Line three');
});
test('file: extension, size and emptiness', async () => {
  assert.equal(await code(ingestFile(A.fakeFile('a.doc', 'x'))), 'UNSUPPORTED_TYPE');
  assert.equal(await code(ingestFile(A.fakeFile('a.png', 'x'))), 'UNSUPPORTED_TYPE');
  assert.equal(await code(ingestFile(A.fakeFile('noext', 'x'))), 'UNSUPPORTED_TYPE');
  assert.equal(await code(ingestFile(A.fakeFile('a.txt', ''))), 'EMPTY');
  assert.equal(await code(ingestFile(A.bigFakeFile('a.txt', 15 * 1024 * 1024 + 1))), 'FILE_TOO_LARGE');
  assert.equal(await code(ingestFile(A.fakeFile('a.txt', '   \n  '))), 'EMPTY');
  assert.equal(await code(ingestFile(A.fakeFile('a.txt', 'a'.repeat(200001)))), 'TOO_LONG');
});
test('file: extension is case-insensitive', async () => {
  const r = await ingestFile(A.fakeFile('NOTES.TXT', LONG));
  assert.equal(r.source, 'txt');
});
test('txt: utf-8, BOM, windows-1252 fallback', async () => {
  const u = await ingestFile(A.fakeFile('a.txt', Buffer.concat([Buffer.from([0xEF, 0xBB, 0xBF]), Buffer.from('Rent \u20B9 5,000 ' + LONG, 'utf8')])));
  assert.ok(u.text.startsWith('Rent \u20B9 5,000'));
  const w = await ingestFile(A.fakeFile('a.txt', Buffer.concat([Buffer.from('Caf'), Buffer.from([0xE9]), Buffer.from(' ' + LONG)])));
  assert.ok(w.text.startsWith('Caf\u00E9 '));
});
test('docx: paragraphs, tabs, tables, entities, sizes', async () => {
  const body = A.para('Rent &amp; deposit &lt;Rs 5,000&gt; &#8377; &#x41;', 18) +
    '<w:p><w:r><w:t>A</w:t><w:tab/><w:t>B</w:t><w:br/><w:t>C</w:t></w:r></w:p>' +
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cell1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Cell2</w:t></w:r></w:p></w:tc></w:tr>' +
    '<w:tr><w:tc><w:p><w:r><w:t>Row2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>' + A.para('Small print here', 12);
  const r = await ingestFile(A.fakeFile('a.docx', A.makeDocx(body)));
  assert.equal(r.source, 'docx');
  assert.ok(r.text.startsWith('Rent & deposit <Rs 5,000> \u20B9 A'));
  assert.ok(r.text.includes('A\tB\nC'));
  assert.ok(r.text.includes('Cell1\tCell2\nRow2'));
  const sizes = r.layout.sizeRuns.map((x) => [r.text.slice(x.start, x.end), x.size]);
  assert.deepEqual(sizes[0], ['Rent & deposit <Rs 5,000> \u20B9 A', 9]);
  assert.deepEqual(sizes[sizes.length - 1], ['Small print here', 6]);
  assert.equal(r.layout.pageStarts, null);
  assert.ok(r.warnings.some((w) => /very short/.test(w)));
});
test('docx: headers, footers and footnotes give a warning and are not read', async () => {
  const buf = A.makeDocx(A.para(LONG), [
    { name: 'word/header1.xml', data: A.docXml(A.para('SECRET HEADER NAME')) },
    { name: 'word/footnotes.xml', data: A.docXml(A.para('footnote')) }]);
  const r = await ingestFile(A.fakeFile('a.docx', buf));
  assert.ok(r.warnings.includes('Headers, footers and footnotes are not read'));
  assert.ok(!r.text.includes('SECRET'));
  const plain = await ingestFile(A.fakeFile('a.docx', A.makeDocx(A.para(LONG))));
  assert.ok(!plain.warnings.includes('Headers, footers and footnotes are not read'));
});
test('docx: stored (method 0) entries are read', async () => {
  const buf = A.buildZip([{ name: 'word/document.xml', data: A.docXml(A.para(LONG)), method: 0 }]);
  assert.ok((await ingestFile(A.fakeFile('a.docx', buf))).text.startsWith('The tenant'));
});
test('docx: DOCTYPE, ENTITY, unknown entity, unterminated tag are CORRUPT_FILE', async () => {
  const bad = [
    A.makeDocx(A.para('x'), [], '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>'),
    A.makeDocx(A.para('x'), [], '<!ENTITY a "b">'),
    A.makeDocx(A.para('a &bogus; b')),
    A.makeDocx('<w:p><w:r><w:t>unterminated'),
    A.buildZip([{ name: 'word/document.xml', data: '<w:document><w:body><w:p><w:r><w:t>x</w:t></w:r></w:p><w:p' }]),
    A.makeDocx('<w:p><w:r><w:t>x&#xZZ;</w:t></w:r></w:p>')
  ];
  for (const b of bad) assert.equal(await code(ingestFile(A.fakeFile('a.docx', b))), 'CORRUPT_FILE');
});
test('docx: magic bytes, missing document part, garbage', async () => {
  assert.equal(await code(ingestFile(A.fakeFile('a.docx', 'not a zip at all'))), 'CORRUPT_FILE');
  assert.equal(await code(ingestFile(A.fakeFile('a.docx', A.buildZip([{ name: 'other.xml', data: 'x' }])))), 'CORRUPT_FILE');
  const truncated = A.makeDocx(A.para(LONG)).subarray(0, 40);
  assert.equal(await code(ingestFile(A.fakeFile('a.docx', truncated))), 'CORRUPT_FILE');
  assert.equal(await code(ingestFile(A.fakeFile('a.pdf', 'PK\u0003\u0004zzzz'))), 'CORRUPT_FILE');
});
test('docx: zip bomb is stopped at 20 MB while inflating', async () => {
  const big = Buffer.alloc(21 * 1024 * 1024, 0x61);
  const entry = { name: 'word/document.xml', data: big, lieSize: 100 };
  const buf = A.buildZip([entry]);
  assert.ok(buf.length < 100000);
  assert.equal(await code(ingestFile(A.fakeFile('a.docx', buf))), 'FILE_TOO_LARGE');
  // an honest size field over the cap is refused before inflating
  const honest = A.buildZip([{ name: 'word/document.xml', data: big }]);
  assert.equal(await code(ingestFile(A.fakeFile('a.docx', honest))), 'FILE_TOO_LARGE');
});
test('zip: encrypted flag and unsupported method are rejected', async () => {
  const buf = A.makeDocx(A.para(LONG));
  const entries = zip.listEntries(buf);
  assert.equal(entries[0].name, 'word/document.xml');
  await assert.rejects(zip.readEntry(buf, Object.assign({}, entries[0], { flags: 1 })), { code: 'CORRUPT_FILE' });
  await assert.rejects(zip.readEntry(buf, Object.assign({}, entries[0], { method: 12 })), { code: 'CORRUPT_FILE' });
});
test('pdf: lines assembled by y tolerance, items sorted by x, spaces by gap', () => {
  const items = [
    { str: 'Value', x: 120, y: 700.5, size: 10, width: 30 },
    { str: 'Label:', x: 50, y: 701, size: 10, width: 30 },
    { str: 'Second line', x: 50, y: 680, size: 10, width: 55 },
    { str: 'joined', x: 106, y: 680, size: 10, width: 30 },
    { str: 'apart', x: 150, y: 680, size: 10, width: 25 }
  ];
  const r = pdf.assemblePage(items.map((i) => ({ str: i.str, width: i.width, transform: [i.size, 0, 0, i.size, i.x, i.y] })));
  assert.equal(r.text, 'Label: Value\nSecond linejoined apart');
  assert.ok(r.sizeRuns.length >= 1 && r.sizeRuns.every((x) => x.size === 10));
});
test('pdf: pages joined by blank line, page starts and sizes are in T', async () => {
  const page = (txt, size) => [{ str: txt, x: 50, y: 700, size: size || 10 }];
  const lib = A.fakePdfjs({ pages: [page('Page one text is here with enough characters to count'), page('Page two text is here with enough characters to count', 6)] });
  const r = await ingestFile(A.fakeFile('a.pdf', A.PDF_BYTES), { pdfjsLib: lib });
  assert.equal(r.source, 'pdf');
  assert.ok(r.text.includes('count\n\nPage two'));
  assert.equal(r.layout.pageStarts.length, 2);
  assert.equal(r.layout.pageStarts[0], 0);
  assert.ok(r.text.slice(r.layout.pageStarts[1]).startsWith('Page two'));
  assert.deepEqual(r.layout.sizeRuns.map((x) => x.size), [10, 6]);
  assert.ok(r.text.slice(r.layout.sizeRuns[1].start).startsWith('Page two'));
});
test('pdf: more than 150 pages is rejected before any page is read', async () => {
  const lib = A.fakePdfjs({ numPages: 151, pages: [] });
  assert.equal(await code(ingestFile(A.fakeFile('a.pdf', A.PDF_BYTES), { pdfjsLib: lib })), 'TOO_MANY_PAGES');
  assert.equal(lib.calls.getPage, 0);
  const ok = A.fakePdfjs({ numPages: 150, pages: Array.from({ length: 150 }, () => [{ str: 'x'.repeat(30), x: 1, y: 1 }]) });
  assert.equal((await ingestFile(A.fakeFile('a.pdf', A.PDF_BYTES), { pdfjsLib: ok })).layout.pageStarts.length, 150);
});
test('pdf: password, scanned, corrupt, missing engine, bad magic', async () => {
  const pw = A.fakePdfjs({ openError: Object.assign(new Error('x'), { name: 'PasswordException' }) });
  assert.equal(await code(ingestFile(A.fakeFile('a.pdf', A.PDF_BYTES), { pdfjsLib: pw })), 'PDF_PASSWORD');
  const bad = A.fakePdfjs({ openError: new Error('Invalid PDF structure') });
  assert.equal(await code(ingestFile(A.fakeFile('a.pdf', A.PDF_BYTES), { pdfjsLib: bad })), 'CORRUPT_FILE');
  const scanned = A.fakePdfjs({ pages: [[{ str: 'ab', x: 1, y: 1 }], [], []] });
  assert.equal(await code(ingestFile(A.fakeFile('a.pdf', A.PDF_BYTES), { pdfjsLib: scanned })), 'NO_TEXT_LAYER');
  assert.equal(await code(ingestFile(A.fakeFile('a.pdf', A.PDF_BYTES))), 'PDF_UNAVAILABLE');
  assert.equal(await code(ingestFile(A.fakeFile('a.pdf', 'GIF89a......'), { pdfjsLib: scanned })), 'CORRUPT_FILE');
});
test('pdf: extracted text over 200,000 characters is TOO_LONG', async () => {
  const lib = A.fakePdfjs({ pages: [[{ str: 'y'.repeat(200001), x: 1, y: 1 }]] });
  assert.equal(await code(ingestFile(A.fakeFile('a.pdf', A.PDF_BYTES), { pdfjsLib: lib })), 'TOO_LONG');
});// Every string below is invented for this test.
const NOT_ENGLISH = /does not look like English/;
const langWarned = (s) => ingestText(s).warnings.some((w) => NOT_ENGLISH.test(w));
test('language notice: Hindi-script and Spanish text warn; English prose and a number-heavy English table do not', () => {
  const hindi = '\u0915\u093F\u0930\u093E\u090F\u0926\u093E\u0930 \u0939\u0930 \u092E\u0939\u0940\u0928\u0947 \u0915\u0940 \u092A\u093E\u0901\u091A \u0924\u093E\u0930\u0940\u0916 \u0924\u0915 \u0915\u093F\u0930\u093E\u092F\u093E \u0926\u0947\u0917\u093E\u0964 '.repeat(8);
  assert.ok(langWarned(hindi));
  const spanish = 'El arrendatario pagara la renta mensual antes del dia cinco de cada mes, y el propietario podra revisar el importe una vez al ano segun lo pactado entre ambas partes en este contrato. '.repeat(3);
  assert.ok(langWarned(spanish));
  assert.ok(!langWarned(LONG));
  const table = ['Item | Amount | Due', 'Rent | Rs 25,000 | 5th', 'Deposit | Rs 75,000 | at signing', 'Maintenance | Rs 2,500 | 5th', 'Late fee | Rs 500 per day | after 10th',
    'Lock-in | 11 months | from start', 'Notice | 2 months | either party', 'Escalation | 5% | each year', 'Parking | Rs 1,000 | monthly', 'Water | Rs 300 | monthly',
    'The rent and the charges in this table are payable by the tenant to the owner on or before the due date shown.'].join('\n');
  assert.ok(!langWarned(table));
  assert.ok(!langWarned('Rent is Rs 5,000.'));
});
test('short notice asks for more text and keeps the "very short" wording', () => {
  const w = ingestText('Rent is Rs 5,000.').warnings;
  assert.equal(w.length, 1);
  assert.match(w[0], /very short/);
  assert.match(w[0], /Paste more of the text/);
});
test('no language notice on the bundled samples or the dev corpus', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dirs = [path.join(__dirname, '..', 'data', 'samples'), path.join(__dirname, '..', 'eval', 'corpus', 'dev')];
  let n = 0;
  for (const d of dirs) for (const f of fs.readdirSync(d).filter((x) => x.endsWith('.txt'))) { n++; assert.ok(!langWarned(fs.readFileSync(path.join(d, f), 'utf8')), f); }
  assert.ok(n >= 9);
});