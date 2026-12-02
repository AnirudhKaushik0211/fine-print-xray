'use strict';
// Single held-out run of feature A (docs/eval/AI-FEATURES-PROTOCOL.md sections 6.5 and 6.6). Three modes in one invocation:
// rules-only, rules+zero-shot (today's Deeper scan, the comparator) and rules+classifier. Run ONCE, in the results step, never during implementation.
//   node eval/clf/run-heldout.cjs --check [--weights F]                         pre-flight only: prints every refusal reason, computes no metric
//   node eval/clf/run-heldout.cjs --run --i-understand-single-run [--weights F]  the run; writes eval/clf/results/clf-heldout.json (refuses a second time)
// --weights defaults to eval/clf/out/clf-weights.candidate.json.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { sha256Text, sha256File } = require('../lib/hash.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(__dirname, 'results');
const OUT_FILE = path.join(OUT_DIR, 'clf-heldout.json');
const DEFAULT_WEIGHTS = path.join(__dirname, 'out', 'clf-weights.candidate.json');
const GUARD_TAG = 'FPX-P2-FREEZE';
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
// Pure refusal rules (design 6.6). ctx fields are plain values so tests can fake every one of them:
//   resultsExists, heldoutSha, sampleSha, gates { heldoutSha, sampleSha, modelSha }, weightsSha, freezeMessage (string|null), changedFiles ([]),
//   disjointProblems ([]), modelSha, weightsProblem (string|null)
function refusals(ctx) {
  const r = [];
  if (ctx.resultsExists) r.push('the results file exists; the held-out run happens once');
  if (ctx.heldoutSha !== ctx.gates.heldoutSha) r.push('HELDOUT.json hash differs from eval/ai-gates.json');
  if (ctx.sampleSha !== ctx.gates.sampleSha) r.push('SAMPLE.json hash differs from eval/ai-gates.json');
  if (ctx.freezeMessage === null || ctx.freezeMessage === undefined) r.push('the ' + GUARD_TAG + ' commit was not found (exactly one required)');
  else if (!ctx.weightsSha || ctx.freezeMessage.indexOf(ctx.weightsSha) < 0) r.push('weights hash differs from the one recorded in the ' + GUARD_TAG + ' commit');
  if (ctx.weightsProblem) r.push('weights file: ' + ctx.weightsProblem);
  if (ctx.changedFiles && ctx.changedFiles.length) r.push('files changed since ' + GUARD_TAG + ': ' + ctx.changedFiles.slice(0, 10).join(', '));
  if (ctx.disjointProblems && ctx.disjointProblems.length) r.push('check-disjoint failed: ' + ctx.disjointProblems.slice(0, 5).join('; '));
  if (ctx.modelSha !== ctx.gates.modelSha) r.push('model hash differs from eval/ai-gates.json');
  return r;
}
function gatherContext(weightsFile) {
  const ref = require('../lib/ref.cjs');
  const gatesFile = readJson(path.join(ROOT, 'eval', 'ai-gates.json'));
  const ctx = { resultsExists: fs.existsSync(OUT_FILE), gates: { heldoutSha: gatesFile.inputs.heldoutFile.sha256, sampleSha: gatesFile.inputs.sampleFile.sha256, modelSha: gatesFile.inputs.modelSha256 } };
  ctx.heldoutSha = sha256File(path.join(__dirname, 'HELDOUT.json'));
  ctx.sampleSha = sha256File(path.join(ROOT, 'eval', 'external-benchmark', 'SAMPLE.json'));
  ctx.weightsSha = null; ctx.weightsProblem = null;
  try {
    const text = fs.readFileSync(weightsFile, 'utf8');
    ctx.weightsSha = sha256Text(text);
    const params = readJson(path.join(ROOT, 'data', 'model-params.json'));
    require('../../js/analysis/classify.js').validate(JSON.parse(text), params.modelSha256);
  } catch (e) { ctx.weightsProblem = String(e && e.message || e); }
  try {
    const sha = ref.resolveTag(GUARD_TAG, ROOT);
    ctx.freezeMessage = execFileSync('git', ['-C', ROOT, 'log', '-1', '--format=%B', sha], { encoding: 'utf8' });
    ctx.changedFiles = ref.changedSince(GUARD_TAG, gatesFile.guards.A.set, ROOT);
  } catch (e) { ctx.freezeMessage = null; ctx.changedFiles = []; }
  try { ctx.disjointProblems = require('./check-disjoint.cjs').checkAll(); } catch (e) { ctx.disjointProblems = [String(e && e.message || e)]; }
  try { ctx.modelSha = require('../runtime.cjs').modelSha256(); } catch (e) { ctx.modelSha = null; }
  return ctx;
}
// ---- scoring: the same functions as eval/external-benchmark/run-external.cjs (copied, that file runs its main on load) ----
const redaction = require('../../js/pii/redaction.js');
function toT(rdoc, span) {
  try { const r = redaction.toOriginal(rdoc, span.start, span.end); return { start: r[0], end: r[1] }; } catch (e) { return null; }
}
const ov = (a, b) => Math.min(a.end, b.end) > Math.max(a.start, b.start);
function detections(res, rdoc) {
  const by = {};
  (res.findings || []).forEach((f) => {
    const s = toT(rdoc, f.span);
    (by[f.itemId] = by[f.itemId] || []).push({ source: f.source, span: s });
  });
  return by;
}
function scoreUnit(u, dets) {
  const fs_ = dets[u.itemId] || [];
  const detected = fs_.length > 0;
  const loc = detected && u.goldPresent ? fs_.some((f) => f.span && u.goldSpans.some((g) => ov(f.span, g))) : null;
  return { detected, loc, sources: Array.from(new Set(fs_.map((f) => f.source))) };
}
async function main() {
  const argv = process.argv.slice(2);
  const check = argv.indexOf('--check') >= 0;
  const run = argv.indexOf('--run') >= 0 && argv.indexOf('--i-understand-single-run') >= 0;
  if (!check && !run) { console.error('usage: --check | --run --i-understand-single-run  [--weights FILE]'); process.exit(2); }
  const wi = argv.indexOf('--weights');
  const weightsFile = wi >= 0 ? path.resolve(argv[wi + 1]) : DEFAULT_WEIGHTS;
  const ctx = gatherContext(weightsFile);
  const why = refusals(ctx);
  if (why.length) { why.forEach((w) => console.error('REFUSED: ' + w)); process.exit(1); }
  if (check) { console.log('pre-flight ok; no metric computed'); return; }
  const E = require('./embed-cache.cjs');
  const G = require('./gates.cjs');
  const classify = require('../../js/analysis/classify.js');
  const checklistLib = require('../../js/analysis/checklist.js');
  const pipeline = require('../../js/analysis/pipeline.js');
  const { externalDir } = require('../lib/external-dir.cjs');
  const { loadDocs, CUAD_MAP, mappingHash } = require('./cuad-adapter.cjs');
  const { openRuntime } = require('../runtime.cjs');
  const ext = externalDir();
  const heldout = readJson(path.join(__dirname, 'HELDOUT.json'));
  const gatesFile = readJson(path.join(ROOT, 'eval', 'ai-gates.json'));
  const docs = loadDocs(ext, heldout.heldout.map((r) => r.id));
  if (docs.length !== heldout.heldout.length) throw new Error('held-out documents missing from CUAD');
  const weights = readJson(weightsFile);
  const cl = {};
  fs.readdirSync(path.join(ROOT, 'data', 'checklists')).filter((f) => f.endsWith('.json')).forEach((f) => { cl[f.replace('.json', '')] = readJson(path.join(ROOT, 'data', 'checklists', f)); });
  const data = { checklists: checklistLib.loadAll(cl, {}), doctypes: readJson(path.join(ROOT, 'data', 'doctypes.json')), params: readJson(path.join(ROOT, 'data', 'model-params.json')) };
  const cache = E.cacheDir(ext);
  const meta = { startedAt: new Date().toISOString(), node: process.version, head: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    freezeCommit: require('../lib/ref.cjs').resolveTag(GUARD_TAG, ROOT), heldoutSha256: ctx.heldoutSha, sampleSha256: ctx.sampleSha, mappingSha256: mappingHash(),
    weightsFile: path.relative(ROOT, weightsFile).split(path.sep).join('/'), weightsSha256: ctx.weightsSha, heads: Object.keys(weights.heads), params: data.params, modelSha256: ctx.modelSha };
  const rt = await openRuntime('browser');
  meta.runtimeInfo = rt.info;
  const units = [];
  const clauseScores = {}; // head key -> { s: [], y: [] }
  Object.keys(weights.heads).forEach((k) => { clauseScores[k] = { s: [], y: [] }; });
  // The embedder every mode shares: the disk cache first, the browser runtime for the rest. Same vectors as in training.
  const embedder = { status: 'ready', reason: null, embed: (texts) => E.vectorsFor(texts, cache, rt.embedder) };
  const analyse = (rtext, dt, withModel, classifier) => pipeline.run({ redactedDoc: rtext, checklists: data.checklists, doctypes: data.doctypes, params: data.params, user: {},
    embedder: withModel ? embedder : null, classifier: classifier || null, runId: 1, docTypeOverride: dt });
  try {
    let n = 0;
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
        const rules = scoreUnit(u, per[u.docType].rules);
        const zero = scoreUnit(u, per[u.docType].zero);
        const clf = scoreUnit(u, per[u.docType].clf);
        units.push({ docId: doc.id, docType: u.docType, itemId: u.itemId, goldPresent: u.goldPresent, goldSpanCount: u.goldSpans.length, modelUsed: per[u.docType].used, rules, zero, clf });
      });
      // Clause-level scores for AUC per head (held-out clauses; label = overlap with a gold span of the mapped item).
      const vecs = await E.vectorsFor(p.usable.map((c) => c.text), cache, rt.embedder);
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
      n++;
      if (n % 10 === 0) console.log('docs ' + n + '/' + docs.length);
    }
  } finally { await rt.close(); }
  const metrics = G.compute(units, docs.length, gatesFile.A);
  metrics.auc = {};
  Object.keys(clauseScores).forEach((k) => { metrics.auc[k] = G.auc(clauseScores[k].s, clauseScores[k].y); });
  metrics.disabledHeads = gatesFile.A.heads.filter((h) => !weights.heads[h]);
  meta.finishedAt = new Date().toISOString();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify({ meta, metrics, units }, null, 1), { flag: 'wx' });
  console.log('wrote ' + path.relative(ROOT, OUT_FILE) + ' units ' + units.length + '; ' + metrics.shipText);
}
module.exports = { refusals, gatherContext, scoreUnit, detections, GUARD_TAG, OUT_FILE };
if (require.main === module) main().catch((e) => { console.error('ERROR: ' + (e && e.stack || e)); process.exit(1); });
