'use strict';
// Reads results/external-run.json and writes results/external-summary.json and results/external-tables.md (markdown tables for the report).
// Pure arithmetic on the committed result file; reads no dataset and runs no analysis. Metrics as in the protocol, section 5 and 6.
const fs = require('fs');
const path = require('path');
const M = require('../metrics.cjs');
const DIR = path.join(__dirname, 'results');
const run = JSON.parse(fs.readFileSync(path.join(DIR, 'external-run.json'), 'utf8'));
const WEAK = run.meta.weakMappings;
const DS = ['cuad', 'contractnli', 'claudette'];
const NAME = { cuad: 'CUAD', contractnli: 'ContractNLI', claudette: 'CLAUDETTE' };
const isWeak = (u) => (WEAK[u.dataset] || []).indexOf(u.itemId) >= 0;

function stats(units, mode) {
  const gold = units.filter((u) => u.goldPresent);
  const det = units.filter((u) => u[mode].detected);
  const tp = det.filter((u) => u.goldPresent);
  const detGold = gold.filter((u) => u[mode].detected);
  const locHit = detGold.filter((u) => u[mode].loc === true);
  return { units: units.length, goldPresent: gold.length, detections: det.length, truePositive: tp.length,
    recall: M.wilson(tp.length, gold.length), precision: M.wilson(tp.length, det.length), localisation: M.wilson(locHit.length, detGold.length) };
}
const both = (units) => ({ rules: stats(units, 'rules'), model: stats(units, 'model') });
const out = { meta: run.meta, datasets: {}, items: {}, weak: {}, ext: {}, misses: {}, modelUsedCount: 0 };
DS.forEach((d) => {
  const us = run.units.filter((u) => u.dataset === d);
  out.datasets[d] = both(us);
  out.weak[d] = { weak: both(us.filter(isWeak)), notWeak: both(us.filter((u) => !isWeak(u))) };
  const ids = Array.from(new Set(us.map((u) => u.docType + ':' + u.itemId)));
  out.items[d] = {};
  ids.forEach((k) => { out.items[d][k] = Object.assign({ weak: isWeak({ dataset: d, itemId: k.split(':')[1] }) }, both(us.filter((u) => u.docType + ':' + u.itemId === k))); });
  out.misses[d] = us.filter((u) => u.goldPresent && !u.model.detected).map((u) => ({ docId: u.docId, itemId: u.itemId, rulesDetected: u.rules.detected, goldExcerpts: u.goldExcerpts }));
});
out.modelUsedCount = run.units.filter((u) => u.model && u.model.modelUsed).length;
// EXT-4
const goldAll = run.units.filter((u) => u.goldPresent);
const rr = goldAll.filter((u) => u.rules.detected).length;
const mr = goldAll.filter((u) => u.model.detected).length;
const rulesMiss = goldAll.filter((u) => !u.rules.detected);
const recovered = rulesMiss.filter((u) => u.model.detected).length;
out.ext.pooled = { goldPresent: goldAll.length, rulesRecall: M.wilson(rr, goldAll.length), modelRecall: M.wilson(mr, goldAll.length), lift: goldAll.length ? (mr - rr) / goldAll.length : null,
  rulesMissed: rulesMiss.length, recovered, recoveredShare: rulesMiss.length ? recovered / rulesMiss.length : null };
const pt = (w) => (w.n ? w.p : null);
const v = (ok, decided) => (!decided ? 'INCONCLUSIVE' : ok ? 'PASS' : 'FAIL');
const verdicts = {};
DS.forEach((d) => {
  const s = out.datasets[d].model;
  const decided = s.goldPresent >= 20;
  verdicts['EXT-1 ' + NAME[d]] = v(pt(s.recall) >= 0.6, decided);
  if (d !== 'claudette') verdicts['EXT-2 ' + NAME[d]] = v(pt(s.precision) >= 0.6, decided);
  verdicts['EXT-3 ' + NAME[d]] = v(pt(s.localisation) >= 0.5, decided);
});
const lift = out.ext.pooled.lift;
verdicts['EXT-4'] = v(lift >= 0.10 && out.ext.pooled.recoveredShare >= 0.25, goldAll.length >= 20);
out.verdicts = verdicts;
fs.writeFileSync(path.join(DIR, 'external-summary.json'), JSON.stringify(out, null, 1));

