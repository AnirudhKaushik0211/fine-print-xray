'use strict';
// Single held-out run of feature C, Ask your document (docs/eval/AI-FEATURES-PROTOCOL.md sections 6.6 and 7.3). Run ONCE, in the results step.
//   node eval/ask/run.cjs --check                                pre-flight only: prints every refusal reason, computes no metric
//   node eval/ask/run.cjs --run --i-understand-single-run        the run; writes eval/ask/results/ask-heldout.json (refuses a second time)
//   node eval/ask/run.cjs --dev                                  smoke and floor sanity check on the 25 designated training-pool (cDev) documents;
//                                                                prints to the console, writes no file, never reads a held-out document
// Unit = (question, document) with the mapped CUAD label present in the document. Hit = one of the top 3 clauses overlaps a gold span (1 character).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { sha256File } = require('../lib/hash.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(__dirname, 'results');
const OUT_FILE = path.join(OUT_DIR, 'ask-heldout.json');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const { wilson } = require('../metrics.cjs');
const ask = require('../../js/analysis/ask.js');
const bm25 = require('./bm25.cjs');
const K = 3;
// C guard reference (design 6.6): the A-SHIP commit when the classifier shipped, else the P2 freeze commit. `exists(tag)` says whether a tag matches a commit.
function guardTag(exists) { return exists('FPX-A-SHIP') ? 'FPX-A-SHIP' : 'FPX-P2-FREEZE'; }
// Pure refusal rules. ctx fields are plain values so tests can fake every one of them:
//   resultsExists, heldoutSha, sampleSha, questionsSha, gates { heldoutSha, sampleSha, questionsSha, modelSha }, refFound (bool), refTag,
//   changedFiles ([]), disjointProblems ([]), modelSha
function refusals(ctx) {
  const r = [];
  if (ctx.resultsExists) r.push('the results file exists; the held-out run happens once');
  if (ctx.heldoutSha !== ctx.gates.heldoutSha) r.push('HELDOUT.json hash differs from eval/ai-gates.json');
  if (ctx.sampleSha !== ctx.gates.sampleSha) r.push('SAMPLE.json hash differs from eval/ai-gates.json');
  if (ctx.questionsSha !== ctx.gates.questionsSha) r.push('questions.json hash differs from eval/ai-gates.json');
  if (!ctx.refFound) r.push('the ' + ctx.refTag + ' commit was not found (exactly one required)');
  if (ctx.changedFiles && ctx.changedFiles.length) r.push('files changed since ' + ctx.refTag + ': ' + ctx.changedFiles.slice(0, 10).join(', '));
  if (ctx.disjointProblems && ctx.disjointProblems.length) r.push('check-disjoint failed: ' + ctx.disjointProblems.slice(0, 5).join('; '));
  if (ctx.modelSha !== ctx.gates.modelSha) r.push('model hash differs from eval/ai-gates.json');
  return r;
}
function gatherContext() {
  const ref = require('../lib/ref.cjs');
  const gatesFile = readJson(path.join(ROOT, 'eval', 'ai-gates.json'));
  const ctx = { resultsExists: fs.existsSync(OUT_FILE), gates: { heldoutSha: gatesFile.inputs.heldoutFile.sha256, sampleSha: gatesFile.inputs.sampleFile.sha256,
    questionsSha: gatesFile.inputs.questionsFile.sha256, modelSha: gatesFile.inputs.modelSha256 } };
  ctx.heldoutSha = sha256File(path.join(ROOT, 'eval', 'clf', 'HELDOUT.json'));
  ctx.sampleSha = sha256File(path.join(ROOT, 'eval', 'external-benchmark', 'SAMPLE.json'));
  ctx.questionsSha = sha256File(path.join(__dirname, 'questions.json'));
  try { ctx.refTag = guardTag((t) => ref.resolveTagAll(t, ROOT).length > 0); } catch (e) { ctx.refTag = 'FPX-P2-FREEZE'; }
  try { ctx.changedFiles = ref.changedSince(ctx.refTag, gatesFile.guards.C.set, ROOT); ctx.refFound = true; } catch (e) { ctx.changedFiles = []; ctx.refFound = false; }
  try { ctx.disjointProblems = require('../clf/check-disjoint.cjs').checkAll(); } catch (e) { ctx.disjointProblems = [String(e && e.message || e)]; }
  try { ctx.modelSha = require('../runtime.cjs').modelSha256(); } catch (e) { ctx.modelSha = null; }
  return ctx;
}
// ---- statistics ----
// Exact two-sided McNemar: b = units only MiniLM hit, c = units only BM25 hit. p = min(1, 2 * P(X <= min(b, c))), X ~ Binomial(b + c, 0.5).
function mcnemarExact(b, c) {
  const n = b + c;
  if (n === 0) return 1;
  const m = Math.min(b, c);
  let term = Math.pow(0.5, n);
  let cdf = 0;
  for (let i = 0; i <= m; i++) { cdf += term; term = term * (n - i) / (i + 1); }
  return Math.min(1, 2 * cdf);
}
const ov = (a, b) => Math.min(a.end, b.end) > Math.max(a.start, b.start);
const rate = (k, n) => wilson(k, n);
// units: [{ n (question number), label, docId, goldPresent, best (top MiniLM score), mini: { top1, top3 }, bm: { top1, top3 } }]
function summarise(units, nDocs, gatesC) {
  const g = units.filter((u) => u.goldPresent);
  const hit = (arr, f) => arr.filter(f).length;
  const mini3 = rate(hit(g, (u) => u.mini.top3), g.length);
  const bm3 = rate(hit(g, (u) => u.bm.top3), g.length);
  const both = g.filter((u) => u.mini.top3 && u.bm.top3).length;
  const onlyMini = hit(g, (u) => u.mini.top3 && !u.bm.top3);
  const onlyBm = hit(g, (u) => !u.mini.top3 && u.bm.top3);
  const diff = mini3.p === null || bm3.p === null ? null : mini3.p - bm3.p;
  const floor = ask.ASK_FLOOR;
  const absent = units.filter((u) => !u.goldPresent);
  const perQ = {};
  g.forEach((u) => { const q = perQ[u.n] = perQ[u.n] || { n: u.n, label: u.label, units: 0, mini1: 0, mini3: 0, bm1: 0, bm3: 0 }; q.units++; if (u.mini.top1) q.mini1++; if (u.mini.top3) q.mini3++; if (u.bm.top1) q.bm1++; if (u.bm.top3) q.bm3++; });
  const check = (rule, v) => v !== null && (rule.op === '>=' ? v >= rule.value - 1e-12 : rule.op === '<=' ? v <= rule.value + 1e-12 : v === rule.value);
  const val = { C1: mini3.p, C2: diff };
  const gates = {};
  gatesC.gates.forEach((x) => { gates[x.id] = { value: val[x.id], rule: x.rule, pass: check(x.rule, val[x.id]) }; });
  return {
    nDocs, unitsTotal: units.length, goldPresentUnits: g.length, goldAbsentUnits: absent.length,
    top3: { minilm: mini3, bm25: bm3 }, top1: { minilm: rate(hit(g, (u) => u.mini.top1), g.length), bm25: rate(hit(g, (u) => u.bm.top1), g.length) },
    mcnemar: { both, onlyMiniLM: onlyMini, onlyBM25: onlyBm, neither: g.length - both - onlyMini - onlyBm, p: mcnemarExact(onlyMini, onlyBm) },
    floor: { askFloor: floor, goldPresentBelow: rate(hit(g, (u) => u.best < floor), g.length), goldAbsentBelow: rate(hit(absent, (u) => u.best < floor), absent.length) },
    perQuestion: Object.keys(perQ).map(Number).sort((a, b) => a - b).map((k) => perQ[k]),
    gates,
    caveatNeeded: !(gates.C1 && gates.C1.pass && gates.C2 && gates.C2.pass),
    note: 'Units from one document are not independent; the Wilson intervals are narrower than the true uncertainty.'
  };
}
// ---- scoring one document ----
// questions: [{ n, label, text }]. clauses: [{ id, start, end (in T) }] and vecs aligned with them. qVecs aligned with questions. gold: label -> [{start,end}].
function scoreDoc(docId, questions, qVecs, clauses, texts, vecs, gold) {
  const idx = bm25.index(texts);
  const cv = clauses.map((c, i) => ({ clauseId: i, vec: vecs[i] }));
  return questions.map((q, qi) => {
    const spans = gold[q.label] || [];
    const top = ask.rank(qVecs[qi], cv, K);
    const bt = bm25.topK(idx.score(q.text), K);
    const hitOf = (ids) => ids.map((i) => spans.some((s) => ov(clauses[i], s)));
    const mh = hitOf(top.map((t) => t.clauseId));
    const bh = hitOf(bt);
    return { n: q.n, label: q.label, docId, goldPresent: spans.length > 0, best: top.length ? top[0].score : 0,
      mini: { top1: !!mh[0], top3: mh.some(Boolean) }, bm: { top1: !!bh[0], top3: bh.some(Boolean) } };
  });
}
async function evaluate(ids, rt, ext) {
  const E = require('../clf/embed-cache.cjs');
  const redaction = require('../../js/pii/redaction.js');
  const { loadDocs } = require('../clf/cuad-adapter.cjs');
  const questions = readJson(path.join(__dirname, 'questions.json')).questions;
  const docs = loadDocs(ext, ids);
  if (docs.length !== ids.length) throw new Error('documents missing from CUAD');
  const cache = E.cacheDir(ext);
  const qVecs = await rt.embedder.embed(questions.map((q) => q.text));
  const units = [];
  let n = 0;
  for (const doc of docs) {
    const p = E.prepareDoc(doc.text);
    const vecs = await E.vectorsFor(p.usable.map((c) => c.text), cache, rt.embedder);
    const clauses = [];
    const texts = [];
    const vv = [];
    p.usable.forEach((c, i) => {
      let t = null;
      try { const r = redaction.toOriginal(p.rdoc, c.start, c.end); t = { start: r[0], end: r[1] }; } catch (e) { t = null; }
      if (!t) return;
      clauses.push(t); texts.push(c.text); vv.push(vecs[i]);
    });
    const gold = {};
    Object.keys(doc.labels).forEach((l) => { gold[l] = (doc.labels[l] || []).filter((a) => a.text).map((a) => ({ start: a.answer_start, end: a.answer_start + a.text.length })); });
    scoreDoc(doc.id, questions, qVecs, clauses, texts, vv, gold).forEach((u) => units.push(u));
    n++;
    if (n % 10 === 0) console.log('docs ' + n + '/' + docs.length);
  }
  return { units, nDocs: docs.length };
}
async function main() {
  const argv = process.argv.slice(2);
  const check = argv.indexOf('--check') >= 0;
  const dev = argv.indexOf('--dev') >= 0;
  const run = argv.indexOf('--run') >= 0 && argv.indexOf('--i-understand-single-run') >= 0;
  if (!check && !run && !dev) { console.error('usage: --check | --run --i-understand-single-run | --dev'); process.exit(2); }
  const gatesFile = readJson(path.join(ROOT, 'eval', 'ai-gates.json'));
  const heldout = readJson(path.join(ROOT, 'eval', 'clf', 'HELDOUT.json'));
  const { externalDir } = require('../lib/external-dir.cjs');
  const { openRuntime } = require('../runtime.cjs');
  if (dev) {
    const rt = await openRuntime('browser');
    try {
      const out = await evaluate(heldout.cDev, rt, externalDir());
      const s = summarise(out.units, out.nDocs, gatesFile.C);
      console.log(JSON.stringify({ mode: 'dev (cDev, smoke and floor sanity check only; nothing is tuned)', top3: s.top3, floor: s.floor, goldPresentUnits: s.goldPresentUnits, goldAbsentUnits: s.goldAbsentUnits }, null, 1));
    } finally { await rt.close(); }
    return;
  }
  const ctx = gatherContext();
  const why = refusals(ctx);
  if (why.length) { why.forEach((w) => console.error('REFUSED: ' + w)); process.exit(1); }
  if (check) { console.log('pre-flight ok; no metric computed'); return; }
  const meta = { startedAt: new Date().toISOString(), node: process.version, head: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
    guardTag: ctx.refTag, heldoutSha256: ctx.heldoutSha, sampleSha256: ctx.sampleSha, questionsSha256: ctx.questionsSha, modelSha256: ctx.modelSha, askFloor: ask.ASK_FLOOR,
    bm25: { k1: bm25.K1, b: bm25.B } };
  const rt = await openRuntime('browser');
  meta.runtimeInfo = rt.info;
  let out;
  try { out = await evaluate(heldout.heldout.map((r) => r.id), rt, externalDir()); } finally { await rt.close(); }
  const metrics = summarise(out.units, out.nDocs, gatesFile.C);
  meta.finishedAt = new Date().toISOString();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify({ meta, metrics, units: out.units }, null, 1), { flag: 'wx' });
  console.log('wrote ' + path.relative(ROOT, OUT_FILE) + ' units ' + out.units.length + '; C1 ' + metrics.gates.C1.pass + ' C2 ' + metrics.gates.C2.pass);
}
module.exports = { refusals, gatherContext, guardTag, mcnemarExact, summarise, scoreDoc, OUT_FILE, K };
if (require.main === module) main().catch((e) => { console.error('ERROR: ' + (e && e.stack || e)); process.exit(1); });
