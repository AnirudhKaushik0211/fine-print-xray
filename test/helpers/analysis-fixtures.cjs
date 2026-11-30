'use strict';
// Shared fixtures for analysis tests: loaded data, deterministic fake embedders, synthetic sample texts.
const fs = require('node:fs');
const path = require('node:path');
const C = require('../../js/analysis/checklist.js');
const { ADVERSARIAL } = require('./adversarial.cjs');
const DATA = path.join(__dirname, '..', '..', 'data');
function readJson(rel) { return JSON.parse(fs.readFileSync(path.join(DATA, rel), 'utf8')); }
function loadChecklists() {
  const out = {};
  for (const f of fs.readdirSync(path.join(DATA, 'checklists')).filter((x) => x.endsWith('.json'))) {
    out[f.replace('.json', '')] = readJson('checklists/' + f);
  }
  return C.loadAll(out, { adversarial: ADVERSARIAL });
}
const checklists = loadChecklists();
const doctypes = readJson('doctypes.json');
const params = readJson('model-params.json');
// Deterministic bag-of-words embedder: hashed word counts, L2-normalised. Words of 4+ letters only.
function bowVec(text, dim) {
  const v = new Float32Array(dim);
  for (const w of String(text).toLowerCase().match(/[a-z]{4,}/g) || []) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i++) { h ^= w.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    v[h % dim] += 1;
  }
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return v.map((x) => x / n);
}
function bowEmbedder(opts) {
  const o = opts || {};
  return { status: o.status || 'ready', reason: o.reason, calls: 0, async embed(texts) { this.calls++; return texts.map((t) => bowVec(t, 256)); } };
}
// Hand-set vectors: map from exact text to array; unknown texts get a zero-ish orthogonal vector.
function mapEmbedder(map, dim) {
  const d = dim || 4;
  return { status: 'ready', async embed(texts) { return texts.map((t) => Float32Array.from(map[t] || new Array(d).fill(0).map((_, i) => (i === d - 1 ? 1 : 0)))); } };
}
const RENTAL = [
  'LEAVE AND LICENCE AGREEMENT',
  'This agreement is made between [NAME_1] (the Licensor) and [NAME_2] (the Licensee) for the flat at [ADDRESS_1].',
  '1. The Licensee shall pay a monthly licence fee of Rs 14,400 on or before the 5th day of each month.',
  '2. The lock-in period is 11 months from the commencement date. If the Licensee vacates before the lock-in ends, the balance of the lock-in period rent shall be payable.',
  '3. Either party may terminate this licence by giving 2 months notice in writing.',
  '4. The Licensee has paid a security deposit of Rs 43,200 which shall be refunded within 30 days of vacating the premises.',
  '5. The rent shall increase by 5% every 12 months.',
  '6. Maintenance charges of Rs 1,500 per month are payable by the Licensee.',
  '7. The Licensor may enter the premises with prior notice to inspect them.'
].join('\n\n');
const LOAN = [
  'PERSONAL LOAN AGREEMENT',
  '1. The Lender sanctions a loan amount of Rs 28,000 to the Borrower, repayable in 6 equal monthly instalments of Rs 4,667.',
  '2. A processing fee of Rs 1,180 is deducted from the amount before disbursal.',
  '3. Interest is charged at 12% per annum on a reducing balance.',
  '4. Prepayment or foreclosure of the loan attracts a charge of 4% of the outstanding principal.',
  '5. Penal interest of 2% per month applies on overdue instalments.',
  '6. Instalments will be collected through an auto-debit mandate.'
].join('\n\n');
module.exports = { checklists, doctypes, params, bowEmbedder, mapEmbedder, bowVec, RENTAL, LOAN, readJson };
