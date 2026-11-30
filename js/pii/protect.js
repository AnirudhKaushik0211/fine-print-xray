/* Protected spans (money, percent, duration, obligation dates) and trim-and-split (design 6.1 step 3). Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode
    ? { numbers: require('../analysis/numbers.js'), dates: require('../core/dates.js') }
    : { numbers: root.FPX.numbers, dates: root.FPX.dates };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.protect = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var HEURISTIC = { NAME: true, ADDRESS: true, ID_NUMBER: true, DOB: true };
  var NUMERIC_VETO = { AADHAAR: true, PHONE: true, BANK_ACCOUNT: true, CARD: true };
  var LEAD = /\b(?:from|on|before|by|until|till|w\.e\.f\.?|effective|commencing|dated)\b[\s:]*(?:the\s+|date\s+)?$/i;
  var DOB_LEAD = /(?:Date of Birth|D\.O\.B\.?|DOB|Born(?:\s+on)?)[^\n]{0,25}$/i;
  var CURRENCY_START = /^(?:Rs\.?|INR|Rupees?|\u20B9)/i;
  var UNAMBIGUOUS_END = /(?:\/-|%|per\s*cent|percent|rupees|days?|weeks?|months?|years?)$/i;

  // [{ start, end, kind, veto }] sorted by start. veto is true when the span is unambiguously money or a quantity.
  function findProtected(text) {
    var out = [];
    var n = deps.numbers;
    n.extractMoney(text).forEach(function (r) { out.push({ start: r.start, end: r.end, kind: 'money' }); });
    n.extractPercent(text).forEach(function (r) { out.push({ start: r.start, end: r.end, kind: 'percent' }); });
    n.extractDuration(text).forEach(function (r) { out.push({ start: r.start, end: r.end, kind: 'duration' }); });
    n.extractMultiple(text).forEach(function (r) { out.push({ start: r.start, end: r.end, kind: 'multiple' }); });
    deps.dates.parseDates(text).forEach(function (r) {
      var before = text.slice(Math.max(0, r.start - 45), r.start);
      if (LEAD.test(text.slice(Math.max(0, r.start - 25), r.start)) && !DOB_LEAD.test(before)) {
        out.push({ start: r.start, end: r.end, kind: 'date' });
      }
    });
    out.forEach(function (p) {
      var s = text.slice(p.start, p.end);
      p.veto = p.kind !== 'date' && (CURRENCY_START.test(s) || UNAMBIGUOUS_END.test(s));
    });
    out.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    return out;
  }

  // Heuristic candidates lose their protected parts; remaining pieces are trimmed and kept if 3+ characters.
  function trimAndSplit(text, cand, prot) {
    var pieces = [[cand.start, cand.end]];
    for (var i = 0; i < prot.length; i++) {
      var p = prot[i];
      if (p.end <= cand.start || p.start >= cand.end) continue;
      var next = [];
      for (var j = 0; j < pieces.length; j++) {
        var q = pieces[j];
        if (p.end <= q[0] || p.start >= q[1]) { next.push(q); continue; }
        if (p.start > q[0]) next.push([q[0], p.start]);
        if (p.end < q[1]) next.push([p.end, q[1]]);
      }
      pieces = next;
    }
    var out = [];
    pieces.forEach(function (q) {
      var s = q[0];
      var e = q[1];
      while (s < e && /[\s,;:\-]/.test(text.charAt(s))) s++;
      while (e > s && /[\s,;:\-]/.test(text.charAt(e - 1))) e--;
      if (e - s >= 3) out.push(Object.assign({}, cand, { start: s, end: e }));
    });
    return out;
  }
  // Numeric structured findings are dropped when they sit inside unambiguous money or quantity.
  function vetoed(cand, prot) {
    if (!NUMERIC_VETO[cand.type]) return false;
    for (var i = 0; i < prot.length; i++) {
      if (prot[i].veto && prot[i].start < cand.end && prot[i].end > cand.start) return true;
    }
    return false;
  }
  return { findProtected: findProtected, trimAndSplit: trimAndSplit, vetoed: vetoed, isHeuristic: function (t) { return HEURISTIC[t] === true; } };
});