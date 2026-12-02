/* Clause splitter (design 7.1). Offsets are into the string given (the redacted text R). Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.segment = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MIN_LEN = 25;
  var SPLIT_LEN = 450;
  var HARD_CAP = 600;
  var MAX_EMBED_CLAUSES = 1500;
  var ABBREV = ['rs.', 'no.', 'mr.', 'mrs.', 'ms.', 'dr.', 'shri.', 'smt.', 'e.g.', 'i.e.', 'viz.', 'etc.', 'p.a.', 'w.e.f.', 'ltd.', 'pvt.'];
  var MARKER_LINE = /^[ \t]*(?:\d+(?:\.\d+)*[.)]|\([a-z0-9]+\)|[A-Z]\.|Clause \d+)/;
  var BOUNDARY = /^\s+(?:[A-Z]|\[[A-Z]+_\d+\]|\([a-z0-9]+\)|\d+(?:\.\d+)*[.)])/;

  function isAbbrev(text, i) {
    var tail = text.slice(Math.max(0, i - 7), i + 1).toLowerCase();
    for (var k = 0; k < ABBREV.length; k++) {
      var a = ABBREV[k];
      if (tail.length >= a.length && tail.slice(tail.length - a.length) === a) {
        var before = tail.length > a.length ? tail.charAt(tail.length - a.length - 1) : '';
        if (!/[a-z]/.test(before)) return true;
      }
    }
    return false;
  }
  function trimRange(text, s, e) {
    while (s < e && /\s/.test(text.charAt(s))) s++;
    while (e > s && /\s/.test(text.charAt(e - 1))) e--;
    return [s, e];
  }
  // Pieces of a paragraph: split at marker lines, then at sentence ends.
  function splitParagraph(text, ps, pe) {
    var cuts = [ps];
    var i;
    for (i = ps; i < pe; i++) {
      if (text.charAt(i) === '\n' && i + 1 < pe && MARKER_LINE.test(text.slice(i + 1, Math.min(pe, i + 40)))) cuts.push(i + 1);
    }
    cuts.push(pe);
    var pieces = [];
    for (var c = 0; c + 1 < cuts.length; c++) {
      var s = cuts[c];
      var e = cuts[c + 1];
      var from = s;
      // A numbered or lettered line that fits in one clause is kept whole, so a figure and the rule about it stay together.
      var whole = e - s <= SPLIT_LEN && MARKER_LINE.test(text.slice(s, Math.min(e, s + 40)));
      for (i = s; i < e && !whole; i++) {
        var ch = text.charAt(i);
        if ((ch === '.' || ch === '?' || ch === '!' || ch === ';') && i + 1 < e) {
          if (ch === '.' && isAbbrev(text, i)) continue;
          if (BOUNDARY.test(text.slice(i + 1, Math.min(e, i + 40)))) {
            pieces.push([from, i + 1]);
            from = i + 1;
          }
        }
      }
      pieces.push([from, e]);
    }
    return pieces;
  }
  function splitLong(text, s, e, out) {
    while (e - s > SPLIT_LEN) {
      var limit = s + SPLIT_LEN;
      var window = text.slice(s, limit);
      var cut = -1;
      var re = /;|,\s+provided that|,\s+subject to|,\s+except/gi;
      var m;
      while ((m = re.exec(window))) {
        var pos = m[0] === ';' ? m.index + 1 : m.index + 1;
        if (pos > MIN_LEN && pos <= SPLIT_LEN) cut = pos;
      }
      if (cut < 0) {
        var ws = window.search(/\s\S*$/);
        cut = ws > 0 ? ws : SPLIT_LEN;
      }
      var piece = trimRange(text, s, s + cut);
      if (piece[1] > piece[0]) out.push(piece);
      var next = trimRange(text, s + cut, e);
      s = next[0];
      e = next[1];
    }
    if (e > s) out.push([s, e]);
  }

  function segment(text) {
    text = String(text);
    var paragraphs = [];
    var re = /\n[ \t]*\n/g;
    var from = 0;
    var m;
    while ((m = re.exec(text))) {
      paragraphs.push([from, m.index]);
      from = m.index + m[0].length;
      re.lastIndex = from;
    }
    paragraphs.push([from, text.length]);
    var clauses = [];
    for (var p = 0; p < paragraphs.length; p++) {
      var pieces = splitParagraph(text, paragraphs[p][0], paragraphs[p][1]);
      var trimmed = [];
      for (var i = 0; i < pieces.length; i++) {
        var t = trimRange(text, pieces[i][0], pieces[i][1]);
        if (t[1] > t[0]) trimmed.push(t);
      }
      // Merge short clauses (headings) into the next clause of the same paragraph.
      var merged = [];
      for (var j = 0; j < trimmed.length; j++) {
        var cur = trimmed[j];
        while (cur[1] - cur[0] < MIN_LEN && j + 1 < trimmed.length) {
          j++;
          cur = [cur[0], trimmed[j][1]];
        }
        merged.push(cur);
      }
      for (var k = 0; k < merged.length; k++) {
        if (merged[k][1] - merged[k][0] > SPLIT_LEN) splitLong(text, merged[k][0], merged[k][1], clauses);
        else clauses.push(merged[k]);
      }
    }
    return clauses.map(function (c, idx) { return { id: idx, start: c[0], end: c[1] }; });
  }
  // The first 1,500 clauses are embedded; rules see all clauses.
  function limitForEmbedding(clauses) {
    if (clauses.length <= MAX_EMBED_CLAUSES) return { clauses: clauses, truncated: false };
    return { clauses: clauses.slice(0, MAX_EMBED_CLAUSES), truncated: true };
  }
  return { segment: segment, limitForEmbedding: limitForEmbedding, MAX_EMBED_CLAUSES: MAX_EMBED_CLAUSES, HARD_CAP: HARD_CAP };
});