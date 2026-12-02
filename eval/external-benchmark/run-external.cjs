'use strict';
// External benchmark runner (docs/eval/EXTERNAL-BENCHMARK-PROTOCOL.md). Run ONCE, both modes in one invocation, on the measured sample only.
//   node eval/external-benchmark/run-external.cjs --sanity                      dev slice only: checks the adapters work; computes no metric
//   node eval/external-benchmark/run-external.cjs --run --i-understand-single-run   measured sample; writes eval/external-benchmark/results/external-run.json (refuses a second time)
// Datasets are read from eval/external/ (git-ignored). No rule, parameter or checklist is read from or changed by external data.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
const EXT = path.join(ROOT, 'eval', 'external');
const OUT_DIR = path.join(__dirname, 'results');
const OUT_FILE = path.join(OUT_DIR, 'external-run.json');
const checklistLib = require('../../js/analysis/checklist.js');
const pipeline = require('../../js/analysis/pipeline.js');
const redaction = require('../../js/pii/redaction.js');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const git = (args) => execFileSync('git', ['-C', ROOT].concat(args), { encoding: 'utf8' }).trim();

// ---- mapping (protocol section 3, final) ----
const CUAD_MAP = {
  vendor: {
    term_and_start: ['Effective Date', 'Expiration Date'],
    auto_renewal: ['Renewal Term', 'Notice Period To Terminate Renewal'],
    liability_cap: ['Cap On Liability'],
    arbitration_jurisdiction: ['Governing Law'],
    termination_kill_fee: ['Termination For Convenience'],
    ip_deliverables: ['Ip Ownership Assignment']
  },
  employment: { non_compete: ['Non-Compete'], non_solicit: ['No-Solicit Of Customers', 'No-Solicit Of Employees'] }
};
const NLI_MAP = { non_solicit: 'nda-18', confidentiality_term: 'nda-19', data_sharing: 'nda-7' };
const CLA_MAP = { arbitration_jurisdiction: ['Labels_A', 'Labels_J'], unilateral_changes: ['Labels_CH'], liability_cap: ['Labels_LTD'] };
const WEAK = { cuad: ['arbitration_jurisdiction', 'termination_kill_fee'], contractnli: ['confidentiality_term', 'data_sharing'], claudette: [] };

// ---- adapters: each returns { id, text, units: [{ docType, itemId, goldPresent, goldSpans:[{start,end}], goldText }] } ----
function loadCuad(ids) {
  const j = readJson(path.join(EXT, 'CUAD_v1', 'CUAD_v1', 'CUAD_v1.json'));
  const byTitle = {};
  j.data.forEach((d) => { byTitle[d.title] = d; });
  return ids.map((id) => {
    const d = byTitle[id];
    if (!d) throw new Error('CUAD document missing: ' + id);
    const par = d.paragraphs[0];
    const labels = {};
    par.qas.forEach((q) => { labels[q.id.split('__').pop()] = q.answers || []; });
    const units = [];
    Object.keys(CUAD_MAP).forEach((dt) => Object.keys(CUAD_MAP[dt]).forEach((item) => {
      const spans = [];
      const texts = [];
      CUAD_MAP[dt][item].forEach((lab) => (labels[lab] || []).forEach((a) => {
        if (a.text) { spans.push({ start: a.answer_start, end: a.answer_start + a.text.length }); texts.push(a.text); }
      }));
      units.push({ docType: dt, itemId: item, goldPresent: spans.length > 0, goldSpans: spans, goldText: texts });
    }));
    return { id, text: par.context, units };
  });
}
function loadNli(ids, split) {
  const j = readJson(path.join(EXT, 'contract-nli', split + '.json'));
  const byId = {};
  j.documents.forEach((d) => { byId[String(d.id)] = d; });
  return ids.map((id) => {
    const d = byId[String(id)];
    if (!d) throw new Error('ContractNLI document missing: ' + id);
    const ann = d.annotation_sets[0].annotations;
    const units = Object.keys(NLI_MAP).map((item) => {
      const a = ann[NLI_MAP[item]];
      const present = !!a && a.choice !== 'NotMentioned';
      const spans = present ? a.spans.map((s) => ({ start: d.spans[s][0], end: d.spans[s][1] })) : [];
      return { docType: 'nda', itemId: item, goldPresent: present, goldSpans: spans, goldText: spans.map((s) => d.text.slice(s.start, s.end)) };
    });
    return { id: String(id), text: d.text, units };
  });
}
function loadClaudette(names) {
  const base = path.join(EXT, 'claudette-ToS', 'ToS');
  return names.map((name) => {
    const lines = fs.readFileSync(path.join(base, 'Sentences', name + '.txt'), 'utf8').split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const offs = [];
    let pos = 0;
    lines.forEach((l) => { offs.push({ start: pos, end: pos + l.length }); pos += l.length + 1; });
    const units = Object.keys(CLA_MAP).map((item) => {
      const hit = {};
      CLA_MAP[item].forEach((dir) => {
        const f = path.join(base, dir, name + '.txt');
        if (!fs.existsSync(f)) return;
        const lab = fs.readFileSync(f, 'utf8').split(/\r?\n/).filter((x) => x !== '');
        if (lab.length !== lines.length) throw new Error('label count differs from sentence count: ' + dir + '/' + name);
        lab.forEach((v, i) => { if (v.trim() === '1') hit[i] = true; });
      });
      const idx = Object.keys(hit).map(Number);
      return { docType: 'tos', itemId: item, goldPresent: idx.length > 0, goldSpans: idx.map((i) => offs[i]), goldText: [], goldSentences: idx };
    });
    return { id: name, text: lines.join('\n'), units };
  });
}

