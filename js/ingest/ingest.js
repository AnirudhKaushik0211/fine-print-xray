/* Document ingestion: ingestText and ingestFile (design 5). Throws FpxError; never logs document text. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode
    ? { text: require('../core/text.js'), errors: require('../core/errors.js'), txt: require('./txt.js'),
      docx: require('./docx.js'), pdf: require('./pdf.js') }
    : { text: root.FPX.text, errors: root.FPX.errors, txt: root.FPX.txt, docx: root.FPX.docx, pdf: root.FPX.pdf };
  var api = factory(deps, root);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.ingest = api; }
})(typeof self !== 'undefined' ? self : this, function (deps, root) {
  'use strict';
  var FpxError = deps.errors.FpxError;
  var MAX_CHARS = 200000;
  var MAX_BYTES = 15 * 1024 * 1024;
  var SHORT_CHARS = 400;
  var SHORT_WARNING = 'The document is very short. Paste more of the text to get useful results; missing-clause results are unreliable.';
  var LANGUAGE_WARNING = 'This text does not look like English. Fine Print X-ray only reads English contracts, so the results here are not reliable.';
  var COMMON_EN = { the: 1, and: 1, of: 1, to: 1, a: 1, in: 1, is: 1, shall: 1, be: 1, 'for': 1, or: 1, by: 1, that: 1, 'with': 1, on: 1, as: 1, 'this': 1, any: 1, at: 1 };
  // Heuristic: at least 40 letters, and either over 30% of letters outside the Latin script, or 40+ words with under 8% common English words.
  function looksNonEnglish(text) {
    var letters = text.match(/\p{L}/gu) || [];
    if (letters.length < 40) return false;
    var latin = (text.match(/\p{Script=Latin}/gu) || []).length;
    if ((letters.length - latin) / letters.length > 0.3) return true;
    var words = text.toLowerCase().match(/\p{L}+/gu) || [];
    if (words.length < 40) return false;
    var common = words.filter(function (x) { return COMMON_EN[x] === 1; }).length;
    return common / words.length < 0.08;
  }

  function finish(raw, source, warnings, layout) {
    var n = deps.text.normalise(raw);
    var len = n.text.trim().length;
    if (len < 1) throw new FpxError('EMPTY');
    if (len > MAX_CHARS) throw new FpxError('TOO_LONG');
    var w = warnings ? warnings.slice() : [];
    if (len < SHORT_CHARS) w.push(SHORT_WARNING);
    if (looksNonEnglish(n.text)) w.push(LANGUAGE_WARNING);
    var outLayout = { pageStarts: null, sizeRuns: null };
    if (layout && layout.pageStarts) {
      outLayout.pageStarts = layout.pageStarts.map(function (o) { return deps.text.toNormalised(n, o); });
    }
    if (layout && layout.sizeRuns) {
      outLayout.sizeRuns = layout.sizeRuns.map(function (r) {
        return { start: deps.text.toNormalised(n, r.start), end: deps.text.toNormalised(n, r.end), size: r.size };
      }).filter(function (r) { return r.end > r.start; });
    }
    return { text: n.text, source: source, warnings: w, layout: outLayout };
  }

  function ingestText(str) {
    if (typeof str !== 'string') throw new FpxError('EMPTY');
    if (str.trim().length < 1) throw new FpxError('EMPTY');
    return finish(str, 'paste', [], null);
  }

  function startsWith(bytes, sig) {
    if (bytes.length < sig.length) return false;
    for (var i = 0; i < sig.length; i++) if (bytes[i] !== sig[i]) return false;
    return true;
  }
  // file: { name, size, arrayBuffer() }. opts.pdfjsLib overrides the global pdfjsLib.
  async function ingestFile(file, opts) {
    var name = file && typeof file.name === 'string' ? file.name : '';
    var m = /\.([A-Za-z0-9]+)$/.exec(name);
    var ext = m ? m[1].toLowerCase() : '';
    if (ext !== 'txt' && ext !== 'pdf' && ext !== 'docx') throw new FpxError('UNSUPPORTED_TYPE');
    if (!(file.size >= 1)) throw new FpxError('EMPTY');
    if (file.size > MAX_BYTES) throw new FpxError('FILE_TOO_LARGE');
    var bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length < 1) throw new FpxError('EMPTY');
    if (bytes.length > MAX_BYTES) throw new FpxError('FILE_TOO_LARGE');
    if (ext === 'txt') return finish(deps.txt.decodeTxt(bytes), 'txt', [], null);
    if (ext === 'pdf') {
      if (!startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2D])) throw new FpxError('CORRUPT_FILE');
      var lib = (opts && opts.pdfjsLib) || (root && root.pdfjsLib);
      var r = await deps.pdf.extractPdf(bytes, lib);
      return finish(r.text, 'pdf', [], { pageStarts: r.pageStarts, sizeRuns: r.sizeRuns });
    }
    if (!startsWith(bytes, [0x50, 0x4B, 0x03, 0x04])) throw new FpxError('CORRUPT_FILE');
    var d = await deps.docx.parseDocx(bytes);
    return finish(d.text, 'docx', d.warnings, { pageStarts: null, sizeRuns: d.sizeRuns });
  }
  return { ingestText: ingestText, ingestFile: ingestFile, looksNonEnglish: looksNonEnglish, MAX_CHARS: MAX_CHARS, MAX_BYTES: MAX_BYTES };
});