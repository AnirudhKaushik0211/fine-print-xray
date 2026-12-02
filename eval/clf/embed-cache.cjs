'use strict';
// Embedding cache for the classifier (docs/eval/AI-FEATURES-PROTOCOL.md section 6.3). Vectors come from the shipping runtime (headless browser,
// WASM q8, eval/runtime.cjs openRuntime('browser')) and are stored as raw Float32 files keyed by sha256(clause text) under
// <external dir>/clf-cache/ (git-ignored). The same cache serves training and the held-out run.
//   node eval/clf/embed-cache.cjs --train      embed the training documents (reads only train ids), writes eval/clf/out/train-set.json
// Timing guard: the first 20 training documents are embedded first. If the projected time for all training documents exceeds 4 hours the
// training set becomes the first 200 training documents in shuffled order (the order stored in HELDOUT.json). Held-out is never reduced.
const fs = require('fs');
const path = require('path');
const { sha256Bytes } = require('../lib/hash.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(__dirname, 'out');
const DIM = 384;
const GUARD_DOCS = 20;
const GUARD_HOURS = 4;
const REDUCED_DOCS = 200;
const redaction = require('../../js/pii/redaction.js');
const segment = require('../../js/analysis/segment.js');
const MIN_LETTERS = 25;
function letters(s) { const m = s.match(/[A-Za-z]/g); return m ? m.length : 0; }
function keyOf(text) { return sha256Bytes(Buffer.from(text, 'utf8')); }
function cacheDir(externalDir) { return path.join(externalDir, 'clf-cache'); }
function fileFor(dir, key) { return path.join(dir, key.slice(0, 2), key + '.f32'); }
function readVec(dir, key) {
  const f = fileFor(dir, key);
  if (!fs.existsSync(f)) return null;
  const b = fs.readFileSync(f);
  if (b.length !== DIM * 4) throw new Error('bad cache file: ' + f);
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}
function writeVec(dir, key, vec) {
  const f = fileFor(dir, key);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f + '.tmp', Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength));
  fs.renameSync(f + '.tmp', f);
}
// The shipping clause set for one document: redaction, segment.segment, limitForEmbedding (first 1500), at least 25 letters.
// Returns { rdoc, set, usable: [{ id, start, end, text }] } where start/end are offsets in the redacted text R.
function prepareDoc(text) {
  const set = redaction.buildRedactionSet(text);
  if (set.redactionFailed) throw new Error('redaction failed');
  const rdoc = redaction.applyRedactions(set);
  const limited = segment.limitForEmbedding(segment.segment(rdoc.text));
  const usable = limited.clauses.filter((c) => letters(rdoc.text.slice(c.start, c.end)) >= MIN_LETTERS)
    .map((c) => ({ id: c.id, start: c.start, end: c.end, text: rdoc.text.slice(c.start, c.end) }));
  return { rdoc, set, usable };
}
// Vectors for texts, in order. Missing ones are embedded with `embedder` (and stored); with no embedder a miss throws CACHE_MISS.
async function vectorsFor(texts, dir, embedder, onBatch) {
  const keys = texts.map(keyOf);
  const got = new Map();
  const need = [];
  const seen = new Set();
  keys.forEach((k, i) => {
    if (got.has(k) || seen.has(k)) return;
    const v = readVec(dir, k);
    if (v) got.set(k, v); else { seen.add(k); need.push(i); }
  });
  if (need.length && !embedder) { const e = new Error('CACHE_MISS: ' + need.length + ' clause vectors are not cached'); e.code = 'CACHE_MISS'; throw e; }
  const BATCH = 96;
  for (let i = 0; i < need.length; i += BATCH) {
    const idx = need.slice(i, i + BATCH);
    const vs = await embedder.embed(idx.map((j) => texts[j]));
    idx.forEach((j, n) => { writeVec(dir, keys[j], vs[n]); got.set(keys[j], vs[n]); });
    if (onBatch) onBatch(idx.length);
  }
  return keys.map((k) => got.get(k));
}
function loadTrainSet() {
  const heldout = JSON.parse(fs.readFileSync(path.join(__dirname, 'HELDOUT.json'), 'utf8'));
  const f = path.join(OUT_DIR, 'train-set.json');
  const set = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
  return { heldout, set };
}
async function main() {
  if (process.argv.indexOf('--train') < 0) { console.error('usage: --train'); process.exit(2); }
  const { externalDir } = require('../lib/external-dir.cjs');
  const { loadDocs } = require('./cuad-adapter.cjs');
  const { openRuntime } = require('../runtime.cjs');
  const ext = externalDir();
  const dir = cacheDir(ext);
  const heldout = JSON.parse(fs.readFileSync(path.join(__dirname, 'HELDOUT.json'), 'utf8'));
  const ids = heldout.train.map((r) => r.id); // training documents only; held-out ids are never passed to the loader
  const docs = loadDocs(ext, ids);
  const byId = {};
  docs.forEach((d) => { byId[d.id] = d; });
  const rt = await openRuntime('browser');
  let chosen = ids;
  let guard = null;
  try {
    let done = 0;
    let clauses = 0;
    let embedded = 0;
    const t0 = Date.now();
    const doOne = async (id) => {
      const p = prepareDoc(byId[id].text);
      clauses += p.usable.length;
      await vectorsFor(p.usable.map((c) => c.text), dir, rt.embedder, (n) => { embedded += n; });
      done++;
    };
    for (const id of ids.slice(0, GUARD_DOCS)) await doOne(id);
    const secs = (Date.now() - t0) / 1000;
    const avgClauses = clauses / GUARD_DOCS;
    // Rate from clauses that were really embedded (cache hits cost nothing); with no new clause the projection is zero.
    const rate = embedded > 0 ? embedded / secs : null;
    const totalClauses = avgClauses * ids.length;
    const projectedHours = rate ? totalClauses / rate / 3600 : 0;
    guard = { guardDocs: GUARD_DOCS, secondsForGuardDocs: Math.round(secs), embeddedInGuard: embedded, avgClausesPerDoc: Math.round(avgClauses), projectedHoursAllTrain: Math.round(projectedHours * 100) / 100, limitHours: GUARD_HOURS };
    console.log('timing guard ' + JSON.stringify(guard));
    chosen = projectionRule(projectedHours, ids);
    if (chosen.length < ids.length) {
      guard.reduced = true;
      console.log('projection exceeds ' + GUARD_HOURS + ' h: training set reduced to the first ' + REDUCED_DOCS + ' training documents');
    } else guard.reduced = false;
    for (const id of chosen.slice(GUARD_DOCS)) {
      await doOne(id);
      if (done % 10 === 0) console.log('docs ' + done + '/' + chosen.length + ' clauses ' + clauses + ' elapsed ' + Math.round((Date.now() - t0) / 60000) + ' min');
    }
  } finally { await rt.close(); }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'train-set.json'), JSON.stringify({ schemaVersion: 1, docs: chosen, guard }, null, 1));
  console.log('train-set.json written: ' + chosen.length + ' documents');
}
module.exports = { keyOf, cacheDir, readVec, writeVec, prepareDoc, vectorsFor, loadTrainSet, DIM, GUARD_DOCS, GUARD_HOURS, REDUCED_DOCS, projectionRule };
// The 200-document rule as a pure function (tested): the projection is in hours.
function projectionRule(projectedHours, ids) { return projectedHours > GUARD_HOURS ? ids.slice(0, REDUCED_DOCS) : ids; }
if (require.main === module) main().catch((e) => { console.error('ERROR: ' + (e && e.stack || e)); process.exit(1); });
