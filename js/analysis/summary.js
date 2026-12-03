/* Aha summary (design 11): top three by risk score, headline cost, most important missing clause. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { checklist: require('./checklist.js') } : { checklist: root.FPX.checklist };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.summary = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var SEV = { high: 3, medium: 2, low: 1 };
  function numberValues(findings) {
    var vals = {};
    findings.forEach(function (f) { f.numbers.forEach(function (n) { if (!vals[n.key] && !n.ambiguous) vals[n.key] = n; }); });
    return vals;
  }
  // A found-text whose optional figures are all missing can end on a bare "is." or "of."; that says nothing, so a plain sentence replaces it.
  var DANGLING_RE = /\b(?:is|are|of|at|with|over|for|to)\.$/;
  function foundText(it, values) {
    var t = deps.checklist.renderTemplate(it.text.found, values);
    if (DANGLING_RE.test(t)) return it.title + ' is mentioned in the document, but no figure could be read from the passage shown.';
    return t;
  }
  function headline(costs) {
    var ok = costs.filter(function (c) { return c.status === 'ok' && c.headline; });
    var rupees = ok.filter(function (c) { return c.unit === 'paise'; }).sort(function (a, b) { return b.value - a.value; });
    if (rupees.length) return { kind: 'rupees', result: rupees[0] };
    var rates = ok.filter(function (c) { return c.unit === 'percent'; }).sort(function (a, b) { return b.value - a.value; });
    if (rates.length) return { kind: 'rate', result: rates[0] };
    var first = costs.filter(function (c) { return c.status === 'cannot_compute'; })[0];
    return { kind: 'none', message: 'No rupee figure could be computed from this document', reason: first ? first.reason : null };
  }
  // opts: { checklist, findings, missing, costs }
  function build(opts) {
    var cl = opts.checklist;
    var byItem = {};
    opts.findings.forEach(function (f) { (byItem[f.itemId] = byItem[f.itemId] || []).push(f); });
    var cands = [];
    cl.items.forEach(function (it, order) {
      var w = SEV[it.severity];
      var fs = byItem[it.id];
      if (fs && fs.length) {
        var best = fs.slice().sort(function (a, b) { return (b.flags.length - a.flags.length) || (b.score - a.score) || (a.span.start - b.span.start); })[0];
        var flagged = best.flags.length > 0;
        var score = w * (flagged ? 1.0 : 0.3) * (best.source === 'model' && best.confidence === 'low' ? 0.6 : 1);
        var flagText = flagged ? (it.flags || []).filter(function (f) { return best.flags.indexOf(f.id) >= 0; })[0] : null;
        cands.push({ itemId: it.id, title: it.title, kind: 'found', score: score, rank: it.missingRank, order: order,
          // The figure comes from the same finding as the warning shown with it (the one with a flag), then from the others in document order.
          text: foundText(it, numberValues([best].concat(fs.filter(function (x) { return x !== best; })))), flagText: flagText ? flagText.text : null,
          source: best.source, modelScore: best.source === 'model' ? best.score : null, findingId: best.id, link: '#finding-' + best.id });
      } else if (it.mustState && it.kind !== 'riskOnly' && opts.missing.items.some(function (m) { return m.itemId === it.id; })) {
        cands.push({ itemId: it.id, title: it.title, kind: 'missing', score: w * 1.0, rank: it.missingRank, order: order, text: it.text.missing,
          flagText: null, source: null, modelScore: null, findingId: null, link: '#missing-' + it.id });
      }
    });
    cands.sort(function (a, b) { return b.score - a.score || a.rank - b.rank || a.order - b.order; });
    return { top: cands.slice(0, 3), headline: headline(opts.costs), mostImportantMissing: opts.missing.mostImportant };
  }
  return { build: build, headline: headline };
});
