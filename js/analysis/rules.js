/* Rules stage (design 7.4): checklist regexes per clause. Produces candidates, never findings. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.rules = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var CAP_PER_ITEM = 3;
  var cache = new Map();
  function compile(pattern, flags) {
    var k = (flags || '') + '/' + pattern;
    var re = cache.get(k);
    if (!re) { re = new RegExp(pattern, flags || ''); cache.set(k, re); }
    return re;
  }
  // Applies one rule to a clause string. Returns { start, end } (offsets inside the clause) or null.
  function matchRule(rule, clauseText) {
    var m = compile(rule.pattern, rule.flags).exec(clauseText);
    if (!m) return null;
    var i;
    var req = rule.requires || [];
    for (i = 0; i < req.length; i++) if (!compile(req[i], rule.flags).test(clauseText)) return null;
    var exc = rule.excludes || [];
    for (i = 0; i < exc.length; i++) if (compile(exc[i], rule.flags).test(clauseText)) return null;
    return { start: m.index, end: m.index + m[0].length };
  }
  function mergeFacts(into, set) {
    Object.keys(set || {}).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(into, k)) into[k] = set[k];
      else if (into[k] !== set[k]) into[k] = 'conflict';
    });
  }
  // Returns Candidate[]: { itemId, clauseId, source:'rule', ruleId, score, matchSpan:{start,end} (offsets in R), facts }
  function run(text, clauses, checklist) {
    var out = [];
    checklist.items.forEach(function (item) {
      var found = [];
      if (!item.rules || !item.rules.length) return;
      clauses.forEach(function (c) {
        var ctext = text.slice(c.start, c.end);
        var best = null;
        var facts = {};
        item.rules.forEach(function (rule) {
          var hit = matchRule(rule, ctext);
          if (!hit) return;
          mergeFacts(facts, rule.set);
          if (!best || rule.confidence > best.score) {
            best = { itemId: item.id, clauseId: c.id, source: 'rule', ruleId: rule.id, score: rule.confidence,
              matchSpan: { start: c.start + hit.start, end: c.start + hit.end } };
          }
        });
        if (best) { best.facts = facts; found.push(best); }
      });
      found.sort(function (a, b) { return b.score - a.score || a.clauseId - b.clauseId; });
      found.slice(0, CAP_PER_ITEM).forEach(function (c) { out.push(c); });
    });
    return out;
  }
  return { run: run, matchRule: matchRule, CAP_PER_ITEM: CAP_PER_ITEM };
});
