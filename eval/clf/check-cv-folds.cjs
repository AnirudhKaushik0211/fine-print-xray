'use strict';
// Disjointness and integrity check for the run-2 fold file (docs/eval/GATES.md AMENDMENT 8).
// Asserts: the five folds partition exactly the 305 training ids of HELDOUT.json; no id of the run-1 held-out set (150) or of
// SAMPLE.json (all datasets) appears; no company key or context hash is shared across two folds; context hashes match the data;
// the file equals a fresh carve with the recorded seed.
//   node eval/clf/check-cv-folds.cjs        exit 0 when everything holds
const fs = require('fs');
const path = require('path');
const { sha256Text, sha256Bytes } = require('../lib/hash.cjs');
const { loadTitlesContexts } = require('./cuad-adapter.cjs');
const C = require('./carve.cjs');
const V = require('./carve-cv.cjs');
function sampleIds(sample) {
  const out = new Set();
  (function walk(x) {
    if (typeof x === 'string') out.add(x);
    else if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') Object.keys(x).forEach((k) => walk(x[k]));
  })(sample);
  return out;
}
function verify(file, heldout, sample, docs) {
  const bad = [];
  const all = [];
  file.folds.forEach((f) => f.ids.forEach((r) => all.push({ id: r.id, fold: f.fold, ctx: r.sha256_of_context_utf8 })));
  const ids = all.map((a) => a.id);
  if (new Set(ids).size !== ids.length) bad.push('an id appears in two folds or twice');
  const T = heldout.train.map((r) => r.id).sort();
  if (JSON.stringify(ids.slice().sort()) !== JSON.stringify(T)) bad.push('folds do not equal the 305 training ids');
  const H = new Set(heldout.heldout.map((r) => r.id));
  const S = sampleIds(sample);
  ids.forEach((i) => { if (H.has(i)) bad.push('run-1 held-out id in folds: ' + i); if (S.has(i)) bad.push('SAMPLE.json id in folds: ' + i); });
  const keyFold = {}; const ctxFold = {};
  all.forEach((a) => {
    const k = C.companyKey(a.id);
    if (keyFold[k] !== undefined && keyFold[k] !== a.fold) bad.push('company key spans folds: ' + k);
    keyFold[k] = a.fold;
    if (ctxFold[a.ctx] !== undefined && ctxFold[a.ctx] !== a.fold) bad.push('context hash spans folds: ' + a.id);
    ctxFold[a.ctx] = a.fold;
  });
  const byTitle = {};
  docs.forEach((d) => { byTitle[d.title] = d; });
  all.forEach((a) => {
    const d = byTitle[a.id];
    if (!d) bad.push('id not in CUAD: ' + a.id);
    else if (sha256Bytes(Buffer.from(d.context, 'utf8')) !== a.ctx) bad.push('context hash differs: ' + a.id);
  });
  if (file.seed !== V.SEED || file.counts.folds !== V.FOLDS) bad.push('seed or fold count differs from carve-cv.cjs');
  if (file.heldoutFileSha256 !== sha256Text(fs.readFileSync(C.OUT, 'utf8'))) bad.push('HELDOUT.json hash differs from the one recorded');
  const fresh = V.make();
  if (JSON.stringify(fresh) !== JSON.stringify(file)) bad.push('CV-FOLDS-V2.json differs from a fresh carve');
  return bad;
}
function checkAll() {
  const docs = loadTitlesContexts(require('../lib/external-dir.cjs').externalDir());
  const file = JSON.parse(fs.readFileSync(V.OUT, 'utf8'));
  const heldout = JSON.parse(fs.readFileSync(C.OUT, 'utf8'));
  const sample = JSON.parse(fs.readFileSync(C.SAMPLE, 'utf8'));
  return { bad: verify(file, heldout, sample, docs), folds: file.counts.perFold, sampleIds: sampleIds(sample).size, heldout: heldout.heldout.length };
}
module.exports = { verify, checkAll, sampleIds };
if (require.main === module) {
  try {
    const r = checkAll();
    if (r.bad.length) { r.bad.slice(0, 20).forEach((b) => console.error('FAIL ' + b)); process.exit(1); }
    console.log('check-cv-folds: ok; folds ' + r.folds.join('/') + '; intersection with run-1 held-out (' + r.heldout + ') = 0; with SAMPLE.json strings (' + r.sampleIds + ') = 0');
  } catch (e) { console.error(String(e && e.message || e)); process.exit(1); }
}
