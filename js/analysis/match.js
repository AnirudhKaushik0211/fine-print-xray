/* Embedding match stage (design 7.5). Only items with no rule candidate are matched. Pure given an Embedder. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { embed: require('./embed.js'), segment: require('./segment.js'), classify: require('./classify.js') } : { embed: root.FPX.embed, segment: root.FPX.segment, classify: root.FPX.classify };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.match = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var DEFAULTS = { T: 0.60, M: 0.03 };
  var MIN_LETTERS = 25;
  var TOP_PER_ITEM = 2;
  var NEAR_MISS = 0.08;
  function letters(s) { var m = s.match(/[A-Za-z]/g); return m ? m.length : 0; }
  function label(s, T) { return s >= T + 0.12 ? 'high' : s >= T + 0.05 ? 'medium' : 'low'; }
  // Pure scoring over vectors. clauseVecs: [{ clause, vec }], exemplarVecs: { itemId: Float32Array[] }, ruleItems: { itemId: true }
  // A clause is a candidate for an item when its best exemplar similarity s >= T, it beats every other item by at least M, and
  // (when params.Z > 0) it stands out from the document's other clauses for that item: (s - mean) / sd >= Z. The z-gate is relative,
  // so it does not depend on how close the exemplar wording happens to be to this particular document.
  function scoreVectors(clauseVecs, exemplarVecs, ruleItems, params) {
    var p = Object.assign({}, DEFAULTS, params || {});
    var ids = Object.keys(exemplarVecs);
    var perItem = {};
    ids.forEach(function (id) { perItem[id] = []; });
    var best = {};
    var rows = clauseVecs.map(function (cv) {
      var s = {};
      ids.forEach(function (id) {
        var m = -Infinity;
        exemplarVecs[id].forEach(function (ev) { var d = deps.embed.dot(cv.vec, ev); if (d > m) m = d; });
        s[id] = m;
      });
      return s;
    });
    var stat = {};
    ids.forEach(function (id) {
      var n = rows.length || 1;
      var mu = 0;
      rows.forEach(function (s) { mu += s[id]; });
      mu /= n;
      var v = 0;
      rows.forEach(function (s) { v += (s[id] - mu) * (s[id] - mu); });
      stat[id] = { mu: mu, sd: Math.sqrt(v / n) || 1 };
    });
    clauseVecs.forEach(function (cv, ci) {
      var s = rows[ci];
      ids.forEach(function (id) {
        var second = -Infinity;
        ids.forEach(function (o) { if (o !== id && s[o] > second) second = s[o]; });
        if (second === -Infinity) second = 0;
        if (!best[id] || s[id] > best[id].score) best[id] = { clauseId: cv.clause.id, score: s[id] };
        if (ruleItems[id]) return;
        var z = (s[id] - stat[id].mu) / stat[id].sd;
        if (s[id] >= p.T && s[id] - second >= p.M && (!p.Z || z >= p.Z)) perItem[id].push({ itemId: id, clauseId: cv.clause.id, source: 'model', score: s[id], confidence: label(s[id], p.T) });
      });
    });
    var candidates = [];
    var closest = {};
    var floor = typeof p.U === 'number' ? Math.min(p.U, p.T - NEAR_MISS) : p.T - NEAR_MISS;
    ids.forEach(function (id) {
      perItem[id].sort(function (a, b) { return b.score - a.score || a.clauseId - b.clauseId; });
      perItem[id].slice(0, TOP_PER_ITEM).forEach(function (c) { candidates.push(c); });
      if (!ruleItems[id] && !perItem[id].length && best[id] && best[id].score >= floor) closest[id] = best[id];
    });
    return { candidates: candidates, closest: closest };
  }  // Async: embeds exemplars (per item of the active type) and clauses (at least 25 letters, first 1,500).
  // classifier (optional, a validated weights object): items with an enabled head are scored by classify.score instead of the zero-shot rule above.
  // Zero-shot scoring still sees every item, so the other items keep exactly today's margins and z-scores; its output for head items is dropped.
  function run(text, clauses, checklist, ruleItemIds, embedder, params, classifier) {
    var limited = deps.segment.limitForEmbedding(clauses);
    var usable = limited.clauses.filter(function (c) { return letters(text.slice(c.start, c.end)) >= MIN_LETTERS; });
    var exTexts = [];
    var spans = {};
    checklist.items.forEach(function (it) { spans[it.id] = [exTexts.length, it.exemplars.length]; it.exemplars.forEach(function (e) { exTexts.push(e); }); });
    return Promise.all([embedder.embed(exTexts), embedder.embed(usable.map(function (c) { return text.slice(c.start, c.end); }))]).then(function (res) {
      var exVecs = {};
      Object.keys(spans).forEach(function (id) { exVecs[id] = res[0].slice(spans[id][0], spans[id][0] + spans[id][1]); });
      var cvs = usable.map(function (c, i) { return { clause: c, vec: res[1][i] }; });
      var out = scoreVectors(cvs, exVecs, ruleItemIds || {}, params);
      if (classifier && deps.classify.headCount(classifier)) {
        var ids = checklist.items.map(function (it) { return it.id; });
        var cl = deps.classify.score(cvs, classifier, checklist.docType, ids, ruleItemIds || {});
        var isHead = {};
        cl.used.forEach(function (id) { isHead[id] = true; });
        var kept = {};
        Object.keys(out.closest).forEach(function (id) { if (!isHead[id]) kept[id] = out.closest[id]; });
        out = { candidates: out.candidates.filter(function (c) { return !isHead[c.itemId]; }).concat(cl.candidates), closest: kept };
      }
      out.truncated = limited.truncated;
      return out;
    });
  }
  return { run: run, scoreVectors: scoreVectors, DEFAULTS: DEFAULTS };
});
