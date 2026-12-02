/* Trained clause classifier (AI features design 5.1, 12). One logistic head per "docType.itemId" over the 384-d clause embedding.
 * Pure: no DOM, no network. Items that already have a rule candidate are never scored here. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.classify = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var DIM = 384;
  var TOP_PER_ITEM = 2;
  var KEY_RE = /^(vendor|employment)\.[a-z_]+$/;
  function invalid(why) { var e = new Error('CLF_INVALID: ' + why); e.code = 'CLF_INVALID'; return e; }
  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function finite(x) { return typeof x === 'number' && isFinite(x); }
  // Returns the weights object when valid (heads may be empty), else throws an Error with code CLF_INVALID. The 100 KB size limit is
  // checked by the caller, which knows the byte length of the file.
  function validate(weights, expectedModelSha) {
    if (!isObj(weights)) throw invalid('not an object');
    if (weights.schemaVersion !== 1) throw invalid('schemaVersion');
    if (typeof expectedModelSha !== 'string' || weights.modelSha256 !== expectedModelSha) throw invalid('modelSha256');
    if (!isObj(weights.heads)) throw invalid('heads');
    Object.keys(weights.heads).forEach(function (k) {
      if (!KEY_RE.test(k)) throw invalid('head key');
      var h = weights.heads[k];
      if (!isObj(h)) throw invalid('head ' + k);
      if (!Array.isArray(h.w) || h.w.length !== DIM || !h.w.every(finite)) throw invalid('w of ' + k);
      if (!finite(h.bias)) throw invalid('bias of ' + k);
      if (!finite(h.tau) || !(h.tau > 0 && h.tau < 1)) throw invalid('tau of ' + k);
    });
    return weights;
  }
  function headCount(weights) { return weights && isObj(weights.heads) ? Object.keys(weights.heads).length : 0; }
  function prob(vec, head) {
    var z = head.bias;
    for (var i = 0, n = head.w.length; i < n; i++) z += head.w[i] * vec[i]; // validate() fixed the length at DIM
    return 1 / (1 + Math.exp(-z));
  }
  // Confidence relative to the headroom above the threshold (design 5.1).
  function label(p, tau) {
    var h = 1 - tau;
    return p >= tau + 0.5 * h ? 'high' : p >= tau + 0.25 * h ? 'medium' : 'low';
  }
  // clauseVecs: [{ clause: { id }, vec }]. itemIds: ids of the active checklist. ruleItems: { itemId: true } (never scored).
  // Returns { candidates, closest: [], used } with candidates in the shape of match.js: top 2 per item with p >= tau, ordered by p then clause id.
  function score(clauseVecs, weights, docType, itemIds, ruleItems) {
    var out = { candidates: [], closest: [], used: [] };
    var heads = weights && weights.heads ? weights.heads : {};
    var rules = ruleItems || {};
    (itemIds || []).forEach(function (id) {
      var head = heads[docType + '.' + id];
      if (!head || rules[id]) return;
      out.used.push(id);
      var hits = [];
      clauseVecs.forEach(function (cv) {
        var p = prob(cv.vec, head);
        if (p >= head.tau) hits.push({ itemId: id, clauseId: cv.clause.id, source: 'model', score: p, confidence: label(p, head.tau) });
      });
      hits.sort(function (a, b) { return b.score - a.score || a.clauseId - b.clauseId; });
      hits.slice(0, TOP_PER_ITEM).forEach(function (c) { out.candidates.push(c); });
    });
    return out;
  }
  return { validate: validate, score: score, prob: prob, headCount: headCount, label: label, DIM: DIM, TOP_PER_ITEM: TOP_PER_ITEM };
});