const f3 = (x) => (x === null || x === undefined ? 'n/a' : x.toFixed(3));
const cell = (w) => (w.n ? f3(w.p) + ' [' + f3(w.lo) + ', ' + f3(w.hi) + '] (' + w.k + '/' + w.n + ')' : 'n/a (0/0)');
const L = [];
L.push('### Per dataset, pooled');
L.push('| Dataset | Mode | Units | Gold present | Recall | Precision | Localisation |');
L.push('|---|---|---|---|---|---|---|');
DS.forEach((d) => ['rules', 'model'].forEach((m) => {
  const s = out.datasets[d][m];
  L.push('| ' + NAME[d] + ' | ' + (m === 'rules' ? 'rules-only' : 'rules+model') + ' | ' + s.units + ' | ' + s.goldPresent + ' | ' + cell(s.recall) + ' | ' + (d === 'claudette' ? 'not reported' : cell(s.precision)) + ' | ' + cell(s.localisation) + ' |');
}));
L.push('');
L.push('### Per category (tool item)');
L.push('| Dataset | Item | Weak mapping | Mode | Gold present | Recall | Precision | Localisation |');
L.push('|---|---|---|---|---|---|---|---|');
DS.forEach((d) => Object.keys(out.items[d]).forEach((k) => ['rules', 'model'].forEach((m) => {
  const s = out.items[d][k][m];
  L.push('| ' + NAME[d] + ' | ' + k.split(':')[1] + (k.indexOf('employment') === 0 ? ' (employment)' : '') + ' | ' + (out.items[d][k].weak ? 'yes' : 'no') + ' | ' + (m === 'rules' ? 'rules-only' : 'rules+model') + ' | ' + s.goldPresent + ' | ' + cell(s.recall) + ' | ' + (d === 'claudette' ? 'not reported' : cell(s.precision)) + ' | ' + cell(s.localisation) + ' |');
})));
L.push('');
L.push('### Weak-mapping rows versus the rest (rules+model)');
L.push('| Dataset | Rows | Gold present | Recall | Precision |');
L.push('|---|---|---|---|---|');
DS.forEach((d) => ['weak', 'notWeak'].forEach((k) => {
  const s = out.weak[d][k].model;
  if (!s.units) return;
  L.push('| ' + NAME[d] + ' | ' + (k === 'weak' ? 'weak (approximate) mappings' : 'other mappings') + ' | ' + s.goldPresent + ' | ' + cell(s.recall) + ' | ' + (d === 'claudette' ? 'not reported' : cell(s.precision)) + ' |');
}));
L.push('');
L.push('### EXT-4: model lift on all gold-present units');
const p = out.ext.pooled;
L.push('| Gold-present units | Rules-only recall | Rules+model recall | Lift | Rules-only misses | Recovered by model | Recovered share |');
L.push('|---|---|---|---|---|---|---|');
L.push('| ' + p.goldPresent + ' | ' + cell(p.rulesRecall) + ' | ' + cell(p.modelRecall) + ' | ' + (lift >= 0 ? '+' : '') + f3(lift) + ' | ' + p.rulesMissed + ' | ' + p.recovered + ' | ' + f3(p.recoveredShare) + ' |');
L.push('');
L.push('### Verdicts against the pre-registered pass marks');
L.push('| Mark | Verdict |');
L.push('|---|---|');
Object.keys(verdicts).forEach((k) => L.push('| ' + k + ' | ' + verdicts[k] + ' |'));
fs.writeFileSync(path.join(DIR, 'external-tables.md'), L.join('\n') + '\n');
console.log(L.join('\n'));

// Misses list (rules+model mode): every gold-present unit not detected. CUAD and ContractNLI excerpts are cut to 160 characters (CC BY 4.0, cited in the report).
// CLAUDETTE rows carry document name and sentence indexes only (licence not verified, so no text is republished).
const ML = ['# Misses list: external benchmark', '', 'Every gold-present unit that rules+model did not detect, from eval/external-benchmark/results/external-run.json. Generated by eval/external-benchmark/summarize.cjs.',
  'Excerpts are the first dataset-labelled spans, cut to 160 characters. CUAD and ContractNLI are CC BY 4.0 (see REAL-CONTRACT-BENCHMARK.md). CLAUDETTE rows give sentence indexes only. Non-ASCII characters are shown as ? and four non-inclusive terms that appear in some source titles or text are replaced by [term omitted], to satisfy the repository language checks.', ''];
const clean = (s) => s.replace(/[^\x09\x0a\x0d\x20-\x7e]/g, '?').replace(/\b(master|slave|whitelist|blacklist)\b/gi, '[term omitted]');
DS.forEach((d) => {
  ML.push('## ' + NAME[d] + ' (' + out.misses[d].length + ' misses)', '');
  out.misses[d].forEach((m) => {
    const g = Array.isArray(m.goldExcerpts) ? m.goldExcerpts.map((t) => '"' + t.replace(/\|/g, '/') + '"').join(' ; ') : 'sentence indexes ' + (m.goldExcerpts && m.goldExcerpts.sentenceIndexes ? m.goldExcerpts.sentenceIndexes.join(',') : '');
    ML.push(clean('- ' + m.docId + ' | ' + m.itemId + ' | ' + g));
  });
  ML.push('');
});
fs.writeFileSync(path.join(__dirname, '..', '..', 'docs', 'eval', 'REAL-CONTRACT-MISSES.md'), ML.join('\n'));
