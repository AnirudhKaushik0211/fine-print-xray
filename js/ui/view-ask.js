/* Ask tab (design 7.2, 9): type a question, get the three clauses of this document that look most like it, quoted word for word.
 * Retrieval only, no generated answer. The question is embedded by the inner embedder (not the per-document cache), is never logged,
 * stored or exported, and is cleared on a new document or when Deeper scan is switched off. Text goes in through textContent only.
 * ctx fields used: result { text, clauses }, hasModel, quoteOf(span), locate(span) -> string, scrollTo(start), ask { clauseEmbedder, queryEmbedder }. */
(function (root) {
  'use strict';
  var FPX = root.FPX = root.FPX || {};
  var MIN_Q = 3;
  var MAX_Q = 300;
  var NOTE = 'Ask finds the clauses that look most like your question and quotes them. It does not write an answer, and it can miss the right clause, so read the original.';
  var CONTROL_RE = /[\u0000-\u001F\u007F-\u009F]/g;
  var S = { key: null, q: '', msg: '', rows: null, closest: false, busy: false };
  var token = 0;
  var extra = null; // { note, caveat } from data/ask-note.json, read at run time
  var extraP = null;
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function reset() { token++; S = { key: null, q: '', msg: '', rows: null, closest: false, busy: false }; }
  // { ok, text, truncated, msg }. Control characters become spaces, runs of spaces collapse, then the length rules apply.
  function validate(raw) {
    if (typeof raw !== 'string') return { ok: false, text: '', truncated: false, msg: 'Type a question first.' };
    var t = raw.replace(CONTROL_RE, ' ').replace(/ {2,}/g, ' ').trim();
    if (t.length < MIN_Q) return { ok: false, text: t, truncated: false, msg: 'Type a question of at least ' + MIN_Q + ' characters.' };
    if (t.length > MAX_Q) return { ok: true, text: t.slice(0, MAX_Q).trim(), truncated: true, msg: 'Your question was longer than ' + MAX_Q + ' characters, so only the first ' + MAX_Q + ' were used.' };
    return { ok: true, text: t, truncated: false, msg: '' };
  }
  function docKey(ctx) {
    var t = ctx.result.text;
    return (FPX.text && FPX.text.fnv1a ? FPX.text.fnv1a(t) : '') + ':' + t.length;
  }
  function loadExtra() {
    if (extra) return Promise.resolve(extra);
    if (extraP) return extraP;
    var f = typeof root.fetch === 'function' ? root.fetch : (typeof fetch === 'function' ? fetch : null);
    extraP = (f ? f('data/ask-note.json').then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }) : Promise.reject(new Error('no fetch')))
      .then(function (j) { extra = { note: j && typeof j.note === 'string' ? j.note : NOTE, caveat: j && typeof j.caveat === 'string' && j.caveat ? j.caveat : null }; return extra; },
        function () { extra = { note: NOTE, caveat: null }; return extra; });
    return extraP;
  }
  function setTabVisible(on) {
    var btn = document.querySelector('[data-ext-tab="ask"]');
    if (!btn) return;
    btn.hidden = !on;
    if (!on && btn.getAttribute('aria-selected') === 'true' && FPX.tabs) FPX.tabs.selectById('tab-checklist');
  }
  function run(ctx, raw) {
    var v = validate(raw);
    S.q = typeof raw === 'string' ? raw : '';
    S.rows = null;
    S.closest = false;
    if (!v.ok) { S.msg = v.msg; paint(ctx); return; }
    var A = FPX.ask;
    var text = ctx.result.text;
    var usable = A.usableClauses(text, ctx.result.clauses);
    if (!usable.length) { S.msg = 'This document has no clauses to search.'; paint(ctx); return; }
    var mine = ++token;
    var key = S.key;
    S.busy = true;
    S.msg = 'Searching...' + (v.truncated ? ' ' + v.msg : '');
    paint(ctx);
    ctx.ask.queryEmbedder.embed([v.text]).then(function (qv) {
      return ctx.ask.clauseEmbedder.embed(usable.map(function (c) { return text.slice(c.start, c.end); })).then(function (cv) { return { q: qv[0], c: cv }; });
    }).then(function (out) {
      if (mine !== token || key !== S.key) return;
      var top = A.rank(out.q, usable.map(function (c, i) { return { clauseId: c.id, vec: out.c[i] }; }), 3);
      var byId = {};
      usable.forEach(function (c) { byId[c.id] = c; });
      var below = top.length && top[0].score < A.ASK_FLOOR;
      var rows = (below ? top.slice(0, 1) : top).map(function (t) { return { clause: byId[t.clauseId], score: t.score, label: A.label(t.score) }; });
      S.busy = false;
      S.rows = rows;
      S.closest = !!below;
      S.msg = (below ? 'No clause in this document is a close match for that question. The closest one is shown below, but it is probably not what you need.' : '') + (v.truncated ? (below ? ' ' : '') + v.msg : '');
      paint(ctx);
    }, function () {
      if (mine !== token) return;
      S.busy = false;
      S.msg = 'Ask could not run because the model is not available. Rules results are unchanged.';
      paint(ctx);
    });
  }
  var mount = null;
  function paint(ctx) {
    if (!mount) return;
    var el0 = mount;
    while (el0.firstChild) el0.removeChild(el0.firstChild);
    var note = el('p', 'muted ask-note', (extra && extra.note) || NOTE);
    el0.appendChild(note);
    if (extra && extra.caveat) el0.appendChild(el('p', 'ask-caveat', extra.caveat));
    var lab = el('label', null, 'Ask a question about this document');
    lab.setAttribute('for', 'ask-input');
    var input = el('input', 'ask-input');
    input.id = 'ask-input';
    input.type = 'text';
    input.value = S.q;
    input.autocomplete = 'off';
    input.spellcheck = false;
    var go = el('button', null, 'Ask');
    go.type = 'button';
    go.id = 'ask-go';
    go.disabled = !!S.busy;
    input.addEventListener('input', function () { S.q = input.value; });
    var submit = function () { run(ctx, input.value); };
    go.addEventListener('click', submit);
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    var row = el('div', 'row');
    row.appendChild(lab);
    row.appendChild(input);
    row.appendChild(go);
    el0.appendChild(row);
    var status = el('p', 'muted ask-status', S.msg);
    status.id = 'ask-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    el0.appendChild(status);
    if (S.rows && S.rows.length) {
      var ol = el('ol', 'ask-results');
      S.rows.forEach(function (r) {
        var li = el('li', 'ask-result');
        var head = el('p', 'ask-match');
        head.appendChild(el('strong', null, r.label + ' match'));
        head.appendChild(document.createTextNode(' (similarity ' + r.score.toFixed(2) + ')'));
        li.appendChild(head);
        li.appendChild(el('blockquote', 'ask-quote', ctx.quoteOf({ start: r.clause.start, end: r.clause.end })));
        var where = ctx.locate ? ctx.locate({ start: r.clause.start, end: r.clause.end }) : null;
        if (where) li.appendChild(el('p', 'muted location', 'Where it is: ' + where));
        var show = el('button', 'link', 'Show in document');
        show.type = 'button';
        show.addEventListener('click', function () { if (ctx.scrollTo) ctx.scrollTo(r.clause.start); });
        li.appendChild(show);
        ol.appendChild(li);
      });
      el0.appendChild(ol);
    }
  }
  function render(el1, ctx) {
    setTabVisible(!!ctx.hasModel);
    if (!ctx.hasModel || !ctx.ask || !ctx.result || typeof ctx.result.text !== 'string') { reset(); return; }
    var k = docKey(ctx);
    if (S.key !== k) { reset(); S.key = k; }
    mount = el1;
    paint(ctx);
    if (!extra) loadExtra().then(function () { if (mount === el1 && S.key === k) paint(ctx); });
  }
  FPX.askUi = { render: render, validate: validate, reset: reset, NOTE: NOTE, MIN_Q: MIN_Q, MAX_Q: MAX_Q };
  if (FPX.tabs && FPX.tabs.registerExtension) {
    FPX.tabs.registerExtension('ask', { label: 'Ask', render: render });
    setTabVisible(false);
  }
})(typeof self !== 'undefined' ? self : this);
