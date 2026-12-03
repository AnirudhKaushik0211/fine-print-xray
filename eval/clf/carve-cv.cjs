'use strict';
// Fixed 5-fold split of the 305 run-1 TRAINING documents for run 2 of feature A (docs/eval/GATES.md AMENDMENT 8).
// Reads gold PRESENCE of the eight mapped items for training documents only (for stratification). Never reads a run-1 held-out
// document's labels, never SAMPLE.json documents, never trains or scores anything.
//   node eval/clf/carve-cv.cjs            write eval/clf/CV-FOLDS-V2.json (refuses when it exists)
//   node eval/clf/carve-cv.cjs --print    print the per-fold counts without writing
const fs = require('fs');
const path = require('path');
const { sha256Text } = require('../lib/hash.cjs');
const { loadDocs } = require('./cuad-adapter.cjs');
const C = require('./carve.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(__dirname, 'CV-FOLDS-V2.json');
const SEED = 20261204;
const FOLDS = 5;
const ALGORITHM = 'Documents = the 305 training ids of eval/clf/HELDOUT.json. Groups = the same union-find as eval/clf/carve.cjs (same company key, or same SHA-256 of context), so a company or a duplicated text never spans two folds. Groups are shuffled (Fisher-Yates, descending i, mulberry32(seed)) then stably sorted by size descending. Strata = document count plus the gold-present count of each of the eight mapped items. Each group goes to the fold whose cost is lowest, cost(f) = sum over strata s of (count_f[s] + group[s]) / total[s] (ties: lowest fold number). Gold presence of training documents is the only label read.';
function build(docs, trainRecs, opts) {
  const o = Object.assign({ seed: SEED, folds: FOLDS }, opts || {});
  const pool = trainRecs.map((r) => ({ id: r.id, key: C.companyKey(r.id), ctx: r.sha256_of_context_utf8 }));
  const parent = pool.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const union = (a, b) => { const x = find(a); const y = find(b); if (x !== y) parent[Math.max(x, y)] = Math.min(x, y); };
  const byKey = {}; const byCtx = {};
  pool.forEach((d, i) => {
    if (byKey[d.key] !== undefined) union(i, byKey[d.key]); else byKey[d.key] = i;
    if (byCtx[d.ctx] !== undefined) union(i, byCtx[d.ctx]); else byCtx[d.ctx] = i;
  });
  const groups = {};
  pool.forEach((d, i) => { const r = find(i); (groups[r] = groups[r] || []).push(d); });
  let list = Object.keys(groups).map((r) => {
    const members = groups[r].slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { key: members.map((m) => m.key).sort()[0], members };
  });
  list.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : (a.members[0].id < b.members[0].id ? -1 : 1)));
  const rnd = C.mulberry32(o.seed);
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = list[i]; list[i] = list[j]; list[j] = t; }
  list = list.map((g, i) => ({ g, i })).sort((a, b) => (b.g.members.length - a.g.members.length) || (a.i - b.i)).map((x) => x.g);
  const byId = {};
  docs.forEach((d) => { byId[d.id] = d; });
  const strata = (d) => [1].concat(d.units.map((u) => (u.goldPresent ? 1 : 0)));
  const nS = strata(docs[0]).length;
  const total = new Array(nS).fill(0);
  docs.forEach((d) => strata(d).forEach((v, s) => { total[s] += v; }));
  const cnt = []; for (let f = 0; f < o.folds; f++) cnt.push(new Array(nS).fill(0));
  const members = []; for (let f = 0; f < o.folds; f++) members.push([]);
  list.forEach((grp) => {
    const add = new Array(nS).fill(0);
    grp.members.forEach((m) => strata(byId[m.id]).forEach((v, s) => { add[s] += v; }));
    let best = -1; let bestCost = Infinity;
    for (let f = 0; f < o.folds; f++) {
      let cost = 0;
      for (let s = 0; s < nS; s++) if (total[s]) cost += (cnt[f][s] + add[s]) / total[s];
      if (cost < bestCost - 1e-12) { bestCost = cost; best = f; }
    }
    for (let s = 0; s < nS; s++) cnt[best][s] += add[s];
    grp.members.forEach((m) => members[best].push(m));
  });
  return { members, cnt, total };
}
function make() {
  const heldout = JSON.parse(fs.readFileSync(C.OUT, 'utf8'));
  const docs = loadDocs(require('../lib/external-dir.cjs').externalDir(), heldout.train.map((r) => r.id));
  if (docs.length !== 305 || heldout.train.length !== 305) throw new Error('expected 305 training documents');
  docs.sort((a, b) => (a.id < b.id ? -1 : 1));
  const r = build(docs, heldout.train, {});
  const unitNames = docs[0].units.map((u) => u.docType + '.' + u.itemId);
  const rec = {};
  heldout.train.forEach((x) => { rec[x.id] = x; });
  const folds = r.members.map((ms, f) => ({
    fold: f,
    documents: ms.length,
    goldPresentByItem: Object.fromEntries(unitNames.map((n, i) => [n, r.cnt[f][i + 1]])),
    ids: ms.map((m) => m.id).sort().map((id) => ({ id, sha256_of_context_utf8: rec[id].sha256_of_context_utf8 }))
  }));
  return {
    schemaVersion: 1,
    purpose: 'Run 2 of feature A, nested cross-validation on the training documents only (docs/eval/GATES.md AMENDMENT 8).',
    seed: SEED,
    algorithm: ALGORITHM,
    heldoutFileSha256: sha256Text(fs.readFileSync(C.OUT, 'utf8')),
    counts: { documents: 305, folds: FOLDS, perFold: folds.map((f) => f.documents) },
    totalGoldPresentByItem: Object.fromEntries(unitNames.map((n, i) => [n, r.total[i + 1]])),
    folds
  };
}
module.exports = { build, make, SEED, FOLDS, OUT, ALGORITHM };
if (require.main === module) {
  try {
    const out = make();
    console.log(JSON.stringify(out.counts) + ' ' + JSON.stringify(out.folds.map((f) => f.goldPresentByItem)));
    if (process.argv.includes('--print')) process.exit(0);
    if (fs.existsSync(OUT)) throw new Error('refusing to overwrite ' + path.relative(ROOT, OUT));
    fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
    console.log('wrote ' + path.relative(ROOT, OUT) + ' sha256 ' + sha256Text(fs.readFileSync(OUT, 'utf8')));
  } catch (e) { console.error(String(e && e.message || e)); process.exit(1); }
}
