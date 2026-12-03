'use strict';
// Feature C: retrieval (ask.js), the BM25 baseline, the Ask view, the tabs extension, scrollToOffset and the runner's refusals.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ask = require('../js/analysis/ask.js');
const bm25 = require('../eval/ask/bm25.cjs');
const run = require('../eval/ask/run.cjs');
const { loadBrowser, El } = require('./helpers/dom-stub.cjs');
const ROOT = path.join(__dirname, '..');
const tick = () => new Promise((r) => setImmediate(r));

test('rank: cosine order, k defaults to 3, ties keep the earlier clause', () => {
  const q = [1, 0];
  const cv = [{ clauseId: 'a', vec: [0.6, 0.8] }, { clauseId: 'b', vec: [1, 0] }, { clauseId: 'c', vec: [0.6, -0.8] }, { clauseId: 'd', vec: [0, 1] }];
  const r = ask.rank(q, cv);
  assert.deepEqual(r.map((x) => x.clauseId), ['b', 'a', 'c']);
  assert.ok(Math.abs(r[0].score - 1) < 1e-12 && Math.abs(r[1].score - 0.6) < 1e-12);
  assert.equal(ask.rank(q, cv, 1).length, 1);
  assert.equal(ask.rank(q, [], 3).length, 0);
});
test('rank: equal scores keep document order', () => {
  const cv = [{ clauseId: 1, vec: [0.5, 0.5] }, { clauseId: 2, vec: [0.5, 0.5] }, { clauseId: 3, vec: [0.5, 0.5] }, { clauseId: 4, vec: [0.5, 0.5] }];
  assert.deepEqual(ask.rank([1, 0], cv, 3).map((x) => x.clauseId), [1, 2, 3]);
});
test('floor and labels are the pre-registered constants', () => {
  assert.equal(ask.ASK_FLOOR, 0.25);
  assert.equal(ask.label(0.5), 'Strong');
  assert.equal(ask.label(0.4999), 'Possible');
  assert.equal(ask.label(0.35), 'Possible');
  assert.equal(ask.label(0.3499), 'Weak');
  assert.equal(ask.label(0.1), 'Weak');
  const g = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'ai-gates.json'), 'utf8')).C;
  assert.equal(g.askFloor, ask.ASK_FLOOR);
  assert.equal(g.labels.strong, ask.STRONG);
  assert.equal(g.labels.possible, ask.POSSIBLE);
});
test('usableClauses: first 1500 clauses with at least 25 letters', () => {
  const text = 'short. ' + 'A'.repeat(30);
  const cl = [{ id: 0, start: 0, end: 6 }, { id: 1, start: 7, end: 37 }];
  assert.deepEqual(ask.usableClauses(text, cl).map((c) => c.id), [1]);
  const many = []; for (let i = 0; i < 1600; i++) many.push({ id: i, start: 7, end: 37 });
  assert.equal(ask.usableClauses(text, many).length, 1500);
});

test('bm25: hand-computed score, per-document IDF, k1 1.2, b 0.75, stop words removed', () => {
  assert.equal(bm25.K1, 1.2);
  assert.equal(bm25.B, 0.75);
  assert.deepEqual(bm25.tokenize('The Fee is $500, due in 30 days!'), ['fee', '500', 'due', '30', 'days']);
  // three clauses, tokens after the stop list: [fee, due, due] [rent, due] [rent, rent, deposit]; N = 3, avgdl = 8/3
  const idx = bm25.index(['The fee is due, due.', 'Rent is due.', 'Rent, rent and deposit.']);
  assert.equal(idx.N, 3);
  assert.ok(Math.abs(idx.avgdl - 8 / 3) < 1e-12);
  const idfFee = Math.log(1 + (3 - 1 + 0.5) / (1 + 0.5));
  const idfDue = Math.log(1 + (3 - 2 + 0.5) / (2 + 0.5));
  assert.ok(Math.abs(idx.idf('fee') - idfFee) < 1e-12);
  const norm = (len) => 1.2 * (1 - 0.75 + 0.75 * len / (8 / 3));
  const s = idx.score('fee due');
  const exp0 = idfFee * (1 * 2.2) / (1 + norm(3)) + idfDue * (2 * 2.2) / (2 + norm(3));
  const exp1 = idfDue * (1 * 2.2) / (1 + norm(2));
  assert.ok(Math.abs(s[0] - exp0) < 1e-12, s[0] + ' vs ' + exp0);
  assert.ok(Math.abs(s[1] - exp1) < 1e-12);
  assert.equal(s[2], 0);
  assert.deepEqual(bm25.topK(s, 2), [0, 1]);
  assert.deepEqual(bm25.topK([0, 0, 0], 3), [0, 1, 2]);
});

