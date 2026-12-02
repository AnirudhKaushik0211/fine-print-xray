'use strict';
// Addendum runner. Runs the real pipeline (redaction, segmentation, checklist rules, addendum modules, report builders) headlessly in node over
// eval/corpus-addendum/ and computes exactly the gates of docs/eval/GATES.md AMENDMENT 1 (G20 to G30). No gate, threshold, corpus file or gold
// value is read from anywhere but the frozen files. Rules-only mode (no embedding model): compare uses lexical alignment, as in test runs.
//   node eval/run-addendum.cjs --split dev                       dev documents only; prints, writes nothing (use while developing)
//   node eval/run-addendum.cjs --split all --i-understand-single-run   every document; writes eval/results-addendum/ (refuses a second time)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
{
  const argv = process.argv.slice(2);
  const sp = argv.indexOf('--split') >= 0 ? argv[argv.indexOf('--split') + 1] : '';
  require('./lib/heldout-guard.cjs').install({ singleRun: require.main === module && (sp === 'all' || sp === 'uncontaminated') && argv.indexOf('--i-understand-single-run') >= 0 });
}
const CORPUS = path.join(ROOT, 'eval', 'corpus-addendum');
const OUT_DIR = path.join(ROOT, 'eval', 'results-addendum');
const M = require('./metrics.cjs');
const checklistLib = require('../js/analysis/checklist.js');
const pipeline = require('../js/analysis/pipeline.js');
const redaction = require('../js/pii/redaction.js');
const report = require('../js/export/report.js');
const leakcheck = require('../js/export/leakcheck.js');
const ICS = require('../js/export/ics.js');
const Glossary = require('../js/analysis/glossary.js');
const Jurisdiction = require('../js/analysis/jurisdiction.js');
const Deadline = require('../js/analysis/deadline.js');
const Vague = require('../js/analysis/vague.js');
const Location = require('../js/analysis/location.js');
const Balance = require('../js/analysis/balance.js');
const Compare = require('../js/analysis/compare.js');
const Law = require('../js/analysis/law.js');
const Addendum = require('../js/analysis/addendum.js');
const Questions = require('../js/analysis/questions.js');

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const guard = require('./lib/heldout-guard.cjs');
// Held-out documents that were opened during feat-A2 calibration (eval/lib/contaminated.json). They are never scored: every listing below drops them.
const EXCLUDED = JSON.parse(fs.readFileSync(path.join(__dirname, 'lib', 'contaminated.json'), 'utf8')).files;
const readC = (rel) => { const p = path.join(CORPUS, rel); if (guard.isContaminated(p)) throw new Error('excluded contaminated file: ' + rel); return fs.readFileSync(p, 'utf8'); };
const TODAY = { y: 2026, m: 12, d: 1 };
const REVIEW = 'changed - review';

function loadData() {
  const checklists = {};
  fs.readdirSync(path.join(ROOT, 'data', 'checklists')).filter((f) => f.endsWith('.json')).forEach((f) => { checklists[f.replace('.json', '')] = readJson('data/checklists/' + f); });
  const loaded = checklistLib.loadAll(checklists, {});
  const itemIds = {};
  Object.keys(loaded).forEach((t) => loaded[t].items.forEach((i) => { itemIds[i.id] = true; }));
  const lawRaw = readJson('data/law/india-redflags.json');
  return {
    checklists: loaded, doctypes: readJson('data/doctypes.json'), params: readJson('data/model-params.json'), itemIds,
    vague: readJson('data/vague.json'), roles: readJson('data/roles.json'), compare: readJson('data/compare.json'), lawRaw,
    addendum: { glossary: Glossary.compile(readJson('data/glossary.json')), vague: readJson('data/vague.json'), roles: readJson('data/roles.json'),
      places: Jurisdiction.compile(readJson('data/places.json')), overreach: readJson('data/overreach.json'), law: Law.validate(lawRaw) }
  };
}
function verifyManifest() {
  const man = JSON.parse(readC('MANIFEST.json'));
  const bad = [];
  Object.keys(man.files).forEach((f) => {
    const p = path.join(CORPUS, f);
    if (!fs.existsSync(p)) { bad.push(f + ' missing'); return; }
    if (guard.sha256File(p) !== man.files[f]) bad.push(f + ' hash differs');
  });
  const rp = path.join(CORPUS, 'MANIFEST-replacements.json');
  if (fs.existsSync(rp)) {
    const rm = JSON.parse(fs.readFileSync(rp, 'utf8'));
    Object.keys(rm.files).forEach((f) => { const p = path.join(CORPUS, f); if (!fs.existsSync(p)) bad.push(f + ' missing'); else if (guard.sha256File(p) !== rm.files[f]) bad.push(f + ' hash differs'); });
    man.files = Object.assign({}, man.files, rm.files);
  }
  return { files: Object.keys(man.files).length, bad };
}
// Forward map: offset in the original text T -> offset in the redacted text R (placeholders collapse to their edges).
function posR(doc, p, isEnd) {
  for (const s of doc.segments) {
    const inside = isEnd ? p > s.tStart && p <= s.tEnd : p >= s.tStart && p < s.tEnd;
    if (inside) return s.kind === 'placeholder' ? (isEnd ? s.rEnd : s.rStart) : s.rStart + (p - s.tStart);
  }
  return p <= 0 ? 0 : doc.text.length;
}
const toR = (doc, g) => ({ start: posR(doc, g.start, false), end: posR(doc, g.end, true) });
function prep(text, seedKeys) {
  const set = redaction.buildRedactionSet(text, seedKeys ? { seedKeys } : undefined);
  if (set.redactionFailed) throw new Error('redaction failed');
  return { text, set, doc: redaction.applyRedactions(set) };
}
function analyse(p, data, docTypeOverride) {
  return pipeline.run({ redactedDoc: p.doc.text, checklists: data.checklists, doctypes: data.doctypes, params: data.params, user: {}, embedder: null, runId: 1,
    docTypeOverride: docTypeOverride || undefined });
}
const ratio = (k, n) => M.wilson(k, n);
const fmt = (w) => (w.n ? w.p.toFixed(3) + ' [' + w.lo.toFixed(3) + ', ' + w.hi.toFixed(3) + '] (' + w.k + '/' + w.n + ')' : 'n/a (0/0)');