// ---- pipeline glue ----
function loadData() {
  const cl = {};
  fs.readdirSync(path.join(ROOT, 'data', 'checklists')).filter((f) => f.endsWith('.json')).forEach((f) => { cl[f.replace('.json', '')] = readJson(path.join(ROOT, 'data', 'checklists', f)); });
  return { checklists: checklistLib.loadAll(cl, {}), doctypes: readJson(path.join(ROOT, 'data', 'doctypes.json')), params: readJson(path.join(ROOT, 'data', 'model-params.json')) };
}
function toT(rdoc, span) {
  try { const r = redaction.toOriginal(rdoc, span.start, span.end); return { start: r[0], end: r[1] }; } catch (e) { return null; }
}
const ov = (a, b) => Math.min(a.end, b.end) > Math.max(a.start, b.start);
async function analyse(rdoc, data, docType, embedder) {
  return pipeline.run({ redactedDoc: rdoc.text, checklists: data.checklists, doctypes: data.doctypes, params: data.params, user: {}, embedder: embedder || null, runId: 1, docTypeOverride: docType });
}
// Per (document, docType) detections: itemId -> { detected, hitGold(goldSpans) }.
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
async function processDoc(doc, data, embedder, trunc) {
  const set = redaction.buildRedactionSet(doc.text);
  if (set.redactionFailed) throw new Error('redaction failed: ' + doc.id);
  const rdoc = redaction.applyRedactions(set);
  const types = Array.from(new Set(doc.units.map((u) => u.docType)));
  const perType = {};
  for (const dt of types) {
    const rr = await analyse(rdoc, data, dt, null);
    const rm = embedder ? await analyse(rdoc, data, dt, embedder) : null;
    perType[dt] = { rules: detections(rr, rdoc), model: rm ? detections(rm, rdoc) : null, modelUsed: rm ? !!(rm.model && rm.model.used) : null };
  }
  return doc.units.map((u) => {
    const r = scoreUnit(u, perType[u.docType].rules);
    const m = perType[u.docType].model ? scoreUnit(u, perType[u.docType].model) : null;
    const rec = { docId: doc.id, docType: u.docType, itemId: u.itemId, goldPresent: u.goldPresent, goldSpanCount: u.goldSpans.length,
      rules: { detected: r.detected, loc: r.loc }, model: m ? { detected: m.detected, loc: m.loc, modelUsed: perType[u.docType].modelUsed } : null };
    if (u.goldPresent) rec.goldExcerpts = trunc ? u.goldText.slice(0, 3).map((t) => t.replace(/\s+/g, ' ').slice(0, 160)) : (u.goldSentences ? { sentenceIndexes: u.goldSentences } : []);
    return rec;
  });
}