// ---- view, tabs, scrollToOffset ----
const FILES = ['js/core/text.js', 'js/analysis/ask.js', 'js/ui/tabs.js', 'js/ui/view-doc.js'];
function page(extra) {
  const sb = loadBrowser(FILES, extra);
  const d = sb.document;
  const mk = (tag, attrs) => { const e = d.createElement(tag); Object.keys(attrs || {}).forEach((k) => e.setAttribute(k, attrs[k])); d.body.appendChild(e); return e; };
  const tablist = mk('div', { role: 'tablist' });
  const checklist = d.createElement('button'); checklist.setAttribute('role', 'tab'); checklist.setAttribute('id', 'tab-checklist'); checklist.setAttribute('aria-selected', 'true'); checklist.setAttribute('aria-controls', 'panel-checklist'); tablist.appendChild(checklist);
  const btn = d.createElement('button'); btn.setAttribute('role', 'tab'); btn.setAttribute('id', 'tab-ask'); btn.setAttribute('aria-selected', 'false'); btn.setAttribute('aria-controls', 'panel-ask'); btn.setAttribute('data-ext-tab', 'ask'); btn.hidden = true; tablist.appendChild(btn);
  const mount = mk('section', { 'data-ext': 'ask' });
  const docView = mk('section', { id: 'doc-view' });
  const code = fs.readFileSync(path.join(ROOT, 'js', 'ui', 'view-ask.js'), 'utf8');
  require('node:vm').runInContext(code, sb, { filename: 'js/ui/view-ask.js' });
  return { sb, d, btn, mount, docView, tablist };
}
const TEXT = 'The fee is due on the first day of each month and cannot be refunded.\n\nEither party may end this agreement with thirty days notice in writing.\n\nThe governing law of this agreement is the law of the State of Example.';
const CLAUSES = [{ id: 0, start: 0, end: 70 }, { id: 1, start: 72, end: 141 }, { id: 2, start: 143, end: TEXT.length }];
function ctxOf(sb, over) {
  const sentVecs = [];
  const base = {
    hasModel: true, showOriginal: false, result: { text: TEXT, clauses: CLAUSES },
    quoteOf: (s) => TEXT.slice(s.start, s.end), locate: (s) => 'main text, ' + Math.round(100 * s.start / TEXT.length) + '% through the document',
    scrollTo: (n) => { base.scrolledTo = n; },
    ask: {
      queryEmbedder: { embed: (t) => { sentVecs.push(t.slice()); return Promise.resolve([[1, 0]]); } },
      clauseEmbedder: { embed: (t) => Promise.resolve(t.map((x) => (/governing/.test(x) ? [0.8, 0.6] : /thirty days/.test(x) ? [0.6, 0.8] : [0.4, 0.9165]))) }
    },
    sentVecs
  };
  return Object.assign(base, over || {});
}
const FP = (mountEl, sel) => mountEl.querySelector(sel);

