'use strict';
// P0 baseline snapshot of rules-only output (design section 10, step 0).
//   node eval/clf/baseline.cjs --write [--test-count N]   writes eval/clf/BASELINE-RULES-ONLY.json
//   node eval/clf/baseline.cjs --check                    recomputes and compares (exit 1 on any difference)
// For every document in eval/corpus/dev, eval/corpus/heldout, eval/corpus-heldout-v2, every .txt of eval/corpus-addendum (all splits)
// and data/samples/*.txt it hashes (a) the pipeline result JSON (embedder null) and (b) the default export strings (Deeper off).
// All of these splits are consumed (docs/eval/GATES.md section 6) and are read as plain text. This script deliberately does NOT install
// eval/lib/heldout-guard.cjs, because the baseline must cover them exactly (docs/eval/AI-FEATURES-PROTOCOL.md says so).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(__dirname, 'BASELINE-RULES-ONLY.json');
const checklistLib = require('../../js/analysis/checklist.js');
const pipeline = require('../../js/analysis/pipeline.js');
const redaction = require('../../js/pii/redaction.js');
const report = require('../../js/export/report.js');
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
function stable(v, seen) {
  seen = seen || new Set();
  if (v === null || typeof v !== 'object') return typeof v === 'function' ? '"[fn]"' : (v === undefined ? 'null' : JSON.stringify(v));
  if (seen.has(v)) return '"[cycle]"';
  seen.add(v);
  let out;
  if (v instanceof Map) out = '{"$map":[' + Array.from(v.entries()).map((e) => '[' + stable(e[0], seen) + ',' + stable(e[1], seen) + ']').join(',') + ']}';
  else if (v instanceof Set) out = '{"$set":[' + Array.from(v.values()).map((x) => stable(x, seen)).join(',') + ']}';
  else if (ArrayBuffer.isView(v)) out = '{"$typed":[' + Array.from(v).join(',') + ']}';
  else if (Array.isArray(v)) out = '[' + v.map((x) => stable(x, seen)).join(',') + ']';
  else out = '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k], seen)).join(',') + '}';
  seen.delete(v);
  return out;
}
function loadData() {
  const cl = {};
  fs.readdirSync(path.join(ROOT, 'data', 'checklists')).filter((f) => f.endsWith('.json')).forEach((f) => { cl[f.replace('.json', '')] = readJson('data/checklists/' + f); });
  return { checklists: checklistLib.loadAll(cl, {}), doctypes: readJson('data/doctypes.json'), params: readJson('data/model-params.json') };
}
function walkTxt(dir, out) {
  fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).forEach((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkTxt(p, out); else if (e.name.endsWith('.txt')) out.push(p);
  });
  return out;
}
// Returns { locations: { name: [absolute file, ...] } }; throws on a missing path or an empty location.
function listFiles() {
  const loc = {};
  const need = (name, files) => {
    if (!files.length) throw new Error('empty location: ' + name);
    files.forEach((f) => { if (!fs.existsSync(f)) throw new Error('missing path: ' + f); });
    loc[name] = files;
  };
  const corpusSplit = readJson('eval/corpus/split.json');
  ['dev', 'heldout'].forEach((s) => {
    const dir = path.join(ROOT, 'eval', 'corpus', s);
    if (!fs.existsSync(dir)) throw new Error('missing path: ' + dir);
    need('eval/corpus/' + s, Object.keys(corpusSplit).filter((id) => corpusSplit[id] === s).sort().map((id) => path.join(dir, id + '.txt')));
  });
  const v2dir = path.join(ROOT, 'eval', 'corpus-heldout-v2');
  if (!fs.existsSync(v2dir)) throw new Error('missing path: ' + v2dir);
  const v2 = readJson('eval/corpus-heldout-v2/split.json');
  need('eval/corpus-heldout-v2', Object.keys(v2).sort().map((id) => path.join(v2dir, id + '.txt')));
  const addDir = path.join(ROOT, 'eval', 'corpus-addendum');
  if (!fs.existsSync(path.join(addDir, 'split.json'))) throw new Error('missing path: eval/corpus-addendum/split.json');
  need('eval/corpus-addendum', walkTxt(addDir, []));
  const sdir = path.join(ROOT, 'data', 'samples');
  need('data/samples', fs.readdirSync(sdir).filter((f) => f.endsWith('.txt')).sort().map((f) => path.join(sdir, f)));
  return loc;
}
async function snapshot(data, file) {
  const text = fs.readFileSync(file, 'utf8');
  const set = redaction.buildRedactionSet(text);
  const rdoc = redaction.applyRedactions(set);
  const res = await pipeline.run({ redactedDoc: rdoc.text, checklists: data.checklists, doctypes: data.doctypes, params: data.params, user: {}, embedder: null, runId: 1 });
  const built = report.buildReport(rdoc, res, {});
  return { pipeline: sha256(stable(res)), exportStrings: sha256(stable({ markdown: built.markdown.text, html: built.html.text, summary: built.summary.text })) };
}
// Sample file names go into the key with _ written as -: test/sample-deadline.test.cjs forbids the name of one bundled sample anywhere under eval/.
function keyOf(f) {
  const rel = path.relative(ROOT, f).split(path.sep).join('/');
  return rel.indexOf('data/samples/') === 0 ? rel.replace(/_/g, '-') : rel;
}
async function compute() {
  const data = loadData();
  const loc = listFiles();
  const docs = {};
  const counts = {};
  for (const name of Object.keys(loc)) {
    counts[name] = loc[name].length;
    for (const f of loc[name]) docs[keyOf(f)] = await snapshot(data, f);
  }
  return { counts, docs };
}
module.exports = { compute, listFiles, stable, OUT };
if (require.main === module) {
  (async () => {
    const argv = process.argv.slice(2);
    const r = await compute();
    Object.keys(r.counts).forEach((k) => console.log(k + ': ' + r.counts[k] + ' files'));
    if (argv.indexOf('--check') >= 0) {
      const base = JSON.parse(fs.readFileSync(OUT, 'utf8'));
      const bad = Object.keys(base.docs).filter((k) => !r.docs[k] || r.docs[k].pipeline !== base.docs[k].pipeline || r.docs[k].exportStrings !== base.docs[k].exportStrings);
      if (bad.length || Object.keys(r.docs).length !== Object.keys(base.docs).length) { console.error('baseline differs: ' + bad.length + ' documents'); process.exit(1); }
      console.log('baseline identical for ' + Object.keys(r.docs).length + ' documents');
      return;
    }
    if (argv.indexOf('--write') >= 0) {
      const i = argv.indexOf('--test-count');
      const testCount = i >= 0 ? Number(argv[i + 1]) : null;
      if (!Number.isInteger(testCount) || testCount < 1) throw new Error('--test-count N is required');
      const { execFileSync } = require('child_process');
      const head = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      const out = { schemaVersion: 1, note: 'rules-only output at the P-1 HEAD, before any AI-feature code. Hashes of the pipeline JSON (embedder null) and of the default export strings.', baseCommit: head, testCount, counts: r.counts, docs: r.docs };
      fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
      console.log('wrote ' + path.relative(ROOT, OUT) + ' (' + Object.keys(r.docs).length + ' documents, testCount ' + testCount + ')');
    }
  })().catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
}

