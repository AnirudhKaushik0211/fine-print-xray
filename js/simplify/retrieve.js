/* Highlight to simplify, retrieval (design 8.2). Pure. Builds the context pack for one highlight of the redacted document R:
 * the highlight, jargon glossary entries found in it, document-defined terms found in it, and the clause around it. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { glossary: require('../analysis/glossary.js'), segment: require('../analysis/segment.js') } : { glossary: root.FPX.glossary, segment: root.FPX.segment };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.simplifyRetrieve = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var MAX_GLOSSARY = 8;
  var MAX_DEFINED = 5;
  var MAX_CLAUSE = 1200;
  var DEF_CUT = 240;
  var MEANS = /["\u201C]([A-Z][A-Za-z0-9\- ]{1,40})["\u201D]\s+(?:shall\s+)?(?:means?|refers to|has the meaning)\s+([^.;]{5,240})/g;
  var PAREN = /\(\s*(?:the\s+|each\s+|a\s+|an\s+|hereinafter\s+(?:the\s+|referred to as\s+)?|together\s+the\s+|collectively\s+the\s+)?["\u201C]([A-Z][A-Za-z0-9\- ]{1,40})["\u201D]\s*\)/g;
  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  // The sentence of R holding [a, b), cut to DEF_CUT characters.
  function sentenceAround(R, a, b) {
    var s = a;
    while (s > 0 && !/[.!?\n]/.test(R.charAt(s - 1))) s--;
    var e = b;
    while (e < R.length && !/[.!?\n]/.test(R.charAt(e))) e++;
    if (e < R.length && R.charAt(e) !== '\n') e++;
    return R.slice(s, e).replace(/\s+/g, ' ').trim().slice(0, DEF_CUT);
  }
  // term -> definition for the whole document. MEANS wins over PAREN for the same term.
  function definitionMap(R) {
    var map = {};
    var order = [];
    var m;
    var re = new RegExp(MEANS.source, 'g');
    while ((m = re.exec(R))) { if (!(m[1] in map)) { map[m[1]] = m[2].replace(/\s+/g, ' ').trim(); order.push(m[1]); } }
    re = new RegExp(PAREN.source, 'g');
    while ((m = re.exec(R))) { if (!(m[1] in map)) { map[m[1]] = sentenceAround(R, m.index, m.index + m[0].length); order.push(m[1]); } }
    return { map: map, order: order };
  }
  function foundIn(text, term) { return new RegExp('(?<![A-Za-z0-9])' + escapeRe(term) + '(?![A-Za-z0-9])').exec(text); }
  function definedIn(R, highlight) {
    var dm = definitionMap(R);
    var hits = [];
    dm.order.forEach(function (t) {
      var m = foundIn(highlight, t);
      if (m) hits.push({ at: m.index, term: t, definition: dm.map[t] });
    });
    hits.sort(function (a, b) { return a.at - b.at; });
    return hits.slice(0, MAX_DEFINED).map(function (h) { return { term: h.term, definition: h.definition }; });
  }
  function glossaryIn(compiled, highlight) {
    if (!compiled) return [];
    var seen = {};
    var out = [];
    deps.glossary.mark(compiled, highlight).forEach(function (mk) {
      if (seen[mk.termId] || out.length >= MAX_GLOSSARY) return;
      seen[mk.termId] = true;
      var t = compiled.byId[mk.termId];
      out.push({ id: t.id, term: t.term, meaning: t.meaning });
    });
    return out;
  }
  // The segment clause holding the highlight start, cut to MAX_CLAUSE characters centred on the highlight.
  function clauseAround(R, start, end) {
    var cl = deps.segment.segment(R);
    var c = null;
    for (var i = 0; i < cl.length; i++) if (cl[i].start <= start && start < cl[i].end) { c = cl[i]; break; }
    var a = c ? c.start : Math.max(0, start - MAX_CLAUSE / 2);
    var b = c ? c.end : Math.min(R.length, end + MAX_CLAUSE / 2);
    if (b - a > MAX_CLAUSE) {
      var mid = Math.floor((start + end) / 2);
      a = Math.max(a, Math.min(mid - MAX_CLAUSE / 2, b - MAX_CLAUSE));
      b = Math.min(b, a + MAX_CLAUSE);
    }
    return R.slice(a, b);
  }
  // R: redacted text. sel: { start, end } offsets into R. compiled: output of glossary.compile (or null).
  function retrieve(R, sel, compiled) {
    var highlight = R.slice(sel.start, sel.end);
    return { highlight: highlight, glossary: glossaryIn(compiled, highlight), defined: definedIn(R, highlight), clause: clauseAround(R, sel.start, sel.end) };
  }
  return { retrieve: retrieve, definitionMap: definitionMap, MEANS: MEANS, PAREN: PAREN, MAX_GLOSSARY: MAX_GLOSSARY, MAX_DEFINED: MAX_DEFINED, MAX_CLAUSE: MAX_CLAUSE };
});
