'use strict';
// Single run of feature D, Highlight to simplify (docs/eval/AI-FEATURES-PROTOCOL.md section 8, AMENDMENT 7). Run ONCE, in the results step.
//   node eval/simplify/run.cjs --check                                pre-flight only: prints the probe decision and every refusal reason, computes no metric
//   node eval/simplify/run.cjs --run --i-understand-single-run        the run (or the NOT RUN record); writes eval/simplify/results/d-result.json (refuses a second time)
//   node eval/simplify/run.cjs --rate <ratings.json>                  adds the one-rater ratings to the stored outputs; writes d-result-rated.json (never calls an engine)
// Probe gate: when docs/eval/BUILTIN-AI-PROBE.json says verdict.decision is not RUN, no engine is started and no other model is used. The run writes a
// NOT RUN record carrying the probe reason and exits 0.
// With a RUN decision the runner opens the probe's browser and profile, serves eval-simplify.html and passes the four engine fields of each of the 36
// highlights to the page (the page only calls the engine). Retrieval, the leak check, the safeguards and the checks run here, in js/simplify/service.js.
// Ratings file: { "<slot>": { "faithfulness": "keeps" | "loses_detail" | "changes_meaning", "invented": false } } from one reader (not independent of the author).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { sha256File, sha256Text } = require('../lib/hash.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(__dirname, 'results');
const OUT_FILE = path.join(OUT_DIR, 'd-result.json');
const RATED_FILE = path.join(OUT_DIR, 'd-result-rated.json');
const PROBE_FILE = path.join(ROOT, 'docs', 'eval', 'BUILTIN-AI-PROBE.json');
const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const PROFILE = { chrome: path.join(LOCAL, 'fpx-probe-profile-chrome'), edge: path.join(LOCAL, 'fpx-probe-profile-edge') };
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'];
const OMIT = ['--disable-background-networking', '--disable-extensions', '--disable-sync'];
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const readability = require('./readability.cjs');
const independent = require('./independent-check.cjs');
const SAFEGUARD_REASONS = ['number', 'new_term', 'obligation_negation', 'empty', 'too_long', 'markup'];
const ENGINE_REASONS = ['timeout', 'engine_error'];
// Guard reference (design 6.6): the A-SHIP commit when the classifier shipped, else the P2 freeze commit.
function guardTag(exists) { return exists('FPX-A-SHIP') ? 'FPX-A-SHIP' : 'FPX-P2-FREEZE'; }
// Pure refusal rules. ctx: { resultsExists, dSetSha, gates { dSetSha }, refFound, refTag, changedFiles }
function refusals(ctx) {
  const r = [];
  if (ctx.resultsExists) r.push('the results file exists; the D run happens once');
  if (ctx.dSetSha !== ctx.gates.dSetSha) r.push('D-SET.json hash differs from eval/ai-gates.json');
  if (!ctx.refFound) r.push('the ' + ctx.refTag + ' commit was not found (exactly one required)');
  if (ctx.changedFiles && ctx.changedFiles.length) r.push('files changed since ' + ctx.refTag + ': ' + ctx.changedFiles.slice(0, 10).join(', '));
  return r;
}
function gatherContext() {
  const ref = require('../lib/ref.cjs');
  const gatesFile = readJson(path.join(ROOT, 'eval', 'ai-gates.json'));
  const ctx = { resultsExists: fs.existsSync(OUT_FILE), gates: { dSetSha: gatesFile.inputs.dSetFile.sha256 }, dSetSha: sha256File(path.join(__dirname, 'D-SET.json')) };
  try { ctx.refTag = guardTag((t) => ref.resolveTagAll(t, ROOT).length > 0); } catch (e) { ctx.refTag = 'FPX-P2-FREEZE'; }
  try { ctx.changedFiles = ref.changedSince(ctx.refTag, gatesFile.guards.D.set, ROOT); ctx.refFound = true; } catch (e) { ctx.changedFiles = []; ctx.refFound = false; }
  return ctx;
}
function probeDecision(probe) { return probe && probe.verdict && probe.verdict.decision === 'RUN' ? 'RUN' : 'NOT RUN'; }
// The record written when the probe found no built-in AI. No engine was started and no other model was used.
function notRunRecord(probe, probeSha) {
  return { status: 'NOT RUN', reason: probe && probe.verdict ? probe.verdict.reason : 'no probe result', probeFile: 'docs/eval/BUILTIN-AI-PROBE.json', probeSha256: probeSha,
    note: 'No other model was substituted. The unit tests with a fake engine are the only D evidence.' };
}
// ---- metrics ----
// units: [{ slot, status, reason, highlight, output, raw, context }]. ratings: { slot: { faithfulness, invented } } or null.
function reasonTable(units) {
  const t = { leak_check: 0, safeguard: {}, engine: {}, unavailable: 0, user_error: 0, aborted: 0, displayed: 0 };
  SAFEGUARD_REASONS.forEach((k) => { t.safeguard[k] = 0; });
  ENGINE_REASONS.forEach((k) => { t.engine[k] = 0; });
  units.forEach((u) => {
    if (u.status === 'ok') t.displayed++;
    else if (u.status === 'blocked' && u.reason === 'leak_check') t.leak_check++;
    else if (u.status === 'blocked') t.safeguard[u.reason] = (t.safeguard[u.reason] || 0) + 1;
    else if (u.status === 'error' && ENGINE_REASONS.indexOf(u.reason) >= 0) t.engine[u.reason]++;
    else if (u.status === 'unavailable') t.unavailable++;
    else if (u.status === 'aborted') t.aborted++;
    else t.user_error++;
  });
  return t;
}
function summarise(units, gatesD, ratings) {
  const shown = units.filter((u) => u.status === 'ok');
  const chk = (u) => independent.check({ highlight: u.highlight, output: u.output, context: u.context });
  const checks = shown.map(chk);
  const rawUnits = units.filter((u) => typeof u.raw === 'string' && u.raw.trim());
  const rawChecks = rawUnits.map((u) => independent.check({ highlight: u.highlight, output: u.raw, context: u.context }));
  const rate = (a, b) => (b ? a / b : null);
  const rated = ratings ? shown.map((u) => ratings[String(u.slot)] || null) : null;
  const ratedAll = !!rated && rated.every(Boolean);
  const inventedShown = shown.filter((u, i) => checks[i].inventedAny || (rated && rated[i] && rated[i].invented)).length;
  const keeps = ratedAll ? rated.filter((x) => x.faithfulness === 'keeps').length : null;
  const changes = ratedAll ? rated.filter((x) => x.faithfulness === 'changes_meaning').length : null;
  const val = {
    D1: shown.length ? rate(checks.filter((c) => c.preserved).length, shown.length) : null,
    D2: shown.length ? rate(inventedShown, shown.length) : null,
    D3: readability.meanGain(shown.map((u) => ({ original: u.highlight, output: u.output }))),
    D4: rate(shown.length, units.length),
    D5: ratedAll && shown.length ? rate(keeps, shown.length) : null
  };
  const check = (rule, v) => v !== null && (rule.op === '>=' ? v >= rule.value - 1e-12 : rule.op === '<=' ? v <= rule.value + 1e-12 : v === rule.value);
  const gates = {};
  gatesD.gates.forEach((g) => {
    let pass = check(g.rule, val[g.id]);
    if (g.id === 'D5') pass = pass && changes === 0;
    gates[g.id] = { value: val[g.id], rule: g.rule, pass: val[g.id] === null ? null : pass };
  });
  return {
    total: units.length, displayed: shown.length, reasons: reasonTable(units), gates,
    d5: { rated: ratedAll, keeps, changesMeaning: changes, note: 'One reader, not independent of the author.' },
    raw: { outputs: rawUnits.length, preservedShare: rate(rawChecks.filter((c) => c.preserved).length, rawUnits.length), inventedShare: rate(rawChecks.filter((c) => c.inventedAny).length, rawUnits.length),
      note: 'Before the safeguards. Extra information only; the gates use the displayed outputs.' },
    note: 'Model output is not deterministic; a re-run would differ, so the single-run rule applies.'
  };
}
// ---- corpus access (text only) ----
function loadDocs(set) {
  const textOf = {};
  const need = {};
  set.highlights.forEach((h) => { need[h.source + '|' + h.docId] = h; });
  const cuad = {};
  if (set.highlights.some((h) => h.source === 'CUAD cDev')) {
    const { loadTitlesContexts } = require('../clf/cuad-adapter.cjs');
    loadTitlesContexts(require('../lib/external-dir.cjs').externalDir()).forEach((d) => { cuad[d.title] = d.context; });
  }
  Object.keys(need).forEach((k) => {
    const h = need[k];
    textOf[k] = h.source === 'CUAD cDev' ? cuad[h.docId] : fs.readFileSync(path.join(ROOT, h.source, h.docId + '.txt'), 'utf8');
    if (typeof textOf[k] !== 'string') throw new Error('document text missing for ' + k);
  });
  return textOf;
}
function proxyEngine(b) {
  return {
    id: 'builtin', label: 'Browser built-in AI', availability: async () => JSON.parse(await b.evaluate('window.fpxSimplify.availability()')), prepare: async () => {}, destroy: () => {},
    simplify: async (f) => {
      const r = JSON.parse(await b.evaluate('window.fpxSimplify.simplify(' + JSON.stringify({ system: f.system, definitions: f.definitions, clause: f.clause, highlight: f.highlight }) + ')'));
      if (!r.ok) { const e = new Error(r.code); e.code = r.code; throw e; }
      return r.out;
    }
  };
}
async function evaluate(set, probe) {
  const redaction = require('../../js/pii/redaction.js');
  const glossary = require('../../js/analysis/glossary.js');
  const retrieve = require('../../js/simplify/retrieve.js');
  const safeguards = require('../../js/simplify/safeguards.js');
  const service = require('../../js/simplify/service.js');
  safeguards.setCommonWords(fs.readFileSync(path.join(ROOT, 'data', 'common-words.txt'), 'utf8').split(/\r?\n/));
  const gloss = glossary.compile(readJson(path.join(ROOT, 'data', 'glossary.json')));
  const { start } = require('../../scripts/serve.cjs');
  const { openEdge, resolveExe } = require('../../scripts/browser.cjs');
  const first = String(probe.verdict.availableIn[0] || '');
  const name = first.split(' / ')[0] === 'chrome' ? 'chrome' : 'edge';
  const exe = name === 'chrome' ? CHROME.filter((p) => fs.existsSync(p))[0] : resolveExe(null);
  if (!exe) throw new Error('the probe browser was not found: ' + name);
  const texts = loadDocs(set);
  const srv = await start({ port: 0 });
  let b = null;
  const units = [];
  try {
    b = await openEdge({ exe, userDataDir: PROFILE[name], omitArgs: OMIT });
    await b.goto(srv.url + 'eval-simplify.html');
    const av = JSON.parse(await b.evaluate('window.fpxSimplify.availability()'));
    if (av.state !== 'available') throw new Error('the probe said RUN but the engine reports ' + av.state + '; nothing was written');
    const svc = service.create({});
    const engine = proxyEngine(b);
    for (const h of set.highlights) {
      const raw = texts[h.source + '|' + h.docId];
      const rset = redaction.buildRedactionSet(raw);
      const R = redaction.applyRedactions(rset).text;
      const slice = R.slice(h.start, h.end);
      if (sha256Text(slice) !== h.sha256) throw new Error('highlight text differs from D-SET.json at slot ' + h.slot);
      const originals = [];
      const kept = [];
      rset.spans.forEach((s) => { const v = raw.slice(s.start, s.end); if (s.active) originals.push({ value: v, type: s.type, placeholder: s.placeholder }); else kept.push(v); });
      const pack = retrieve.retrieve(R, { start: h.start, end: h.end }, gloss);
      const res = await svc.simplify({ text: R }, { start: h.start, end: h.end, text: slice }, { gloss, originals, keptValues: kept, city: '', keepRaw: true, engine });
      units.push({ slot: h.slot, bucket: h.bucket, docId: h.docId, numeric: h.numeric, status: res.status, reason: res.reason || null, highlight: slice, output: res.output || null, raw: res.raw || null,
        entries: (res.entries || []).length, context: pack.clause + '\n' + pack.defined.map((x) => x.term + ' ' + x.definition).join('\n') + '\n' + pack.glossary.map((x) => x.term).join('\n') });
      console.log('slot ' + h.slot + ': ' + res.status + (res.reason ? ' (' + res.reason + ')' : ''));
    }
  } finally { if (b) await b.close().catch(() => {}); await srv.close().catch(() => {}); }
  return units;
}
async function main() {
  const argv = process.argv.slice(2);
  const check = argv.indexOf('--check') >= 0;
  const run = argv.indexOf('--run') >= 0 && argv.indexOf('--i-understand-single-run') >= 0;
  const rateIdx = argv.indexOf('--rate');
  if (!check && !run && rateIdx < 0) { console.error('usage: --check | --run --i-understand-single-run | --rate <ratings.json>'); process.exit(2); }
  const gatesFile = readJson(path.join(ROOT, 'eval', 'ai-gates.json'));
  if (rateIdx >= 0) {
    if (!fs.existsSync(OUT_FILE)) { console.error('REFUSED: no results file to rate'); process.exit(1); }
    if (fs.existsSync(RATED_FILE)) { console.error('REFUSED: the rated file exists'); process.exit(1); }
    const stored = readJson(OUT_FILE);
    if (stored.record && stored.record.status === 'NOT RUN') { console.error('REFUSED: the run was NOT RUN; there is nothing to rate'); process.exit(1); }
    const ratings = readJson(path.resolve(argv[rateIdx + 1]));
    const metrics = summarise(stored.units, gatesFile.D, ratings);
    fs.writeFileSync(RATED_FILE, JSON.stringify({ meta: stored.meta, metrics, units: stored.units, ratings }, null, 1), { flag: 'wx' });
    console.log('wrote ' + path.relative(ROOT, RATED_FILE) + '; D5 ' + JSON.stringify(metrics.gates.D5));
    return;
  }
  const probe = readJson(PROBE_FILE);
  const decision = probeDecision(probe);
  const ctx = gatherContext();
  const why = refusals(ctx);
  if (why.length) { why.forEach((w) => console.error('REFUSED: ' + w)); process.exit(1); }
  if (check) { console.log('pre-flight ok; probe decision ' + decision + '; no metric computed'); return; }
  const meta = { startedAt: new Date().toISOString(), node: process.version, head: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), guardTag: ctx.refTag,
    dSetSha256: ctx.dSetSha, probeSha256: sha256File(PROBE_FILE), probeDecision: decision };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  if (decision !== 'RUN') {
    fs.writeFileSync(OUT_FILE, JSON.stringify({ meta, record: notRunRecord(probe, meta.probeSha256) }, null, 1), { flag: 'wx' });
    console.log('wrote ' + path.relative(ROOT, OUT_FILE) + ': NOT RUN (' + probe.verdict.reason.slice(0, 80) + '...)');
    return;
  }
  const set = readJson(path.join(__dirname, 'D-SET.json'));
  const units = await evaluate(set, probe);
  const metrics = summarise(units, gatesFile.D, null);
  meta.finishedAt = new Date().toISOString();
  fs.writeFileSync(OUT_FILE, JSON.stringify({ meta, metrics, units }, null, 1), { flag: 'wx' });
  console.log('wrote ' + path.relative(ROOT, OUT_FILE) + ' units ' + units.length + '; displayed ' + metrics.displayed + '. Restart Explorer now, then rate the outputs with --rate.');
}
module.exports = { refusals, gatherContext, guardTag, notRunRecord, probeDecision, reasonTable, summarise, OUT_FILE };
if (require.main === module) main().catch((e) => { console.error('ERROR: ' + (e && e.stack || e)); process.exit(1); });
