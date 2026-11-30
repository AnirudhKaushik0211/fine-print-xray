'use strict';
// Writes test/fixtures: the same rental text as .txt, .docx and .pdf (format equivalence), and a small-print PDF.
// Usage: node scripts/make-fixtures.cjs. Output is deterministic. All personal details are invented.
const fs = require('fs');
const path = require('path');
const A = require('../test/helpers/adversarial.cjs');
const OUT = path.resolve(__dirname, '..', 'test', 'fixtures');
const HEADER = [
  'LEAVE AND LICENCE AGREEMENT',
  '',
  'Licensor: Mr. Ramesh Iyer',
  'PAN: BNZPM2501F',
  'Phone: 9876543210',
  'Email: ramesh.iyer@example.com',
  'Licensee: Ms. Kavita Rao',
  'Aadhaar: 2345 6789 0124',
  'Address: Flat 302, Lotus Residency, MG Road, Bengaluru 560001'
];
const CLAUSES = [
  '1. The Licensee shall pay a monthly licence fee of Rs 24,000 on or before the 5th day of each month.',
  '2. The lock-in period is 11 months from the commencement date. If the Licensee vacates before the lock-in ends, the balance of the lock-in period rent shall be payable by the Licensee.',
  '3. Either party may terminate this licence by giving 2 months notice in writing.',
  '4. The Licensee has paid an interest-free security deposit of Rs 72,000 which shall be refunded within 30 days of vacating the premises, after deducting any dues.',
  '5. The licence fee shall increase by 10% every 12 months.',
  '6. Maintenance charges of Rs 2,500 per month are payable by the Licensee in addition to the licence fee.',
  '7. The Licensor may enter the premises at any time to inspect them.'
];
function wrap(s, n) {
  const words = s.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > n) { lines.push(cur); cur = w; } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
// lines: [{ text, size }] or blank strings. Returns a Buffer with an uncompressed single-font PDF.
function buildPdf(lines) {
  const perPage = 48;
  const pages = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  const objs = [];
  const add = (s) => { objs.push(s); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('PAGES');
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const kids = [];
  pages.forEach((pl) => {
    let y = 760;
    let stream = 'BT\n';
    pl.forEach((ln) => {
      const t = typeof ln === 'string' ? { text: ln, size: 11 } : ln;
      stream += '/F1 ' + t.size + ' Tf 1 0 0 1 50 ' + y + ' Tm (' + esc(t.text) + ') Tj\n';
      y -= 15;
    });
    stream += 'ET';
    const cid = add('<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream');
    const pid = add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ' + fontId + ' 0 R >> >> /Contents ' + cid + ' 0 R >>');
    kids.push(pid + ' 0 R');
  });
  objs[1] = '<< /Type /Pages /Count ' + kids.length + ' /Kids [' + kids.join(' ') + '] >>';
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  const xref = Buffer.byteLength(out);
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}
function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const txt = HEADER.concat([''], CLAUSES.flatMap((c) => [c, ''])).join('\n').trim() + '\n';
  fs.writeFileSync(path.join(OUT, 'rental-fixture.txt'), txt);
  const paras = HEADER.filter((l) => l).concat(CLAUSES);
  fs.writeFileSync(path.join(OUT, 'rental-fixture.docx'), A.makeDocx(paras.map((p) => A.para(p, 22)).join('')));
  const pdfLines = [];
  HEADER.forEach((l) => pdfLines.push(l));
  pdfLines.push('');
  CLAUSES.forEach((c) => { wrap(c, 88).forEach((l) => pdfLines.push(l)); pdfLines.push(''); });
  fs.writeFileSync(path.join(OUT, 'rental-fixture.pdf'), buildPdf(pdfLines));
  const small = [{ text: 'SERVICE AGREEMENT', size: 14 }, ''];
  CLAUSES.slice(0, 3).forEach((c) => { wrap(c, 88).forEach((l) => small.push(l)); small.push(''); });
  small.push({ text: 'Fine print: this subscription renews automatically every year at the then current price unless you cancel in writing 60 days before renewal.', size: 5 });
  fs.writeFileSync(path.join(OUT, 'small-print.pdf'), buildPdf(small));
  console.log('fixtures written to ' + OUT);
}
main();