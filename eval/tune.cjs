'use strict';
// Dev-only tuning (design 7.3, 7.5, 16.6). Usage: node eval/tune.cjs [--runtime browser|node] [--dry] [--note "text"]
// Grids: T 0.40..0.80 step 0.025, M in {0, 0.03, 0.06}; objective F0.5 of model-sourced findings on dev (ties: higher T, then higher M).
// Doc-type constants: W_RULES 0.4..0.8 step 0.1, ACCEPT_* 0.05..0.40 step 0.025, MARGIN_RATIO {1.1, 1.25, 1.5}; objective type accuracy,
// unsure counted wrong, ties choose the higher acceptance value, then the first in grid order.
// Reads only the dev split. Without --dry it writes data/model-params.json. Every call appends an entry to eval/HISTORY.md.
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
// Tuning must never read a held-out file: the guard refuses every held-out path in this process.
require('./lib/heldout-guard.cjs').install({ singleRun: false });
const { preflight } = require('./preflight.cjs');
const run = require('./run.cjs');
const M = require('./metrics.cjs');
const doctype = require('../js/analysis/doctype.js');
const segment = require('../js/analysis/segment.js');
const embedLib = require('../js/analysis/embed.js');
const frange = (lo, hi, step) => { const o = []; for (let i = 0; lo + i * step <= hi + 1e-9; i++) o.push(Math.round((lo + i * step) * 1000) / 1000); return o; };
// Z: within-document z-score gate of match.js (0 = off). U: closest-passage score at or above which a missing item reads 'not clearly stated'.
const ZS = [0, 1.5, 2, 2.5, 3];
const US = [null, 0.5, 0.525, 0.55, 0.575, 0.6, 0.625, 0.65];
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
async function typeFeatures(docs, data, embedder) {
  const cents = embedder ? await doctype.centroids(data.doctypes, embedder) : null;
  const out = [];
  for (const p of docs) {
    const text = p.rdoc.text;
    const clauses = segment.segment(text);
    const rs = doctype.rulesScores(text, data.doctypes);
    let cos = null;
    if (embedder) {
      const sample = doctype.sampleClauses(text, clauses);
      const docVec = embedLib.meanVector(await embedder.embed(sample));
      cos = {};
      Object.keys(data.doctypes).forEach((t) => { cos[t] = embedLib.cosine(docVec, cents[t]); });
    }
    out.push({ gold: p.gold.type, rs, cos });
  }
  return out;
}
function scoreBlended(f, base, W) {
  const s = {};
  Object.keys(f.rs).forEach((t) => { s[t] = W * f.rs[t] + (1 - W) * clamp((f.cos[t] - base.EMB_FLOOR) / base.EMB_SPAN, 0, 1); });
  return s;
}
function tuneTypes(feats, base) {
  const accepts = frange(0.05, 0.4, 0.025);
  const margins = [1.1, 1.25, 1.5];
  const Ws = frange(0.4, 0.8, 0.1);
  const best = (cands) => cands.reduce((b, c) => (!b || c.correct > b.correct || (c.correct === b.correct && c.accept > b.accept) ? c : b), null);
  let top = null;
  margins.forEach((MR) => {
    const bl = [];
    Ws.forEach((W) => accepts.forEach((A) => {
      const p = Object.assign({}, base, { ACCEPT_BLENDED: A, MARGIN_RATIO: MR, W_RULES: W });
      let correct = 0;
      feats.forEach((f) => { if (doctype.decide(scoreBlended(f, base, W), 'blended', p).type === f.gold) correct++; });
      bl.push({ W, accept: A, correct });
    }));
    const ro = [];
    accepts.forEach((A) => {
      const p = Object.assign({}, base, { ACCEPT_RULES_ONLY: A, MARGIN_RATIO: MR });
      let correct = 0;
      feats.forEach((f) => { if (doctype.decide(f.rs, 'rules-only', p).type === f.gold) correct++; });
      ro.push({ accept: A, correct });
    });
    const b = best(bl);
    const r = best(ro);
    const total = b.correct + r.correct;
    if (!top || total > top.total) top = { MR, W_RULES: b.W, ACCEPT_BLENDED: b.accept, ACCEPT_RULES_ONLY: r.accept, blendedCorrect: b.correct, rulesCorrect: r.correct, total };
  });
  return top;
}
async function tuneModel(docs, data, params, embedder) {
  // rules-only findings once per document: the recall denominator is the set of instances rules do not match
  const rulesInst = [];
  for (const p of docs) {
    const res = await run.analyse(p, data, params, null);
    const fT = res.findings.map((f) => ({ itemId: f.itemId, source: f.source, span: run.toT(p.rdoc, f.span) })).filter((f) => f.span);
    rulesInst.push(M.evalClauses(p.gold.items, fT).instances);
  }
  const grid = [];
  for (const T of frange(0.4, 0.8, 0.025)) {
    for (const Mg of [0, 0.03, 0.06]) {
     for (const Z of ZS) {
      const q = Object.assign({}, params, { T, M: Mg, Z });
      let tp = 0;
      let nf = 0;
      let rec = 0;
      let den = 0;
      for (let d = 0; d < docs.length; d++) {
        const p = docs[d];
        const res = await run.analyse(p, data, q, embedder);
        const fT = res.findings.map((f) => ({ itemId: f.itemId, source: f.source, span: run.toT(p.rdoc, f.span) })).filter((f) => f.span);
        const ev = M.evalClauses(p.gold.items, fT);
        const mf = ev.findings.filter((f) => f.source === 'model');
        nf += mf.length;
        tp += mf.filter((f) => f.tp).length;
        ev.instances.forEach((inst, i) => {
          if (rulesInst[d][i] && rulesInst[d][i].matched) return;
          den++;
          if (inst.sources.indexOf('model') >= 0) rec++;
        });
      }
      const P = nf ? tp / nf : 0;
      const R = den ? rec / den : 0;
      grid.push({ T, M: Mg, Z, f05: M.fBeta(P, R, 0.5), precision: P, recall: R, modelFindings: nf, tp, recovered: rec, rulesMissed: den });
     }
    }
  }
  const bestG = grid.reduce((b, c) => (!b || c.f05 > b.f05 + 1e-12 || (Math.abs(c.f05 - b.f05) <= 1e-12 && (c.T > b.T || (c.T === b.T && (c.M > b.M || (c.M === b.M && c.Z > b.Z))))) ? c : b), null);
  return { best: bestG, grid };
}
// Missing-clause wording threshold U on dev: F1 of "Not stated" reports over the gold-absent mandatory items (ties: no U, then the higher U).
async function tuneUnclear(docs, data, params, embedder) {
  const grid = [];
  for (const U of US) {
    const q = Object.assign({}, params);
    if (U === null) delete q.U; else q.U = U;
    let hit = 0, absent = 0, rep = 0, ok = 0;
    for (const p of docs) {
      const res = await run.analyse(p, data, q, embedder);
      const sc = run.scoreMode(p, res, data);
      hit += sc.missing.hit.length; absent += sc.missing.absent.length; rep += sc.missing.reported.length; ok += sc.missing.reportedOk.length;
    }
    const P = rep ? ok / rep : 0;
    const R = absent ? hit / absent : 0;
    grid.push({ U, f1: M.fBeta(P, R, 1), precision: P, recall: R, reported: rep });
  }
  const best = grid.reduce((b, c) => (!b || c.f1 > b.f1 + 1e-12 ? c : b), null);
  return { best, grid };
}
function today() { return new Date().toISOString().slice(0, 10); }
async function main() {
  const a = process.argv.slice(2);
  const runtime = a.indexOf('--runtime') >= 0 ? a[a.indexOf('--runtime') + 1] : 'browser';
  const dry = a.indexOf('--dry') >= 0;
  const note = a.indexOf('--note') >= 0 ? a[a.indexOf('--note') + 1] : '';
  const pf = preflight(ROOT, { split: 'dev' });
  if (!pf.ok) { pf.errors.forEach((e) => console.error('preflight: ' + e)); process.exit(1); }
  const data = run.loadData();
  const docs = run.loadCorpus('dev').map(run.prepare);
  const rtLib = require('./runtime.cjs');
  let rt;
  try { rt = await rtLib.openRuntime(runtime); } catch (e) { console.error('runtime ' + runtime + ' could not start: ' + e.message); process.exit(3); }
  let out;
  try {
    const feats = await typeFeatures(docs, data, rt.embedder);
    const ty = tuneTypes(feats, data.params);
    const params = Object.assign({}, data.params, { W_RULES: ty.W_RULES, ACCEPT_BLENDED: ty.ACCEPT_BLENDED, ACCEPT_RULES_ONLY: ty.ACCEPT_RULES_ONLY, MARGIN_RATIO: ty.MR });
    const tm = await tuneModel(docs, data, params, rt.embedder);
    const mp = Object.assign({}, params, { T: tm.best.T, M: tm.best.M, Z: tm.best.Z });
    const tu = await tuneUnclear(docs, data, mp, rt.embedder);
    if (tu.best.U !== null) mp.U = tu.best.U; else delete mp.U;
    out = { ty, tm, tu, params: mp };
  } finally { await rt.close(); }
  const sha = rtLib.modelSha256();
  const frozen = Object.assign({}, out.params, { tuned: !dry, tunedOn: 'dev', tunedAt: today(), runtime, modelSha256: sha,
    devResult: { note: 'tuned on this data, not evidence', typeAccuracyBlended: out.ty.blendedCorrect + '/' + docs.length, typeAccuracyRulesOnly: out.ty.rulesCorrect + '/' + docs.length,
      f05ModelFindings: out.tm.best.f05, modelPrecision: out.tm.best.precision, modelRecallOnRulesMissed: out.tm.best.recall, modelFindings: out.tm.best.modelFindings } });
  if (dry) delete frozen.tunedAt;
  if (!dry) fs.writeFileSync(path.join(ROOT, 'data', 'model-params.json'), JSON.stringify(frozen, null, 2) + '\n');
  const lines = ['', '## ' + today() + ' tune.cjs (' + (dry ? 'dry run, params file not written' : 'params written') + '; runtime ' + runtime + ')'];
  if (note) lines.push(note);
  lines.push('- doc type: W_RULES ' + out.ty.W_RULES + ', ACCEPT_BLENDED ' + out.ty.ACCEPT_BLENDED + ', ACCEPT_RULES_ONLY ' + out.ty.ACCEPT_RULES_ONLY + ', MARGIN_RATIO ' + out.ty.MR +
    '; dev type accuracy blended ' + out.ty.blendedCorrect + '/' + docs.length + ', rules-only ' + out.ty.rulesCorrect + '/' + docs.length + ' (tuned on this data, not evidence)');
  lines.push('- missing wording: U ' + out.tu.best.U + '; dev missing precision ' + out.tu.best.precision.toFixed(3) + ', recall ' + out.tu.best.recall.toFixed(3) + ' (tuned on this data, not evidence)');
  lines.push('- model: T ' + out.tm.best.T + ', M ' + out.tm.best.M + ', Z ' + out.tm.best.Z + '; F0.5 ' + out.tm.best.f05.toFixed(3) + ' (precision ' + out.tm.best.precision.toFixed(3) + ' over ' + out.tm.best.modelFindings +
    ' model findings, recall ' + out.tm.best.recall.toFixed(3) + ' over ' + out.tm.best.rulesMissed + ' rules-missed instances); tuned on this data, not evidence');
  fs.appendFileSync(path.join(ROOT, 'eval', 'HISTORY.md'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  if (a.indexOf('--grid') >= 0) out.tm.grid.forEach((g) => console.log(g.T + '\t' + g.M + '\t' + g.Z + '\t' + g.f05.toFixed(3) + '\t' + g.precision.toFixed(3) + '\t' + g.recall.toFixed(3) + '\t' + g.modelFindings));
}
module.exports = { tuneTypes, frange };
if (require.main === module) main().catch((e) => { console.error('tune failed: ' + (e && e.stack || e)); process.exit(1); });
