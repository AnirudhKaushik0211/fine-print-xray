'use strict';
// Fresh held-out carve for the AI features (docs/eval/AI-FEATURES-PROTOCOL.md section 6.1). Reads titles and contexts only, never a label,
// never runs the tool. Writes eval/clf/HELDOUT.json.
//   node eval/clf/carve.cjs            write HELDOUT.json (refuses when it exists)
//   node eval/clf/carve.cjs --print    print the counts without writing
const fs = require('fs');
const path = require('path');
const { sha256Text, sha256Bytes } = require('../lib/hash.cjs');
const { loadTitlesContexts } = require('./cuad-adapter.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(__dirname, 'HELDOUT.json');
const SAMPLE = path.join(ROOT, 'eval', 'external-benchmark', 'SAMPLE.json');
const SEED = 20261203;
const MIN_HELDOUT = 150;
const FOLDS = 5;
const C_DEV = 25;
const ALGORITHM = 'pool = all CUAD titles minus SAMPLE.json cuad.dev and cuad.measure. Group key: company key = title.split("_")[0].trim().toUpperCase() when the title has an underscore, else the text before the first " - " (trimmed, upper-cased), else the whole title upper-cased; documents with the same SHA-256 of context are merged into one group (union-find); a merged group is keyed by its smallest company key. Groups sorted by key then first title, Fisher-Yates shuffle (descending i) with mulberry32(seed) copied from eval/external-benchmark/select-sample.cjs. Groups enter the held-out in shuffled order until it holds at least 150 documents; the rest is the training pool. Training groups in shuffled order: group i has fold i mod 5. The first 25 training documents in shuffled order (documents of a group sorted by title) are the C dev set.';
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function companyKey(title) {
  if (title.indexOf('_') >= 0) return title.split('_')[0].trim().toUpperCase();
  const i = title.indexOf(' - ');
  return (i >= 0 ? title.slice(0, i) : title).trim().toUpperCase();
}
// docs: [{title, context}], sample: array of titles to exclude. opts: { seed, minHeldout, folds, cDev }.
function carve(docs, sampleTitles, opts) {
  const o = Object.assign({ seed: SEED, minHeldout: MIN_HELDOUT, folds: FOLDS, cDev: C_DEV }, opts || {});
  const excl = new Set(sampleTitles);
  const pool = docs.filter((d) => !excl.has(d.title)).map((d) => ({ title: d.title, key: companyKey(d.title), ctx: sha256Bytes(Buffer.from(d.context, 'utf8')), tsha: sha256Bytes(Buffer.from(d.title, 'utf8')) }));
  const parent = pool.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { const x = find(a); const y = find(b); if (x !== y) parent[Math.max(x, y)] = Math.min(x, y); };
  const byKey = {};
  const byCtx = {};
  pool.forEach((d, i) => {
    if (byKey[d.key] !== undefined) union(i, byKey[d.key]); else byKey[d.key] = i;
    if (byCtx[d.ctx] !== undefined) union(i, byCtx[d.ctx]); else byCtx[d.ctx] = i;
  });
  const groups = {};
  pool.forEach((d, i) => { const r = find(i); (groups[r] = groups[r] || []).push(d); });
  let list = Object.keys(groups).map((r) => {
    const members = groups[r].slice().sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : 0));
    const key = members.map((m) => m.key).sort()[0];
    return { key, members };
  });
  list.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : (a.members[0].title < b.members[0].title ? -1 : 1)));
  const rnd = mulberry32(o.seed);
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = list[i]; list[i] = list[j]; list[j] = t; }
  const heldout = [];
  let g = 0;
  while (g < list.length && heldout.length < o.minHeldout) { list[g].members.forEach((m) => heldout.push(m)); g++; }
  const train = [];
  const folds = {};
  const trainGroups = list.slice(g);
  trainGroups.forEach((grp, i) => grp.members.forEach((m) => { train.push(m); folds[m.title] = i % o.folds; }));
  const cDev = train.slice(0, o.cDev).map((m) => m.title);
  const rec = (m) => ({ id: m.title, sha256_of_title: m.tsha, sha256_of_context_utf8: m.ctx });
  return {
    heldout: heldout.map(rec),
    train: train.map(rec),
    folds,
    cDev,
    counts: { pool: pool.length, heldout: heldout.length, train: train.length, groups: list.length, heldoutGroups: g, trainGroups: trainGroups.length }
  };
}
function build(externalDir) {
  const docs = loadTitlesContexts(externalDir);
  const sample = JSON.parse(fs.readFileSync(SAMPLE, 'utf8'));
  const sampleTitles = sample.cuad.dev.concat(sample.cuad.measure);
  if (docs.length !== 510) throw new Error('expected 510 CUAD titles, got ' + docs.length);
  if (sampleTitles.length !== 55) throw new Error('expected 55 SAMPLE titles, got ' + sampleTitles.length);
  const missing = sampleTitles.filter((t) => !docs.some((d) => d.title === t));
  if (missing.length) throw new Error('SAMPLE titles not in CUAD: ' + missing.length);
  const c = carve(docs, sampleTitles, {});
  if (c.counts.pool !== 455) throw new Error('expected a pool of 455, got ' + c.counts.pool);
  return {
    schemaVersion: 1,
    seed: SEED,
    algorithm: ALGORITHM,
    sampleSha256: sha256Text(fs.readFileSync(SAMPLE, 'utf8')),
    counts: c.counts,
    heldout: c.heldout,
    train: c.train,
    folds: c.folds,
    cDev: c.cDev
  };
}
module.exports = { carve, companyKey, mulberry32, build, SEED, MIN_HELDOUT, ALGORITHM, OUT, SAMPLE };
if (require.main === module) {
  try {
    const out = build(require('../lib/external-dir.cjs').externalDir());
    console.log(JSON.stringify(out.counts));
    if (process.argv.includes('--print')) process.exit(0);
    if (fs.existsSync(OUT)) throw new Error('refusing to overwrite ' + path.relative(ROOT, OUT));
    fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
    console.log('wrote ' + path.relative(ROOT, OUT) + ' sha256 ' + sha256Text(fs.readFileSync(OUT, 'utf8')));
  } catch (e) { console.error(String(e && e.message || e)); process.exit(1); }
}