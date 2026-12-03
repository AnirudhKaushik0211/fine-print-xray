'use strict';
// Feature D: the Simplify view (render helpers and behaviour with a fake service), the eval helpers (independent checker, readability, build-set, runner rules).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadBrowser, El } = require('./helpers/dom-stub.cjs');
const ROOT = path.join(__dirname, '..');
const tick = () => new Promise((r) => setImmediate(r));
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
function load() {
  const sb = loadBrowser(['js/ui/view-simplify.js']);
  const handlers = {};
  sb.document.addEventListener = (t, f) => { handlers[t] = f; };
  return { sb, ui: sb.FPX.simplifyUi, handlers };
}
const textOf = (n) => n.textContent;
function setup(opts) {
  const o = opts || {};
  const { sb, ui, handlers } = load();
  const checkbox = new El('input');
  const panel = new El('div');
  const box = new El('section');
  const calls = { simplify: [], cancel: 0, availability: 0, prepare: 0 };
  const service = {
    availability: async () => { calls.availability++; return { state: o.state || 'available', detail: '', label: 'Fake' }; },
    prepare: async (cb) => { calls.prepare++; if (cb) cb(0.5); },
    simplify: async (doc, sel, opt) => { calls.simplify.push({ doc, sel, opt }); return o.result || { status: 'ok', highlight: sel.text, output: 'Plain words.', entries: [{ term: 'indemnify', meaning: 'to cover a loss', source: 'Jargon glossary' }] }; },
    cancel: () => { calls.cancel++; }
  };
  const doc = { text: 'x'.repeat(100) };
  let sel = null;
  ui.init({ els: { box, checkbox, panel }, service, getDoc: () => doc, getSelection: () => sel, getOptions: () => ({ gloss: null, originals: [], keptValues: [], city: '' }) });
  return { ui, checkbox, panel, calls, handlers, doc, setSel: (s) => { sel = s; }, toggle: (on) => { checkbox.checked = on; checkbox.dispatch('change'); } };
}
test('view: output block always carries the fixed label, highlight first, then output, then entries', () => {
  const { ui } = load();
  const res = { status: 'ok', highlight: 'THE HIGHLIGHT', output: 'THE OUTPUT', entries: [{ term: 'indemnify', meaning: 'to cover a loss', source: 'Jargon glossary' }, { term: 'Tenant', meaning: 'the renter', source: 'Defined in this document' }] };
  const box = ui.buildResult(res);
  const kids = box.children;
  assert.equal(kids[0].tagName, 'H4');
  assert.equal(kids[1].tagName, 'BLOCKQUOTE');
  assert.equal(textOf(kids[1]), 'THE HIGHLIGHT');
  assert.equal(kids[2].className, 'simplify-answer');
  assert.equal(textOf(kids[2].children[0]), 'AI simplification - check against the original. Not legal advice.');
  assert.equal(textOf(kids[2].children[1]), 'THE OUTPUT');
  const li = box.querySelectorAll('li');
  assert.deepEqual(li.map(textOf), ['indemnify (Jargon glossary): to cover a loss', 'Tenant (Defined in this document): the renter']);
  const alone = ui.outputBlock('X');
  assert.equal(alone.children.length, 2);
  assert.equal(textOf(alone.children[0]), ui.LABEL);
});
test('view: no output element for blocked, error and unavailable results; entries still listed', () => {
  const { ui } = load();
  const why = {
    number: 'A number in the rewrite did not match the passage.',
    new_term: 'The rewrite introduced a term that is not in the passage.',
    obligation_negation: 'The rewrite changed who must or may do something.',
    empty: 'The rewrite came back empty.',
    too_long: 'The rewrite was much longer than the passage.',
    markup: 'The rewrite contained markup.'
  };
  Object.keys(why).forEach((r) => {
    const b = ui.buildResult({ status: 'blocked', reason: r, highlight: 'H', entries: [] });
    assert.equal(b.querySelectorAll('.simplify-answer').length, 0, r);
    assert.equal(textOf(b.querySelector('.simplify-msg')), "Couldn't simplify safely. " + why[r], r);
  });
  // A leak hit and an unknown reason say nothing beyond the generic message.
  ['leak_check', 'something_else', undefined, 'toString'].forEach((r) => {
    const b = ui.buildResult({ status: 'blocked', reason: r, highlight: 'H', entries: [] });
    assert.equal(b.querySelectorAll('.simplify-answer').length, 0, String(r));
    assert.equal(textOf(b.querySelector('.simplify-msg')), "Couldn't simplify safely.", String(r));
  });
  assert.equal(textOf(ui.buildResult({ status: 'unavailable', highlight: 'H', entries: [{ term: 'a', meaning: 'b', source: 'Jargon glossary' }] }).querySelector('.simplify-msg')), ui.UNAVAILABLE);
  assert.match(textOf(ui.buildResult({ status: 'error', reason: 'timeout', highlight: 'H' }).querySelector('.simplify-msg')), /too long/);
  assert.match(textOf(ui.buildResult({ status: 'error', reason: 'engine_error', highlight: 'H' }).querySelector('.simplify-msg')), /error/);
  assert.equal(textOf(ui.buildResult({ status: 'error', reason: 'length', message: 'Select a passage between 15 and 1,500 characters' }).querySelector('.simplify-msg')), 'Select a passage between 15 and 1,500 characters');
  assert.equal(ui.buildResult({ status: 'aborted' }).children.length, 0);
  const none = ui.buildResult({ status: 'unavailable', highlight: 'H', entries: [] });
  assert.match(textOf(none.querySelector('.muted')), /No glossary or defined-term entries/);
});
test('view: text is set through textContent only (markup in a result stays text)', () => {
  const { ui } = load();
  const b = ui.buildResult({ status: 'ok', highlight: '<b>x</b>', output: '<i>y</i>', entries: [] });
  assert.equal(textOf(b.querySelector('.simplify-highlight')), '<b>x</b>');
  assert.equal(textOf(b.querySelector('.simplify-output')), '<i>y</i>');
  assert.ok(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML/.test(fs.readFileSync(path.join(ROOT, 'js', 'ui', 'view-simplify.js'), 'utf8')));
});
test('view: off by default, ticking shows the panel, a selection and a click call the service with the redacted document', async () => {
  const t = setup();
  assert.equal(t.checkbox.checked, false);
  assert.equal(t.panel.hidden, true);
  t.toggle(true);
  await tick();
  assert.equal(t.panel.hidden, false);
  assert.equal(t.calls.availability, 1);
  const go = t.panel.querySelector('#simplify-go');
  assert.equal(go.disabled, false);
  assert.match(textOf(t.panel.querySelector('#simplify-status')), /Select a passage/);
  go.click();
  assert.equal(t.calls.simplify.length, 0);
  t.setSel({ start: 5, end: 40, text: 'x'.repeat(35) });
  t.handlers.selectionchange();
  go.click();
  await tick();
  await tick();
  assert.equal(t.calls.simplify.length, 1);
  assert.equal(t.calls.simplify[0].doc, t.doc);
  assert.deepEqual(t.calls.simplify[0].sel, { start: 5, end: 40, text: 'x'.repeat(35) });
  assert.equal(textOf(t.panel.querySelector('.simplify-output')), 'Plain words.');
  assert.equal(textOf(t.panel.querySelector('.simplify-label')), 'AI simplification - check against the original. Not legal advice.');
});
test('view: unticking cancels the service, clears and hides the panel; the state is not kept', async () => {
  const t = setup();
  t.toggle(true);
  await tick();
  t.setSel({ start: 0, end: 30, text: 'x'.repeat(30) });
  t.handlers.selectionchange();
  t.panel.querySelector('#simplify-go').click();
  await tick();
  await tick();
  t.toggle(false);
  assert.equal(t.calls.cancel, 1);
  assert.equal(t.panel.hidden, true);
  assert.equal(t.panel.childNodes.length, 0);
  t.toggle(true);
  await tick();
  assert.equal(t.panel.querySelector('.simplify-output'), null);
  t.ui.reset();
  assert.equal(t.checkbox.checked, false);
});
test('view: with Show original on the button is disabled with the switch text; no request is made', async () => {
  const t = setup();
  t.toggle(true);
  await tick();
  t.setSel({ start: 0, end: 30, text: 'x'.repeat(30) });
  t.handlers.selectionchange();
  t.ui.setShowOriginal(true);
  const go = t.panel.querySelector('#simplify-go');
  assert.equal(go.disabled, true);
  assert.equal(textOf(go), 'Switch to the redacted view to simplify');
  go.click();
  assert.equal(t.calls.simplify.length, 0);
  t.ui.setShowOriginal(false);
  assert.equal(go.disabled, false);
  assert.equal(textOf(go), 'Simplify selected text');
});
test('view: with no built-in AI the button is enabled as Show definitions and the status says the rewrite needs the AI (L1); downloadable asks for the download first', async () => {
  const un = setup({ state: 'unavailable' });
  un.toggle(true);
  await tick();
  const ugo = un.panel.querySelector('#simplify-go');
  assert.equal(ugo.disabled, false);
  assert.equal(textOf(ugo), 'Show definitions');
  assert.match(textOf(un.panel.querySelector('#simplify-status')), /^The plain-English rewrite needs a browser with built-in AI/);
  assert.match(textOf(un.panel.querySelector('#simplify-status')), /Select a passage/);
  const dl = setup({ state: 'downloadable' });
  dl.toggle(true);
  await tick();
  const go = dl.panel.querySelector('#simplify-go');
  assert.equal(textOf(go), 'Download the on-device model and simplify');
  dl.setSel({ start: 0, end: 30, text: 'x'.repeat(30) });
  dl.handlers.selectionchange();
  go.click();
  await tick();
  await tick();
  assert.equal(dl.calls.prepare, 1);
  assert.equal(dl.calls.simplify.length, 1);
});
test('view: a new redacted text drops the stored selection and result; the same text keeps the result', async () => {
  const t = setup();
  t.toggle(true);
  await tick();
  t.ui.docChanged('A');
  t.setSel({ start: 0, end: 30, text: 'x'.repeat(30) });
  t.handlers.selectionchange();
  t.panel.querySelector('#simplify-go').click();
  await tick();
  await tick();
  assert.ok(t.panel.querySelector('.simplify-output'));
  t.ui.docChanged('A');
  assert.ok(t.panel.querySelector('.simplify-output'));
  assert.equal(t.ui.state().hasSelection, false);
  t.ui.docChanged('B');
  assert.equal(t.panel.querySelector('.simplify-output'), null);
});
// ---------- eval helpers ----------
test('readability: hand values for syllables, sentences, Flesch ease and the paired mean gain', () => {
  const r = require('../eval/simplify/readability.cjs');
  assert.deepEqual(['the', 'beautiful', 'rhythm', 'a', '2025', 'queue'].map(r.syllables), [1, 3, 1, 1, 1, 1]);
  assert.equal(r.sentenceCount('One. Two! Three?'), 3);
  assert.equal(r.sentenceCount('No stop'), 1);
  assert.ok(Math.abs(r.fleschEase('The cat sat on the mat.') - 116.145) < 1e-9);
  const hard = 'The indemnification obligations notwithstanding.';
  const easy = 'The cat sat on the mat.';
  const expect = r.fleschEase(easy) - r.fleschEase(hard);
  assert.ok(Math.abs(r.meanGain([{ original: hard, output: easy }, { original: easy, output: easy }]) - expect / 2) < 1e-9);
  assert.equal(r.meanGain([]), null);
  assert.equal(r.fleschEase('...'), null);
});
test('independent checker: hand cases, separate from safeguards.js', () => {
  const c = require('../eval/simplify/independent-check.cjs');
  const h = 'The Tenant shall pay Rs. 5,000 within thirty (30) days of 1 January 2025.';
  assert.equal(c.check({ highlight: h, output: 'The Tenant must pay 5000 rupees within 30 days of January 1, 2025.' }).preserved, true);
  const bad = c.check({ highlight: 'Pay within 12 months [NAME_1].', output: 'Pay within one year to Acme Corp [NAME_2].', context: '' });
  assert.equal(bad.preserved, false);
  assert.deepEqual(bad.missing.sort(), ['12 month', 'ph [NAME_1]']);
  assert.deepEqual(bad.invented.numbers, ['1 year']);
  assert.deepEqual(bad.invented.placeholders, ['[NAME_2]']);
  assert.deepEqual(bad.invented.terms, ['Acme', 'Corp']);
  assert.equal(bad.inventedAny, true);
  assert.equal(c.check({ highlight: 'Pay 5% a year.', output: 'Pay five per cent a year.' }).preserved, true);
  assert.equal(c.check({ highlight: 'Pay 5% a year.', output: 'Pay 6% a year.' }).preserved, false);
  assert.equal(c.check({ highlight: 'Pay on 01/03/2025.', output: 'Pay on 1 March 2025.' }).preserved, true);
  assert.equal(c.check({ highlight: 'The Tenant pays.', output: 'The Tenant pays.', context: '' }).inventedAny, false);
  assert.equal(c.check({ highlight: 'The Tenant pays.', output: 'The Tenant pays ACME.', context: 'The Tenant pays.' }).invented.terms[0], 'ACME');
  assert.equal(c.check({ highlight: 'The Tenant pays.', output: 'The Tenant pays Acme.', context: 'Acme is the owner.' }).inventedAny, false);
  assert.ok(!/require\(['"]\.\.\/\.\.\/js/.test(fs.readFileSync(path.join(ROOT, 'eval', 'simplify', 'independent-check.cjs'), 'utf8')));
});
test('build-set: fill() is deterministic for the fixed seed and honours the slot rules', () => {
  const b = require('../eval/simplify/build-set.cjs');
  const mk = () => {
    const cands = (prefix) => { const out = []; for (let d = 0; d < 4; d++) for (let i = 0; i < 6; i++) out.push({ docId: prefix + d, start: i * 1000, end: i * 1000 + 200, numeric: (d + i) % 3 !== 0, sha256: prefix + d + i }); return out; };
    return [{ name: 'a:dev', source: 'eval/corpus/dev', type: 'a', quota: 6, candidates: cands('a') }, { name: 'a:heldout', source: 'eval/corpus/heldout', type: 'a', quota: 6, candidates: cands('b') }];
  };
  const one = b.fill(mk(), b.mulberry32(b.SEED));
  const two = b.fill(mk(), b.mulberry32(b.SEED));
  assert.deepEqual(one, two);
  assert.equal(one.highlights.length, 12);
  assert.equal(one.counts.numeric, one.highlights.filter((h) => h.numeric).length);
  one.highlights.forEach((h, i) => { assert.equal(h.slot, i + 1); });
  const perDoc = {};
  one.highlights.forEach((h) => { perDoc[h.source + h.docId] = (perDoc[h.source + h.docId] || 0) + 1; });
  assert.ok(Object.keys(perDoc).every((k) => perDoc[k] <= 2));
  const other = b.fill(mk(), b.mulberry32(b.SEED + 1));
  assert.notDeepEqual(one.highlights.map((h) => h.docId + h.start), other.highlights.map((h) => h.docId + h.start));
  const r = b.mulberry32(20261204);
  assert.deepEqual([r(), r()].map((x) => x >= 0 && x < 1), [true, true]);
  assert.equal(b.mulberry32(1)(), b.mulberry32(1)());
});
test('D-SET.json is the committed 36-highlight set and matches the gates file hash', () => {
  const set = readJson('eval/simplify/D-SET.json');
  assert.equal(set.highlights.length, 36);
  assert.equal(set.seed, 20261204);
  assert.ok(set.highlights.every((h, i) => h.slot === i + 1 && /^[0-9a-f]{64}$/.test(h.sha256)));
  const { sha256File } = require('../eval/lib/hash.cjs');
  assert.equal(sha256File(path.join(ROOT, 'eval', 'simplify', 'D-SET.json')), readJson('eval/ai-gates.json').inputs.dSetFile.sha256);
});
test('D runner: refusals, NOT RUN record from the probe, metrics and the single-run rules (pure functions only)', () => {
  const run = require('../eval/simplify/run.cjs');
  const gates = readJson('eval/ai-gates.json');
  const ctx = { resultsExists: false, dSetSha: 'a', gates: { dSetSha: 'a' }, refFound: true, refTag: 'FPX-P2-FREEZE', changedFiles: [] };
  assert.deepEqual(run.refusals(ctx), []);
  assert.equal(run.refusals(Object.assign({}, ctx, { resultsExists: true })).length, 1);
  assert.equal(run.refusals(Object.assign({}, ctx, { dSetSha: 'b' })).length, 1);
  assert.equal(run.refusals(Object.assign({}, ctx, { refFound: false })).length, 1);
  assert.match(run.refusals(Object.assign({}, ctx, { changedFiles: ['js/simplify/prompt.js'] }))[0], /js\/simplify\/prompt\.js/);
  assert.equal(run.guardTag((t) => t === 'FPX-A-SHIP'), 'FPX-A-SHIP');
  assert.equal(run.guardTag(() => false), 'FPX-P2-FREEZE');
  const probe = readJson('docs/eval/BUILTIN-AI-PROBE.json');
  assert.equal(run.probeDecision(probe), probe.verdict.decision === 'RUN' ? 'RUN' : 'NOT RUN');
  const rec = run.notRunRecord({ verdict: { decision: 'NOT RUN', reason: 'no browser config reports an available built-in model' } }, 'abc');
  assert.deepEqual([rec.status, rec.probeSha256, rec.reason], ['NOT RUN', 'abc', 'no browser config reports an available built-in model']);
  assert.equal(run.probeDecision(null), 'NOT RUN');
  const units = [
    { slot: 1, status: 'ok', highlight: 'The indemnification obligations notwithstanding survive.', output: 'The cat sat on the mat.', raw: 'The cat sat on the mat.', context: '' },
    { slot: 2, status: 'blocked', reason: 'number', highlight: 'Pay 12 months.', output: null, raw: 'Pay one year.', context: '' },
    { slot: 3, status: 'blocked', reason: 'leak_check', highlight: 'H', output: null, raw: null, context: '' },
    { slot: 4, status: 'error', reason: 'timeout', highlight: 'H', output: null, raw: null, context: '' }
  ];
  const m = run.summarise(units, gates.D, null);
  assert.equal(m.total, 4);
  assert.equal(m.displayed, 1);
  assert.equal(m.gates.D4.value, 0.25);
  assert.equal(m.gates.D4.pass, false);
  assert.equal(m.gates.D1.value, 1);
  assert.equal(m.gates.D5.pass, null);
  assert.ok(m.gates.D3.value > 10);
  assert.equal(m.reasons.leak_check, 1);
  assert.equal(m.raw.outputs, 2);
  const rated = run.summarise(units, gates.D, { 1: { faithfulness: 'keeps', invented: false } });
  assert.equal(rated.gates.D5.value, 1);
  assert.equal(rated.gates.D5.pass, true);
  const worse = run.summarise(units, gates.D, { 1: { faithfulness: 'changes_meaning', invented: true } });
  assert.equal(worse.gates.D5.pass, false);
  assert.equal(worse.gates.D2.value, 1);
});

test('L1: with no AI a click still calls the service and shows the entries and the no-rewrite message, never an output or the AI label', async () => {
  const entries = [{ term: 'forfeiture', meaning: 'losing a right or money', source: 'Jargon glossary' }, { term: 'Deposit', meaning: 'the sum held', source: 'Defined in this document' }];
  const t = setup({ state: 'unavailable', result: { status: 'unavailable', highlight: 'H', entries } });
  t.toggle(true);
  await tick();
  t.setSel({ start: 0, end: 30, text: 'x'.repeat(30) });
  t.handlers.selectionchange();
  t.panel.querySelector('#simplify-go').click();
  await tick(); await tick();
  assert.equal(t.calls.simplify.length, 1);
  assert.equal(t.calls.prepare, 0);
  assert.equal(t.panel.querySelector('.simplify-output'), null);
  assert.equal(t.panel.querySelector('.simplify-label'), null);
  assert.equal(textOf(t.panel.querySelector('.simplify-msg')), t.ui.UNAVAILABLE);
  assert.match(textOf(t.panel.querySelector('.simplify-msg')), /needs a browser with built-in AI/);
  assert.deepEqual(t.panel.querySelectorAll('li').map(textOf), ['forfeiture (Jargon glossary): losing a right or money', 'Deposit (Defined in this document): the sum held']);
  assert.equal(t.panel.querySelector('#simplify-go').disabled, false);
});
test('L1: the real service with no engine returns the retrieved defined terms and still leak-checks the input', async () => {
  const svc = require('../js/simplify/service.js').create({ registry: { pick: () => Promise.resolve(null), best: () => Promise.resolve({ state: 'unavailable', detail: '', engine: null }) } });
  const R = 'The "Deposit" means the sum of Rs 5000 held by the owner. The Deposit is refundable after you leave the flat.';
  const start = R.indexOf('The Deposit is');
  const res = await svc.simplify({ text: R }, { start: start, end: R.length }, { gloss: null, originals: [], keptValues: [], city: '' });
  assert.equal(res.status, 'unavailable');
  assert.equal(res.output, undefined);
  assert.deepEqual(res.entries.map((e) => e.term), ['Deposit']);
  const leak = await svc.simplify({ text: R }, { start: start, end: R.length }, { gloss: null, originals: [{ value: 'Deposit', type: 'NAME', placeholder: '[NAME]' }], keptValues: [], city: '' });
  assert.equal(leak.status, 'blocked');
  assert.equal(leak.entries, undefined);
});
