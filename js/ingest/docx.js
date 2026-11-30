/* DOCX text extraction by a small tokenizer (no DOMParser). Reads word/document.xml only. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { errors: require('../core/errors.js'), zip: require('./zip.js') } : { errors: root.FPX.errors, zip: root.FPX.zip };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.docx = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var FpxError = deps.errors.FpxError;
  var HF_PART = /^word\/(?:footnotes|endnotes|header\d*|footer\d*)\.xml$/;
  function corrupt() { return new FpxError('CORRUPT_FILE'); }
  function decodeEntities(s) {
    if (/&(?!(?:#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);)/.test(s)) throw corrupt();
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, function (m, g) {
      if (g === 'lt') return '<';
      if (g === 'gt') return '>';
      if (g === 'amp') return '&';
      if (g === 'quot') return '"';
      if (g === 'apos') return "'";
      var cp = g.charAt(1) === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      if (!(cp >= 0 && cp <= 0x10FFFF)) throw corrupt();
      return String.fromCodePoint(cp);
    });
  }
  // Returns { text, sizeRuns:[{start,end,size}] } with offsets into the returned (unnormalised) text; size in points.
  function parseDocumentXml(xml) {
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw corrupt();
    var out = '';
    var runs = [];
    var inT = false;
    var runSize = null;
    var pos = 0;
    while (pos < xml.length) {
      var lt = xml.indexOf('<', pos);
      var chunk = xml.slice(pos, lt < 0 ? xml.length : lt);
      if (inT && chunk) {
        var dec = decodeEntities(chunk);
        if (runSize !== null && dec) {
          var last = runs[runs.length - 1];
          if (last && last.end === out.length && last.size === runSize) last.end += dec.length;
          else runs.push({ start: out.length, end: out.length + dec.length, size: runSize });
        }
        out += dec;
      }
      if (lt < 0) break;
      var gt = xml.indexOf('>', lt);
      if (gt < 0) throw corrupt();
      var tag = xml.slice(lt + 1, gt);
      pos = gt + 1;
      if (tag.charAt(0) === '?' || tag.charAt(0) === '!') continue;
      var closing = tag.charAt(0) === '/';
      var selfClose = tag.charAt(tag.length - 1) === '/';
      var nm = /^\/?([A-Za-z0-9_:.-]+)/.exec(tag);
      if (!nm) throw corrupt();
      var name = nm[1];
      if (closing) {
        if (name === 'w:p') out += '\n';
        else if (name === 'w:t') inT = false;
        else if (name === 'w:tc') { if (out.charAt(out.length - 1) === '\n') out = out.slice(0, -1); out += '\t'; }
        else if (name === 'w:tr') { if (out.charAt(out.length - 1) === '\t') out = out.slice(0, -1); out += '\n'; }
        continue;
      }
      if (name === 'w:r') runSize = null;
      else if (name === 'w:t' && !selfClose) inT = true;
      else if (name === 'w:tab') out += '\t';
      else if (name === 'w:br') out += '\n';
      else if (name === 'w:sz') {
        var sv = /w:val="(\d+)"/.exec(tag);
        if (sv) runSize = parseInt(sv[1], 10) / 2;
      }
    }
    if (inT) throw corrupt();
    return { text: out, sizeRuns: runs };
  }
  // bytes: the whole .docx. Returns { text, sizeRuns, warnings }.
  async function parseDocx(bytes) {
    var entries = deps.zip.listEntries(bytes);
    var doc = null;
    var hf = false;
    entries.forEach(function (e) {
      if (e.name === 'word/document.xml') doc = e;
      if (HF_PART.test(e.name)) hf = true;
    });
    if (!doc) throw corrupt();
    var data = await deps.zip.readEntry(bytes, doc);
    var xml;
    try { xml = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch (e) { throw corrupt(); }
    var r = parseDocumentXml(xml);
    return { text: r.text, sizeRuns: r.sizeRuns, warnings: hf ? ['Headers, footers and footnotes are not read'] : [] };
  }
  return { parseDocx: parseDocx, parseDocumentXml: parseDocumentXml };
});