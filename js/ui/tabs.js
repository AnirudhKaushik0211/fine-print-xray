/* Tabs (WAI-ARIA tab pattern) and the extension registry.
 *
 * EXTENSION POINTS. index.html holds empty mount elements marked data-ext="<name>". Later features add UI by registering a
 * renderer; they never edit index.html, app.js or the core views. The registry names are fixed:
 *
 *   costs-deadlines  section inside the Costs panel (below the calculators)
 *   balance          its own tab "Balance"
 *   vague-wording    its own tab "Vague wording"
 *   questions        its own tab "Questions"
 *   law-notes        its own tab "Law notes"
 *   compare          its own tab "Changes" (compare two versions)
 *   ask              its own tab "Ask" (Deeper scan only; hidden until a model result exists)
 *
 * Registration (a script loaded after tabs.js and before app.js, or any time before the first analysis):
 *
 *   FPX.tabs.registerExtension('questions', {
 *     label: 'Questions',                    // tab label (ignored for section mounts)
 *     render: function (el, ctx) { ... }     // fill el using textContent / createElement only; return nothing
 *   });
 *
 * app.js calls FPX.tabs.renderExtensions(ctx) after every analysis stage. ctx is a read-only object:
 *   { redactedDoc, result, docType, showOriginal, quoteOf(span), hasModel, locate(span), scrollTo(start), ask }
 * where result is the pipeline result and quoteOf returns the quote for a span (redacted unless the user toggled "Show original").
 * render(el, ctx) is called with the mount element emptied first. A tab button stays hidden until a renderer is registered for it,
 * so with no extension the mounts stay empty and invisible. A renderer that throws is logged by name only and its mount stays empty.
 * Document text must only be inserted with textContent or createTextNode. */
(function (root) {
  'use strict';
  var FPX = root.FPX = root.FPX || {};
  var EXT_POINTS = ['costs-deadlines', 'balance', 'vague-wording', 'questions', 'law-notes', 'compare', 'ask'];
  var registry = {};
  var tabRoot = null;

  function tabs() { return tabRoot ? Array.prototype.slice.call(tabRoot.querySelectorAll('[role="tab"]')) : []; }
  function panelOf(tab) { return document.getElementById(tab.getAttribute('aria-controls')); }
  function visibleTabs() { return tabs().filter(function (t) { return !t.hidden; }); }
  function select(tab, focus) {
    tabs().forEach(function (t) {
      var on = t === tab;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
      var p = panelOf(t);
      if (p) p.hidden = !on;
    });
    if (focus) tab.focus();
  }
  function selectById(id) {
    var t = tabs().filter(function (x) { return x.id === id; })[0];
    if (t && !t.hidden) select(t, false);
  }
  function init(tablist) {
    tabRoot = tablist;
    tablist.addEventListener('click', function (e) {
      var t = e.target.closest ? e.target.closest('[role="tab"]') : null;
      if (t && !t.hidden) select(t, false);
    });
    tablist.addEventListener('keydown', function (e) {
      var vis = visibleTabs();
      var i = vis.indexOf(document.activeElement);
      if (i < 0) return;
      var n = null;
      if (e.key === 'ArrowRight') n = vis[(i + 1) % vis.length];
      else if (e.key === 'ArrowLeft') n = vis[(i - 1 + vis.length) % vis.length];
      else if (e.key === 'Home') n = vis[0];
      else if (e.key === 'End') n = vis[vis.length - 1];
      if (n) { e.preventDefault(); select(n, true); }
    });
    var first = visibleTabs()[0];
    if (first) select(first, false);
  }
  function mountOf(name) { return document.querySelector('[data-ext="' + name + '"]'); }
  function registerExtension(name, def) {
    if (EXT_POINTS.indexOf(name) < 0) throw new Error('Unknown extension point: ' + name);
    if (!def || typeof def.render !== 'function') throw new Error('render(el, ctx) is required');
    registry[name] = def;
    var btn = document.querySelector('[data-ext-tab="' + name + '"]');
    if (btn) { btn.hidden = false; if (def.label) btn.textContent = def.label; }
  }
  function renderExtensions(ctx) {
    EXT_POINTS.forEach(function (name) {
      var def = registry[name];
      var el = mountOf(name);
      if (!def || !el) return;
      while (el.firstChild) el.removeChild(el.firstChild);
      try { def.render(el, ctx); } catch (e) { if (typeof console !== 'undefined' && console.warn) console.warn('[fpx]', 'EXTENSION_FAILED', name); }
    });
  }
  FPX.tabs = { init: init, select: select, selectById: selectById, registerExtension: registerExtension, renderExtensions: renderExtensions,
    EXT_POINTS: EXT_POINTS, isRegistered: function (n) { return !!registry[n]; } };
})(typeof self !== 'undefined' ? self : this);