test('tabs: ask is a registered extension point and its tab stays hidden without a model', () => {
  const p = page();
  assert.ok(p.sb.FPX.tabs.EXT_POINTS.indexOf('ask') >= 0);
  assert.ok(p.sb.FPX.tabs.isRegistered('ask'));
  assert.equal(p.btn.hidden, true);
  p.sb.FPX.tabs.init(p.tablist);
  p.sb.FPX.tabs.renderExtensions(ctxOf(p.sb, { hasModel: false, ask: null }));
  assert.equal(p.btn.hidden, true);
  assert.equal(p.mount.childNodes.length, 0);
  p.sb.FPX.tabs.renderExtensions(ctxOf(p.sb));
  assert.equal(p.btn.hidden, false);
  assert.ok(p.mount.childNodes.length > 0);
});
test('view-ask: validates 3 to 300 characters, strips control characters, truncates with a note', () => {
  const p = page();
  const v = p.sb.FPX.askUi.validate;
  assert.equal(v('ab').ok, false);
  assert.equal(v('   ').ok, false);
  assert.equal(v(null).ok, false);
  assert.deepEqual([v('a\u0000b\u0007c\nd').ok, v('a\u0000b\u0007c\nd').text], [true, 'a b c d']);
  const long = v('x'.repeat(400));
  assert.ok(long.ok && long.truncated && long.text.length === 300 && /300/.test(long.msg));
  assert.equal(v('x'.repeat(300)).truncated, false);
});
test('view-ask: shows verbatim quotes, label, location and a Show in document link; embeds the question with the inner embedder', async () => {
  const p = page();
  const ctx = ctxOf(p.sb);
  p.sb.FPX.tabs.renderExtensions(ctx);
  FP(p.mount, '#ask-input').value = 'Which law governs this contract?';
  FP(p.mount, '#ask-go').click();
  await tick(); await tick();
  assert.equal(JSON.stringify(ctx.sentVecs), JSON.stringify([['Which law governs this contract?']]));
  const quotes = p.mount.querySelectorAll('.ask-quote').map((q) => q.textContent);
  assert.equal(quotes.length, 3);
  quotes.forEach((q) => assert.ok(TEXT.indexOf(q) >= 0));
  assert.ok(/governing law/.test(quotes[0]));
  const li = p.mount.querySelectorAll('.ask-result');
  assert.ok(/Close wording/.test(li[0].textContent));
  assert.ok(!/Strong|Possible|Weak/.test(p.mount.textContent), 'no label overclaims');
  assert.ok(/Where it is: main text/.test(li[0].textContent));
  const link = li[0].querySelector('.link');
  assert.equal(link.textContent, 'Show in document');
  link.click();
  assert.equal(ctx.scrolledTo, 143);
});
test('view-ask: below the display floor no clause is shown and the panel says there is no close match (L2)', async () => {
  const p = page();
  const ctx = ctxOf(p.sb);
  ctx.ask.queryEmbedder.embed = () => Promise.resolve([[0, 1]]);
  ctx.ask.clauseEmbedder.embed = (t) => Promise.resolve(t.map(() => [0.9, 0.1]));
  p.sb.FPX.tabs.renderExtensions(ctx);
  FP(p.mount, '#ask-input').value = 'something unrelated entirely';
  FP(p.mount, '#ask-go').click();
  await tick(); await tick();
  assert.equal(p.mount.querySelectorAll('.ask-result').length, 0);
  assert.equal(FP(p.mount, '#ask-status').textContent, p.sb.FPX.askUi.NO_MATCH);
  assert.ok(/^No close match in this document/.test(FP(p.mount, '#ask-status').textContent));
});
test('view-ask: short question gives an inline message and no embedding', async () => {
  const p = page();
  const ctx = ctxOf(p.sb);
  p.sb.FPX.tabs.renderExtensions(ctx);
  FP(p.mount, '#ask-input').value = 'hi';
  FP(p.mount, '#ask-go').click();
  await tick();
  assert.equal(ctx.sentVecs.length, 0);
  assert.ok(/at least 3/.test(FP(p.mount, '#ask-status').textContent));
});
test('view-ask: question and results are cleared on a new document and when Deeper turns off', async () => {
  const p = page();
  const ctx = ctxOf(p.sb);
  p.sb.FPX.tabs.renderExtensions(ctx);
  FP(p.mount, '#ask-input').value = 'Which law governs this contract?';
  FP(p.mount, '#ask-go').click();
  await tick(); await tick();
  p.sb.FPX.tabs.renderExtensions(ctx);
  assert.equal(p.mount.querySelectorAll('.ask-result').length, 3, 'same document keeps the results across re-renders');
  const other = ctxOf(p.sb, { result: { text: TEXT + ' More text for a different document entirely.', clauses: CLAUSES } });
  p.sb.FPX.tabs.renderExtensions(other);
  assert.equal(p.mount.querySelectorAll('.ask-result').length, 0);
  assert.equal(FP(p.mount, '#ask-input').value, '');
  FP(p.mount, '#ask-input').value = 'again please';
  FP(p.mount, '#ask-input').dispatch('input');
  p.sb.FPX.tabs.renderExtensions(ctxOf(p.sb, { hasModel: false, ask: null }));
  assert.equal(p.mount.childNodes.length, 0);
  assert.equal(p.btn.hidden, true);
  p.sb.FPX.tabs.renderExtensions(ctx);
  assert.equal(FP(p.mount, '#ask-input').value, '');
});
test('view-ask: reads data/ask-note.json at run time for the caveat', async () => {
  const note = { caveat: 'Experimental: in our tests it found the right clause in the top 3 only 41% of the time' };
  const p = page({ fetch: (u) => { p.fetched = u; return Promise.resolve({ ok: true, json: () => Promise.resolve(note) }); } });
  p.sb.FPX.tabs.renderExtensions(ctxOf(p.sb));
  await tick(); await tick();
  assert.equal(p.fetched, 'data/ask-note.json');
  assert.ok(/only 41% of the time/.test(p.mount.querySelector('.ask-caveat').textContent));
  const shipped = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'ask-note.json'), 'utf8'));
  assert.equal(shipped.caveat, 'Experimental: in our tests it found the right clause in the top 3 only 49% of the time'); // set after the C run (C1 failed)
});
test('view-ask and ask.js never use innerHTML and never log or store the question', () => {
  ['js/ui/view-ask.js', 'js/analysis/ask.js'].forEach((f) => {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|localStorage|sessionStorage|console\.|fetch\(.*q/.test(src.replace(/fetch\('data\/ask-note\.json'\)/g, '')), f);
  });
});
test('index.html has one hidden Ask tab button, one panel mount, and loads ask.js and view-ask.js', () => {
  const h = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal((h.match(/data-ext-tab="ask"/g) || []).length, 1);
  assert.equal((h.match(/data-ext="ask"/g) || []).length, 1);
  assert.ok(/data-ext-tab="ask" hidden>/.test(h));
  assert.ok(h.indexOf('js/analysis/ask.js') > 0 && h.indexOf('js/ui/view-ask.js') > h.indexOf('js/ui/tabs.js'));
});

