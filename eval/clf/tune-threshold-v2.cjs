'use strict';
// Threshold tuning for feature A run 2 (docs/eval/GATES.md AMENDMENT 8, "Procedure (nested)" steps 1 to 3, and the verbatim selection rule).
// Reads ONLY the 305 training documents of eval/clf/CV-FOLDS-V2.json. It never loads a run-1 held-out document, a SAMPLE.json document, or scores an outer test fold.
//   node eval/clf/tune-threshold-v2.cjs --run     writes eval/clf/results/clf-cv2-dev.json, eval/clf/CV2-FROZEN.json, eval/clf/cv2-models/fold-<k>.json (exclusive; refuses a second run)
// For each outer fold k: fit the four enabled heads on the other four folds (lambda 0.001); dev scores for the four dev folds come from inner
// 4-fold CV (leave one dev fold out, fit on the other three); choose the thresholds by the amendment's rule on those dev units only.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
const { sha256Text, sha256File } = require('../lib/hash.cjs');
const T = require('./training.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const RESULTS = path.join(__dirname, 'results', 'clf-cv2-dev.json');
const FROZEN = path.join(__dirname, 'CV2-FROZEN.json');
const MODELS_DIR = path.join(__dirname, 'cv2-models');
const FOLDS_FILE = path.join(__dirname, 'CV-FOLDS-V2.json');
const ENABLED = ['term_and_start', 'auto_renewal', 'liability_cap', 'arbitration_jurisdiction']; // head order of the amendment
const LAMBDA = 0.001;
const MAX_DROP = 0.03;
const EPS = 1e-12;
const GRID = T.GRID; // 0.05 .. 0.95
const OPTIONS = GRID.concat([null]); // null = off
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const thr100 = (o) => (o === null ? 100 : Math.round(o * 100)); // off counts as 1.00

// The selection rule, verbatim. units: [{ head, goldPresent, rulesDetected, score|null }] over ALL eight items of the development documents.
// Returns { choice: [threshold|null per ENABLED head], metrics, feasibleCount, candidates }.
function selectThresholds(units) {
  let G = 0; let rDet = 0; let rTP = 0;
  units.forEach((u) => { if (u.goldPresent) G++; if (u.rulesDetected) { rDet++; if (u.goldPresent) rTP++; } });
  // per head, per option: model-added detections (tp, all). Additive over heads because a unit belongs to exactly one head.
  const add = ENABLED.map((h) => OPTIONS.map((o) => {
    let all = 0; let tp = 0;
    if (o !== null) units.forEach((u) => { if (u.head === h && !u.rulesDetected && u.score !== null && u.score >= o) { all++; if (u.goldPresent) tp++; } });
    return { all, tp };
  }));
  const rulesPrec = rDet ? rTP / rDet : null;
  let best = null; let feasibleCount = 0; let n = 0;
  const idx = [0, 0, 0, 0];
  for (idx[0] = 0; idx[0] < OPTIONS.length; idx[0]++) for (idx[1] = 0; idx[1] < OPTIONS.length; idx[1]++) for (idx[2] = 0; idx[2] < OPTIONS.length; idx[2]++) for (idx[3] = 0; idx[3] < OPTIONS.length; idx[3]++) {
    n++;
    let all = 0; let tp = 0; let sum = 0;
    const vec = [];
    for (let h = 0; h < 4; h++) { const a = add[h][idx[h]]; all += a.all; tp += a.tp; sum += thr100(OPTIONS[idx[h]]); vec.push(thr100(OPTIONS[idx[h]])); }
    const clfPrec = (rDet + all) ? (rTP + tp) / (rDet + all) : null;
    if (clfPrec === null || rulesPrec === null) { if (all === 0) { /* nothing detected at all: treat as feasible with zero drop */ } else continue; }
    const drop = clfPrec === null ? 0 : clfPrec - rulesPrec;
    if (!(drop >= -MAX_DROP - EPS)) continue; // EPS only absorbs binary floating point error at the boundary
    feasibleCount++;
    const cand = { tpAdd: tp, lift: G ? tp / G : 0, clfPrec: clfPrec === null ? 0 : clfPrec, sum, vec, all, idx: idx.slice() };
    if (best === null) { best = cand; continue; }
    const dl = cand.lift - best.lift;
    let better;
    if (Math.abs(dl) > EPS) better = dl > 0;
    else {
      const dp = cand.clfPrec - best.clfPrec;
      if (Math.abs(dp) > EPS) better = dp > 0;
      else if (cand.sum !== best.sum) better = cand.sum > best.sum;
      else {
        better = false;
        for (let h = 0; h < 4; h++) if (cand.vec[h] !== best.vec[h]) { better = cand.vec[h] > best.vec[h]; break; }
      }
    }
    if (better) best = cand;
  }
  const choice = best.idx.map((i) => OPTIONS[i]);
  const rulesRecall = G ? rTP / G : null;
  const recall = G ? (rTP + best.tpAdd) / G : null;
  const clfPrec = (rDet + best.all) ? (rTP + best.tpAdd) / (rDet + best.all) : null;
  return {
    choice, feasibleCount, candidates: n,
    metrics: { units: units.length, goldPresentUnits: G, rulesDetections: rDet, rulesTrueDetections: rTP, modelAddedDetections: best.all, modelAddedTrue: best.tpAdd,
      rulesOnlyPrecision: rulesPrec, classifierPrecision: clfPrec, precisionChange: clfPrec - rulesPrec, rulesOnlyRecall: rulesRecall, classifierRecall: recall, recallLift: recall - rulesRecall }
  };
}

function poolFitter(shared, threads) {
  const workers = []; const queue = []; const waiting = new Map(); let nextId = 1;
  function pump() { for (const w of workers) { if (w.busy || !queue.length) continue; const job = queue.shift(); w.busy = true; w.postMessage(job); } }
  for (let i = 0; i < threads; i++) {
    const w = new Worker(path.join(__dirname, 'tune-worker.cjs'), { workerData: shared });
    w.busy = false;
    w.on('message', (m) => { const cb = waiting.get(m.id); waiting.delete(m.id); w.busy = false; cb({ w: m.w, b: m.b }); pump(); });
    w.on('error', (e) => { console.error('worker error: ' + e.message); process.exit(1); });
    workers.push(w);
  }
  const fit = (key, lambda, excludeFolds) => new Promise((resolve) => { const id = nextId++; waiting.set(id, resolve); queue.push({ id, key, lambda, excludeFolds }); pump(); });
  fit.close = () => Promise.all(workers.map((w) => w.terminate()));
  return fit;
}

async function main() {
  if (process.argv.indexOf('--run') < 0) { console.error('usage: node eval/clf/tune-threshold-v2.cjs --run'); process.exit(2); }
  [RESULTS, FROZEN, MODELS_DIR].forEach((f) => { if (fs.existsSync(f)) { console.error('REFUSED: ' + path.relative(ROOT, f) + ' exists; the tuning runs once'); process.exit(1); } });
  const { externalDir } = require('../lib/external-dir.cjs');
  const { loadDocs, CUAD_MAP, mappingHash } = require('./cuad-adapter.cjs');
  const E = require('./embed-cache.cjs');
  const { buildDataset } = require('./train.cjs');
  const redaction = require('../../js/pii/redaction.js');
  const checklistLib = require('../../js/analysis/checklist.js');
  const pipeline = require('../../js/analysis/pipeline.js');
  const foldsFile = readJson(FOLDS_FILE);
  const heldout = readJson(path.join(__dirname, 'HELDOUT.json'));
  const trainIds = new Set(heldout.train.map((r) => r.id));
  const heldIds = new Set(heldout.heldout.map((r) => r.id));
  const folds = {}; const order = [];
  foldsFile.folds.forEach((f) => f.ids.forEach((r) => { folds[r.id] = f.fold; order.push(r.id); }));
  if (order.length !== 305 || !order.every((id) => trainIds.has(id) && !heldIds.has(id))) throw new Error('fold ids are not exactly training ids');
  const K = foldsFile.folds.length;
  const ext = externalDir();
  const docs = loadDocs(ext, order);
  if (docs.length !== 305) throw new Error('training documents missing from CUAD');
  docs.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const cl = {};
  fs.readdirSync(path.join(ROOT, 'data', 'checklists')).filter((f) => f.endsWith('.json')).forEach((f) => { cl[f.replace('.json', '')] = readJson(path.join(ROOT, 'data', 'checklists', f)); });
  const shipping = { checklists: checklistLib.loadAll(cl, {}), doctypes: readJson(path.join(ROOT, 'data', 'doctypes.json')), params: readJson(path.join(ROOT, 'data', 'model-params.json')) };
  const cache = E.cacheDir(ext);
  // Rules-only detections exactly as the scoring step's rules-only mode sees them (full pipeline, no embedder, no classifier).
  async function ruleItemsOf(rtext, dt) {
    const res = await pipeline.run({ redactedDoc: rtext, checklists: shipping.checklists, doctypes: shipping.doctypes, params: shipping.params, user: {}, embedder: null, classifier: null, runId: 1, docTypeOverride: dt });
    const out = {};
    (res.findings || []).forEach((f) => { out[f.itemId] = true; });
    return out;
  }
  const t0 = Date.now();
  const built = await buildDataset(docs, folds, CUAD_MAP, E.prepareDoc, redaction, (texts) => E.vectorsFor(texts, cache, null), ruleItemsOf);
  console.log('dataset: ' + JSON.stringify(built.stats) + ' in ' + Math.round((Date.now() - t0) / 1000) + ' s');
  const { X, d, n, docOf } = built.data;
  const headByKey = {}; built.heads.forEach((h) => { headByKey[h.key] = h; });
  const rowsOfDoc = docs.map(() => []);
  for (let r = 0; r < n; r++) rowsOfDoc[docOf[r]].push(r);
  const docFold = docs.map((doc) => folds[doc.id]);
  const fit = poolFitter(built.shared, Math.max(1, Math.min(12, os.cpus().length - 2)));
  const maxP = (di, mdl) => { let m = 0; rowsOfDoc[di].forEach((r) => { const p = T.probRow(X, r, d, mdl.w, mdl.b); if (p > m) m = p; }); return m; };
  const t1 = Date.now();
  const perFold = [];
  const frozenFolds = [];
  fs.mkdirSync(path.dirname(RESULTS), { recursive: true });
  for (let k = 0; k < K; k++) {
    const devFolds = []; for (let f = 0; f < K; f++) if (f !== k) devFolds.push(f);
    // outer models (fit on the four development folds) and inner models (leave one development fold out as well)
    const outer = {}; const inner = {};
    const jobs = [];
    ENABLED.forEach((item) => {
      const key = 'vendor.' + item;
      jobs.push(fit(key, LAMBDA, [k]).then((m) => { outer[item] = m; }));
      inner[item] = {};
      devFolds.forEach((j) => jobs.push(fit(key, LAMBDA, [k, j]).then((m) => { inner[item][j] = m; })));
    });
    await Promise.all(jobs);
    // development units: every unit (all eight items) of every document in the four development folds
    const units = [];
    built.heads.forEach((h) => {
      const item = h.key.split('.')[1];
      const enabled = ENABLED.indexOf(item) >= 0;
      docs.forEach((doc, di) => {
        if (docFold[di] === k) return;
        const info = h.docs[di];
        units.push({ head: enabled ? item : null, key: h.key, doc: doc.id, goldPresent: info.goldPresent, rulesDetected: info.rulesDetected, score: enabled ? maxP(di, inner[item][docFold[di]]) : null });
      });
    });
    const sel = selectThresholds(units);
    const thresholds = {}; ENABLED.forEach((item, i) => { thresholds[item] = sel.choice[i]; });
    const heads = {};
    ENABLED.forEach((item) => { if (thresholds[item] !== null) heads['vendor.' + item] = { tau: thresholds[item], bias: outer[item].b, w: outer[item].w }; });
    const modelObj = { schemaVersion: 1, modelSha256: shipping.params.modelSha256, trainedOn: sha256File(FOLDS_FILE), outerFold: k, heads };
    const modelText = JSON.stringify(modelObj);
    perFold.push({ outerFold: k, devFolds, devDocuments: docs.filter((_, di) => docFold[di] !== k).length, thresholds, offHeads: ENABLED.filter((i) => thresholds[i] === null),
      candidates: sel.candidates, feasibleCandidates: sel.feasibleCount, devMetrics: sel.metrics, modelSha256: sha256Text(modelText) });
    frozenFolds.push({ outerFold: k, thresholds, modelFile: 'eval/clf/cv2-models/fold-' + k + '.json', modelSha256: sha256Text(modelText) });
    fs.mkdirSync(MODELS_DIR, { recursive: true });
    fs.writeFileSync(path.join(MODELS_DIR, 'fold-' + k + '.json'), modelText, { flag: 'wx' });
    console.log('fold ' + k + ' thresholds ' + JSON.stringify(thresholds) + ' lift ' + sel.metrics.recallLift.toFixed(4) + ' precision change ' + sel.metrics.precisionChange.toFixed(4) + ' (' + Math.round((Date.now() - t1) / 1000) + ' s)');
  }
  await fit.close();
  const frozen = { schemaVersion: 1, amendment: 'docs/eval/GATES.md AMENDMENT 8', headOrder: ENABLED, lambda: LAMBDA, foldsFile: 'eval/clf/CV-FOLDS-V2.json', foldsSha256: sha256File(FOLDS_FILE),
    scriptSha256: sha256File(__filename), mappingSha256: mappingHash(), modelSha256: shipping.params.modelSha256, folds: frozenFolds };
  fs.writeFileSync(FROZEN, JSON.stringify(frozen, null, 1), { flag: 'wx' });
  const results = { schemaVersion: 1, note: 'Development data only: for each outer fold, its four development folds, with inner 4-fold out-of-fold scores. No outer test fold, run-1 held-out document or SAMPLE.json document was read.',
    rule: 'docs/eval/GATES.md AMENDMENT 8 selection rule, unchanged', maxPrecisionDrop: MAX_DROP, grid: GRID.concat(['off']), lambda: LAMBDA, dataset: built.stats, foldsSha256: frozen.foldsSha256, scriptSha256: frozen.scriptSha256,
    node: process.version, seconds: Math.round((Date.now() - t1) / 1000), perFold };
  fs.writeFileSync(RESULTS, JSON.stringify(results, null, 1), { flag: 'wx' });
  console.log('wrote results, frozen thresholds, ' + K + ' models; frozen sha256 ' + sha256File(FROZEN));
}
module.exports = { selectThresholds, ENABLED, OPTIONS };
if (require.main === module) main().catch((e) => { console.error('ERROR: ' + (e && e.stack || e)); process.exit(1); });
