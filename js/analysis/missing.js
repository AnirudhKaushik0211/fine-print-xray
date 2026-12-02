/* Missing-clause logic (design 8). An item with any finding is never missing; riskOnly and optional items never are. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.missing = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var SEV = { high: 3, medium: 2, low: 1 };
  var SHORT_DOC = 400;
  var RULES_ONLY_WORDING = 'Not found by the keyword rules (the model is not running, so unusual wording could be missed)';
  var MODEL_WORDING = 'Not stated in this document';
  var UNCLEAR_WORDING = 'Not clearly stated: a passage that may cover this is shown, but the match is too weak to count it as present';
  var POSSIBLE_WORDING = 'Possibly present: wording linked to this item was found, but the rules could not read it as a full clause. Check the passage shown';
  // opts: { checklist, findings, evidence: 'rules+model'|'rules-only', textLength, typeConfidence, closest: { itemId: {clauseId, score, span} } }
  function compute(opts) {
    var have = {};
    (opts.findings || []).forEach(function (f) { have[f.itemId] = true; });
    var evidence = opts.evidence === 'rules+model' ? 'rules+model' : 'rules-only';
    var items = [];
    var unclear = [];
    opts.checklist.items.forEach(function (it, order) {
      if (!it.mustState || it.kind === 'riskOnly' || have[it.id]) return;
      var m = { itemId: it.id, title: it.title, rank: it.missingRank, severity: it.severity, order: order,
        wording: evidence === 'rules-only' ? RULES_ONLY_WORDING : MODEL_WORDING, text: it.text.missing, whyMatters: it.text.whyMatters,
        question: it.question || null };
      // The whole text was searched for this item's keyword family (rules.runFamily); a weak hit means "possibly present, check", not "not found".
      var chk = opts.checks && opts.checks[it.id];
      if (chk) {
        m.wording = POSSIBLE_WORDING;
        m.text = 'The document may cover this. Read the passage shown and check.';
        m.closestPassage = { span: { start: chk.start, end: chk.end }, score: null, family: true };
        unclear.push(m);
        return;
      }
      var c = opts.closest && opts.closest[it.id];
      if (c) m.closestPassage = c;
      // With the model on, an item whose closest passage scores at or above unclearAt is probably worded in an unusual way: it is listed as unclear, not as not stated.
      if (evidence === 'rules+model' && c && typeof opts.unclearAt === 'number' && c.score >= opts.unclearAt) { m.wording = UNCLEAR_WORDING; unclear.push(m); return; }
      items.push(m);
    });
    items.sort(function (a, b) { return a.rank - b.rank || SEV[b.severity] - SEV[a.severity] || a.order - b.order; });
    var warnings = [];
    if (opts.textLength < SHORT_DOC || opts.typeConfidence === 'low') warnings.push('Missing-clause results are unreliable for this input.');
    return { items: items, unclear: unclear, evidence: evidence, warnings: warnings, mostImportant: items.length ? items[0] : null };
  }
  return { compute: compute, RULES_ONLY_WORDING: RULES_ONLY_WORDING, MODEL_WORDING: MODEL_WORDING, UNCLEAR_WORDING: UNCLEAR_WORDING, POSSIBLE_WORDING: POSSIBLE_WORDING, SHORT_DOC: SHORT_DOC };
});
