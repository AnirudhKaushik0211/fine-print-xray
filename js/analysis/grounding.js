/* Grounding data model (design 7.6). makeFinding is the only constructor of a Finding; quotes are always slices of R. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { errors: require('../core/errors.js') } : { errors: root.FPX.errors };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.grounding = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var FpxError = deps.errors.FpxError;
  var SOURCES = ['rule', 'model'];
  var CONFS = ['high', 'medium', 'low'];
  function violation(msg) { throw new FpxError('GROUNDING_VIOLATION', msg, true); }
  function skey(s, e) { return s + ':' + e; }
  // analysis = { text, clauses, runId } where clauses come from segment.js.
  function makeAnalysis(text, clauses, runId) {
    var byKey = new Map();
    clauses.forEach(function (c) { byKey.set(skey(c.start, c.end), c); });
    return Object.freeze({ text: text, clauses: clauses, runId: runId === undefined ? 1 : runId, byKey: byKey });
  }
  function checkSpan(analysis, s, what, mustBeClause) {
    if (!s || !Number.isInteger(s.start) || !Number.isInteger(s.end)) violation(what + ' is not a span');
    if (s.start < 0 || s.end > analysis.text.length || s.start >= s.end) violation(what + ' is out of bounds');
    if (mustBeClause && !analysis.byKey.has(skey(s.start, s.end))) violation(what + ' is not a clause boundary');
  }
  function quoteOf(analysis, span) { return analysis.text.slice(span.start, span.end); }
  function makeNumberRef(analysis, span, n) {
    var s = { start: n.start, end: n.end };
    checkSpan(analysis, s, 'number span', false);
    if (s.start < span.start || s.end > span.end) violation('number span lies outside the finding span');
    var ref = { id: n.key + '@' + s.start, key: n.key, kind: n.kind, value: n.value === undefined ? null : n.value, unit: n.unit === undefined ? null : n.unit,
      span: Object.freeze(s), textLength: s.end - s.start, ambiguous: !!n.ambiguous };
    ['basis', 'months', 'base', 'method', 'reason', 'converted', 'original', 'y', 'm', 'd'].forEach(function (k) { if (n[k] !== undefined) ref[k] = n[k]; });
    return Object.freeze(ref);
  }
  // fields: { itemId, docType, source, ruleId?, score, confidence, span, matchSpan?, numbers?: [{key,kind,value,start,end,...}], facts?, flags? }
  function makeFinding(analysis, fields) {
    var f = fields || {};
    if (SOURCES.indexOf(f.source) < 0) violation('bad source');
    if (CONFS.indexOf(f.confidence) < 0) violation('bad confidence');
    if (typeof f.itemId !== 'string' || !f.itemId) violation('itemId required');
    var span = { start: f.span && f.span.start, end: f.span && f.span.end };
    checkSpan(analysis, span, 'span', true);
    var out = { id: 'F' + analysis.runId + '-' + f.itemId + '-' + span.start + '-' + f.source, itemId: f.itemId, docType: f.docType, source: f.source,
      score: f.score, confidence: f.confidence, span: Object.freeze(span), runId: analysis.runId };
    if (f.ruleId) out.ruleId = f.ruleId;
    if (f.matchSpan) {
      var ms = { start: f.matchSpan.start, end: f.matchSpan.end };
      checkSpan(analysis, ms, 'matchSpan', false);
      if (ms.start < span.start || ms.end > span.end) violation('matchSpan lies outside the span');
      out.matchSpan = Object.freeze(ms);
    }
    out.numbers = Object.freeze((f.numbers || []).map(function (n) { return makeNumberRef(analysis, span, n); }));
    out.facts = Object.freeze(Object.assign({}, f.facts || {}));
    out.flags = Object.freeze((f.flags || []).slice());
    return Object.freeze(out);
  }
  // Re-checks every finding against the analysis; returns a list of { id, code, message }.
  function verifyGrounded(result) {
    var a = result.analysis;
    var out = [];
    var ids = {};
    (result.findings || []).forEach(function (f) {
      function bad(msg) { out.push({ id: f.id, itemId: f.itemId, code: 'GROUNDING_VIOLATION', message: msg }); }
      if (!Object.isFrozen(f)) bad('finding is not frozen');
      if (ids[f.id]) bad('duplicate finding id');
      ids[f.id] = true;
      var s = f.span;
      if (!s || !(s.start >= 0 && s.end <= a.text.length && s.start < s.end)) { bad('span out of bounds'); return; }
      if (!a.byKey.has(skey(s.start, s.end))) bad('span is not a clause boundary');
      if (quoteOf(a, s) !== a.text.slice(s.start, s.end)) bad('quote does not equal the slice');
      if (f.matchSpan && (f.matchSpan.start < s.start || f.matchSpan.end > s.end || f.matchSpan.start >= f.matchSpan.end)) bad('matchSpan outside span');
      if (SOURCES.indexOf(f.source) < 0) bad('bad source');
      (f.numbers || []).forEach(function (n) {
        if (n.span.start < s.start || n.span.end > s.end) bad('number ' + n.key + ' outside span');
        if (n.textLength !== n.span.end - n.span.start) bad('number ' + n.key + ' length mismatch');
        if (!Object.isFrozen(n)) bad('number ' + n.key + ' is not frozen');
      });
    });
    return out;
  }
  // Splits findings into those that pass and the violations (runtime use before rendering).
  function dropViolations(result) {
    var v = verifyGrounded(result);
    var bad = {};
    v.forEach(function (x) { bad[x.id] = true; });
    return { findings: (result.findings || []).filter(function (f) { return !bad[f.id]; }), violations: v };
  }
  return { makeAnalysis: makeAnalysis, makeFinding: makeFinding, makeNumberRef: makeNumberRef, quoteOf: quoteOf,
    verifyGrounded: verifyGrounded, dropViolations: dropViolations };
});
