/* Highlight to simplify, view (design 8.4 and 9). Off by default, not persisted. With the box ticked, a passage selected in the REDACTED document view
 * is rewritten in plain English by the browser's built-in AI, through js/simplify/service.js. The panel always shows the highlight first, the output
 * second and the fixed label; the output is built by one function that cannot leave the label out. Text goes in through textContent only.
 * init({ els: { box, checkbox, panel }, service, getDoc(), getSelection() -> { start, end, text } | null, getOptions() -> { gloss, originals, keptValues, city } }). */
(function (root) {
  'use strict';
  var FPX = root.FPX = root.FPX || {};
  var LABEL = 'AI simplification - check against the original. Not legal advice.';
  var NOTE = 'The plain-English rewrite uses your browser\'s built-in AI on your device and needs a recent Chrome or Edge with that feature turned on. Without it you still get the definitions of terms in the passage. Only the redacted text is used. It can be wrong; always read the original.';
  var SWITCH_TEXT = 'Switch to the redacted view to simplify';
  var UNSAFE = 'Couldn\'t simplify safely.';
  // Why a rewrite was rejected. leak_check is left out on purpose: that message says nothing about the hit.
  var REASON_TEXT = {
    number: 'A number in the rewrite did not match the passage.',
    new_term: 'The rewrite introduced a term that is not in the passage.',
    obligation_negation: 'The rewrite changed who must or may do something.',
    empty: 'The rewrite came back empty.',
    too_long: 'The rewrite was much longer than the passage.',
    markup: 'The rewrite contained markup.'
  };
  var UNAVAILABLE = 'The plain-English rewrite needs a browser with built-in AI, and this one has none, so nothing was rewritten. The definitions found in your passage are listed below.';
  var NO_AI_STATUS = 'The plain-English rewrite needs a browser with built-in AI. This browser has none, so only definitions are shown.';
  var TIMEOUT = 'The built-in AI took too long and was stopped. Nothing was simplified.';
  var ENGINE_ERROR = 'The built-in AI stopped with an error. Nothing was simplified.';
  var NO_SELECTION = 'Select a passage in the redacted document first.';
  var GO = 'Simplify selected text';
  var GO_DEFS = 'Show definitions';
  var GO_DOWNLOAD = 'Download the on-device model and simplify';
  var S = { on: false, showOriginal: false, avail: null, busy: false, sel: null, result: null, status: '', progress: null };
  var cfg = null;
  var nodes = null;
  var token = 0;
  var lastText = null;
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  // The text shown for a result that has no output. null when nothing should be shown (aborted).
  function messageFor(res) {
    if (!res) return null;
    if (res.status === 'blocked') return Object.prototype.hasOwnProperty.call(REASON_TEXT, res.reason) ? UNSAFE + ' ' + REASON_TEXT[res.reason] : UNSAFE;
    if (res.status === 'unavailable') return UNAVAILABLE;
    if (res.status === 'error') return res.reason === 'timeout' ? TIMEOUT : res.reason === 'engine_error' ? ENGINE_ERROR : (res.message || UNSAFE);
    return null;
  }
  // The only place an output is rendered: the fixed label comes with it.
  function outputBlock(text) {
    var box = el('div', 'simplify-answer');
    box.appendChild(el('p', 'simplify-label', LABEL));
    box.appendChild(el('p', 'simplify-output', text));
    return box;
  }
  function entriesList(entries) {
    var wrap = el('div', 'simplify-entries-box');
    wrap.appendChild(el('h4', null, 'Entries used'));
    if (!entries || !entries.length) { wrap.appendChild(el('p', 'muted', 'No glossary or defined-term entries were found in this passage.')); return wrap; }
    var ul = el('ul', 'simplify-entries');
    entries.forEach(function (e) { ul.appendChild(el('li', null, e.term + ' (' + e.source + '): ' + e.meaning)); });
    wrap.appendChild(ul);
    return wrap;
  }
  // res: a service result. The highlight comes first, then the output (or the message), then the entries used.
  function buildResult(res) {
    var box = el('div', 'simplify-result');
    if (!res || res.status === 'aborted') return box;
    if (typeof res.highlight === 'string') {
      box.appendChild(el('h4', null, 'Your selection (redacted view)'));
      box.appendChild(el('blockquote', 'simplify-highlight', res.highlight));
    }
    if (res.status === 'ok') box.appendChild(outputBlock(res.output));
    else { var m = messageFor(res); if (m) box.appendChild(el('p', 'simplify-msg', m)); }
    if (res.entries) box.appendChild(entriesList(res.entries));
    return box;
  }
  function buildSkeleton(panel) {
    clear(panel);
    var row = el('div', 'row');
    var go = el('button', null, GO);
    go.type = 'button';
    go.id = 'simplify-go';
    row.appendChild(go);
    panel.appendChild(row);
    var status = el('p', 'muted simplify-status', '');
    status.id = 'simplify-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    panel.appendChild(status);
    var result = el('div', 'simplify-result-host');
    result.id = 'simplify-result';
    panel.appendChild(result);
    go.addEventListener('click', onGo);
    nodes = { go: go, status: status, result: result };
  }
  function state() { return S.avail ? S.avail.state : null; }
  function update() {
    if (!cfg || !nodes) return;
    var st = state();
    var label = GO;
    var disabled = false;
    var status = S.status;
    if (S.showOriginal) { label = SWITCH_TEXT; disabled = true; status = ''; }
    else if (S.avail === null) { disabled = true; status = status || 'Checking the built-in AI...'; }
    else if (st === 'unavailable') { label = GO_DEFS; status = S.busy ? status : NO_AI_STATUS + (S.sel ? '' : ' ' + NO_SELECTION); }
    else if (st === 'downloadable' || st === 'downloading') label = GO_DOWNLOAD;
    if (S.busy) disabled = true;
    if (!S.showOriginal && !disabled && !S.sel) status = status || NO_SELECTION;
    nodes.go.textContent = label;
    nodes.go.disabled = disabled;
    nodes.status.textContent = S.busy && S.progress !== null ? 'Preparing the on-device model: ' + Math.round(S.progress * 100) + '%' : status;
    clear(nodes.result);
    if (!S.showOriginal && S.result) nodes.result.appendChild(buildResult(S.result));
  }
  function refresh() {
    var mine = ++token;
    return cfg.service.availability().then(function (a) { if (mine === token) { S.avail = a; update(); } }, function () { if (mine === token) { S.avail = { state: 'unavailable', detail: '' }; update(); } });
  }
  function onGo() {
    if (S.busy || S.showOriginal || !S.on) return;
    var sel = S.sel;
    if (!sel) { S.status = NO_SELECTION; update(); return; }
    S.busy = true;
    S.result = null;
    S.status = 'Simplifying...';
    S.progress = null;
    update();
    var need = state() === 'downloadable' || state() === 'downloading';
    var prep = need ? cfg.service.prepare(function (f) { S.progress = f; update(); }) : Promise.resolve();
    prep.then(function () { return need ? refresh() : null; }, function () { throw new Error('prepare'); }).then(function () {
      return cfg.service.simplify(cfg.getDoc(), sel, cfg.getOptions());
    }).then(function (res) { return res; }, function () { return { status: 'unavailable' }; }).then(function (res) {
      S.busy = false;
      S.progress = null;
      S.status = '';
      if (S.on && !S.showOriginal) S.result = res.status === 'aborted' ? null : res;
      update();
    });
  }
  function onSelection() {
    if (!S.on || S.showOriginal || !cfg) return;
    var s = cfg.getSelection();
    if (s) { S.sel = s; if (!S.busy) { S.status = ''; update(); } }
  }
  function onToggle(on) {
    S.on = !!on;
    S.result = null;
    S.sel = null;
    S.status = '';
    if (!S.on) {
      cfg.service.cancel();
      S.busy = false;
      token++;
      S.avail = null;
      cfg.els.panel.hidden = true;
      if (nodes) { clear(cfg.els.panel); nodes = null; }
      return;
    }
    S.avail = null;
    cfg.els.panel.hidden = false;
    buildSkeleton(cfg.els.panel);
    update();
    refresh();
  }
  function init(c) {
    cfg = c;
    c.els.checkbox.checked = false;
    c.els.panel.hidden = true;
    c.els.checkbox.addEventListener('change', function () { onToggle(c.els.checkbox.checked); });
    document.addEventListener('selectionchange', onSelection);
  }
  // The document view was re-rendered. The browser selection is gone either way. When the redacted text itself changed (new document, changed redaction),
  // the running request and the shown result are dropped too.
  function docChanged(text) {
    if (!cfg) return;
    var same = text !== undefined && text === lastText;
    lastText = text;
    S.sel = null;
    if (!same) {
      S.result = null;
      if (S.busy) { cfg.service.cancel(); S.busy = false; }
    }
    update();
  }
  function setShowOriginal(on) {
    if (!cfg || !!on === S.showOriginal) return;
    S.showOriginal = !!on;
    S.sel = null;
    S.result = null;
    if (on && S.busy) { cfg.service.cancel(); S.busy = false; }
    update();
  }
  function reset() {
    if (!cfg) return;
    cfg.els.checkbox.checked = false;
    S.showOriginal = false;
    lastText = null;
    onToggle(false);
  }
  FPX.simplifyUi = { init: init, docChanged: docChanged, setShowOriginal: setShowOriginal, reset: reset, buildResult: buildResult, outputBlock: outputBlock, messageFor: messageFor,
    LABEL: LABEL, NOTE: NOTE, SWITCH_TEXT: SWITCH_TEXT, UNSAFE: UNSAFE, REASON_TEXT: REASON_TEXT, UNAVAILABLE: UNAVAILABLE, NO_AI_STATUS: NO_AI_STATUS, GO_DEFS: GO_DEFS, state: function () { return { on: S.on, busy: S.busy, hasSelection: !!S.sel }; } };
})(typeof self !== 'undefined' ? self : this);
