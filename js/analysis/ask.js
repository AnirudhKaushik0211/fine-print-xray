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
  // Display floor (added after the C evaluation; it does not touch retrieval, ranking or the measured top-3 numbers). Below it Ask says there is no close match.
  // It equals the pre-registered POSSIBLE label threshold. Choice rule, applied to the 25 dev (cDev) documents only: the largest 0.05 step that hides at most 5% of
  // the dev top-3 hits (0.35 hides 4.2%, 0.40 hides 15.5%). No held-out per-unit or per-question outcome was used.
  var DISPLAY_FLOOR = 0.35;
  // Label floor (added after the C evaluation, display only). Rule written before running, on the 25 dev (cDev) documents only: the smallest 0.05 step, not below 0.50,
  // at which at most 25% of the dev gold-absent units have a best score at or above it (0.50: 152 of 615, 24.7%). See docs/EVAL-REPORT.md and scripts/ask-dev-label-floor.cjs.
  var CLOSE_FLOOR = 0.5;
  var MAX_SHOWN = 3;
  var MAX_QUOTE = 700;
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
  // Wording shown to the user. Similarity of wording is not an answer, so no label says Strong or Possible. label() stays as pre-registered.
  function displayLabel(score) { return score >= CLOSE_FLOOR ? 'Close wording' : 'Loose wording'; }
  var ABBREV = /(?:^|[^A-Za-z])(?:Rs|No|Nos|Mr|Mrs|Ms|Dr|St|vs|etc|Inc|Ltd|Pvt|Co|Cl|Sec|Art|Para|e\.g|i\.e)$/i;
  // Is the sentence terminator at index i a real sentence end? Not for list numbers (7. Fees), abbreviations (Rs. 500) or a decimal point.
  function isBoundary(t, i) {
    var c = t.charAt(i);
    if (c !== '.' && c !== '!' && c !== '?') return false;
    var next = t.charAt(i + 1);
    if (next !== '' && !/\s/.test(next) && !/[\"')\]]/.test(next)) return false;
    if (c === '.') {
      var before = t.slice(Math.max(0, i - 12), i);
      if (/(?:^|[\s(])\d{1,3}$/.test(before) || /(?:^|[\s(])[A-Za-z]$/.test(before) || ABBREV.test(before)) return false;
    }
    return true;
  }
  // PDF text wraps lines with blank lines inside a sentence, so a blank line ends a sentence only when the chunk before it ends in . ! ? : ; or is a bare heading.
  function gapBreaks(t, g) {
    var ps = t.lastIndexOf('\n\n', g - 1);
    var chunk = t.slice(ps < 0 ? 0 : ps + 2, g).trim();
    return chunk === '' || /[.!?:;]["')\]]?$/.test(chunk) || isHeading(chunk);
  }
  function sentenceStart(t, pos) {
    var i = pos;
    while (i > 0) {
      var c = t.charAt(i - 1);
      if (c === '\n' && t.charAt(i - 2) === '\n') { var g = i - 1; while (g > 0 && t.charAt(g - 1) === '\n') g--; if (gapBreaks(t, g)) break; }
      if (isBoundary(t, i - 1)) break;
      i--;
    }
    while (i < pos && /\s/.test(t.charAt(i))) i++;
    return i;
  }
  function sentenceEnd(t, pos) {
    var j = pos;
    while (j > 0 && /\s/.test(t.charAt(j - 1))) j--;
    if (j > 0 && isBoundary(t, j - 1)) return j; // the clause already ends a sentence
    var i = pos;
    while (i < t.length) {
      if (t.charAt(i) === '\n' && t.charAt(i + 1) === '\n' && gapBreaks(t, i)) return i;
      if (isBoundary(t, i)) return i + 1;
      i++;
    }
    return t.length;
  }
  // The whole sentence around a clause span; the span itself when the sentence is too long (over MAX_QUOTE characters).
  function expandSpan(text, span) {
    var a = sentenceStart(text, span.start);
    var b = sentenceEnd(text, span.end);
    if (b - a > MAX_QUOTE || b <= a) return { start: span.start, end: span.end };
    return { start: Math.min(a, span.start), end: Math.max(b, span.end) };
  }
  var SMALL = /^(?:and|or|of|the|a|an|for|to|in|on|by|with|at|from|&|-)$/i;
  // A bare heading: short, no sentence punctuation at the end, and every word capitalised, a number or a small joining word (7. Maintenance and Society Charges).
  function isHeading(s) {
    var t = String(s).replace(/\s+/g, ' ').trim();
    if (!t || t.length > 100 || /[.!?;,:]$/.test(t)) return false;
    var words = t.split(' ');
    if (words.length > 12) return false;
    return words.every(function (w) { return /^[\d(\[]/.test(w) || /^[A-Z]/.test(w) || SMALL.test(w); });
  }
  // Page furniture that is not a clause: a header or footer with pipes, a bare link line, a page number, a template or download banner, a copyright line. Display filtering only.
  function isBoilerplate(s) {
    var t = String(s).replace(/\s+/g, ' ').trim();
    if (!t) return false;
    if ((t.match(/\|/g) || []).length >= 2) return true;
    var words = t.split(' ').length;
    if ((/https?:\/\/|\bwww\./i.test(t)) && words < 12) return true;
    if (/^page\s+\d+(\s+of\s+\d+)?$/i.test(t)) return true;
    if (/^(?:free template|downloaded from|disclaimer|all rights reserved)/i.test(t)) return true;
    if (/\u00A9/.test(t)) return true;
    return false;
  }
  // ranked: rank(...) output over all usable clauses, best first. Returns { none, rows: [{ clause, span, score, label, displayLabel }] }.
  // Rows below DISPLAY_FLOOR are not shown; bare headings and page furniture are skipped; the quote is widened to the whole sentence; repeats of the same sentence are merged.
  function select(text, ranked, byId, k) {
    var max = k === undefined ? MAX_SHOWN : k;
    var rows = [];
    var seen = {};
    for (var n = 0; n < ranked.length && rows.length < max; n++) {
      var r = ranked[n];
      if (r.score < DISPLAY_FLOOR) break;
      var c = byId[r.clauseId];
      if (!c) continue;
      var span = expandSpan(text, { start: c.start, end: c.end });
      if (isHeading(text.slice(span.start, span.end)) || isBoilerplate(text.slice(span.start, span.end))) continue;
      if (seen[span.start]) continue;
      seen[span.start] = true;
      rows.push({ clause: c, span: span, score: r.score, label: label(r.score), displayLabel: displayLabel(r.score) });
    }
    return { none: rows.length === 0, rows: rows };
  }
  return { select: select, expandSpan: expandSpan, isHeading: isHeading, isBoilerplate: isBoilerplate, CLOSE_FLOOR: CLOSE_FLOOR, displayLabel: displayLabel, DISPLAY_FLOOR: DISPLAY_FLOOR, rank: rank, label: label, usableClauses: usableClauses, ASK_FLOOR: ASK_FLOOR, STRONG: STRONG, POSSIBLE: POSSIBLE, MAX_CLAUSES: MAX_CLAUSES, MIN_LETTERS: MIN_LETTERS };
});
