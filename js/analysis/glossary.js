/* Jargon decoder (addendum 21.1). Deterministic: one regex built from a curated glossary, run over the redacted text R. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.glossary = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var PLACEHOLDER_RE = /\[[A-Z_]+_\d+\]/g;
  var MEANING_MIN = 20;
  var MEANING_MAX = 160;
  var TERM_MIN = 4;
  function norm(s) { return String(s).toLowerCase().replace(/[\s-]+/g, ' ').trim(); }
  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  // Spaces and hyphens in a surface form match either, so "lock-in" also finds "lock in".
  function surfacePattern(s) { return s.split(/[\s-]+/).map(escapeRe).join('[\\s-]+'); }
  // Throws on a malformed glossary: unique ids, unique surface forms across terms, term length, meaning length.
  function validate(g) {
    if (!g || g.schemaVersion !== 1 || !Array.isArray(g.terms)) throw new Error('GLOSSARY_INVALID: schema');
    var ids = {};
    var surfaces = {};
    g.terms.forEach(function (t) {
      if (!t || typeof t.id !== 'string' || !t.id) throw new Error('GLOSSARY_INVALID: id');
      if (ids[t.id]) throw new Error('GLOSSARY_INVALID: duplicate id ' + t.id);
      ids[t.id] = true;
      if (typeof t.term !== 'string' || t.term.length < TERM_MIN) throw new Error('GLOSSARY_INVALID: term too short ' + t.id);
      if (!Array.isArray(t.variants)) throw new Error('GLOSSARY_INVALID: variants ' + t.id);
      if (typeof t.meaning !== 'string' || t.meaning.length < MEANING_MIN || t.meaning.length > MEANING_MAX) throw new Error('GLOSSARY_INVALID: meaning length ' + t.id);
      [t.term].concat(t.variants).forEach(function (s) {
        if (typeof s !== 'string' || s.length < TERM_MIN) throw new Error('GLOSSARY_INVALID: surface too short ' + t.id);
        var k = norm(s);
        if (surfaces[k] && surfaces[k] !== t.id) throw new Error('GLOSSARY_INVALID: surface shared by two terms: ' + s);
        surfaces[k] = t.id;
      });
    });
    return g;
  }
  // Returns a matcher: { byId, bySurface, source }. The regex is rebuilt per run (global regexes keep state).
  function compile(g) {
    validate(g);
    var byId = {};
    var bySurface = {};
    var list = [];
    g.terms.forEach(function (t) {
      byId[t.id] = t;
      [t.term].concat(t.variants).forEach(function (s) { bySurface[norm(s)] = t.id; list.push(s); });
    });
    list.sort(function (a, b) { return b.length - a.length; });
    var source = '(?<![A-Za-z])(' + list.map(surfacePattern).join('|') + ')(?![A-Za-z])';
    return { byId: byId, bySurface: bySurface, source: source };
  }
  function placeholderRanges(text) {
    var out = [];
    var re = new RegExp(PLACEHOLDER_RE.source, 'g');
    var m;
    while ((m = re.exec(text))) out.push([m.index, m.index + m[0].length]);
    return out;
  }
  // Marks glossary terms in text. A mark that overlaps a placeholder is dropped. Returns [{ termId, start, end }] in text order.
  function mark(compiled, text) {
    var re = new RegExp(compiled.source, 'gi');
    var ph = placeholderRanges(text);
    var out = [];
    var m;
    while ((m = re.exec(text))) {
      var s = m.index;
      var e = s + m[0].length;
      var id = compiled.bySurface[norm(m[0])];
      if (!id) continue;
      var crosses = ph.some(function (r) { return s < r[1] && e > r[0]; });
      if (!crosses) out.push({ termId: id, start: s, end: e });
    }
    return out;
  }
  // Each term found once, in first-appearance order, with its meaning.
  function termsFound(compiled, marks) {
    var seen = {};
    var out = [];
    marks.forEach(function (mk) {
      if (seen[mk.termId]) return;
      seen[mk.termId] = true;
      var t = compiled.byId[mk.termId];
      out.push({ termId: t.id, term: t.term, meaning: t.meaning });
    });
    return out;
  }
  function marksIn(marks, start, end) {
    return marks.filter(function (m) { return m.start >= start && m.end <= end; });
  }
  return { validate: validate, compile: compile, mark: mark, termsFound: termsFound, marksIn: marksIn, MEANING_MIN: MEANING_MIN, MEANING_MAX: MEANING_MAX };
});
