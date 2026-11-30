/* TXT decoding: UTF-8 strict, then windows-1252; BOM stripped. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.txt = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function decodeTxt(bytes) {
    var s;
    try { s = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (e) { s = new TextDecoder('windows-1252').decode(bytes); }
    return s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s;
  }
  return { decodeTxt: decodeTxt };
});