/* Changes tab (addendum 21.10): compare two versions. Version A is the loaded document; version B is added here, redacted with A's placeholder
 * keys, analysed with A's type, and aligned clause by clause. Both versions are shown in the REDACTED view only. Original values of B never
 * enter the DOM; only a list of values is kept for the export leak check. Text goes in through textContent only. */
(function (root) {
  'use strict';
  var FPX = root.FPX = root.FPX || {};
  var TYPES = ['rental', 'employment', 'loan', 'card_emi', 'insurance', 'nda', 'tos', 'vendor'];
  var S = null;       // { doc, result, type, originals, kept, override, refused, cmp, key, busy, msg }
  var version = 0;
  var mountEl = null;
  var lastCtx = null;
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function bump() { version++; }
  function reset() { S = null; bump(); }
  function ui() { return FPX.addendumUi; }
  function data() { return ui() ? ui().getData() : {}; }
  function setMsg(t) { if (S) S.msg = t; }
  // ---------- loading B ----------
  function withB(ctx, ing) {
    var svc = ctx.compare;
    var set = FPX.redaction.buildRedactionSet(ing.text, { seedKeys: svc.seedKeys });
    if (set.redactionFailed) { S = { msg: 'Version B could not be redacted, so it was not used.' }; bump(); paint(); return; }
    var doc = FPX.redaction.applyRedactions(set);
    var originals = [];
    var kept = [];
    set.spans.forEach(function (s) {
      var v = ing.text.slice(s.start, s.end);
      if (s.active) originals.push({ value: v, type: s.type, placeholder: s.placeholder }); else kept.push(v);
    });
    S = { doc: doc, originals: originals, kept: kept, override: null, msg: 'Analysing version B...', busy: true };
    bump();
    paint();
    analyseB(ctx);
  }
  function analyseB(ctx) {
    var svc = ctx.compare;
    var mine = S;
    var opts = { redactedDoc: S.doc.text, checklists: svc.data.checklists, doctypes: svc.data.doctypes, params: svc.data.params, user: {}, embedder: svc.embedder,
      docTypeOverride: S.override || undefined };
    FPX.pipeline.run(opts).then(function (res) {
      if (S !== mine) return;
      S.result = res;
      S.busy = false;
      S.msg = '';
      S.key = null;
      bump();
      paint();
    }, function () { if (S === mine) { S.busy = false; S.msg = 'Version B could not be analysed.'; paint(); } });
  }
  function loadFrom(ctx, file, str) {
    if (!ctx.compare) return;
    var p;
    try { p = file ? FPX.ingest.ingestFile(file, { pdfjsLib: root.pdfjsLib }) : Promise.resolve(FPX.ingest.ingestText(str)); } catch (e) { p = Promise.reject(e); }
    p.then(function (ing) { withB(lastCtx || ctx, ing); }, function (e) { S = { msg: e && e.message ? e.message : 'That input could not be used.' }; bump(); paint(); });
  }
  // ---------- compare ----------
  function ensureCompare(ctx) {
    if (!S || !S.result || S.busy) return;
    var a = ctx.result;
    var side = ui().getSide();
    var key = [a.text.length, a.docType && a.docType.type, S.result.text.length, S.override || '', side, ctx.hasModel ? 1 : 0].join('|');
    if (S.key === key) return;
    S.key = key;
    var d = data();
    var tc = FPX.compare.typeCheck(a, S.result);
    if (!tc.ok) { S.cmp = { status: 'refused', reason: tc.reason, aType: tc.aType, bType: tc.bType }; S.refusedType = tc.bType; bump(); return; }
    S.cmp = null;
    var mine = S;
    FPX.compare.run({ A: a, B: S.result, side: side, data: d.compare, roles: d.roles, embedder: ctx.compare.embedder }).then(function (c) {
      if (S !== mine) return;
      S.cmp = c;
      S.docA = ctx.redactedDoc.text;
      S.resA = a;
      bump();
      ui().setSide(ui().getSide());
    }, function () { if (S === mine) { S.cmp = { status: 'refused', reason: 'The comparison failed.' }; paint(); } });
  }
  // ---------- drawing ----------
  function pane(title, text, spans, id) {
    var sec = el('section', 'compare-pane');
    sec.setAttribute('data-view', 'redacted');
    sec.setAttribute('aria-label', title);
    sec.id = id;
    sec.tabIndex = 0;
    sec.appendChild(el('h5', null, title + ' (redacted)'));
    var body = el('div', 'compare-text');
    var sorted = spans.slice().sort(function (a, b) { return a.span.start - b.span.start; });
    var pos = 0;
    sorted.forEach(function (x) {
      if (x.span.start < pos) return;
      if (x.span.start > pos) body.appendChild(document.createTextNode(text.slice(pos, x.span.start)));
      var m = el('mark', 'chg-' + x.label.replace(/\W+/g, '-'), text.slice(x.span.start, x.span.end));
      m.title = x.kind + ': ' + x.label;
      body.appendChild(m);
      pos = x.span.end;
    });
    if (pos < text.length) body.appendChild(document.createTextNode(text.slice(pos)));
    sec.appendChild(body);
    return sec;
  }
  function diffNode(wd) {
    var p = el('p', 'diff');
    wd.forEach(function (w) {
      if (w.op === 'same') p.appendChild(document.createTextNode(w.text + ' '));
      else p.appendChild(el(w.op === 'ins' ? 'ins' : 'del', null, (w.op === 'ins' ? '[added: ' : '[removed: ') + w.text + '] '));
    });
    return p;
  }
  function changeCard(ch, A, B) {
    var card = el('article', 'finding-card change');
    card.id = ch.id;
    var h = el('p');
    h.appendChild(el('strong', null, ch.kind.charAt(0).toUpperCase() + ch.kind.slice(1) + (ch.moved ? ' and moved' : '')));
    h.appendChild(el('span', 'badge label-' + ch.label.replace(/\W+/g, '-'), ch.label));
    h.appendChild(el('span', 'badge badge-rule', ch.decided ? 'Decided by a checklist rule' : 'Not decided by a rule'));
    if (ch.numeric) h.appendChild(el('span', 'badge badge-rule', 'Involves numbers'));
    card.appendChild(h);
    card.appendChild(el('p', null, ch.reason));
    if (ch.numberChanges) card.appendChild(el('p', 'flag', 'Numbers changed: ' + ch.numberChanges.join('; ')));
    if (ch.wordDiff) card.appendChild(diffNode(ch.wordDiff));
    if (ch.aSpan) { card.appendChild(el('p', 'muted', 'Version A:')); card.appendChild(el('blockquote', 'quote', A.text.slice(ch.aSpan.start, ch.aSpan.end))); }
    if (ch.bSpan) { card.appendChild(el('p', 'muted', 'Version B:')); card.appendChild(el('blockquote', 'quote', B.text.slice(ch.bSpan.start, ch.bSpan.end))); }
    return card;
  }
  function inputs(ctx, node) {
    var sec = el('section', 'addendum-section');
    sec.appendChild(el('h4', null, 'Version B'));
    sec.appendChild(el('p', 'muted', 'Version A is the document you loaded. Paste or choose version B. It is hidden the same way and the same names get the same placeholders. Nothing leaves this tab.'));
    var ta = el('textarea');
    ta.id = 'compare-paste';
    ta.rows = 5;
    ta.spellcheck = false;
    ta.setAttribute('aria-label', 'Paste version B');
    var go = el('button', null, 'Compare');
    go.type = 'button';
    go.id = 'compare-go';
    go.addEventListener('click', function () { if (ta.value.trim()) loadFrom(ctx, null, ta.value); });
    var file = el('input');
    file.type = 'file';
    file.id = 'compare-file';
    file.accept = '.txt,.pdf,.docx';
    file.setAttribute('aria-label', 'Choose version B');
    file.addEventListener('change', function () { var f = file.files && file.files[0]; file.value = ''; if (f) loadFrom(ctx, f, null); });
    sec.appendChild(ta);
    var row = el('div', 'row');
    row.appendChild(go);
    row.appendChild(file);
    sec.appendChild(row);
    node.appendChild(sec);
  }
  function render(node, ctx) {
    mountEl = node;
    lastCtx = ctx;
    var a = ctx.result;
    if (!a || !ctx.compare || a.needsTypePick) { node.appendChild(el('p', 'muted', 'Load a document and let the analysis finish, then add a second version here.')); return; }
    inputs(ctx, node);
    if (!S) return;
    var status = el('p', 'muted', S.msg || '');
    status.setAttribute('role', 'status');
    node.appendChild(status);
    if (!S.result) return;
    ensureCompare(ctx);
    var c = S.cmp;
    if (!c) { node.appendChild(el('p', 'muted', 'Comparing...')); return; }
    if (c.status === 'refused') {
      node.appendChild(el('p', 'cannot', c.reason + (c.aType ? ' Version A reads as ' + c.aType + (c.bType ? ' and version B as ' + c.bType : '') + '.' : '')));
      if (c.aType) {
        var sel = el('select');
        sel.id = 'compare-type-b';
        sel.setAttribute('aria-label', 'Type of version B');
        TYPES.forEach(function (t) { var o = el('option', null, t); o.value = t; if (t === (S.override || c.bType)) o.selected = true; sel.appendChild(o); });
        var ok = el('button', null, 'Use this type for version B');
        ok.type = 'button';
        ok.addEventListener('click', function () {
          if (sel.value !== c.aType) { setMsg('Both versions must be the same kind of document. Version A is ' + c.aType + '.'); paint(); return; }
          S.override = sel.value; S.busy = true; S.msg = 'Analysing version B...'; S.result = null; S.cmp = null; paint(); analyseB(ctx);
        });
        node.appendChild(sel);
        node.appendChild(ok);
      }
      return;
    }
    // Side selector (shared with the balance tab).
    var row = el('div', 'row');
    var lab = el('label', null, 'Your side');
    lab.setAttribute('for', 'compare-side');
    var sel2 = el('select');
    sel2.id = 'compare-side';
    c.roles.forEach(function (r) { var o = el('option', null, r.label); o.value = r.id; if (r.id === c.side) o.selected = true; sel2.appendChild(o); });
    sel2.addEventListener('change', function () { ui().setSide(sel2.value); });
    row.appendChild(lab);
    row.appendChild(sel2);
    node.appendChild(row);
    var k = c.counts;
    node.appendChild(el('p', 'big', 'For ' + c.sideLabel + ': ' + k.unfavourable + ' unfavourable, ' + k.favourable + ' favourable, ' + k.neutral + ' neutral, ' + k.review + ' changed - review. ' + k.unchanged + ' clauses are unchanged.'));
    node.appendChild(el('p', 'muted', 'Matching used ' + (c.mode === 'rules+model' ? 'rules and the in-browser model.' : 'rules only (the model is not ready).') + ' A label appears only where a checklist rule decides it. Otherwise read both versions. Not legal advice.'));
    c.warnings.forEach(function (w) { node.appendChild(el('p', 'muted', w)); });
    var top = el('section', 'addendum-section');
    top.appendChild(el('h4', null, 'Top changes against you'));
    if (!c.top.length) top.appendChild(el('p', 'muted', 'No change was decided as unfavourable by a checklist rule.'));
    c.top.forEach(function (ch) { top.appendChild(el('p', 'flag', ch.kind + ': ' + ch.reason)); });
    node.appendChild(top);
    var B = S.result;
    var list = el('section', 'addendum-section');
    list.appendChild(el('h4', null, 'Changes (' + c.changes.length + ')'));
    if (k.numeric) list.appendChild(el('p', 'muted', k.numeric + ' of these involve numbers (rates, fees, amounts, durations or dates) and are listed first.'));
    c.changes.forEach(function (ch) { list.appendChild(changeCard(ch, a, B)); });
    node.appendChild(list);
    var panes = el('div', 'compare-panes');
    panes.id = 'compare-panes';
    panes.appendChild(pane('Version A', a.text, c.changes.filter(function (x) { return x.aSpan; }).map(function (x) { return { span: x.aSpan, label: x.label, kind: x.kind }; }), 'compare-a'));
    panes.appendChild(pane('Version B', B.text, c.changes.filter(function (x) { return x.bSpan; }).map(function (x) { return { span: x.bSpan, label: x.label, kind: x.kind }; }), 'compare-b'));
    node.appendChild(panes);
    // Summary line for the aha area while compare is active.
    var aha = document.getElementById('aha');
    if (aha) {
      var old = aha.querySelector('.compare-top');
      if (old) aha.removeChild(old);
      if (c.top.length) {
        var d = el('div', 'compare-top');
        d.appendChild(el('h4', null, 'Comparing two versions: top changes against you'));
        var ul = el('ul', 'plain');
        c.top.forEach(function (ch) { ul.appendChild(el('li', null, ch.reason)); });
        d.appendChild(ul);
        aha.appendChild(d);
      }
    }
  }
  function paint() {
    if (!mountEl || !lastCtx) return;
    while (mountEl.firstChild) mountEl.removeChild(mountEl.firstChild);
    try { render(mountEl, lastCtx); } catch (e) { if (typeof console !== 'undefined' && console.warn) console.warn('[fpx]', 'EXTENSION_FAILED', 'compare'); }
  }
  function exportLines() {
    if (!S || !S.cmp || S.cmp.status !== 'ok' || !S.resA || !S.result) return [];
    return FPX.compare.exportLines(S.cmp, S.resA, S.result);
  }
  function getOriginals() { return S && S.originals ? { originals: S.originals, keptValues: S.kept } : { originals: [], keptValues: [] }; }
  FPX.compareUi = { version: function () { return version; }, reset: reset, exportLines: exportLines, getOriginals: getOriginals };
  if (FPX.tabs && !(FPX.addendumUi && FPX.addendumUi.HIDDEN.compare)) FPX.tabs.registerExtension('compare', { label: 'Changes', render: render });
})(typeof self !== 'undefined' ? self : this);
