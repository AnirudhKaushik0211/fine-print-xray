/* IP and confidentiality overreach patterns (addendum 21.7). Rule patterns over clauses of employment, vendor and NDA documents.
 * Label: source "rule", confidence "high" (an exact pattern matched). Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.overreach = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var SEV = ['high', 'medium', 'low'];
  function validate(o) {
    if (!o || o.schemaVersion !== 1 || !Array.isArray(o.patterns)) throw new Error('OVERREACH_INVALID: schema');
    var ids = {};
    o.patterns.forEach(function (p) {
      if (!p || typeof p.id !== 'string' || ids[p.id]) throw new Error('OVERREACH_INVALID: id');
      ids[p.id] = true;
      if (SEV.indexOf(p.severity) < 0 || !Array.isArray(p.docTypes) || typeof p.note !== 'string' || typeof p.question !== 'string') throw new Error('OVERREACH_INVALID: ' + p.id);
      try { new RegExp(p.pattern, p.flags || ''); if (p.requires) new RegExp(p.requires, p.flags || ''); } catch (e) { throw new Error('OVERREACH_INVALID: pattern ' + p.id); }
    });
    return o;
  }
  // res: { text, clauses, docType }. Returns [{ id, label, severity, span, matchSpan, source, confidence, note, question }].
  function analyse(res, data) {
    var type = res.docType && res.docType.type;
    var out = [];
    if (!type) return out;
    (res.clauses || []).forEach(function (cl) {
      var ct = res.text.slice(cl.start, cl.end);
      data.patterns.forEach(function (p) {
        if (p.docTypes.indexOf(type) < 0) return;
        var m = new RegExp(p.pattern, (p.flags || '').replace(/[gy]/g, '')).exec(ct);
        if (!m || !m[0].length) return;
        if (p.requires && !new RegExp(p.requires, (p.flags || '').replace(/[gy]/g, '')).test(ct)) return;
        out.push({ id: p.id, label: p.label, severity: p.severity, span: { start: cl.start, end: cl.end },
          matchSpan: { start: cl.start + m.index, end: cl.start + m.index + m[0].length }, source: 'rule', confidence: 'high', note: p.note, question: p.question });
      });
    });
    out.sort(function (a, b) { return a.matchSpan.start - b.matchSpan.start; });
    return out;
  }
  return { validate: validate, analyse: analyse };
});