test('scrollToOffset: walks text nodes, scrolls the holding element to the middle, highlights it briefly, leaves the rendered text unchanged', () => {
  const p = page();
  const d = p.d;
  const el = p.docView;
  el.appendChild(d.createTextNode('Alpha '));
  const m = d.createElement('mark'); m.appendChild(d.createTextNode('beta gamma')); el.appendChild(m);
  const m2 = d.createElement('span'); m2.appendChild(d.createTextNode(' delta')); el.appendChild(m2);
  const before = el.textContent;
  assert.equal(p.sb.FPX.viewDoc.scrollToOffset(el, 8), true);
  assert.equal(m.scrolled, 1);
  assert.ok(m.classList.contains('ask-hit'));
  assert.equal(el.textContent, before);
  p.sb.timers[p.sb.timers.length - 1].f();
  assert.ok(!m.classList.contains('ask-hit'));
  assert.equal(p.sb.FPX.viewDoc.scrollToOffset(el, 17), true);
  assert.equal(m2.scrolled, 1);
  assert.equal(p.sb.FPX.viewDoc.scrollToOffset(el, 9999), true, 'past the end goes to the last text');
  assert.equal(p.sb.FPX.viewDoc.scrollToOffset(d.createElement('div'), 0), false);
  assert.equal(typeof p.sb.FPX.viewDoc.render, 'function');
});

// ---- runner ----
const okCtx = () => ({ resultsExists: false, heldoutSha: 'h', sampleSha: 's', questionsSha: 'q', modelSha: 'm', refFound: true, refTag: 'FPX-P2-FREEZE', changedFiles: [], disjointProblems: [],
  gates: { heldoutSha: 'h', sampleSha: 's', questionsSha: 'q', modelSha: 'm' } });
