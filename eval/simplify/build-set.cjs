'use strict';
// D highlight set builder (docs/eval/AI-FEATURES-PROTOCOL.md section 8, AMENDMENT 7). Reads text only: authored corpus text for the 24
// authored highlights (eval/corpus/dev and eval/corpus/heldout, consumed splits, read as plain text without the held-out guard) and the 25
// training-pool "cDev" CUAD documents named in eval/clf/HELDOUT.json. It never reads a CUAD held-out document, the second held-out set or the
// addendum corpus, and it never calls an engine.
//   node eval/simplify/build-set.cjs            writes eval/simplify/D-SET.json (refuses when it exists)
//   node eval/simplify/build-set.cjs --print    prints the counts only
//   --accept-shortfall                         write the set even when fewer than 24 highlights are numeric (design 8.6 step 4: the shortfall goes into the protocol first)
const fs = require('fs');
const path = require('path');
const { sha256Text, sha256Bytes } = require('../lib/hash.cjs');
const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(__dirname, 'D-SET.json');
const SEED = 20261204;
const MIN_LEN = 120;
const MAX_LEN = 600;
const PER_DOC = 2;
const ALGORITHM = 'Buckets in fixed order: for each of the 8 document types sorted alphabetically, a dev bucket (eval/corpus/dev) then a heldout bucket (eval/corpus/heldout), with 2 dev + 1 heldout for types 1 to 4 and 1 dev + 2 heldout for types 5 to 8, then one CUAD bucket of 12 from the 25 cDev documents of eval/clf/HELDOUT.json. Candidates: segment() clauses of the redacted text, 120 to 600 characters, containing at least one glossary term or one document-defined term. Within a bucket candidates are sorted by (document id, start) and shuffled with mulberry32(20261204) (one stream, bucket by bucket in the fixed order, Fisher-Yates descending i). Slots 1 to 36 in bucket order; slot k needs a numeric candidate when k mod 3 != 0 and a non-numeric one when k mod 3 == 0 (24 numeric, 12 not). A slot takes the first unused candidate of its bucket with the required kind from a document that has supplied fewer than 2 highlights; else the first unused of the other kind (recorded as a swap); else the next bucket in the fixed order (recorded as a shortfall). Fewer than 24 numeric highlights: exit 1.';
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Document-defined terms (design 8.2): two fixed regexes over the whole redacted text.
const MEANS = /["\u201C]([A-Z][A-Za-z0-9\- ]{1,40})["\u201D]\s+(?:shall\s+)?(?:means?|refers to|has the meaning)\s+([^.;]{5,240})/g;
const PAREN = /\(\s*(?:the\s+|each\s+|a\s+|an\s+|hereinafter\s+(?:the\s+|referred to as\s+)?|together\s+the\s+|collectively\s+the\s+)?["\u201C]([A-Z][A-Za-z0-9\- ]{1,40})["\u201D]\s*\)/g;
function definedTerms(text) {
  const terms = {};
  let m;
  MEANS.lastIndex = 0;
  while ((m = MEANS.exec(text))) terms[m[1]] = m[2];
  PAREN.lastIndex = 0;
  while ((m = PAREN.exec(text))) if (!(m[1] in terms)) terms[m[1]] = 'paren';
  return Object.keys(terms);
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function hasDefined(clause, terms) { return terms.some((t) => new RegExp('(?<![A-Za-z0-9])' + escapeRe(t) + '(?![A-Za-z0-9])').test(clause)); }
function candidatesOf(R, docId, deps) {
  const terms = definedTerms(R);
  const out = [];
  deps.segment.segment(R).forEach((c) => {
    const len = c.end - c.start;
    if (len < MIN_LEN || len > MAX_LEN) return;
    const t = R.slice(c.start, c.end);
    if (!(deps.glossary.mark(deps.gloss, t).length > 0 || hasDefined(t, terms))) return;
    out.push({ docId, start: c.start, end: c.end, numeric: deps.numbers.extractAll(t).length > 0, sha256: sha256Bytes(Buffer.from(t, 'utf8')) });
  });
  return out;
}
function shuffle(list, rnd) {
  const a = list.slice().sort((x, y) => (x.docId < y.docId ? -1 : x.docId > y.docId ? 1 : x.start - y.start));
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}
// buckets: [{ name, source, quota, candidates }] in the fixed order. Returns { highlights, swaps, shortfalls, counts }.
function fill(buckets, rnd) {
  buckets.forEach((b) => { b.order = shuffle(b.candidates, rnd); b.used = new Set(); });
  const perDoc = {};
  const highlights = [];
  const swaps = [];
  const shortfalls = [];
  let slot = 0;
  const take = (b, wantNumeric) => {
    for (let i = 0; i < b.order.length; i++) {
      const c = b.order[i];
      if (b.used.has(i) || (perDoc[b.source + '|' + c.docId] || 0) >= PER_DOC) continue;
      if (wantNumeric !== null && c.numeric !== wantNumeric) continue;
      b.used.add(i);
      perDoc[b.source + '|' + c.docId] = (perDoc[b.source + '|' + c.docId] || 0) + 1;
      return c;
    }
    return null;
  };
  buckets.forEach((b, bi) => {
    for (let q = 0; q < b.quota; q++) {
      slot++;
      const wantNumeric = slot % 3 !== 0;
      let from = b;
      let c = take(b, wantNumeric);
      let swapped = false;
      if (!c) { c = take(b, null); swapped = !!c; }
      for (let k = bi + 1; !c && k < buckets.length; k++) { c = take(buckets[k], wantNumeric) || take(buckets[k], null); from = buckets[k]; swapped = !!c && c.numeric !== wantNumeric; }
      if (!c) throw new Error('no candidate left for slot ' + slot);
      if (from !== b) shortfalls.push({ slot, bucket: b.name, takenFrom: from.name });
      if (swapped) swaps.push({ slot, bucket: from.name, wantedNumeric: wantNumeric });
      highlights.push({ slot, bucket: from.name, source: from.source, docId: c.docId, docType: from.docTypeOf ? from.docTypeOf(c.docId) : from.type, start: c.start, end: c.end, length: c.end - c.start, numeric: c.numeric, sha256: c.sha256 });
    }
  });
  const numeric = highlights.filter((h) => h.numeric).length;
  return { highlights, swaps, shortfalls, counts: { total: highlights.length, numeric, nonNumeric: highlights.length - numeric } };
}
function loadDeps() {
  const checklistLib = require('../../js/analysis/checklist.js');
  const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
  const cl = {};
  fs.readdirSync(path.join(ROOT, 'data', 'checklists')).filter((f) => f.endsWith('.json')).forEach((f) => { cl[f.replace('.json', '')] = readJson('data/checklists/' + f); });
  const glossary = require('../../js/analysis/glossary.js');
  return {
    segment: require('../../js/analysis/segment.js'),
    numbers: require('../../js/analysis/numbers.js'),
    glossary,
    gloss: glossary.compile(readJson('data/glossary.json')),
    redaction: require('../../js/pii/redaction.js'),
    pipeline: require('../../js/analysis/pipeline.js'),
    checklists: checklistLib.loadAll(cl, {}),
    doctypes: readJson('data/doctypes.json'),
    params: readJson('data/model-params.json'),
    readJson
  };
}
function redact(deps, text) { return deps.redaction.applyRedactions(deps.redaction.buildRedactionSet(text)).text; }
async function build(opts) {
  const deps = loadDeps();
  const split = deps.readJson('eval/corpus/split.json');
  const docsOf = (s) => Object.keys(split).filter((id) => split[id] === s).sort().map((id) => {
    const dir = path.join(ROOT, 'eval', 'corpus', s);
    return { id, type: JSON.parse(fs.readFileSync(path.join(dir, id + '.gold.json'), 'utf8')).type, text: fs.readFileSync(path.join(dir, id + '.txt'), 'utf8') };
  });
  const authored = { dev: docsOf('dev'), heldout: docsOf('heldout') };
  const types = Array.from(new Set(authored.dev.concat(authored.heldout).map((d) => d.type))).sort();
  if (types.length !== 8) throw new Error('expected 8 document types, got ' + types.length);
  const buckets = [];
  types.forEach((type, ti) => {
    ['dev', 'heldout'].forEach((s) => {
      const quota = (ti < 4) === (s === 'dev') ? 2 : 1;
      const cands = [];
      authored[s].filter((d) => d.type === type).forEach((d) => candidatesOf(redact(deps, d.text), d.id, deps).forEach((c) => cands.push(c)));
      buckets.push({ name: type + ':' + s, source: 'eval/corpus/' + s, type, quota, candidates: cands });
    });
  });
  const held = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'clf', 'HELDOUT.json'), 'utf8'));
  const { loadTitlesContexts } = require('../clf/cuad-adapter.cjs');
  const wanted = new Set(held.cDev);
  const typeOf = {};
  const cands = [];
  for (const d of loadTitlesContexts(require('../lib/external-dir.cjs').externalDir())) {
    if (!wanted.has(d.title)) continue;
    const R = redact(deps, d.context);
    const res = await deps.pipeline.run({ redactedDoc: R, checklists: deps.checklists, doctypes: deps.doctypes, params: deps.params, user: {}, embedder: null, runId: 1 });
    typeOf[d.title] = res.docType.type;
    candidatesOf(R, d.title, deps).forEach((c) => cands.push(c));
  }
  if (Object.keys(typeOf).length !== 25) throw new Error('expected 25 cDev documents, found ' + Object.keys(typeOf).length);
  buckets.push({ name: 'cuad:cDev', source: 'CUAD cDev', quota: 12, candidates: cands, docTypeOf: (id) => typeOf[id] });
  const r = fill(buckets, mulberry32(SEED));
  const short = r.counts.numeric < 24;
  if (short && !(opts && opts.acceptShortfall)) { const e = new Error('only ' + r.counts.numeric + ' numeric highlights (need 24); rerun with --accept-shortfall after writing the shortfall into the protocol'); e.shortfall = r; throw e; }
  return {
    schemaVersion: 1,
    seed: SEED,
    algorithm: ALGORITHM,
    heldoutFileSha256: sha256Text(fs.readFileSync(path.join(__dirname, '..', 'clf', 'HELDOUT.json'), 'utf8')),
    counts: Object.assign({}, r.counts, { authoredDev: r.highlights.filter((h) => h.source === 'eval/corpus/dev').length, authoredHeldout: r.highlights.filter((h) => h.source === 'eval/corpus/heldout').length, cuad: r.highlights.filter((h) => h.source === 'CUAD cDev').length }),
    numericShortfall: short ? 'numeric highlights ' + r.counts.numeric + ' of the 24 required; the authored corpus holds too few eligible clauses (120 to 600 characters with a glossary or defined term). Recorded in the protocol before commit; gate numbers unchanged.' : null,
    swaps: r.swaps,
    shortfalls: r.shortfalls,
    highlights: r.highlights
  };
}
module.exports = { fill, shuffle, candidatesOf, definedTerms, mulberry32, build, OUT, SEED };
if (require.main === module) {
  build({ acceptShortfall: process.argv.includes('--accept-shortfall') }).then((set) => {
    console.log(JSON.stringify(set.counts), 'swaps', set.swaps.length, 'shortfalls', set.shortfalls.length);
    if (process.argv.includes('--print')) return;
    if (fs.existsSync(OUT)) throw new Error('refusing to overwrite ' + path.relative(ROOT, OUT));
    fs.writeFileSync(OUT, JSON.stringify(set, null, 1) + '\n');
    console.log('wrote ' + path.relative(ROOT, OUT) + ' sha256 ' + sha256Text(fs.readFileSync(OUT, 'utf8')));
  }).catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
}
