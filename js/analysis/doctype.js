/* Document type detection (design 7.3): rules score, optional embedding score, separate acceptance for each mode. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { embed: require('./embed.js') } : { embed: root.FPX.embed };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.doctype = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var DEFAULTS = { W_RULES: 0.6, EMB_FLOOR: 0.15, EMB_SPAN: 0.5, ACCEPT_BLENDED: 0.30, ACCEPT_RULES_ONLY: 0.12, MARGIN_RATIO: 1.25 };
  var sigCache = new Map();
  function sigRe(s) {
    var k = s.pattern;
    var re = sigCache.get(k);
    if (!re) { re = new RegExp(s.pattern, 'gi'); sigCache.set(k, re); }
    return re;
  }
  function countUpTo(re, text, cap) {
    re.lastIndex = 0;
    var n = 0;
    while (n < cap && re.exec(text)) {
      n++;
      if (re.lastIndex === 0) break;
    }
    return n;
  }
  // rulesNorm per type: sum(weight * min(matches, 3)) / (sum(weight) * 3)
  function rulesScores(text, doctypes) {
    var out = {};
    Object.keys(doctypes).forEach(function (t) {
      var raw = 0;
      var total = 0;
      doctypes[t].signals.forEach(function (s) {
        raw += s.weight * countUpTo(sigRe(s), text, 3);
        total += s.weight * 3;
      });
      out[t] = total ? raw / total : 0;
    });
    return out;
  }
  // First 12 clauses of at least 40 chars plus 12 sampled evenly from the rest.
  function sampleClauses(text, clauses) {
    var long = clauses.filter(function (c) { return c.end - c.start >= 40; });
    var head = long.slice(0, 12);
    var rest = long.slice(12);
    var tail = [];
    if (rest.length <= 12) tail = rest;
    else for (var i = 0; i < 12; i++) tail.push(rest[Math.floor((i * rest.length) / 12)]);
    return head.concat(tail).map(function (c) { return text.slice(c.start, c.end); });
  }
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function decide(scores, mode, params) {
    var p = Object.assign({}, DEFAULTS, params || {});
    var ranked = Object.keys(scores).map(function (t) { return { type: t, score: scores[t] }; })
      .sort(function (a, b) { return b.score - a.score || (a.type < b.type ? -1 : 1); });
    var top = ranked[0];
    var second = ranked[1] ? ranked[1].score : 0;
    var accept = mode === 'blended' ? p.ACCEPT_BLENDED : p.ACCEPT_RULES_ONLY;
    var ok = top && top.score >= accept && top.score >= p.MARGIN_RATIO * second;
    var ratio = second > 0 ? top.score / second : Infinity;
    return { type: ok ? top.type : 'unsure', best: top ? top.type : null, score: top ? top.score : 0, second: second, mode: mode,
      confidence: ratio >= 2 ? 'high' : ratio >= 1.5 ? 'medium' : 'low', ranked: ranked };
  }
  function detectRulesOnly(text, doctypes, params) {
    var s = rulesScores(text, doctypes);
    return Object.assign(decide(s, 'rules-only', params), { rulesScores: s });
  }
  // Exemplar centroids per type (embeds each type's exemplars; cache lives in the embedder).
  function centroids(doctypes, embedder) {
    var types = Object.keys(doctypes);
    var all = [];
    var idx = [];
    types.forEach(function (t) { idx.push([all.length, doctypes[t].exemplars.length]); doctypes[t].exemplars.forEach(function (e) { all.push(e); }); });
    return embedder.embed(all).then(function (vecs) {
      var out = {};
      types.forEach(function (t, i) { out[t] = deps.embed.meanVector(vecs.slice(idx[i][0], idx[i][0] + idx[i][1])); });
      return out;
    });
  }
  // Blended decision. Resolves to a decision object with mode 'blended'.
  function detectBlended(text, clauses, doctypes, params, embedder, rules) {
    var p = Object.assign({}, DEFAULTS, params || {});
    var sample = sampleClauses(text, clauses);
    if (!sample.length) return Promise.resolve(null);
    return Promise.all([embedder.embed(sample), centroids(doctypes, embedder)]).then(function (res) {
      var docVec = deps.embed.meanVector(res[0]);
      var rs = rules || rulesScores(text, doctypes);
      var scores = {};
      Object.keys(doctypes).forEach(function (t) {
        var cos = deps.embed.cosine(docVec, res[1][t]);
        var embNorm = clamp((cos - p.EMB_FLOOR) / p.EMB_SPAN, 0, 1);
        scores[t] = p.W_RULES * rs[t] + (1 - p.W_RULES) * embNorm;
      });
      return Object.assign(decide(scores, 'blended', params), { rulesScores: rs });
    });
  }
  return { rulesScores: rulesScores, sampleClauses: sampleClauses, decide: decide, detectRulesOnly: detectRulesOnly,
    detectBlended: detectBlended, centroids: centroids, DEFAULTS: DEFAULTS };
});
