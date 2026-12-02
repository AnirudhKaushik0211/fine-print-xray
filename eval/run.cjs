'use strict';
// Eval runner (design 16.3). Usage:
//   node eval/run.cjs --split dev|heldout|heldout-v2 [--model on|off] [--runtime browser|node] [--i-understand-single-run]
// preflight runs first. Writes eval/results/<split>-<mode>-<runtime>-<timestamp>.json. Prints no document text.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
// Held-out files can be read only when this file is the entry point, the split is a held-out one and --i-understand-single-run is given.
{
  const argv = process.argv.slice(2);
  const sp = argv.indexOf('--split') >= 0 ? argv[argv.indexOf('--split') + 1] : '';
  require('./lib/heldout-guard.cjs').install({ singleRun: require.main === module && (sp === 'heldout' || sp === 'heldout-v2') && argv.indexOf('--i-understand-single-run') >= 0 });
}
const { preflight } = require('./preflight.cjs');
const M = require('./metrics.cjs');
const checklistLib = require('../js/analysis/checklist.js');
const pipeline = require('../js/analysis/pipeline.js');
const grounding = require('../js/analysis/grounding.js');
const cost = require('../js/analysis/cost.js');
const redaction = require('../js/pii/redaction.js');
const report = require('../js/export/report.js');
const leakcheck = require('../js/export/leakcheck.js');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
function loadData() {
  const checklists = {};
  fs.readdirSync(path.join(ROOT, 'data', 'checklists')).filter((f) => f.endsWith('.json')).forEach((f) => {
    checklists[f.replace('.json', '')] = readJson('data/checklists/' + f);
  });
  return { checklists: checklistLib.loadAll(checklists, {}), doctypes: readJson('data/doctypes.json'), params: readJson('data/model-params.json') };
}
// Reads ONLY the documents of the named split (the held-out files are read only when split is heldout).
// heldout-v2 lives in its own folder with its own split table (GATES.md AMENDMENT 2).
function loadCorpus(split) {
  if (split === 'heldout-v2') {
    const dir2 = path.join(ROOT, 'eval', 'corpus-heldout-v2');
    const t2 = JSON.parse(fs.readFileSync(path.join(dir2, 'split.json'), 'utf8'));
    return Object.keys(t2).sort().map((id) => ({ id, text: fs.readFileSync(path.join(dir2, id + '.txt'), 'utf8'), gold: JSON.parse(fs.readFileSync(path.join(dir2, id + '.gold.json'), 'utf8')) }));
  }
  const table = readJson('eval/corpus/split.json');
  return Object.keys(table).filter((id) => table[id] === split).sort().map((id) => {
    const dir = path.join(ROOT, 'eval', 'corpus', split);
    return { id, text: fs.readFileSync(path.join(dir, id + '.txt'), 'utf8'), gold: JSON.parse(fs.readFileSync(path.join(dir, id + '.gold.json'), 'utf8')) };
  });
}
function prepare(doc) {
  const set = redaction.buildRedactionSet(doc.text);
  const rdoc = redaction.applyRedactions(set);
  return Object.assign({}, doc, { set, rdoc });
}
function toT(rdoc, span) {
  try { const r = redaction.toOriginal(rdoc, span.start, span.end); return { start: r[0], end: r[1] }; } catch (e) { return null; }
}
function analyse(p, data, params, embedder) {
  return pipeline.run({ redactedDoc: p.rdoc.text, checklists: data.checklists, doctypes: data.doctypes, params, user: {}, embedder: embedder || null, runId: 1 });
}
function scoreMode(p, res, data) {
  const gold = p.gold;
  const fT = res.findings.map((f) => ({ itemId: f.itemId, source: f.source, span: toT(p.rdoc, f.span), numbers: f.numbers })).filter((f) => f.span);
  const mandatory = (data.checklists[gold.type] ? data.checklists[gold.type].items : []).filter((i) => i.mustState && i.kind !== 'riskOnly').map((i) => i.id);
  const viol = (res.violations || []).length + grounding.verifyGrounded(res).length;
  const checked = res.findings.length + res.findings.reduce((s, f) => s + f.numbers.length, 0) + (res.violations || []).length;
  const costs = [];
  if (res.docType.type !== 'unsure') {
    const users = {};
    (gold.cost || []).forEach((c) => { users[JSON.stringify(c.user || {})] = c.user || {}; });
    Object.keys(users).forEach((k) => {
      cost.runAll({ docType: res.docType.type, findings: res.findings, user: users[k] }).forEach((r) => costs.push(Object.assign({ userKey: k }, r)));
    });
  }
  const costEval = (gold.cost || []).map((c) => M.evalCost([c], costs.filter((r) => r.userKey === JSON.stringify(c.user || {})))[0]);
  return {
    docType: { type: res.docType.type, mode: res.docType.mode, ok: res.docType.type === gold.type },
    clauses: M.evalClauses(gold.items, fT),
    missing: M.evalMissing(gold.items, mandatory, res.missing.items.map((i) => i.itemId)),
    grounding: { checked, violations: viol },
    numbers: M.evalNumbers(gold.numbers || {}, res.findings),
    cost: costEval
  };
}
function scorePii(p, res) {
  const active = p.set.spans.filter((s) => s.active).map((s) => ({ start: s.start, end: s.end }));
  const items = M.evalPii(p.gold.pii || [], active);
  let built = null;
  try { built = report.buildReport(p.rdoc, res, {}); } catch (e) { built = null; }
  if (built) {
    (p.gold.pii || []).forEach((g, i) => {
      let leaked = false;
      ['markdown', 'html', 'summary'].forEach((k) => {
        const part = built[k];
        if (!part || typeof part.text !== 'string') return;
        const r = leakcheck.check({ text: part.text, regions: part.regions || [], originals: [{ value: g.value, type: g.type, placeholder: '[X_1]' }], detect: () => [] });
        if (r.hits.length) leaked = true;
      });
      items[i].leaked = leaked;
    });
  }
  return {
    items,
    protectedTotal: (p.gold.protected || []).length,
    protectedRedacted: M.evalProtected(p.gold.protected || [], active),
    falsePositives: M.falsePositives(active, p.gold.pii || []),
    exportBuilt: !!built
  };
}
async function evalDocs(docs, data, params, embedder, withModel) {
  const out = [];
  for (const p of docs) {
    const rec = { id: p.id, type: p.gold.type, rules: null, model: null };
    const resRules = await analyse(p, data, params, null);
    rec.rules = scoreMode(p, resRules, data);
    let resFinal = resRules;
    if (withModel) {
      const resModel = await analyse(p, data, params, embedder);
      rec.model = scoreMode(p, resModel, data);
      rec.model.modelUsed = !!(resModel.model && resModel.model.used);
      resFinal = resModel;
    }
    rec.pii = scorePii(p, resFinal);
    out.push(rec);
  }
  return out;
}
function git(args) { try { return execFileSync('git', ['-C', ROOT].concat(args), { encoding: 'utf8' }).trim(); } catch (e) { return null; } }
function arg(a, name) { const i = a.indexOf(name); return i >= 0 ? a[i + 1] : undefined; }
async function main() {
  const a = process.argv.slice(2);
  const split = arg(a, '--split');
  const modelFlag = arg(a, '--model') || 'on';
  const runtime = arg(a, '--runtime') || 'browser';
  if (['dev', 'heldout', 'heldout-v2'].indexOf(split) < 0 || ['on', 'off'].indexOf(modelFlag) < 0 || ['browser', 'node'].indexOf(runtime) < 0) {
    console.error('usage: node eval/run.cjs --split dev|heldout|heldout-v2 [--model on|off] [--runtime browser|node] [--i-understand-single-run]');
    process.exit(2);
  }
  const pf = preflight(ROOT, { split, singleRunFlag: a.indexOf('--i-understand-single-run') >= 0 });
  if (!pf.ok) { pf.errors.forEach((e) => console.error('preflight: ' + e)); process.exit(1); }
  const data = loadData();
  const withModel = modelFlag === 'on';
  const docs = loadCorpus(split).map(prepare);
  const rtLib = require('./runtime.cjs');
  let rt = null;
  const meta = { split, mode: withModel ? 'both' : 'rules', runtime: withModel ? runtime : 'none', startedAt: new Date().toISOString(), node: process.version,
    head: git(['rev-parse', 'HEAD']), gatesCommit: pf.gatesCommit, params: data.params, model: null };
  if (withModel) {
    try { rt = await rtLib.openRuntime(runtime); } catch (e) {
      console.error('runtime ' + runtime + ' could not start: ' + e.message);
      process.exit(3);
    }
    meta.runtimeInfo = rt.info;
    meta.model = { id: 'Xenova/all-MiniLM-L6-v2', sha256: rtLib.modelSha256() };
  }
  let docsOut;
  try { docsOut = await evalDocs(docs, data, data.params, rt && rt.embedder, withModel); } finally { if (rt) await rt.close(); }
  const metrics = M.aggregate(docsOut);
  meta.finishedAt = new Date().toISOString();
  const result = Object.assign({ schema: 1 }, meta, { docs: docsOut, metrics });
  const dir = path.join(ROOT, 'eval', 'results');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = meta.finishedAt.replace(/[:.]/g, '-');
  const file = path.join(dir, split + '-' + meta.mode + '-' + meta.runtime + '-' + stamp + '.json');
  fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
  const gate = require('./gate.cjs');
  const gates = readJson('eval/gates.json');
  console.log((split === 'dev' ? 'DEV numbers (tuned on this data, not evidence)' : split === 'heldout-v2' ? 'HELDOUT-V2 numbers (run 2, single run)' : 'HELD-OUT numbers (single run)') + '; runtime ' + meta.runtime + '; ' + docsOut.length + ' documents');
  gate.evaluate(metrics, gates, { statics: {}, runtimeLabel: runtime === 'node' && withModel ? 'node-ort, not the shipping runtime' : '' })
    .forEach((x) => console.log(x.id + '\t' + x.verdict + '\t' + x.value));
  console.log('wrote ' + path.relative(ROOT, file).split(path.sep).join('/'));
}
module.exports = { loadData, loadCorpus, prepare, analyse, scoreMode, scorePii, evalDocs, toT };
if (require.main === module) main().catch((e) => { console.error('run failed: ' + (e && e.stack || e)); process.exit(1); });