test('runner refuses on each pre-registered condition and passes when none holds', () => {
  assert.deepEqual(run.refusals(okCtx()), []);
  const cases = [['resultsExists', true, /results file exists/], ['heldoutSha', 'x', /HELDOUT/], ['sampleSha', 'x', /SAMPLE/], ['questionsSha', 'x', /questions/], ['refFound', false, /not found/],
    ['changedFiles', ['js/ui/view-ask.js'], /changed since/], ['disjointProblems', ['dup'], /check-disjoint/], ['modelSha', 'x', /model hash/]];
  cases.forEach(([k, v, re]) => { const c = okCtx(); c[k] = v; const r = run.refusals(c); assert.equal(r.length, 1, k); assert.match(r[0], re); });
});
test('runner guard reference is A-SHIP when it exists, else the P2 freeze; its set is the pre-registered C set', () => {
  assert.equal(run.guardTag((t) => t === 'FPX-A-SHIP'), 'FPX-A-SHIP');
  assert.equal(run.guardTag(() => false), 'FPX-P2-FREEZE');
  const g = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'ai-gates.json'), 'utf8'));
  assert.ok(g.guards.C.set.indexOf('eval/ask') >= 0);
});
test('McNemar exact p', () => {
  assert.equal(run.mcnemarExact(0, 0), 1);
  assert.equal(run.mcnemarExact(5, 5), 1);
  assert.ok(Math.abs(run.mcnemarExact(0, 5) - 2 / 32) < 1e-12);
  assert.ok(Math.abs(run.mcnemarExact(1, 6) - 2 * (1 + 7) / 128) < 1e-12);
});
test('scoreDoc and summarise: hits by overlap, floor shares, gates and the caveat flag', () => {
  const questions = [{ n: 1, label: 'Governing Law', text: 'Which law governs this contract?' }, { n: 2, label: 'Insurance', text: 'Must either side carry insurance?' }];
  const texts = ['The governing law is the law of the State of Example.', 'Fees are due monthly in advance and are not refundable.', 'Either party may terminate on thirty days notice in writing.'];
  const clauses = [{ start: 0, end: 50 }, { start: 52, end: 100 }, { start: 102, end: 160 }];
  const vecs = [[1, 0], [0, 1], [0.1, 0.99]];
  const gold = { 'Governing Law': [{ start: 10, end: 20 }] };
  const u = run.scoreDoc('d1', questions, [[1, 0], [0, 0.1]], clauses, texts, vecs, gold);
  assert.equal(u.length, 2);
  assert.deepEqual([u[0].goldPresent, u[0].mini.top1, u[0].mini.top3, u[0].bm.top3], [true, true, true, true]);
  assert.equal(u[1].goldPresent, false);
  assert.ok(u[1].best < 0.25);
  const mk = (n, g, m1, m3, b3, best) => ({ n, label: 'L' + n, docId: 'd', goldPresent: g, best, mini: { top1: m1, top3: m3 }, bm: { top1: b3, top3: b3 } });
  const units = [mk(1, true, true, true, false, 0.6), mk(1, true, false, true, true, 0.2), mk(2, true, false, false, true, 0.1), mk(2, false, false, false, false, 0.1), mk(3, true, true, true, true, 0.5)];
  const gc = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'ai-gates.json'), 'utf8')).C;
  const s = run.summarise(units, 2, gc);
  assert.equal(s.goldPresentUnits, 4);
  assert.equal(s.goldAbsentUnits, 1);
  assert.equal(s.top3.minilm.k, 3);
  assert.equal(s.top3.bm25.k, 3);
  assert.deepEqual([s.mcnemar.onlyMiniLM, s.mcnemar.onlyBM25, s.mcnemar.both, s.mcnemar.neither], [1, 1, 2, 0]);
  assert.equal(s.floor.goldPresentBelow.k, 2);
  assert.equal(s.floor.goldAbsentBelow.k, 1);
  assert.equal(s.gates.C1.pass, true);
  assert.equal(s.gates.C2.pass, true);
  assert.equal(s.caveatNeeded, false);
  assert.equal(s.perQuestion.length, 3);
});
test('exactly one eval/ask results file exists (the single held-out run is done)', () => {
  assert.equal(fs.existsSync(run.OUT_FILE), true);
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'eval', 'ask', 'results')), ['ask-heldout.json']);
});

