'use strict';
// Disjointness check for the held-out carve (protocol section 6.1). Recomputes the carve from the CUAD file and asserts:
// held-out, train and SAMPLE.json share no document; no company key or context hash is shared between held-out and train;
// every recorded hash matches the data; HELDOUT.json equals a fresh carve. Runs as a pre-flight inside every runner.
//   node eval/clf/check-disjoint.cjs        exit 0 when everything holds, 1 otherwise (also when the dataset is missing)
const fs = require('fs');
const { sha256Text, sha256Bytes } = require('../lib/hash.cjs');
const { loadTitlesContexts } = require('./cuad-adapter.cjs');
const C = require('./carve.cjs');
// Pure: returns a list of problem strings (empty = ok). file = parsed HELDOUT.json, docs = [{title, context}], sampleTitles = titles.
function verify(file, docs, sampleTitles, sampleSha, opts) {
  const bad = [];
  const ids = (a) => a.map((x) => x.id);
  const H = new Set(ids(file.heldout));
  const T = new Set(ids(file.train));
  const S = new Set(sampleTitles);
  [...H].forEach((i) => { if (T.has(i)) bad.push('held-out and train share ' + i); if (S.has(i)) bad.push('held-out and SAMPLE share ' + i); });
  [...T].forEach((i) => { if (S.has(i)) bad.push('train and SAMPLE share ' + i); });
  if (H.size !== file.heldout.length) bad.push('duplicate ids in held-out');
  if (T.size !== file.train.length) bad.push('duplicate ids in train');
  const byTitle = {};
  docs.forEach((d) => { byTitle[d.title] = d; });
  file.heldout.concat(file.train).forEach((r) => {
    const d = byTitle[r.id];
    if (!d) { bad.push('id not in CUAD: ' + r.id); return; }
    if (sha256Bytes(Buffer.from(d.title, 'utf8')) !== r.sha256_of_title) bad.push('title hash differs: ' + r.id);
    if (sha256Bytes(Buffer.from(d.context, 'utf8')) !== r.sha256_of_context_utf8) bad.push('context hash differs: ' + r.id);
  });
  const keysT = new Set(file.train.map((r) => C.companyKey(r.id)));
  const ctxT = new Set(file.train.map((r) => r.sha256_of_context_utf8));
  file.heldout.forEach((r) => {
    if (keysT.has(C.companyKey(r.id))) bad.push('company key shared across held-out and train: ' + C.companyKey(r.id));
    if (ctxT.has(r.sha256_of_context_utf8)) bad.push('context hash shared across held-out and train: ' + r.id);
  });
  if (sampleSha !== undefined && file.sampleSha256 !== sampleSha) bad.push('SAMPLE.json hash differs from the carve');
  const fresh = C.carve(docs, sampleTitles, opts || {});
  if (JSON.stringify(ids(fresh.heldout)) !== JSON.stringify(ids(file.heldout)) || JSON.stringify(ids(fresh.train)) !== JSON.stringify(ids(file.train))) bad.push('HELDOUT.json differs from a fresh carve');
  if (JSON.stringify(fresh.folds) !== JSON.stringify(file.folds) || JSON.stringify(fresh.cDev) !== JSON.stringify(file.cDev)) bad.push('folds or cDev differ from a fresh carve');
  return bad;
}
function checkAll() {
  const docs = loadTitlesContexts(require('../lib/external-dir.cjs').externalDir());
  const sample = JSON.parse(fs.readFileSync(C.SAMPLE, 'utf8'));
  const file = JSON.parse(fs.readFileSync(C.OUT, 'utf8'));
  return verify(file, docs, sample.cuad.dev.concat(sample.cuad.measure), sha256Text(fs.readFileSync(C.SAMPLE, 'utf8')));
}
module.exports = { verify, checkAll };
if (require.main === module) {
  try {
    const bad = checkAll();
    if (bad.length) { bad.slice(0, 20).forEach((b) => console.error('FAIL ' + b)); process.exit(1); }
    console.log('check-disjoint: ok');
  } catch (e) { console.error(String(e && e.message || e)); process.exit(1); }
}