/* Ask your document (design 7.1): retrieval only. Ranks the clauses of one document against a question vector by cosine similarity.
 * Vectors are normalised by the embedder, so cosine is the dot product. It quotes the document; it never writes an answer. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.ask = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var ASK_FLOOR = 0.25;
  var STRONG = 0.5;
  var POSSIBLE = 0.35;
  // Same clause set as stage 2 (match.js): the first 1500 clauses with at least 25 letters, so vectors come from the embedding cache.
  var MAX_CLAUSES = 1500;
  var MIN_LETTERS = 25;
  function letters(s) { var m = s.match(/[A-Za-z]/g); return m ? m.length : 0; }
  function usableClauses(text, clauses) {
    return clauses.slice(0, MAX_CLAUSES).filter(function (c) { return letters(text.slice(c.start, c.end)) >= MIN_LETTERS; });
  }
  function dot(a, b) {
    var s = 0;
    var n = Math.min(a.length, b.length);
    for (var i = 0; i < n; i++) s += a[i] * b[i];
    return s;
  }
  // clauseVecs: [{ clauseId, vec }] in document order. Returns the k best as [{ clauseId, score }], best first; equal scores keep the earlier clause first.
  function rank(queryVec, clauseVecs, k) {
    var n = k === undefined ? 3 : k;
    var scored = clauseVecs.map(function (c, i) { return { clauseId: c.clauseId, score: dot(queryVec, c.vec), i: i }; });
    scored.sort(function (a, b) { return b.score - a.score || a.i - b.i; });
    return scored.slice(0, n).map(function (s) { return { clauseId: s.clauseId, score: s.score }; });
  }
  function label(score) { return score >= STRONG ? 'Strong' : score >= POSSIBLE ? 'Possible' : 'Weak'; }
  return { rank: rank, label: label, usableClauses: usableClauses, ASK_FLOOR: ASK_FLOOR, STRONG: STRONG, POSSIBLE: POSSIBLE, MAX_CLAUSES: MAX_CLAUSES, MIN_LETTERS: MIN_LETTERS };
});