test('L2: display floor equals the pre-registered Possible threshold; ASK_FLOOR, labels and rank are unchanged', () => {
  assert.equal(ask.DISPLAY_FLOOR, ask.POSSIBLE);
  assert.equal(ask.ASK_FLOOR, 0.25);
  assert.equal(ask.CLOSE_FLOOR, 0.5);
  assert.equal(ask.displayLabel(ask.CLOSE_FLOOR), 'Close wording');
  assert.equal(ask.displayLabel(ask.CLOSE_FLOOR - 0.01), 'Loose wording');
  assert.equal(ask.displayLabel(0.35), 'Loose wording');
  [0.1, 0.35, 0.5, 0.9].forEach((s) => assert.ok(!/Strong|Possible|Weak/.test(ask.displayLabel(s))));
  const q = [1, 0];
  const cv = [{ clauseId: 'a', vec: [0.2, 0.98] }, { clauseId: 'b', vec: [0.3, 0.95] }, { clauseId: 'c', vec: [0.1, 0.99] }];
  assert.deepEqual(ask.rank(q, cv).map((x) => x.clauseId), ['b', 'a', 'c']);
});
test('L2: select shows nothing when the best score is under the floor, and cuts the list at the floor', () => {
  const text = 'Alpha clause is here and it is long enough. Beta clause is here and it is long enough. Gamma clause here and it is long enough.';
  const cl = [{ id: 0, start: 0, end: 43 }, { id: 1, start: 44, end: 87 }, { id: 2, start: 88, end: text.length }];
  const byId = {}; cl.forEach((c) => { byId[c.id] = c; });
  assert.deepEqual(ask.select(text, [{ clauseId: 0, score: 0.34 }, { clauseId: 1, score: 0.2 }], byId), { none: true, rows: [] });
  assert.equal(ask.select(text, [], byId).none, true);
  const r = ask.select(text, [{ clauseId: 1, score: 0.6 }, { clauseId: 0, score: 0.36 }, { clauseId: 2, score: 0.3 }], byId);
  assert.equal(r.none, false);
  assert.deepEqual(r.rows.map((x) => x.clause.id), [1, 0]);
  assert.deepEqual(r.rows.map((x) => x.displayLabel), ['Close wording', 'Loose wording']);
});
test('L3: a fragment is widened to the whole sentence, a clause that is already a sentence stays, lists and Rs. do not end a sentence', () => {
  const t = 'Intro text. A one-time Processing Fee is charged at signing. The late fee is Rs. 500 per month, payable in the preceding term.\n\n7. Maintenance and Society Charges\n\nPay it.';
  const cut = (s, e) => { const x = ask.expandSpan(t, { start: s, end: e }); return t.slice(x.start, x.end); };
  const i = t.indexOf('Processing');
  assert.equal(cut(i + 9, i + 30), 'A one-time Processing Fee is charged at signing.');
  const j = t.indexOf('payable');
  assert.equal(cut(j, j + 30), 'The late fee is Rs. 500 per month, payable in the preceding term.');
  const k = t.indexOf('The late');
  assert.equal(cut(k, t.indexOf('term.') + 5), 'The late fee is Rs. 500 per month, payable in the preceding term.');
  const long = 'x'.repeat(800);
  const x = ask.expandSpan(long, { start: 300, end: 320 });
  assert.deepEqual(x, { start: 300, end: 320 }, 'over-long sentences keep the clause span');
});
test('L3: bare headings are recognised and skipped; a short real sentence is not a heading', () => {
  assert.equal(ask.isHeading('7. Maintenance and Society Charges'), true);
  assert.equal(ask.isHeading('LATE FEE AND PENAL INTEREST'), true);
  assert.equal(ask.isHeading('Late fee: Rs 500 per month'), false);
  assert.equal(ask.isHeading('The late fee is Rs 500 per month.'), false);
  assert.equal(ask.isHeading('payable in the preceding term'), false);
  const text = '7. Maintenance and Society Charges\n\nThe maintenance charge is Rs 2,000 per month and is due on the first of the month.';
  const cl = [{ id: 0, start: 0, end: 34 }, { id: 1, start: 36, end: text.length }];
  const byId = { 0: cl[0], 1: cl[1] };
  const r = ask.select(text, [{ clauseId: 0, score: 0.6 }, { clauseId: 1, score: 0.5 }], byId);
  assert.deepEqual(r.rows.map((x) => x.clause.id), [1]);
  const only = ask.select(text, [{ clauseId: 0, score: 0.6 }], byId);
  assert.equal(only.none, true);
});
test('L3: two clauses in one sentence give one result', () => {
  const text = 'The fee is due on the first day, and it cannot be refunded under any condition.';
  const cl = [{ id: 0, start: 0, end: 31 }, { id: 1, start: 33, end: text.length }];
  const r = ask.select(text, [{ clauseId: 0, score: 0.6 }, { clauseId: 1, score: 0.55 }], { 0: cl[0], 1: cl[1] });
  assert.equal(r.rows.length, 1);
  assert.deepEqual(r.rows[0].span, { start: 0, end: text.length });
});
test('view-ask: a quote is the whole sentence around the matched fragment (L3)', async () => {
  const text = 'Preamble sentence here. The fee is due on the first day of each month and cannot be refunded under any condition.';
  const start = text.indexOf('and cannot');
  const p = page();
  const ctx = ctxOf(p.sb, { result: { text, clauses: [{ id: 0, start, end: text.length }] }, quoteOf: (s) => text.slice(s.start, s.end),
    ask: { queryEmbedder: { embed: () => Promise.resolve([[1, 0]]) }, clauseEmbedder: { embed: (t) => Promise.resolve(t.map(() => [0.9, 0.4])) } } });
  p.sb.FPX.tabs.renderExtensions(ctx);
  FP(p.mount, '#ask-input').value = 'when can the fee be refunded';
  FP(p.mount, '#ask-go').click();
  await tick(); await tick();
  assert.equal(p.mount.querySelectorAll('.ask-quote')[0].textContent, 'The fee is due on the first day of each month and cannot be refunded under any condition.');
  FP(p.mount, '.link').click();
  assert.equal(ctx.scrolledTo, text.indexOf('The fee'));
});
test('L5 (Ask redaction): with Show original on, Ask quotes still show the redacted text and a note says so; off, no note', async () => {
  const p = page();
  const base = ctxOf(p.sb);
  const redacted = { quoteOf: () => 'ORIGINAL Jane Roe', quoteRedacted: () => '[NAME_1]', ask: base.ask, sentVecs: base.sentVecs };
  p.sb.FPX.tabs.renderExtensions(ctxOf(p.sb, Object.assign({ showOriginal: false }, redacted)));
  FP(p.mount, '#ask-input').value = 'Which law governs this contract?';
  FP(p.mount, '#ask-go').click();
  await tick(); await tick();
  assert.equal(p.mount.querySelector('.ask-original-note'), null);
  assert.ok(/does not mean the quote answers it/.test(p.mount.querySelector('.ask-sim-note').textContent));
  p.sb.FPX.tabs.renderExtensions(ctxOf(p.sb, Object.assign({ showOriginal: true }, redacted)));
  const note = p.mount.querySelector('.ask-original-note');
  assert.ok(note && note.textContent === p.sb.FPX.askUi.ORIGINAL_NOTE && /redacted text/.test(note.textContent));
  const quotes = p.mount.querySelectorAll('.ask-quote');
  assert.ok(quotes.length > 0);
  quotes.forEach((q) => { assert.equal(q.textContent, '[NAME_1]'); assert.ok(!/ORIGINAL|Jane/.test(q.textContent)); });
  p.sb.FPX.tabs.renderExtensions(ctxOf(p.sb, Object.assign({ showOriginal: false }, redacted)));
  assert.equal(p.mount.querySelector('.ask-original-note'), null);
});
test('view-ask: every rendered result row says it may not answer the question', async () => {
  const p = page();
  const ctx = ctxOf(p.sb);
  p.sb.FPX.tabs.renderExtensions(ctx);
  FP(p.mount, '#ask-input').value = 'Which law governs this contract?';
  FP(p.mount, '#ask-go').click();
  await tick(); await tick();
  const rows = p.mount.querySelectorAll('.ask-match');
  assert.ok(rows.length > 0);
  assert.equal(p.sb.FPX.askUi.MAY_NOT_ANSWER, 'may not answer your question');
  rows.forEach((r) => { assert.ok(r.textContent.indexOf('may not answer your question') >= 0); assert.ok(r.querySelector('.ask-caveat-row')); });
  assert.ok(/similarity 0\.\d\d\)/.test(rows[0].textContent));
});
test('isBoilerplate: pipe headers, link-only lines, page numbers and banners are page furniture; real clauses are not', () => {
  assert.equal(ask.isBoilerplate('Example Corp | Services Agreement | Draft 4'), true);
  assert.equal(ask.isBoilerplate('www.example.test/templates/agreement'), true);
  assert.equal(ask.isBoilerplate('See https://example.test/terms for more'), true);
  assert.equal(ask.isBoilerplate('Page 3 of 9'), true);
  assert.equal(ask.isBoilerplate('Page 3'), true);
  assert.equal(ask.isBoilerplate('Free template provided by Example Docs'), true);
  assert.equal(ask.isBoilerplate('Downloaded from example.test'), true);
  assert.equal(ask.isBoilerplate('Disclaimer: not legal advice'), true);
  assert.equal(ask.isBoilerplate('All rights reserved'), true);
  assert.equal(ask.isBoilerplate('\u00A9 2026 Example Docs'), true);
  assert.equal(ask.isBoilerplate('Either party may end this agreement with thirty days notice in writing.'), false);
  assert.equal(ask.isBoilerplate('The fee is due on page 3 of the schedule and is a flat amount charged each month.'), false);
  assert.equal(ask.isBoilerplate('Read the full terms at https://example.test/terms before you sign this agreement, as they bind both of the parties named above.'), false);
  assert.equal(ask.isBoilerplate(''), false);
});
test('select skips boilerplate lines and keeps a real clause', () => {
  const text = 'Example Corp | Services Agreement | Draft 4\n\nPage 3 of 9\n\nEither party may end this agreement with thirty days notice in writing.';
  const a = text.indexOf('Either');
  const cl = [{ id: 0, start: 0, end: 42 }, { id: 1, start: 44, end: 55 }, { id: 2, start: a, end: text.length }];
  const byId = {}; cl.forEach((c) => { byId[c.id] = c; });
  const r = ask.select(text, [{ clauseId: 0, score: 0.9 }, { clauseId: 1, score: 0.8 }, { clauseId: 2, score: 0.6 }], byId);
  assert.deepEqual(r.rows.map((x) => x.clause.id), [2]);
  assert.equal(r.none, false);
});
test('L5/L6: the Deeper note no longer mentions the classifier and points to the Ask tab; a data-URI favicon is declared and the CSP is intact', () => {
  const h = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const note = /<p id="deeper-note"[^>]*>([^<]*)<\/p>/.exec(h)[1];
  assert.ok(!/classifier/i.test(note));
  assert.ok(/Ask tab/.test(note) && /Turn it on/.test(note));
  assert.equal((h.match(/<link rel="icon" href="data:image\/svg\+xml,[^"]+">/g) || []).length, 1);
  assert.ok(/img-src 'self' data:;/.test(h) && /default-src 'none'/.test(h));
  assert.ok(!/<link rel="icon" href="https?:/.test(h));
});
test('L3: PDF line wraps (blank lines inside a sentence) do not end a sentence, but a blank line after a full stop or a heading does', () => {
  const t = 'Fees\n\nA one-time fee is charged at the\n\ntime Processing Fee is charged on\n\nsigning of the agreement.\n\nNext sentence follows here.';
  const i = t.indexOf('time Processing');
  const x = ask.expandSpan(t, { start: i, end: i + 'time Processing Fee is charged on'.length });
  assert.equal(t.slice(x.start, x.end), 'A one-time fee is charged at the\n\ntime Processing Fee is charged on\n\nsigning of the agreement.');
  const j = t.indexOf('Next');
  const y = ask.expandSpan(t, { start: j, end: j + 10 });
  assert.equal(t.slice(y.start, y.end), 'Next sentence follows here.');
});
