'use strict';
// Single scoring run of feature A, run 2 (docs/eval/GATES.md AMENDMENT 8): each of the five outer folds of CV-FOLDS-V2.json is scored once with
// its own frozen model and thresholds (eval/clf/CV2-FROZEN.json, commit tagged FPX-A2-FREEZE), in three modes (rules-only, rules+zero-shot,
// rules+classifier), then the 305 units' worth of documents are pooled and gates A1 to A5b are computed by gates.cjs from eval/ai-gates.json.
//   node eval/clf/run-cv2.cjs --check                 pre-flight only: prints every refusal reason, computes no metric
//   node eval/clf/run-cv2.cjs --run --single-run      the run; writes eval/clf/results/clf-cv2.json (exclusive creation)
// --single-run guard: a marker file eval/clf/results/clf-cv2.lock is created (exclusive) before any scoring and is never removed,
// so a crashed run is not silently retried either.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { sha256File, sha256Text } = require('../lib/hash.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(__dirname, 'results');
const OUT_FILE = path.join(OUT_DIR, 'clf-cv2.json');
const LOCK_FILE = path.join(OUT_DIR, 'clf-cv2.lock');
const FROZEN = path.join(__dirname, 'CV2-FROZEN.json');
const FOLDS_FILE = path.join(__dirname, 'CV-FOLDS-V2.json');
const GUARD_TAG = 'FPX-A2-FREEZE';
const GUARDED = ['eval/clf/CV2-FROZEN.json', 'eval/clf/CV-FOLDS-V2.json', 'eval/clf/cv2-models', 'eval/clf/tune-threshold-v2.cjs', 'eval/clf/tune-worker.cjs'];
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
// Pure refusal rules; ctx fields are plain values so tests can fake each one.
function refusals(ctx) {
  const r = [];
  if (ctx.resultsExists) r.push('the results file exists; run 2 happens once');
  if (ctx.lockExists) r.push('the single-run marker exists; run 2 happens once');
  if (ctx.freezeMessage === null || ctx.freezeMessage === undefined) r.push('the ' + GUARD_TAG + ' commit was not found (exactly one required)');
  else if (!ctx.frozenSha || ctx.freezeMessage.indexOf(ctx.frozenSha) < 0) r.push('CV2-FROZEN.json hash differs from the one recorded in the ' + GUARD_TAG + ' commit');
  if (ctx.changedFiles && ctx.changedFiles.length) r.push('files changed since ' + GUARD_TAG + ': ' + ctx.changedFiles.slice(0, 10).join(', '));
  if (ctx.foldsProblem) r.push('fold file: ' + ctx.foldsProblem);
  if (ctx.modelProblems && ctx.modelProblems.length) r.push('models: ' + ctx.modelProblems.slice(0, 5).join('; '));
  if (ctx.modelSha !== ctx.gates.modelSha) r.push('embedding model hash differs from eval/ai-gates.json');
  return r;
}
function gatherContext() {
  const ref = require('../lib/ref.cjs');
  const gatesFile = readJson(path.join(ROOT, 'eval', 'ai-gates.json'));
  const ctx = { resultsExists: fs.existsSync(OUT_FILE), lockExists: fs.existsSync(LOCK_FILE), gates: { modelSha: gatesFile.inputs.modelSha256 }, changedFiles: [], modelProblems: [], foldsProblem: null };
  try { ctx.frozenSha = sha256File(FROZEN); } catch (e) { ctx.frozenSha = null; }
  try {
    const sha = ref.resolveTag(GUARD_TAG, ROOT);
    ctx.freezeMessage = execFileSync('git', ['-C', ROOT, 'log', '-1', '--format=%B', sha], { encoding: 'utf8' });
    ctx.changedFiles = ref.changedSince(GUARD_TAG, GUARDED, ROOT);
  } catch (e) { ctx.freezeMessage = null; }
  try {
    const fz = readJson(FROZEN);
    if (sha256File(FOLDS_FILE) !== fz.foldsSha256) ctx.foldsProblem = 'hash differs from CV2-FROZEN.json';
    fz.folds.forEach((f) => { if (sha256File(path.join(ROOT, f.modelFile)) !== f.modelSha256) ctx.modelProblems.push(f.modelFile + ' hash differs'); });
  } catch (e) { ctx.modelProblems.push(String(e && e.message || e)); }
  try {
    const problems = require('./check-cv-folds.cjs').checkAll().bad;
    if (problems && problems.length) ctx.foldsProblem = (ctx.foldsProblem ? ctx.foldsProblem + '; ' : '') + 'check-cv-folds: ' + problems.slice(0, 3).join('; ');
  } catch (e) { ctx.foldsProblem = 'check-cv-folds: ' + String(e && e.message || e); }
  try { ctx.modelSha = require('../runtime.cjs').modelSha256(); } catch (e) { ctx.modelSha = null; }
  return ctx;
}
const { scoreUnit, detections } = require('./run-heldout.cjs');
const redaction = require('../../js/pii/redaction.js');
function toT(rdoc, span) {
  try { const r = redaction.toOriginal(rdoc, span.start, span.end); return { start: r[0], end: r[1] }; } catch (e) { return null; }
}
const ov = (a, b) => Math.min(a.end, b.end) > Math.max(a.start, b.start);
async function main() {
  const argv = process.argv.slice(2);
  const check = argv.indexOf('--check') >= 0;
  const run = argv.indexOf('--run') >= 0 && argv.indexOf('--single-run') >= 0;
  if (!check && !run) { console.error('usage: --check | --run --single-run'); process.exit(2); }
  const ctx = gatherContext();
  const why = refusals(ctx);
  if (why.length) { why.forEach((w) => console.error('REFUSED: ' + w)); process.exit(1); }
  if (check) { console.log('pre-flight ok; no metric computed'); return; }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(LOCK_FILE, JSON.stringify({ startedAt: new Date().toISOString(), note: 'single-run marker for run-cv2.cjs; never remove' }) + '\n', { flag: 'wx' });
  const E = require('./embed-cache.cjs');
  const G = require('./gates.cjs');
  const classify = require('../../js/analysis/classify.js');
  const checklistLib = require('../../js/analysis/checklist.js');
  const pipeline = require('../../js/analysis/pipeline.js');
  const { externalDir } = require('../lib/external-dir.cjs');
  const { loadDocs, mappingHash } = require('./cuad-adapter.cjs');
  const { openRuntime } = require('../runtime.cjs');
  const ext = externalDir();
  const foldsFile = readJson(FOLDS_FILE);
  const frozen = readJson(FROZEN);
  const heldout = readJson(path.join(__dirname, 'HELDOUT.json'));
  const gatesFile = readJson(path.join(ROOT, 'eval', 'ai-gates.json'));
  const trainIds = new Set(heldout.train.map((r) => r.id));
  const allIds = [];
  foldsFile.folds.forEach((f) => f.ids.forEach((r) => allIds.push(r.id)));
  if (allIds.length !== 305 || !allIds.every((id) => trainIds.has(id))) throw new Error('fold ids are not exactly the 305 training ids');
  const cl = {};
  fs.readdirSync(path.join(ROOT, 'data', 'checklists')).filter((f) => f.endsWith('.json')).forEach((f) => { cl[f.replace('.json', '')] = readJson(path.join(ROOT, 'data', 'checklists', f)); });
  const data = { checklists: checklistLib.loadAll(cl, {}), doctypes: readJson(path.join(ROOT, 'data', 'doctypes.json')), params: readJson(path.join(ROOT, 'data', 'model-params.json')) };
  const cache = E.cacheDir(ext);
  const meta = { startedAt: new Date().toISOString(), node: process.version, head: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    freezeCommit: require('../lib/ref.cjs').resolveTag(GUARD_TAG, ROOT), frozenSha256: ctx.frozenSha, foldsSha256: sha256File(FOLDS_FILE), mappingSha256: mappingHash(),
    kind: 'pooled out-of-fold (5-fold nested cross-validation) estimate on the 305 training documents; not an independent held-out set', params: data.params, modelSha256: ctx.modelSha,
    folds: frozen.folds.map((f) => ({ outerFold: f.outerFold, thresholds: f.thresholds, modelSha256: f.modelSha256 })) };
  // Embedder: the disk cache first; the browser runtime is opened only on a cache miss.
  let rt = null;
  const rtEmbedder = { embed: async (texts) => { if (!rt) { rt = await openRuntime('browser'); meta.runtimeInfo = rt.info; } return rt.embedder.embed(texts); } };
  const embedder = { status: 'ready', reason: null, embed: (texts) => E.vectorsFor(texts, cache, rtEmbedder) };
  const analyse = (rtext, dt, withModel, classifier) => pipeline.run({ redactedDoc: rtext, checklists: data.checklists, doctypes: data.doctypes, params: data.params, user: {},
    embedder: withModel ? embedder : null, classifier: classifier || null, runId: 1, docTypeOverride: dt });
  const units = [];
  const clauseScores = {};
  let nDocs = 0;
  try {
    for (const fold of foldsFile.folds) {
      const fz = frozen.folds.filter((f) => f.outerFold === fold.fold)[0];
      const weights = readJson(path.join(ROOT, fz.modelFile));
      Object.keys(weights.heads).forEach((k) => { clauseScores[k] = clauseScores[k] || { s: [], y: [] }; });
      const docs = loadDocs(ext, fold.ids.map((r) => r.id));
      if (docs.length !== fold.ids.length) throw new Error('fold ' + fold.fold + ' documents missing from CUAD');
      for (const doc of docs) {
        const p = E.prepareDoc(doc.text);
        const types = Array.from(new Set(doc.units.map((u) => u.docType)));
        const per = {};
        for (const dt of types) {
          const r0 = await analyse(p.rdoc.text, dt, false, null);
          const r1 = await analyse(p.rdoc.text, dt, true, null);
          const r2 = await analyse(p.rdoc.text, dt, true, weights);
          per[dt] = { rules: detections(r0, p.rdoc), zero: detections(r1, p.rdoc), clf: detections(r2, p.rdoc), used: !!(r2.model && r2.model.used) };
        }
        doc.units.forEach((u) => {
          units.push({ docId: doc.id, fold: fold.fold, docType: u.docType, itemId: u.itemId, goldPresent: u.goldPresent, goldSpanCount: u.goldSpans.length, modelUsed: per[u.docType].used,
            rules: scoreUnit(u, per[u.docType].rules), zero: scoreUnit(u, per[u.docType].zero), clf: scoreUnit(u, per[u.docType].clf) });
        });
        const vecs = await E.vectorsFor(p.usable.map((c) => c.text), cache, rtEmbedder);
        Object.keys(weights.heads).forEach((k) => {
          const [dt, item] = k.split('.');
          const u = doc.units.filter((x) => x.docType === dt && x.itemId === item)[0];
          if (!u) return;
          p.usable.forEach((c, i) => {
            const t = toT(p.rdoc, c);
            if (!t) return;
            clauseScores[k].s.push(classify.prob(vecs[i], weights.heads[k]));
            clauseScores[k].y.push(u.goldSpans.some((g) => ov(t, g)) ? 1 : 0);
          });
        });
        nDocs++;
        if (nDocs % 10 === 0) console.log('docs ' + nDocs + '/305');
      }
    }
  } finally { if (rt) await rt.close(); }
  const metrics = G.compute(units, nDocs, gatesFile.A);
  metrics.auc = {};
  Object.keys(clauseScores).forEach((k) => { metrics.auc[k] = G.auc(clauseScores[k].s, clauseScores[k].y); });
  metrics.disabledHeads = gatesFile.A.heads.filter((h) => !clauseScores[h]);
  meta.finishedAt = new Date().toISOString();
  fs.writeFileSync(OUT_FILE, JSON.stringify({ meta, metrics, units }, null, 1), { flag: 'wx' });
  console.log('wrote ' + path.relative(ROOT, OUT_FILE) + ' units ' + units.length + '; ' + metrics.shipText);
}
module.exports = { refusals, gatherContext, GUARD_TAG, OUT_FILE, LOCK_FILE };
if (require.main === module) main().catch((e) => { console.error('ERROR: ' + (e && e.stack || e)); process.exit(1); });