function listDocs(kind, splitSel, split) {
  return Object.keys(split).filter((id) => EXCLUDED.indexOf(id) < 0 && id.startsWith(kind + '-') && (splitSel === 'all' || splitSel === 'uncontaminated' || split[id] === splitSel)).sort().map((id) => ({
    id, split: split[id], file: kind + '/' + id }));
}

// ---------- G20, G20b ----------
async function runDeadline(docs, data) {
  const rows = [];
  for (const d of docs) {
    const gold = JSON.parse(readC(d.file + '.gold.json'));
    const p = prep(readC(d.file + '.txt'));
    const res = await analyse(p, data);
    const out = Deadline.analyse(res, { today: null });
    const exp = gold.deadline.expect;
    let ok;
    let detail;
    if (exp.status === 'ok') {
      const got = out.status === 'ok' && out.iso ? out.iso : null;
      ok = !!got && got.endDate === exp.endDate && got.cancelBy === exp.cancelBy;
      detail = got ? 'end ' + got.endDate + ' cancel-by ' + got.cancelBy + ' (gold ' + exp.endDate + ' / ' + exp.cancelBy + ')' : 'status ' + out.status + ' (gold ' + exp.endDate + ' / ' + exp.cancelBy + ')';
    } else {
      ok = out.status === 'cannot_compute' && out.missing === exp.missing && !out.cancelBy && !out.endDate;
      detail = 'status ' + out.status + ' missing ' + out.missing + ' (gold ' + exp.missing + ')';
    }
    rows.push({ id: d.id, split: d.split, computable: exp.status === 'ok', ok, detail, type: res.docType.type, goldType: gold.type });
  }
  return rows;
}
// ---------- G23, G23b ----------
async function runVague(docs, data) {
  const rows = [];
  for (const d of docs) {
    const gold = JSON.parse(readC(d.file + '.gold.json'));
    const p = prep(readC(d.file + '.txt'));
    const res = await analyse(p, data);
    const flags = res.needsTypePick ? [] : Vague.analyse(res, { vague: data.vague, roles: data.roles });
    const goldR = gold.vague.map((g) => Object.assign({}, g, toR(p.doc, g)));
    const matchedGold = goldR.map((g) => flags.some((f) => M.spanMatch(f.matchSpan, g)));
    const flagOk = flags.map((f) => goldR.some((g) => M.spanMatch(f.matchSpan, g)));
    let favN = 0;
    let favOk = 0;
    const favMiss = [];
    goldR.forEach((g) => {
      if (g.favours === null) return;
      favN++;
      const f = flags.find((x) => M.spanMatch(x.matchSpan, g));
      if (f && f.favours === g.favours) favOk++;
      else favMiss.push(g.patternId + ': gold ' + g.favours + ', got ' + (f ? f.favours : 'no flag'));
    });
    rows.push({ id: d.id, split: d.split, goldN: goldR.length, recallK: matchedGold.filter(Boolean).length, flagN: flags.length, precK: flagOk.filter(Boolean).length, favN, favOk, favMiss,
      noMarker: goldR.length === 0, type: res.docType.type, goldType: gold.type });
  }
  return rows;
}
// ---------- G24 ----------
async function runBuried(docs, data) {
  const rows = [];
  for (const d of docs) {
    const gold = JSON.parse(readC(d.file + '.gold.json'));
    const p = prep(readC(d.file + '.txt'));
    const res = await analyse(p, data);
    const loc = Location.makeLocator(res.text, { layout: null, toOriginal: null });
    const items = gold.buried.map((g) => {
      const r = loc.locate(toR(p.doc, g)).region;
      return { item: g.item, gold: g.region, got: r, ok: r === g.region };
    });
    const decoys = [];
    if (d.id === 'buried-06') {
      ['Schedule of payments shall be as follows.', 'Annex the documents the Client wishes to share.'].forEach((line) => {
        const i = res.text.indexOf(line);
        const r = i < 0 ? 'not found' : loc.locate({ start: i, end: i + line.length }).region;
        decoys.push({ line: line.slice(0, 24), got: r, ok: r === 'body' });
      });
    }
    rows.push({ id: d.id, split: d.split, items, decoys, type: res.docType.type, goldType: gold.type });
  }
  return rows;
}
// ---------- G25, G25b ----------
async function runBalance(docs, data) {
  const rows = [];
  for (const d of docs) {
    const gold = JSON.parse(readC(d.file + '.gold.json'));
    const p = prep(readC(d.file + '.txt'));
    const res = await analyse(p, data);
    const out = res.needsTypePick ? { status: 'cannot_compute', identified: [] } : Balance.analyse(res, data.roles, {});
    const roles = Object.keys(gold.parties.counts);
    const identified = out.status === 'ok' && roles.every((r) => (out.identified || []).indexOf(r) >= 0);
    const cells = [];
    roles.forEach((r) => ['obligations', 'penalties', 'discretions'].forEach((c) => {
      const g = gold.parties.counts[r][c];
      const got = out.status === 'ok' && out.counts && out.counts[r] ? out.counts[r][c] : null;
      cells.push({ role: r, cat: c, gold: g, got, ok: got !== null && Math.abs(got - g) <= 1 });
    }));
    const tilt = out.status === 'ok' ? out.tilt.result : 'cannot_compute';
    const goldTilt = gold.expectTilt.result;
    const inv = (tilt === 'against_user' && goldTilt === 'for_user') || (tilt === 'for_user' && goldTilt === 'against_user');
    rows.push({ id: d.id, split: d.split, identified, cells, tilt, goldTilt, tiltOk: tilt === goldTilt, inversion: inv, type: res.docType.type, goldType: gold.type });
  }
  return rows;
}
// ---------- G21, G21b, G21c ----------
async function runCompare(splitSel, split, data) {
  const ids = Object.keys(split).filter((id) => EXCLUDED.indexOf(id) < 0 && id.startsWith('pair-') && (splitSel === 'all' || splitSel === 'uncontaminated' || split[id] === splitSel)).sort();
  const rows = [];
  for (const id of ids) {
    const gold = JSON.parse(readC('pairs/' + id + '/changes.gold.json'));
    const pa = prep(readC('pairs/' + id + '/A.txt'));
    const pb = prep(readC('pairs/' + id + '/B.txt'), pa.set.keyToPlaceholder);
    const A = await analyse(pa, data);
    const B = await analyse(pb, data, A.docType && A.docType.type !== 'unsure' ? A.docType.type : undefined);
    const cmp = Compare.runSync({ A, B, side: gold.side, data: data.compare, roles: data.roles });
    const row = { id, split: split[id], status: cmp.status, mode: cmp.mode || null, goldType: gold.type, type: A.docType.type, reason: cmp.reason || null,
      gold: [], out: [], cosmetic: { gold: 0 } };
    const outs = cmp.status === 'ok' ? cmp.changes : [];
    const goldR = gold.changes.map((g) => ({ g, a: g.a ? toR(pa.doc, g.a) : null, b: g.b ? toR(pb.doc, g.b) : null }));
    const overlapScore = (o, x) => {
      let s = 0;
      if (o.aSpan && x.a && M.spanMatch(o.aSpan, x.a)) s = Math.max(s, M.overlap(o.aSpan, x.a));
      if (o.bSpan && x.b && M.spanMatch(o.bSpan, x.b)) s = Math.max(s, M.overlap(o.bSpan, x.b));
      return s;
    };
    goldR.forEach((x) => {
      let best = null;
      let bs = 0;
      outs.forEach((o) => { const s = overlapScore(o, x); if (s > bs) { bs = s; best = o; } });
      const cos = x.g.kind === 'cosmetic';
      if (cos) row.cosmetic.gold++;
      row.gold.push({ id: x.g.id, kind: x.g.kind, cosmetic: cos, decidable: x.g.decidable, label: x.g.label, matched: !!best, outLabel: best ? best.label : null, outKind: best ? best.kind : null });
    });
    outs.forEach((o) => {
      const hitPos = goldR.some((x) => x.g.kind !== 'cosmetic' && overlapScore(o, x) > 0);
      const hitCos = goldR.some((x) => x.g.kind === 'cosmetic' && overlapScore(o, x) > 0);
      row.out.push({ id: o.id, kind: o.kind, label: o.label, tp: hitPos, onlyCosmeticGold: !hitPos && hitCos, cosmeticOut: o.kind === 'cosmetic' });
    });
    rows.push(row);
  }
  return rows;
}
// ---------- G22 ----------
function runLaw(data) {
  const e = data.lawRaw.entries;
  const today = new Date().toISOString().slice(0, 10);
  const probs = [];
  e.forEach((x) => Law.problems(x, { itemIds: data.itemIds, today }).forEach((p) => probs.push(p)));
  const uncited = e.filter((x) => Law.problems(x, { itemIds: data.itemIds, today }).length > 0).length;
  let unit = null;
  try {
    const out = execFileSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', path.join(ROOT, 'test', 'law.test.cjs')], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });
    unit = tapCounts(out);
  } catch (err) { unit = tapCounts(String(err.stdout || '')); unit.error = true; }
  return { entries: e.length, uncited, problems: probs, unit };
}
function tapCounts(out) {
  const g = (k) => { const m = new RegExp('^# ' + k + ' (\\d+)', 'm').exec(out); return m ? Number(m[1]) : null; };
  return { pass: g('pass'), fail: g('fail'), tests: g('tests') };
}
// ---------- G30 ----------
function runUnit() {
  const files = ['glossary', 'vague', 'location', 'truecost', 'deadline', 'ics', 'questions', 'jurisdiction'].map((n) => path.join(ROOT, 'test', n + '.test.cjs'));
  let out = '';
  let err = false;
  try { out = execFileSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap'].concat(files), { encoding: 'utf8', cwd: ROOT, timeout: 300000 }); } catch (e) { out = String(e.stdout || ''); err = true; }
  return Object.assign(tapCounts(out), { files: files.length, error: err });
}
// ---------- G27, G29 ----------
const PLANT = {
  values: [
    ['NAME', 'Imran Qureshi'], ['NAME', 'Neha Banerjee'], ['PHONE', '+91 98765 43210'], ['EMAIL', 'imran.q@example.org'], ['AADHAAR', '5678 9012 3458'],
    ['PAN', 'CKLPM7732Q'], ['UPI', 'farida.s@zxpay'], ['IFSC', 'ZKBL0001299'], ['BANK_ACCOUNT', '12345098765432'], ['CARD', '4532 0151 1283 0366'], ['GSTIN', '29ABCPE1234F1Z7']
  ],
  block: '\nNotices go to Mr. Imran Qureshi, email imran.q@example.org, mobile +91 98765 43210, at the sole discretion of the other party.\n' +
    'Name: Neha Banerjee. Aadhaar: 5678 9012 3458. PAN: CKLPM7732Q. UPI: farida.s@zxpay. IFSC: ZKBL0001299. Account No: 12345098765432. Card: 4532 0151 1283 0366. GSTIN: 29ABCPE1234F1Z7.\n'
};
function pickCity(allTexts, data) {
  const lower = allTexts.join('\n').toLowerCase() + PLANT.block.toLowerCase();
  const places = readJson('data/places.json').places.filter((x) => x.kind === 'city');
  for (const pl of places) if (pl.names.every((n) => lower.indexOf(n.toLowerCase()) < 0)) return pl.names[0];
  return 'Qzxville';
}
function exportsOf(p, res, a, extraLines) {
  const view = Object.assign({}, res, { addendum: a });
  if (extraLines && extraLines.length) { a.sections = (a.sections || []).concat([{ title: 'Changes between versions', lines: extraLines }]); }
  const built = report.buildReport(p.doc, view, {});
  const outs = [{ fmt: 'markdown', text: built.markdown.text, regions: built.markdown.regions }, { fmt: 'html', text: built.html.text, regions: built.html.regions },
    { fmt: 'summary', text: built.summary.text, regions: built.summary.regions || [] }];
  if (a.questions) outs.push({ fmt: 'questions-copy', text: Questions.toPlainText(a.questions.all), regions: [] });
  if (a.deadline && a.deadline.status === 'ok') {
    const ics = ICS.build({ cancelBy: a.deadline.cancelBy, typeLabel: a.deadline.typeLabel, formula: a.deadline.formula, now: new Date(Date.UTC(2026, 11, 1)), uid: 'run-addendum-uid' });
    outs.push({ fmt: 'ics', text: ICS.checkable(ics), regions: [] });
    outs.push({ fmt: 'ics-file', text: ics, regions: [], noDetector: true });
  }
  return { built, outs };
}
async function runQuestionsAndLeaks(splitSel, split, data) {
  const ids = Object.keys(split).filter((id) => EXCLUDED.indexOf(id) < 0 && (splitSel === 'all' || split[id] === splitSel)).sort();
  const singles = ids.filter((id) => !id.startsWith('pair-')).map((id) => ({ id, split: split[id], file: id.replace(/-\d+$/, '') + '/' + id + '.txt' }));
  const pairs = ids.filter((id) => id.startsWith('pair-'));
  const texts = [];
  singles.forEach((s) => texts.push(readC(s.file)));
  pairs.forEach((id) => { texts.push(readC('pairs/' + id + '/A.txt')); texts.push(readC('pairs/' + id + '/B.txt')); });
  const city = pickCity(texts, data);
  const q = { docs: 0, bad: [], exportBad: [] };
  const leak = { docs: 0, exports: 0, plantedLeaks: [], plantedNotRedacted: [], cityLeaks: [], detectorHits: 0, detectorDocs: [], modules: new Set() };
  const dataAll = data.addendum;
  // A document the type detector cannot place gets the gold type, as a user picking the type would (the compare and export flows need a type).
  async function analyseTyped(p, goldType) { const r = await analyse(p, data); return r.needsTypePick ? analyse(p, data, goldType) : r; }
  async function oneDoc(label, text, splitName, pairInfo, goldType) {
    // (1) G27 on the plain document
    const p0 = prep(text);
    const r0 = await analyseTyped(p0, goldType);
    const a0 = Addendum.compute(r0, dataAll, { today: TODAY, city: '' });
    if (a0.questions) {
      const miss = new Set(((r0.missing && r0.missing.items) || []).map((m) => m.itemId));
      const items = {};
      r0.checklist.items.forEach((i) => { items[i.id] = i; });
      const flags = new Set();
      (r0.findings || []).forEach((f) => { const it = items[f.itemId]; if (it) (it.flags || []).forEach((fl) => { if (f.flags.indexOf(fl.id) >= 0) flags.add(fl.id); }); });
      const ids0 = a0.questions.all.map((x) => x.id);
      const wantIds = [].concat([...miss].map((m) => 'q-missing-' + m), [...flags].map((f) => 'q-flag-' + f));
      const problems = [];
      wantIds.forEach((w) => { const n = ids0.filter((x) => x === w).length; if (n !== 1) problems.push(w + ' x' + n); });
      const nMissQ = a0.questions.all.filter((x) => x.source === 'missing').length;
      const nFlagQ = a0.questions.all.filter((x) => x.source === 'flag').length;
      if (nMissQ !== miss.size) problems.push('missing questions ' + nMissQ + ' vs ' + miss.size);
      if (nFlagQ !== flags.size) problems.push('flag questions ' + nFlagQ + ' vs ' + flags.size);
      q.docs++;
      if (problems.length) q.bad.push(label + ': ' + problems.join(', '));
      const ex = exportsOf(p0, r0, Object.assign({}, a0), null);
      const md = ex.built.markdown.text;
      const html = ex.built.html.text;
      a0.questions.all.forEach((x) => {
        if (md.indexOf(report.escapeText(x.text)) < 0) q.exportBad.push(label + ' markdown lacks ' + x.id);
        if (html.indexOf(report.escapeHtml(x.text)) < 0) q.exportBad.push(label + ' html lacks ' + x.id);
      });
    } else { q.docs++; q.bad.push(label + ': questions module returned null'); }
    // (2) G29 on the same document with planted identifiers and an entered city
    const planted = text + PLANT.block;
    const p1 = prep(planted);
    const r1 = await analyseTyped(p1, goldType);
    const a1 = Addendum.compute(r1, dataAll, { today: TODAY, city, yourSide: undefined });
    let extra = null;
    if (pairInfo) {
      const pb = prep(pairInfo.textB + PLANT.block, p1.set.keyToPlaceholder);
      const rb = await analyse(pb, data, r1.docType && r1.docType.type !== 'unsure' ? r1.docType.type : undefined);
      const cmp = Compare.runSync({ A: r1, B: rb, side: pairInfo.side, data: data.compare, roles: data.roles });
      extra = Compare.exportLines(cmp, r1, rb);
      leak.modules.add('compare');
    }
    ['questions', 'deadline', 'vague', 'locations', 'jurisdiction', 'terms', 'law', 'balance', 'trueCost', 'overreach'].forEach((k) => { if (a1[k] && (a1[k].length === undefined || a1[k].length > 0) && (a1[k].status === undefined || a1[k].status !== 'none')) leak.modules.add(k); });
    const ex = exportsOf(p1, r1, a1, extra);
    leak.docs++;
    ex.outs.forEach((o) => {
      leak.exports++;
      const check = leakcheck.check({ text: o.text, regions: o.regions || [], originals: PLANT.values.map((v, i) => ({ value: v[1], type: v[0], placeholder: '[' + v[0] + '_' + (i + 1) + ']' })), detect: () => [] });
      if (check.hits.length) leak.plantedLeaks.push(label + ' ' + o.fmt + ': ' + check.hits.map((h) => h.type + '@' + h.line).join(','));
      if (o.text.toLowerCase().indexOf(city.toLowerCase()) >= 0) leak.cityLeaks.push(label + ' ' + o.fmt);
      const full = o.noDetector ? { hits: [] } : leakcheck.check({ text: o.text, regions: o.regions || [], originals: [], city });
      if (full.hits.length) { leak.detectorHits += full.hits.length; leak.detectorDocs.push(label + ' ' + o.fmt); }
    });
    PLANT.values.forEach((v) => { if (p1.doc.text.indexOf(v[1]) >= 0) leak.plantedNotRedacted.push(label + ': ' + v[0]); });
  }
  for (const s of singles) await oneDoc(s.id, readC(s.file), s.split, null, JSON.parse(readC(s.file.replace(/\.txt$/, '.gold.json'))).type);
  for (const id of pairs) {
    const gold = JSON.parse(readC('pairs/' + id + '/changes.gold.json'));
    await oneDoc(id, readC('pairs/' + id + '/A.txt'), split[id], { textB: readC('pairs/' + id + '/B.txt'), side: gold.side }, gold.type);
  }
  leak.modules = [...leak.modules].sort();
  return { city, q, leak };
}

// ---------- aggregation ----------
function aggregate(splitName, R) {
  const f = (rows) => rows.filter((r) => splitName === 'all' || r.split === splitName);
  const out = {};
  const dl = f(R.deadline);
  const comp = dl.filter((r) => r.computable);
  const non = dl.filter((r) => !r.computable);
  out.G20 = { k: comp.filter((r) => r.ok).length, n: comp.length, fails: comp.filter((r) => !r.ok).map((r) => r.id + ': ' + r.detail) };
  out.G20b = { k: non.filter((r) => r.ok).length, n: non.length, fails: non.filter((r) => !r.ok).map((r) => r.id + ': ' + r.detail) };
  const vg = f(R.vague);
  const sum = (rows, k) => rows.reduce((s, r) => s + r[k], 0);
  out.G23 = { recall: [sum(vg, 'recallK'), sum(vg, 'goldN')], precision: [sum(vg, 'precK'), sum(vg, 'flagN')],
    noMarker: vg.filter((r) => r.noMarker).map((r) => ({ id: r.id, flags: r.flagN })), perDoc: vg.map((r) => ({ id: r.id, goldN: r.goldN, recallK: r.recallK, flagN: r.flagN, precK: r.precK, type: r.type, goldType: r.goldType })) };
  out.G23b = { k: sum(vg, 'favOk'), n: sum(vg, 'favN'), misses: vg.reduce((a, r) => a.concat(r.favMiss.map((m) => r.id + ' ' + m)), []) };
  const bu = f(R.buried);
  const items = bu.reduce((a, r) => a.concat(r.items.map((i) => Object.assign({ doc: r.id }, i))), []);
  const decoys = bu.reduce((a, r) => a.concat(r.decoys.map((i) => Object.assign({ doc: r.id }, i))), []);
  out.G24 = { k: items.filter((i) => i.ok).length, n: items.length, misses: items.filter((i) => !i.ok).map((i) => i.doc + ' ' + i.item + ': gold ' + i.gold + ', got ' + i.got), decoyK: decoys.filter((d) => d.ok).length, decoyN: decoys.length,
    decoyMisses: decoys.filter((d) => !d.ok).map((d) => d.doc + ' "' + d.line + '": ' + d.got) };
  const ba = f(R.balance);
  const cells = ba.reduce((a, r) => a.concat(r.cells.map((c) => Object.assign({ doc: r.id }, c))), []);
  out.G25 = { idK: ba.filter((r) => r.identified).length, idN: ba.length, cellK: cells.filter((c) => c.ok).length, cellN: cells.length,
    cellMisses: cells.filter((c) => !c.ok).map((c) => c.doc + ' ' + c.role + '.' + c.cat + ': gold ' + c.gold + ', got ' + c.got), idMisses: ba.filter((r) => !r.identified).map((r) => r.id) };
  out.G25b = { k: ba.filter((r) => r.tiltOk).length, n: ba.length, inversions: ba.filter((r) => r.inversion).map((r) => r.id), misses: ba.filter((r) => !r.tiltOk).map((r) => r.id + ': gold ' + r.goldTilt + ', got ' + r.tilt) };
  const cp = f(R.compare);
  const goldPos = cp.reduce((a, r) => a.concat(r.gold.filter((g) => !g.cosmetic).map((g) => Object.assign({ pair: r.id }, g))), []);
  const outs = cp.reduce((a, r) => a.concat(r.out.map((o) => Object.assign({ pair: r.id }, o))), []);
  out.G21 = { k: goldPos.filter((g) => g.matched).length, n: goldPos.length, misses: goldPos.filter((g) => !g.matched).map((g) => g.pair + ' ' + g.id + ' (' + g.kind + ')'), refused: cp.filter((r) => r.status !== 'ok').map((r) => r.id + ': ' + r.reason) };
  const scoredOut = outs.filter((o) => !o.cosmeticOut && !o.onlyCosmeticGold);
  out.G21b = { k: scoredOut.filter((o) => o.tp).length, n: scoredOut.length, fps: scoredOut.filter((o) => !o.tp).map((o) => o.pair + ' ' + o.id + ' (' + o.kind + ', ' + o.label + ')'), excluded: outs.length - scoredOut.length };
  const dec = goldPos.filter((g) => g.decidable);
  const undec = goldPos.filter((g) => !g.decidable);
  const allUndec = cp.reduce((a, r) => a.concat(r.gold.filter((g) => !g.decidable).map((g) => Object.assign({ pair: r.id }, g))), []);
  out.G21c = { decK: dec.filter((g) => g.matched && g.outLabel === g.label).length, decN: dec.length, undK: undec.filter((g) => g.matched && g.outLabel === REVIEW).length, undN: undec.length,
    decMisses: dec.filter((g) => !(g.matched && g.outLabel === g.label)).map((g) => g.pair + ' ' + g.id + ': gold ' + g.label + ', got ' + (g.matched ? g.outLabel : 'no match')),
    undMisses: undec.filter((g) => !(g.matched && g.outLabel === REVIEW)).map((g) => g.pair + ' ' + g.id + ' (' + g.kind + '): got ' + (g.matched ? g.outLabel : 'no match')),
    literalK: allUndec.filter((g) => g.matched && g.outLabel === REVIEW).length, literalN: allUndec.length };
  return out;
}
const pct = (a) => (a[1] ? a[0] / a[1] : null);
function verdicts(agg, hel, extras) {
  const V = {};
  const P = (ok) => (ok ? 'PASS' : 'FAIL');
  const k100 = (x) => x.n > 0 && x.k === x.n;
  V.G20 = { verdict: P(k100(agg.dev.G20) && k100(agg.heldout.G20)), value: 'held-out ' + fmt(ratio(agg.heldout.G20.k, agg.heldout.G20.n)) + '; dev ' + fmt(ratio(agg.dev.G20.k, agg.dev.G20.n)), threshold: '100 percent (held-out and dev)' };
  V.G20b = { verdict: P(k100(agg.heldout.G20b) && k100(agg.dev.G20b)), value: 'held-out ' + fmt(ratio(agg.heldout.G20b.k, agg.heldout.G20b.n)) + '; dev ' + fmt(ratio(agg.dev.G20b.k, agg.dev.G20b.n)), threshold: '100 percent (held-out and dev)' };
  const g21 = hel.G21, g21b = hel.G21b, g21c = hel.G21c;
  V.G21 = { verdict: P(g21.n > 0 && g21.k / g21.n >= 0.9), value: fmt(ratio(g21.k, g21.n)), threshold: 'at least 0.90' };
  V.G21b = { verdict: P(g21b.n > 0 && g21b.k / g21b.n >= 0.85), value: fmt(ratio(g21b.k, g21b.n)), threshold: 'at least 0.85' };
  V.G21c = { verdict: P(g21c.decN > 0 && g21c.decK / g21c.decN >= 0.9 && g21c.undK === g21c.undN), value: 'decidable labels ' + fmt(ratio(g21c.decK, g21c.decN)) + '; undecidable (non-cosmetic) read "' + REVIEW + '" ' + g21c.undK + '/' + g21c.undN +
    '; literal count incl. cosmetic ' + g21c.literalK + '/' + g21c.literalN, threshold: 'at least 0.90, and 100 percent of undecidable changes labelled "changed - review"' };
  V.G22 = { verdict: P(extras.law.uncited === 0 && extras.law.unit && extras.law.unit.fail === 0 && extras.law.unit.pass > 0), value: extras.law.entries + ' entries, ' + extras.law.uncited + ' uncited; law.test.cjs ' + (extras.law.unit && extras.law.unit.pass) + ' pass, ' + (extras.law.unit && extras.law.unit.fail) + ' fail', threshold: 'exactly 0 uncited entries' };
  const g23 = hel.G23;
  const nm = agg.all.G23.noMarker;
  const rec = pct(g23.recall), prec = pct(g23.precision);
  V.G23 = { verdict: P(rec !== null && rec >= 0.85 && prec !== null && prec >= 0.85 && nm.every((x) => x.flags === 0)), value: 'recall ' + fmt(ratio(g23.recall[0], g23.recall[1])) + '; precision ' + fmt(ratio(g23.precision[0], g23.precision[1])) +
    '; no-marker flags ' + nm.map((x) => x.id + '=' + x.flags).join(', '), threshold: 'recall at least 0.85, precision at least 0.85, exactly 0 flags on both no-marker documents' };
  V.G23b = { verdict: P(hel.G23b.n > 0 && hel.G23b.k / hel.G23b.n >= 0.8), value: fmt(ratio(hel.G23b.k, hel.G23b.n)), threshold: 'at least 0.80' };
  const g24 = hel.G24;
  V.G24 = { verdict: P(g24.n > 0 && g24.k / g24.n >= 0.9 && g24.decoyN === 2 && g24.decoyK === 2), value: fmt(ratio(g24.k, g24.n)) + '; decoys ' + g24.decoyK + '/' + g24.decoyN, threshold: 'at least 0.90, and both decoys correct' };
  const g25 = hel.G25;
  V.G25 = { verdict: P(g25.idN > 0 && g25.idK / g25.idN >= 0.9 && g25.cellN > 0 && g25.cellK / g25.cellN >= 0.8), value: 'identified ' + fmt(ratio(g25.idK, g25.idN)) + '; cells ' + fmt(ratio(g25.cellK, g25.cellN)), threshold: 'identified at least 0.90, cells at least 0.80' };
  const g25b = hel.G25b;
  V.G25b = { verdict: P(g25b.n > 0 && g25b.k / g25b.n >= 0.8 && g25b.inversions.length === 0), value: fmt(ratio(g25b.k, g25b.n)) + '; inversions ' + g25b.inversions.length, threshold: 'at least 0.80 and exactly 0 inversions' };
  V.G26 = { verdict: 'NOT MEASURED', value: 'the frozen corpus has no gold test city and no gold distant/not-distant decision for any document', threshold: '100 percent' };
  V.G27 = { verdict: P(extras.q.q.bad.length === 0 && extras.q.q.exportBad.length === 0 && extras.q.q.docs > 0), value: extras.q.q.docs + ' documents; id problems ' + extras.q.q.bad.length + '; export gaps ' + extras.q.q.exportBad.length, threshold: '100 percent, every run' };
  V.G28 = { verdict: 'NOT MEASURED', value: 'the frozen corpus has no gold `law` lists, so fired entry ids cannot be scored; law triggers are covered by unit tests only', threshold: 'precision at least 0.90 and recall at least 0.80' };
  const lk = extras.q.leak;
  V.G29 = { verdict: P(lk.plantedLeaks.length === 0 && lk.cityLeaks.length === 0 && lk.exports > 0), value: lk.docs + ' documents, ' + lk.exports + ' export texts (markdown, html, summary, copied questions, .ics); planted-identifier leaks ' + lk.plantedLeaks.length + '; entered-city appearances ' + lk.cityLeaks.length, threshold: 'exactly 0 leaks and city never exported, every run' };
  V.G30 = { verdict: P(extras.unit.fail === 0 && extras.unit.pass > 0 && !extras.unit.error), value: extras.unit.pass + ' pass, ' + extras.unit.fail + ' fail over ' + extras.unit.files + ' files', threshold: 'all pass' };
  return V;
}

// Balance and compare gates (G21, G21b, G21c, G25, G25b) on the uncontaminated set only: the untouched original documents plus the four fresh
// replacements, with the four contaminated documents (eval/lib/contaminated.json) excluded. Measured once; a second run is refused.
async function runUncontaminated(a, origSplit, data, mani) {
  if (a.indexOf('--i-understand-single-run') < 0) { console.error('--split uncontaminated reads the held-out replacement files once; pass --i-understand-single-run'); process.exit(2); }
  if (fs.existsSync(OUT_DIR) && fs.readdirSync(OUT_DIR).some((f) => /^addendum-uncontaminated-.*\.json$/.test(f))) { console.error('an uncontaminated addendum result already exists; this run is single'); process.exit(1); }
  const split = Object.assign({}, origSplit, JSON.parse(readC('split-replacements.json')));
  const R = { deadline: [], vague: [], buried: [], balance: await runBalance(listDocs('balance', 'uncontaminated', split), data), compare: await runCompare('uncontaminated', split, data) };
  const hel = aggregate('heldout', R);
  const dev = aggregate('dev', R);
  const g21 = hel.G21, g21b = hel.G21b, g21c = hel.G21c, g25 = hel.G25, g25b = hel.G25b;
  const P = (ok) => (ok ? 'PASS' : 'FAIL');
  const V = {
    G21: { verdict: P(g21.n > 0 && g21.k / g21.n >= 0.9), value: fmt(ratio(g21.k, g21.n)), threshold: 'at least 0.90' },
    G21b: { verdict: P(g21b.n > 0 && g21b.k / g21b.n >= 0.85), value: fmt(ratio(g21b.k, g21b.n)), threshold: 'at least 0.85' },
    G21c: { verdict: P(g21c.decN > 0 && g21c.decK / g21c.decN >= 0.9 && g21c.undK === g21c.undN), value: 'decidable labels ' + fmt(ratio(g21c.decK, g21c.decN)) + '; undecidable (non-cosmetic) read "' + REVIEW + '" ' + g21c.undK + '/' + g21c.undN, threshold: 'at least 0.90, and 100 percent of undecidable changes labelled "changed - review"' },
    G25: { verdict: P(g25.idN > 0 && g25.idK / g25.idN >= 0.9 && g25.cellN > 0 && g25.cellK / g25.cellN >= 0.8), value: 'identified ' + fmt(ratio(g25.idK, g25.idN)) + '; cells ' + fmt(ratio(g25.cellK, g25.cellN)), threshold: 'identified at least 0.90, cells at least 0.80' },
    G25b: { verdict: P(g25b.n > 0 && g25b.k / g25b.n >= 0.8 && g25b.inversions.length === 0), value: fmt(ratio(g25b.k, g25b.n)) + '; inversions ' + g25b.inversions.length, threshold: 'at least 0.80 and exactly 0 inversions' }
  };
  const result = { generatedAt: new Date().toISOString(), splitSel: 'uncontaminated', excluded: EXCLUDED, mode: 'rules-only (no embedding model); node; balance and compare only',
    manifest: { files: mani.files, ok: true }, today: TODAY, heldoutUncontaminated: { balance: R.balance.filter((r) => r.split === 'heldout').map((r) => r.id), compare: R.compare.filter((r) => r.split === 'heldout').map((r) => r.id) },
    rows: R, agg: { heldout: hel, dev }, verdicts: V };
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const name = 'addendum-uncontaminated-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
  fs.writeFileSync(path.join(OUT_DIR, name), JSON.stringify(result, null, 2));
  console.log('wrote eval/results-addendum/' + name);
  console.log('held-out uncontaminated: balance ' + result.heldoutUncontaminated.balance.join(', ') + '; compare ' + result.heldoutUncontaminated.compare.join(', '));
  Object.keys(V).forEach((k) => console.log(k.padEnd(5), V[k].verdict.padEnd(6), V[k].value));
}function arg(a, n) { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined; }
async function main() {
  const a = process.argv.slice(2);
  const splitSel = arg(a, '--split') || 'dev';
  if (['dev', 'all', 'uncontaminated'].indexOf(splitSel) < 0) { console.error('usage: node eval/run-addendum.cjs --split dev|all|uncontaminated [--i-understand-single-run]'); process.exit(2); }
  const mani = verifyManifest();
  if (mani.bad.length) { console.error('corpus hash check failed: ' + mani.bad.join('; ')); process.exit(1); }
  if (splitSel === 'all') {
    if (a.indexOf('--i-understand-single-run') < 0) { console.error('--split all reads the held-out addendum files once; pass --i-understand-single-run'); process.exit(2); }
    if (fs.existsSync(OUT_DIR) && fs.readdirSync(OUT_DIR).some((f) => /^addendum-all-.*\.json$/.test(f))) { console.error('an addendum result already exists; the held-out addendum run is single'); process.exit(1); }
  }
  const data = loadData();
  const split = JSON.parse(readC('split.json'));
  if (splitSel === 'uncontaminated') return runUncontaminated(a, split, data, mani);
  const R = {
    deadline: await runDeadline(listDocs('deadline', splitSel, split), data),
    vague: await runVague(listDocs('vague', splitSel, split), data),
    buried: await runBuried(listDocs('buried', splitSel, split), data),
    balance: await runBalance(listDocs('balance', splitSel, split), data),
    compare: await runCompare(splitSel, split, data)
  };
  const agg = { all: aggregate('all', R) };
  agg.dev = aggregate('dev', R);
  if (splitSel === 'all') agg.heldout = aggregate('heldout', R);
  const extras = { law: runLaw(data), unit: runUnit(), q: await runQuestionsAndLeaks(splitSel, split, data) };
  const doctypeMiss = ['deadline', 'vague', 'buried', 'balance'].reduce((acc, k) => acc.concat(R[k].filter((r) => r.type !== r.goldType).map((r) => r.id + ': detected ' + r.type + ', gold ' + r.goldType)), [])
    .concat(R.compare.filter((r) => r.type !== r.goldType).map((r) => r.id + ': detected ' + r.type + ', gold ' + r.goldType));
  const result = { generatedAt: new Date().toISOString(), splitSel, mode: 'rules-only (no embedding model); node; real redaction + pipeline + addendum modules + report builders',
    manifest: { files: mani.files, ok: true }, today: TODAY, rows: R, agg, extras, doctypeMiss };
  if (splitSel === 'all') {
    result.verdicts = verdicts(agg, agg.heldout, extras);
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const name = 'addendum-all-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    fs.writeFileSync(path.join(OUT_DIR, name), JSON.stringify(result, null, 2));
    console.log('wrote eval/results-addendum/' + name);
    Object.keys(result.verdicts).forEach((k) => console.log(k.padEnd(5), result.verdicts[k].verdict.padEnd(12), result.verdicts[k].value));
  } else {
    console.log('DEV ONLY (tuned on this data, not evidence); nothing written');
    const v = verdicts({ dev: agg.dev, heldout: agg.dev, all: agg.dev }, agg.dev, extras);
    Object.keys(v).forEach((k) => console.log(k.padEnd(5), v[k].verdict.padEnd(12), v[k].value));
    console.log(JSON.stringify({ G20fails: agg.dev.G20.fails, G20bfails: agg.dev.G20b.fails, doctypeMiss, plantedNotRedacted: extras.q.leak.plantedNotRedacted.slice(0, 8), qbad: extras.q.q.bad.slice(0, 5), exportBad: extras.q.q.exportBad.slice(0, 5), leaks: extras.q.leak.plantedLeaks.slice(0, 5), detectorDocs: extras.q.leak.detectorDocs.slice(0, 4), modules: extras.q.leak.modules }, null, 1));
  }
}
if (require.main === module) main().catch((e) => { console.error('run failed: ' + (e && e.stack || e)); process.exit(1); });
module.exports = { posR, toR };
