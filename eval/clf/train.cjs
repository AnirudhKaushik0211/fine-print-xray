'use strict';
// Trains the clause classifier on TRAINING documents only (docs/eval/AI-FEATURES-PROTOCOL.md section 6.4).
//   node eval/clf/train.cjs        needs eval/clf/out/train-set.json and a filled clf-cache (node eval/clf/embed-cache.cjs --train)
// Writes eval/clf/out/clf-weights.candidate.json and eval/clf/out/train-report.json. Never reads a held-out id, never writes data/.
// Out-of-fold scores come from models that were rounded to 4 decimals first, so the file that ships is the file that was measured.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker } = require('worker_threads');
const { sha256File, sha256Text } = require('../lib/hash.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(__dirname, 'out');
const T = require('./training.cjs');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
function headKeys(map) {
  const keys = [];
  Object.keys(map).forEach((dt) => Object.keys(map[dt]).forEach((item) => keys.push(dt + '.' + item)));
  return keys;
}
function overlaps(a, b) { return Math.min(a.end, b.end) > Math.max(a.start, b.start); }
// Builds the shared dataset from documents. docs: [{ id, text, units }] (loadDocs shape). vectors(texts) -> Float32Array[] (cache lookup).
// ruleItemsOf(rdocText, docType) -> Promise<{ itemId: true }> for the rules-only run. folds: { title: fold }.
async function buildDataset(docs, folds, map, prepareDoc, redaction, vectors, ruleItemsOf) {
  const keys = headKeys(map);
  const rowsX = [];
  const rowDoc = [];
  const rowLab = {};
  keys.forEach((k) => { rowLab[k] = []; });
  const docsInfo = {};
  keys.forEach((k) => { docsInfo[k] = []; });
  const stats = { docs: docs.length, clauses: 0, droppedUnmapped: 0 };
  for (let di = 0; di < docs.length; di++) {
    const doc = docs[di];
    const p = prepareDoc(doc.text);
    const ruleSets = {};
    for (const dt of Object.keys(map)) ruleSets[dt] = await ruleItemsOf(p.rdoc.text, dt);
    const vecs = await vectors(p.usable.map((c) => c.text));
    keys.forEach((k) => {
      const [dt, item] = k.split('.');
      const u = doc.units.filter((x) => x.docType === dt && x.itemId === item)[0];
      docsInfo[k].push({ fold: folds[doc.id], goldPresent: u.goldPresent, rulesDetected: !!ruleSets[dt][item] });
    });
    p.usable.forEach((c, ci) => {
      let t;
      try { const r = redaction.toOriginal(p.rdoc, c.start, c.end); t = { start: r[0], end: r[1] }; } catch (e) { t = null; }
      if (!t) { stats.droppedUnmapped++; return; }
      rowsX.push(vecs[ci]);
      rowDoc.push(di);
      keys.forEach((k) => {
        const [dt, item] = k.split('.');
        const u = doc.units.filter((x) => x.docType === dt && x.itemId === item)[0];
        rowLab[k].push(u.goldSpans.some((g) => overlaps(t, g)) ? 1 : 0);
      });
    });
  }
  const n = rowsX.length;
  const d = rowsX[0].length;
  stats.clauses = n;
  const Xs = new SharedArrayBuffer(n * d * 4);
  const X = new Float32Array(Xs);
  rowsX.forEach((v, i) => X.set(v, i * d));
  const docOfS = new SharedArrayBuffer(n * 4);
  const docOf = new Int32Array(docOfS);
  rowDoc.forEach((v, i) => { docOf[i] = v; });
  const ySabs = {};
  const heads = keys.map((k) => {
    const sab = new SharedArrayBuffer(n);
    const y = new Uint8Array(sab);
    rowLab[k].forEach((v, i) => { y[i] = v; });
    ySabs[k] = sab;
    return { key: k, y, docs: docsInfo[k] };
  });
  const docFoldS = new SharedArrayBuffer(docs.length * 4);
  const docFold = new Int32Array(docFoldS);
  docs.forEach((doc, i) => { docFold[i] = folds[doc.id]; });
  return { data: { X, d, n, docOf }, heads, stats, shared: { X: Xs, docOf: docOfS, docFold: docFoldS, y: ySabs, d, n } };
}
function poolFitter(shared, threads, cfg) {
  const workers = [];
  const queue = [];
  const waiting = new Map();
  let nextId = 1;
  for (let i = 0; i < threads; i++) {
    const w = new Worker(path.join(__dirname, 'fit-worker.cjs'), { workerData: Object.assign({ cfg: cfg || {} }, shared) });
    w.busy = false;
    w.on('message', (m) => { const cb = waiting.get(m.id); waiting.delete(m.id); w.busy = false; cb.resolve({ w: m.w, b: m.b }); pump(); });
    w.on('error', (e) => { console.error('worker error: ' + e.message); process.exit(1); });
    workers.push(w);
  }
  function pump() {
    for (const w of workers) {
      if (w.busy || !queue.length) continue;
      const job = queue.shift();
      w.busy = true;
      w.postMessage(job);
    }
  }
  const fitter = (key, lambda, excludeFold) => new Promise((resolve) => {
    const id = nextId++;
    waiting.set(id, { resolve });
    queue.push({ id, key, lambda, excludeFold });
    pump();
  });
  fitter.close = () => Promise.all(workers.map((w) => w.terminate()));
  return fitter;
}
async function main() {
  const { externalDir } = require('../lib/external-dir.cjs');
  const { loadDocs, CUAD_MAP, mappingHash } = require('./cuad-adapter.cjs');
  const E = require('./embed-cache.cjs');
  const redaction = require('../../js/pii/redaction.js');
  const checklistLib = require('../../js/analysis/checklist.js');
  const pipeline = require('../../js/analysis/pipeline.js');
  const ext = externalDir();
  const heldoutFile = path.join(__dirname, 'HELDOUT.json');
  const heldout = readJson(heldoutFile);
  const trainSet = readJson(path.join(OUT_DIR, 'train-set.json'));
  const trainIds = new Set(heldout.train.map((r) => r.id));
  if (!trainSet.docs.every((id) => trainIds.has(id))) throw new Error('train-set.json holds an id that is not a training document');
  const docs = loadDocs(ext, trainSet.docs);
  if (docs.length !== trainSet.docs.length) throw new Error('training documents missing from CUAD');
  docs.sort((a, b) => trainSet.docs.indexOf(a.id) - trainSet.docs.indexOf(b.id));
  const cl = {};
  fs.readdirSync(path.join(ROOT, 'data', 'checklists')).filter((f) => f.endsWith('.json')).forEach((f) => { cl[f.replace('.json', '')] = readJson(path.join(ROOT, 'data', 'checklists', f)); });
  const shipping = { checklists: checklistLib.loadAll(cl, {}), doctypes: readJson(path.join(ROOT, 'data', 'doctypes.json')), params: readJson(path.join(ROOT, 'data', 'model-params.json')) };
  const cache = E.cacheDir(ext);
  // Stage 1 only (embedder null): the items the rules already detected, as the shipping stage 2 sees them.
  async function ruleItemsOf(rtext, dt) {
    const res = await pipeline.runStage1({ redactedDoc: rtext, checklists: shipping.checklists, doctypes: shipping.doctypes, params: shipping.params, user: {}, embedder: null, runId: 1, docTypeOverride: dt });
    const out = {};
    (res.rulesCandidates || []).forEach((c) => { out[c.itemId] = true; });
    return out;
  }
  const t0 = Date.now();
  const built = await buildDataset(docs, heldout.folds, CUAD_MAP, E.prepareDoc, redaction, (texts) => E.vectorsFor(texts, cache, null), ruleItemsOf);
  console.log('dataset: ' + JSON.stringify(built.stats) + ' in ' + Math.round((Date.now() - t0) / 1000) + ' s');
  const threads = Math.max(1, Math.min(12, os.cpus().length - 2));
  const fitter = poolFitter(built.shared, threads, {});
  const t1 = Date.now();
  const results = await Promise.all(built.heads.map((h) => T.trainHead(built.data, h, fitter, {}).then((r) => { console.log('head ' + h.key + ' ' + (r.report.enabled ? 'enabled lambda ' + r.report.lambda + ' tau ' + r.report.tau : 'disabled (' + r.report.reason + ')')); return r; })));
  await fitter.close();
  const heads = {};
  results.forEach((r) => { if (r.head) heads[r.report.key] = r.head; });
  const modelSha = shipping.params.modelSha256;
  const weights = { schemaVersion: 1, modelSha256: modelSha, trainedOn: sha256File(heldoutFile), heads };
  const text = JSON.stringify(weights);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const wfile = path.join(OUT_DIR, 'clf-weights.candidate.json');
  fs.writeFileSync(wfile, text);
  const report = {
    schemaVersion: 1,
    note: 'Training documents only. OOF = out-of-fold. Precision and recall are unit level: a model-added detection is a (document, head) unit the rules did not detect where some clause has p >= tau; recall is model-added true positives over rules-missed gold-present units.',
    heldoutSha256: weights.trainedOn, mappingSha256: mappingHash(), modelSha256: modelSha,
    weightsFile: 'eval/clf/out/clf-weights.candidate.json', weightsSha256: sha256Text(text), weightsBytes: Buffer.byteLength(text),
    config: { steps: T.STEPS, lr: T.LR, lambdas: T.LAMBDAS, folds: 5, grid: T.GRID, minPrecision: T.MIN_PRECISION, minDetections: T.MIN_DETECTIONS, positiveWeight: 'min(10, sqrt(Nneg/Npos))', apMean: 'mean over folds of the clause-level AP of that fold' },
    dataset: Object.assign({ trainDocs: docs.length, reducedTrainingSet: !!(trainSet.guard && trainSet.guard.reduced), guard: trainSet.guard }, built.stats),
    enabledHeads: Object.keys(heads), disabledHeads: results.filter((r) => !r.head).map((r) => ({ key: r.report.key, reason: r.report.reason })),
    heads: results.map((r) => r.report),
    trainSeconds: Math.round((Date.now() - t1) / 1000)
  };
  fs.writeFileSync(path.join(OUT_DIR, 'train-report.json'), JSON.stringify(report, null, 1));
  console.log('enabled heads: ' + Object.keys(heads).length + ' weights sha256 ' + report.weightsSha256 + ' bytes ' + report.weightsBytes);
}
module.exports = { buildDataset, headKeys, poolFitter };
if (require.main === module) main().catch((e) => { console.error('ERROR: ' + (e && e.stack || e)); process.exit(1); });
