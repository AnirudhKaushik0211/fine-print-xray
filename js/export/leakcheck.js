/* Leak check (design 12): an independent backstop that scans the final export string. Pure.
 * Step 1 looks for the known original values; step 2 re-runs the shared detector (detectAll with protected spans).
 * Results never contain values: only type, placeholder id, line number and a masked context. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { redaction: require('../pii/redaction.js') } : { redaction: root.FPX.redaction };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.leakcheck = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var PLACEHOLDER = /^\[[A-Z_]+_\d+\]$/;
  var CONTEXT = 15;
  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function unescapeAll(s) { return String(s).replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&'); }
  function lineOf(text, pos) { var n = 1; for (var i = 0; i < pos && i < text.length; i++) if (text.charCodeAt(i) === 10) n++; return n; }
  function maskedContext(text, start, end) {
    var a = text.slice(Math.max(0, start - CONTEXT), start).replace(/\s+/g, ' ');
    var b = text.slice(end, end + CONTEXT).replace(/\s+/g, ' ');
    return a + '[?]' + b;
  }
  function regionAt(regions, pos) {
    for (var i = 0; i < (regions || []).length; i++) if (pos >= regions[i].exportStart && pos < regions[i].exportEnd) return regions[i];
    return null;
  }
  function inAnyRegion(regions, start, end) {
    for (var i = 0; i < (regions || []).length; i++) if (start < regions[i].exportEnd && end > regions[i].exportStart) return true;
    return false;
  }
  // Maps an export range that lies inside one quote region to a range in R. Returns null when it is authored text.
  function exportRangeToR(text, regions, start, end) {
    var r = regionAt(regions, start);
    if (!r) return null;
    var e = Math.min(end, r.exportEnd);
    var a = r.rStart + unescapeAll(text.slice(r.exportStart, start)).length;
    var b = r.rStart + unescapeAll(text.slice(r.exportStart, e)).length;
    b = Math.min(b, r.rEnd);
    return b > a ? { rStart: a, rEnd: b } : null;
  }
  function digitsOf(v) { return (String(v).match(/\d/g) || []).length; }
  function findAll(text, re) {
    var out = [];
    var m;
    re.lastIndex = 0;
    while ((m = re.exec(text)) && out.length < 200) {
      out.push({ start: m.index, end: m.index + m[0].length });
      if (m[0].length === 0) re.lastIndex++;
    }
    return out;
  }
  function wordBounded(value) {
    var body = escRe(String(value).trim()).replace(/\s+/g, '\\s+');
    return new RegExp('(?<![A-Za-z])' + body + '(?![A-Za-z])', 'gi');
  }
  // Digit-run match: whitespace, '-' and '.' are removed from the text and the value; a match must be bounded by non-digits.
  function digitRuns(text, value) {
    var want = String(value).replace(/[\s\-.]/g, '');
    if (!want) return [];
    var stripped = '';
    var map = [];
    for (var i = 0; i < text.length; i++) {
      if (/[\s\-.]/.test(text.charAt(i))) continue;
      stripped += text.charAt(i);
      map.push(i);
    }
    var out = [];
    var from = 0;
    var idx;
    while ((idx = stripped.indexOf(want, from)) >= 0 && out.length < 200) {
      var before = idx > 0 ? stripped.charAt(idx - 1) : '';
      var after = stripped.charAt(idx + want.length);
      if (!/\d/.test(before) && !/\d/.test(after)) out.push({ start: map[idx], end: map[idx + want.length - 1] + 1 });
      from = idx + 1;
    }
    return out;
  }
  function isAlpha(v) { return /^[A-Za-z][A-Za-z\s.'\u2019-]*$/.test(v); }
  function step1Matches(text, value) {
    if (isAlpha(value)) return findAll(text, wordBounded(value));
    if (digitsOf(value) >= 6) return digitRuns(text, value);
    return findAll(text, new RegExp(escRe(String(value).trim()), 'gi'));
  }
  // opts: { text, regions, originals: [{ value, type, placeholder }], city, keptValues: [string], detect: fn (tests may override) }
  // Returns { ok, hits: [{ step, type, placeholderId?, line, context, exportStart, exportEnd, authored, rStart?, rEnd? }], keptByUser }.
  function check(opts) {
    var text = String(opts.text || '');
    var regions = opts.regions || [];
    var hits = [];
    var seen = {};
    function add(h) {
      var k = h.step + ':' + h.exportStart + ':' + h.exportEnd;
      if (seen[k]) return;
      seen[k] = true;
      var mapped = h.step === 2 || h.step === 1 ? exportRangeToR(text, regions, h.exportStart, h.exportEnd) : null;
      var o = { step: h.step, type: h.type, line: lineOf(text, h.exportStart), context: maskedContext(text, h.exportStart, h.exportEnd),
        exportStart: h.exportStart, exportEnd: h.exportEnd, authored: !inAnyRegion(regions, h.exportStart, h.exportEnd) };
      if (h.placeholderId) o.placeholderId = h.placeholderId;
      if (mapped) { o.rStart = mapped.rStart; o.rEnd = mapped.rEnd; }
      hits.push(o);
    }
    (opts.originals || []).forEach(function (orig) {
      var v = orig && orig.value;
      if (typeof v !== 'string' || v.trim().length < 3) return;
      step1Matches(text, v).forEach(function (m) { add({ step: 1, type: orig.type, placeholderId: orig.placeholder, exportStart: m.start, exportEnd: m.end }); });
    });
    if (typeof opts.city === 'string' && opts.city.trim().length >= 2) {
      findAll(text, wordBounded(opts.city)).forEach(function (m) {
        if (!inAnyRegion(regions, m.start, m.end)) add({ step: 1, type: 'CITY', exportStart: m.start, exportEnd: m.end });
      });
    }
    var kept = (opts.keptValues || []).map(function (v) { return String(v).replace(/\s+/g, ' ').trim().toLowerCase(); });
    var keptByUser = 0;
    var detect = opts.detect || function (t) { return deps.redaction.detectAll(t, { protectSpans: true }); };
    var spans = detect(text);
    spans.forEach(function (s) {
      var piece = text.slice(s.start, s.end);
      if (PLACEHOLDER.test(piece)) return;
      if (kept.indexOf(piece.replace(/\s+/g, ' ').trim().toLowerCase()) >= 0) { keptByUser++; return; }
      add({ step: 2, type: s.type, exportStart: s.start, exportEnd: s.end });
    });
    hits.sort(function (a, b) { return a.exportStart - b.exportStart; });
    return { ok: hits.length === 0, hits: hits, keptByUser: keptByUser };
  }
  return { check: check, exportRangeToR: exportRangeToR, maskedContext: maskedContext };
});
