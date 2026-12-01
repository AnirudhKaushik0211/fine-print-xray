/* "Where it was hiding" (addendum 21.3): page, section, percent position and region (schedule, annexure, appendix, footnote, small print)
 * for a span of the redacted text R. Pure. Page and small-print data come from ingestion layout (PDF, DOCX) mapped through toOriginal. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.location = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var HEADING_RE = /^\s*(SCHEDULE|ANNEXURE|ANNEX|APPENDIX|EXHIBIT)\b\s*[-:]?\s*([IVXLC]+\b|\d+\b|[A-Z]\b)?/i;
  var SIGNATURE_RE = /^\s*(IN WITNESS|SIGNED|SIGNATURES?)\b/i;
  var FOOTNOTE_RE = /^\s*(?:\*{1,2}|\[\d{1,3}\]|\(\d{1,3}\))\s*\S/;
  var NOTE_RE = /^\s*Note:\s*\S/i;
  var RULE_RE = /^\s*[_\-=]{3,}\s*$/;
  var SECTION_WORD_RE = /^\s*(Clause|Section|Article)\s+(\d+(?:\.\d+)*)/i;
  var SECTION_NUM_RE = /^\s*(\d{1,3}(?:\.\d{1,3})*)[.)]\s+\S/;
  var FOOTNOTE_MAX = 160;
  var SMALL_RATIO = 0.8;
  var SMALL_SHARE = 0.5;
  var KIND = { SCHEDULE: 'schedule', ANNEXURE: 'annexure', ANNEX: 'annexure', APPENDIX: 'appendix', EXHIBIT: 'appendix' };
  var SMALL_WORDS = { of: 1, and: 1, the: 1, to: 1, for: 1, in: 1, on: 1, a: 1, an: 1 };
  function titleCase(s) { return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); }
  // A region heading line: short, no sentence ending, upper or Title Case, starts with a region keyword.
  function headingOf(line) {
    var t = line.trim();
    if (!t || t.length > 80 || /[.;,]$/.test(t)) return null;
    var words = t.match(/[A-Za-z]+/g) || [];
    for (var i = 0; i < words.length; i++) {
      if (!/^[A-Z]/.test(words[i]) && !(i > 0 && SMALL_WORDS[words[i]])) return null;
    }
    var m = HEADING_RE.exec(line);
    if (!m) return null;
    var kw = m[1].toUpperCase();
    var label = titleCase(m[1]) + (m[2] ? ' ' + m[2].toUpperCase() : '');
    return { region: KIND[kw], label: label };
  }
  // Lines of text with offsets and the region each belongs to.
  function scan(text) {
    var lines = [];
    var pos = 0;
    var cur = { region: 'body', label: null };
    var prevRule = false;
    text.split('\n').forEach(function (ln) {
      var h = headingOf(ln);
      if (h) cur = { region: h.region, label: h.label };
      else if (SIGNATURE_RE.test(ln)) cur = { region: 'body', label: null };
      var reg = cur.region;
      var label = cur.label;
      // Numbered "(1)" and "[1]" lines count as footnotes only when short, so numbered sub-clauses of the body are not mislabelled.
      var isFoot = FOOTNOTE_RE.test(ln) && (/^\s*\*/.test(ln) || ln.trim().length <= FOOTNOTE_MAX);
      if (!h && (isFoot || (prevRule && NOTE_RE.test(ln)))) { reg = 'footnote'; label = null; }
      lines.push({ start: pos, end: pos + ln.length, text: ln, region: reg, label: label });
      prevRule = RULE_RE.test(ln);
      pos += ln.length + 1;
    });
    return lines;
  }
  function lineIndexAt(lines, offset) {
    var lo = 0;
    var hi = lines.length - 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (lines[mid].start <= offset) lo = mid; else hi = mid - 1;
    }
    return lo;
  }
  function sectionAt(lines, idx) {
    for (var i = idx; i >= 0; i--) {
      var a = SECTION_WORD_RE.exec(lines[i].text);
      if (a) return titleCase(a[1]) + ' ' + a[2];
      var b = SECTION_NUM_RE.exec(lines[i].text);
      if (b) return b[1];
    }
    return null;
  }
  function medianSize(runs) {
    var arr = [];
    runs.forEach(function (r) { arr.push({ size: r.size, w: r.end - r.start }); });
    arr.sort(function (a, b) { return a.size - b.size; });
    var total = arr.reduce(function (s, x) { return s + x.w; }, 0);
    var acc = 0;
    for (var i = 0; i < arr.length; i++) { acc += arr[i].w; if (acc * 2 >= total) return arr[i].size; }
    return null;
  }
  function smallShare(runs, tStart, tEnd) {
    if (!runs || !runs.length || !(tEnd > tStart)) return 0;
    var med = medianSize(runs);
    if (!med) return 0;
    var small = 0;
    runs.forEach(function (r) {
      if (r.size >= med * SMALL_RATIO) return;
      var s = Math.max(r.start, tStart);
      var e = Math.min(r.end, tEnd);
      if (e > s) small += e - s;
    });
    return small / (tEnd - tStart);
  }
  function pageOf(pageStarts, tOffset) {
    if (!pageStarts || !pageStarts.length || tOffset === null || tOffset === undefined) return null;
    var lo = 0;
    var hi = pageStarts.length - 1;
    if (tOffset < pageStarts[0]) return 1;
    while (lo < hi) {
      var mid = (lo + hi + 1) >> 1;
      if (pageStarts[mid] <= tOffset) lo = mid; else hi = mid - 1;
    }
    return lo + 1;
  }
  // env: { layout: { pageStarts, sizeRuns } | null, toOriginal(rStart, rEnd) -> [tStart, tEnd] | null }
  function makeLocator(text, env) {
    var lines = scan(text);
    var layout = (env && env.layout) || {};
    var toT = env && env.toOriginal;
    function locate(span) {
      var idx = lineIndexAt(lines, span.start);
      var ln = lines[idx];
      var region = ln.region;
      var label = ln.label;
      var t = null;
      if (toT) { try { t = toT(span.start, span.end); } catch (e) { t = null; } }
      if (t && layout.sizeRuns && smallShare(layout.sizeRuns, t[0], t[1]) >= SMALL_SHARE) { region = 'small_print'; label = null; }
      var page = t && layout.pageStarts ? pageOf(layout.pageStarts, t[0]) : null;
      return {
        page: page, pages: layout.pageStarts ? layout.pageStarts.length : null, section: sectionAt(lines, idx),
        percent: text.length ? Math.round(100 * span.start / text.length) : 0, region: region, regionLabel: label, buried: region !== 'body'
      };
    }
    return { locate: locate, lines: lines };
  }
  var REGION_NAME = { schedule: 'a schedule', annexure: 'an annexure', appendix: 'an appendix', footnote: 'a footnote', small_print: 'small print', body: 'the main text' };
  // "Annexure B, page 14 of 16, 91% through the document"
  function describe(loc) {
    var parts = [];
    if (loc.region === 'body') parts.push(loc.section ? 'Clause ' + loc.section : 'main text');
    else parts.push(loc.regionLabel || REGION_NAME[loc.region]);
    if (loc.page) parts.push('page ' + loc.page + (loc.pages ? ' of ' + loc.pages : ''));
    parts.push(loc.percent + '% through the document');
    return parts.join(', ');
  }
  function hidingLine(loc) {
    var where = loc.regionLabel || REGION_NAME[loc.region];
    var s = 'Hidden in ' + where;
    if (loc.page) s += ', page ' + loc.page + (loc.pages ? ' of ' + loc.pages : '');
    return s + ' (' + loc.percent + '% through the document)';
  }
  return { makeLocator: makeLocator, headingOf: headingOf, scan: scan, pageOf: pageOf, smallShare: smallShare, medianSize: medianSize, describe: describe, hidingLine: hidingLine };
});
