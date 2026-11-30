/* Text normalisation with a position map, and FNV-1a hashing. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.text = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var ZERO_WIDTH = /[\u200B\u200C\u200D\u2060\uFEFF\u00AD]/;
  var CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/;

  // Returns { text, map, source }. source is the NFC form of the input; map[i] is the offset in
  // source of output character i; map[text.length] is source.length. Offsets given by extractors
  // (PDF page starts, DOCX size runs) refer to source and are converted with toNormalised().
  function normalise(input) {
    var src = String(input).normalize('NFC');
    var ch = [];
    var idx = [];
    var i;
    for (i = 0; i < src.length; i++) {
      var c = src[i];
      if (c === '\r') {
        if (src[i + 1] === '\n') continue;
        c = '\n';
      } else if (c === '\u00A0') {
        c = ' ';
      } else if (ZERO_WIDTH.test(c) || (CONTROL.test(c))) {
        continue;
      }
      ch.push(c);
      idx.push(i);
    }
    // Trim trailing spaces per line (tabs are kept only when not trailing; trailing tabs are trimmed too).
    var outC = [];
    var outI = [];
    var lineStart = 0;
    for (i = 0; i <= ch.length; i++) {
      if (i === ch.length || ch[i] === '\n') {
        var e = i;
        while (e > lineStart && (ch[e - 1] === ' ' || ch[e - 1] === '\t')) e--;
        for (var k = lineStart; k < e; k++) { outC.push(ch[k]); outI.push(idx[k]); }
        if (i < ch.length) { outC.push('\n'); outI.push(idx[i]); }
        lineStart = i + 1;
      }
    }
    // Collapse runs of 3 or more newlines to 2.
    var fC = [];
    var fI = [];
    var nl = 0;
    for (i = 0; i < outC.length; i++) {
      if (outC[i] === '\n') {
        nl++;
        if (nl > 2) continue;
      } else {
        nl = 0;
      }
      fC.push(outC[i]);
      fI.push(outI[i]);
    }
    // Trim leading and trailing whitespace of the whole text.
    var s = 0;
    var e2 = fC.length;
    while (s < e2 && /\s/.test(fC[s])) s++;
    while (e2 > s && /\s/.test(fC[e2 - 1])) e2--;
    var text = fC.slice(s, e2).join('');
    var map = fI.slice(s, e2);
    map.push(src.length);
    return { text: text, map: map, source: src };
  }
  function normaliseText(input) { return normalise(input).text; }

  // Inverse of the map: for a source offset, the first output offset at or after it.
  function inverseMap(n) {
    var inv = new Array(n.source.length + 1);
    var o = 0;
    for (var s = 0; s <= n.source.length; s++) {
      while (o < n.text.length && n.map[o] < s) o++;
      inv[s] = o;
    }
    return inv;
  }
  function toNormalised(n, offset) {
    var inv = n._inv || (n._inv = inverseMap(n));
    if (offset <= 0) return 0;
    if (offset >= inv.length) return n.text.length;
    return inv[offset];
  }

  // FNV-1a, 32 bit, over UTF-16 code units. Returns 8 hex digits.
  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ('00000000' + (h >>> 0).toString(16)).slice(-8);
  }
  return { normalise: normalise, normaliseText: normaliseText, toNormalised: toNormalised, fnv1a: fnv1a };
});