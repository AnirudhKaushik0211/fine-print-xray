'use strict';
// Dev-only table for the Ask "Close wording" label floor. Reads the 25 designated training-pool (cDev) documents only; never a held-out split. Writes no file.
//   node scripts/ask-dev-label-floor.cjs
// RULE (written into docs/EVAL-REPORT.md before this script was run):
//   CLOSE_FLOOR = the smallest 0.05 step, not below the existing 0.50, at which at most 25 percent of the dev gold-absent units have a best score >= the step.
// For each label floor F in 0.40, 0.45, ... 0.70 it prints: the share of gold-absent dev units with best >= F, the share of gold-present dev units with best >= F,
// and the top-3 hit rate among gold-present units with best >= F. The flow copies evaluate() and scoreDoc() of eval/ask/run.cjs (study only; that file is not edited).
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const run = require('../eval/ask/run.cjs');
const STEPS = [0.40, 0.45, 0.50, 0.55, 0.60, 0.65, 0.70];
const pct = (k, n) => (n ? (100 * k / n).toFixed(1) + '%' : 'n/a');
// units: scoreDoc() output. Returns the table rows and the rule's result.
function table(units) {
  const g = units.filter((u) => u.goldPresent);
  const a = units.filter((u) => !u.goldPresent);
  const rows = STEPS.map((f) => {
    const gp = g.filter((u) => u.best >= f - 1e-9);
    const ga = a.filter((u) => u.best >= f - 1e-9);
    const hit = gp.filter((u) => u.mini.top3).length;
    return { floor: f, absentAtOrAbove: ga.length, absentShare: ga.length / a.length, presentAtOrAbove: gp.length, presentShare: gp.length / g.length, top3Hits: hit, top3Rate: gp.length ? hit / gp.length : null };
  });
  const chosen = rows.filter((r) => r.floor >= 0.50 - 1e-9 && r.absentShare <= 0.25 + 1e-12)[0];
  return { rows, goldPresent: g.length, goldAbsent: a.length, closeFloor: chosen ? chosen.floor : null };
}
async function main() {
  const heldout = readJson(path.join(ROOT, 'eval', 'clf', 'HELDOUT.json'));
  const ids = heldout.cDev;
  const held = new Set((heldout.heldout || []).map((r) => r.id));
  if (!Array.isArray(ids) || ids.length === 0) throw new Error('no cDev documents');
  const overlap = ids.filter((id) => held.has(id));
  if (overlap.length) { console.error('REFUSED: cDev overlaps the held-out split: ' + overlap.slice(0, 5).join(', ')); process.exit(1); }
  const { externalDir } = require('../eval/lib/external-dir.cjs');
  const { openRuntime } = require('../eval/runtime.cjs');
  const rt = await openRuntime('browser');
  let out;
  try { out = await evaluateDev(ids, rt, externalDir()); } finally { await rt.close(); }
  const t = table(out.units);
  console.log('cDev documents ' + out.nDocs + ', units ' + out.units.length + ' (gold-present ' + t.goldPresent + ', gold-absent ' + t.goldAbsent + ')');
  console.log('floor | gold-absent >= F | gold-present >= F | top-3 hit rate among gold-present >= F');
  t.rows.forEach((r) => console.log(r.floor.toFixed(2) + ' | ' + r.absentAtOrAbove + '/' + t.goldAbsent + ' (' + pct(r.absentAtOrAbove, t.goldAbsent) + ') | ' + r.presentAtOrAbove + '/' + t.goldPresent + ' (' + pct(r.presentAtOrAbove, t.goldPresent) + ') | ' + r.top3Hits + '/' + r.presentAtOrAbove + ' (' + pct(r.top3Hits, r.presentAtOrAbove) + ')'));
  console.log('CLOSE_FLOOR by the rule: ' + (t.closeFloor === null ? 'none of the steps up to 0.70 qualifies' : t.closeFloor.toFixed(2)));
}
// Same flow as evaluate() in eval/ask/run.cjs, restricted to the ids passed in (cDev only).
async function evaluateDev(ids, rt, ext) {
  const E = require('../eval/clf/embed-cache.cjs');
  const redaction = require('../js/pii/redaction.js');
  const { loadDocs } = require('../eval/clf/cuad-adapter.cjs');
  const questions = readJson(path.join(ROOT, 'eval', 'ask', 'questions.json')).questions;
  const docs = loadDocs(ext, ids);
  if (docs.length !== ids.length) throw new Error('documents missing from CUAD');
  const cache = E.cacheDir(ext);
  const qVecs = await rt.embedder.embed(questions.map((q) => q.text));
  const units = [];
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
    run.scoreDoc(doc.id, questions, qVecs, clauses, texts, vv, gold).forEach((u) => units.push(u));
  }
  return { units, nDocs: docs.length };
}
module.exports = { table, STEPS };
if (require.main === module) main().catch((e) => { console.error('ERROR: ' + (e && e.stack || e)); process.exit(1); });
