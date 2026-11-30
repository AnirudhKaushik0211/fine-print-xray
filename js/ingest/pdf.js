/* PDF text extraction through pdf.js (passed in). Line assembly by y tolerance 3. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { errors: require('../core/errors.js') } : { errors: root.FPX.errors };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.pdf = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var FpxError = deps.errors.FpxError;
  var MAX_PAGES = 150;
  var Y_TOL = 3;
  var MIN_CHARS_PER_PAGE = 20;

  // items: pdf.js text items { str, transform, width }. Returns { text, sizeRuns:[{start,end,size}] } (offsets in text).
  function assemblePage(items) {
    var its = [];
    (items || []).forEach(function (it) {
      if (!it || typeof it.str !== 'string' || it.str === '' || !it.transform) return;
      var t = it.transform;
      its.push({ str: it.str, x: t[4], y: t[5], size: Math.hypot(t[2], t[3]), width: typeof it.width === 'number' ? it.width : 0 });
    });
    its.sort(function (a, b) { return b.y - a.y; });
    var lines = [];
    its.forEach(function (it) {
      var ln = lines[lines.length - 1];
      if (ln && Math.abs(ln.y - it.y) <= Y_TOL) ln.items.push(it);
      else lines.push({ y: it.y, items: [it] });
    });
    var text = '';
    var runs = [];
    lines.forEach(function (ln, li) {
      ln.items.sort(function (a, b) { return a.x - b.x; });
      if (li > 0) text += '\n';
      var prev = null;
      ln.items.forEach(function (it) {
        if (prev) {
          var gap = it.x - (prev.x + prev.width);
          if (gap > 0.25 * (it.size || prev.size) && !/\s$/.test(text) && !/^\s/.test(it.str)) text += ' ';
        }
        var s = text.length;
        text += it.str;
        var sz = Math.round(it.size * 10) / 10;
        var last = runs[runs.length - 1];
        if (last && last.end === s && last.size === sz) last.end = text.length;
        else runs.push({ start: s, end: text.length, size: sz });
        prev = it;
      });
    });
    return { text: text, sizeRuns: runs };
  }

  // Returns { text, pageStarts, sizeRuns } with offsets into the (unnormalised) text.
  async function extractPdf(bytes, pdfjsLib) {
    if (!pdfjsLib || typeof pdfjsLib.getDocument !== 'function') throw new FpxError('PDF_UNAVAILABLE');
    var doc;
    try {
      doc = await pdfjsLib.getDocument({ data: bytes, isEvalSupported: false }).promise;
    } catch (e) {
      if (e && e.name === 'PasswordException') throw new FpxError('PDF_PASSWORD');
      throw new FpxError('CORRUPT_FILE');
    }
    var n = doc.numPages;
    if (!(n >= 1)) throw new FpxError('CORRUPT_FILE');
    if (n > MAX_PAGES) throw new FpxError('TOO_MANY_PAGES');
    var text = '';
    var pageStarts = [];
    var runs = [];
    var chars = 0;
    try {
      for (var p = 1; p <= n; p++) {
        var page = await doc.getPage(p);
        var content = await page.getTextContent();
        var a = assemblePage(content.items);
        if (p > 1) text += '\n\n';
        pageStarts.push(text.length);
        a.sizeRuns.forEach(function (r) { runs.push({ start: text.length + r.start, end: text.length + r.end, size: r.size }); });
        text += a.text;
        chars += a.text.replace(/\s+/g, ' ').trim().length;
      }
    } catch (e) {
      if (e instanceof FpxError) throw e;
      throw new FpxError('CORRUPT_FILE');
    }
    if (chars / n < MIN_CHARS_PER_PAGE) throw new FpxError('NO_TEXT_LAYER');
    return { text: text, pageStarts: pageStarts, sizeRuns: runs };
  }
  return { extractPdf: extractPdf, assemblePage: assemblePage, MAX_PAGES: MAX_PAGES };
});