async function main() {
  const argv = process.argv.slice(2);
  const sanity = argv.indexOf('--sanity') >= 0;
  const run = argv.indexOf('--run') >= 0 && argv.indexOf('--i-understand-single-run') >= 0;
  if (!sanity && !run) { console.error('usage: --sanity | --run --i-understand-single-run'); process.exit(2); }
  const sample = readJson(path.join(__dirname, 'SAMPLE.json'));
  const data = loadData();
  if (sanity) {
    const sets = [
      ['cuad', loadCuad(sample.cuad.dev), true],
      ['contractnli', loadNli(sample.contractnli.dev, 'dev'), true],
      ['claudette', loadClaudette(sample.claudette.dev), false]
    ];
    for (const [name, docs] of sets) {
      for (const d of docs) {
        let okOffsets = true;
        d.units.forEach((u) => u.goldSpans.forEach((g) => { if (!(g.start >= 0 && g.end <= d.text.length && g.end > g.start)) okOffsets = false; }));
        const recs = await processDoc(d, data, null, true);
        console.log(name + ' ' + sha256(d.id).slice(0, 8) + ' chars ' + d.text.length + ' units ' + recs.length + ' offsets ' + (okOffsets ? 'ok' : 'BAD') + ' pipeline ok');
      }
    }
    console.log('sanity done; no metric computed');
    return;
  }
  if (fs.existsSync(OUT_FILE)) { console.error('REFUSED: ' + path.relative(ROOT, OUT_FILE) + ' exists. The benchmark is run once.'); process.exit(1); }
  const toolCommit = 'd2a3bce';
  const changed = git(['diff', '--name-only', toolCommit, 'HEAD', '--', 'js', 'data']);
  if (changed) { console.error('REFUSED: tool files changed since ' + toolCommit + ':\n' + changed); process.exit(1); }
  const rtLib = require('../runtime.cjs');
  const modelSha = rtLib.modelSha256();
  if (modelSha !== 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1') { console.error('REFUSED: model hash differs: ' + modelSha); process.exit(1); }
  const sampleSha = sha256(fs.readFileSync(path.join(__dirname, 'SAMPLE.json')));
  if (sampleSha !== 'afeae01d661f01aa66aba425ebc5c5ca96920dacf97a8afbee0fb08172b9c95f') { console.error('REFUSED: SAMPLE.json hash differs: ' + sampleSha); process.exit(1); }
  const meta = { startedAt: new Date().toISOString(), node: process.version, toolCommit, head: git(['rev-parse', 'HEAD']), protocolCommit: 'f956d7e', model: { id: 'Xenova/all-MiniLM-L6-v2', sha256: modelSha },
    sampleSha256: sampleSha, seed: sample.seed, params: data.params, weakMappings: WEAK, maps: { cuad: CUAD_MAP, contractnli: NLI_MAP, claudette: CLA_MAP } };
  const rt = await rtLib.openRuntime('browser');
  meta.runtimeInfo = rt.info;
  const units = [];
  try {
    const sets = [
      ['cuad', loadCuad(sample.cuad.measure), true],
      ['contractnli', loadNli(sample.contractnli.measure, 'test'), true],
      ['claudette', loadClaudette(sample.claudette.measure), false]
    ];
    for (const [name, docs, trunc] of sets) {
      let n = 0;
      for (const d of docs) {
        const recs = await processDoc(d, data, rt.embedder, trunc);
        recs.forEach((r) => { r.dataset = name; units.push(r); });
        n++;
        if (n % 10 === 0) console.log(name + ' ' + n + '/' + docs.length);
      }
      console.log(name + ' done ' + docs.length);
    }
  } finally { await rt.close(); }
  meta.finishedAt = new Date().toISOString();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify({ meta, units }, null, 1), { flag: 'wx' });
  console.log('wrote ' + path.relative(ROOT, OUT_FILE) + ' units ' + units.length);
}
main().catch((e) => { console.error('ERROR: ' + (e && e.stack || e)); process.exit(1); });
