/* Balance meter (addendum 21.9). Counts obligations, penalties and discretions per party with rule patterns, lists indemnity and liability-cap
 * clauses, and states a tilt for the chosen side. Pattern counts only: not a legal assessment. Pure; reads the redacted text. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { roles: require('./roles.js') } : { roles: root.FPX.roles };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.balance = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var CATS = ['obligations', 'penalties', 'discretions'];
  var NOTE = 'These are pattern counts, not a legal assessment.';
  // Classifies one clause. Returns the roles behind each category and the indemnity and cap records, each with the clause span.
  function classifyClause(text, clause, det) {
    var ctext = text.slice(clause.start, clause.end);
    var ms = deps.roles.mentions(text, clause.start, clause.end, det);
    var out = { obligation: [], penalty: [], discretion: [], indemnity: [], cap: null, unattributed: [] };
    var all = det.roles.map(function (r) { return r.id; });
    function run(name, onMatch) {
      var re = new RegExp(det.fam[name].source, 'gi');
      var m;
      var any = false;
      while ((m = re.exec(ctext))) {
        any = true;
        if (m[0].length === 0) { re.lastIndex++; continue; }
        onMatch(clause.start + m.index, clause.start + m.index + m[0].length);
      }
      return any;
    }
    function uniq(a) { return a.filter(function (x, i) { return a.indexOf(x) === i; }); }
    function subj(pos) {
      var s = deps.roles.subjectBefore(ms, pos, det);
      if (!s.length) { var after = ms.filter(function (x) { return x.start >= pos && x.start - pos <= 40; })[0]; if (after) s = after.role === deps.roles.BOTH ? all : [after.role]; }
      return s;
    }
    ['obligation', 'penalty', 'discretion'].forEach(function (cat) {
      var found = false;
      run(cat, function (s) { found = true; out[cat] = uniq(out[cat].concat(subj(s))); });
      if (found && !out[cat].length) out.unattributed.push(cat);
    });
    var indemFound = false;
    run('indemnity', function (s, e) {
      indemFound = true;
      var by = subj(s);
      var other = ms.filter(function (x) { return x.start >= e && x.role !== deps.roles.BOTH && by.indexOf(x.role) < 0; })[0];
      out.indemnity.push({ by: by, for: other ? other.role : null });
    });
    if (indemFound && !out.indemnity.some(function (x) { return x.by.length; })) { out.indemnity = []; out.unattributed.push('indemnity'); }
    run('liabilityCap', function () {
      if (out.cap) return;
      var first = ms[0];
      out.cap = { limits: first ? (first.role === deps.roles.BOTH ? all : [first.role]) : [] };
    });
    // A penalty or indemnity clause is also an obligation of the same role.
    out.penalty.forEach(function (r) { if (out.obligation.indexOf(r) < 0) out.obligation.push(r); });
    out.indemnity.forEach(function (x) { x.by.forEach(function (r) { if (out.obligation.indexOf(r) < 0) out.obligation.push(r); }); });
    return out;
  }
  function tiltOf(counts, you, other) {
    var against = counts[you].penalties + counts[other].discretions;
    var forYou = counts[other].penalties + counts[you].discretions;
    var big = Math.max(against, forYou);
    var small = Math.min(against, forYou);
    var result = 'balanced';
    if (big - small >= 3 && big >= 2 * small) result = against > forYou ? 'against_user' : 'for_user';
    var text = result === 'against_user' ? 'Tilted against you: ' + against + ' vs ' + forYou
      : result === 'for_user' ? 'Tilted in your favour: ' + forYou + ' vs ' + against : 'Roughly balanced by these counts';
    return { against: against, forYou: forYou, result: result, text: text };
  }
  // res: pipeline result ({ text, clauses, docType }); rolesData: roles.json; opts: { yourSide: roleId }.
  function analyse(res, rolesData, opts) {
    var o = opts || {};
    var det = res && res.text ? deps.roles.detect(res, rolesData) : null;
    if (!det) return { status: 'cannot_compute', reason: 'The document type is not known, so the parties cannot be identified.', note: NOTE };
    var roles = det.roles.filter(function (r) { return r.mentions > 0; });
    if (roles.length < 2) {
      return { status: 'cannot_compute', reason: 'Fewer than two parties could be identified, so the balance cannot be counted.', roles: roles.map(function (r) { return { id: r.id, label: r.label }; }), note: NOTE };
    }
    var ids = det.roles.map(function (r) { return r.id; });
    var you = ids.indexOf(o.yourSide) >= 0 ? o.yourSide : ids[0];
    var other = ids.filter(function (r) { return r !== you; })[0];
    var counts = {};
    var spans = {};
    CATS.forEach(function (c) { spans[c] = {}; });
    ids.forEach(function (id) { counts[id] = { obligations: 0, penalties: 0, discretions: 0 }; CATS.forEach(function (c) { spans[c][id] = []; }); });
    var indemnity = [];
    var caps = [];
    var unattributed = [];
    (res.clauses || []).forEach(function (cl) {
      var k = classifyClause(res.text, cl, det);
      var span = { start: cl.start, end: cl.end };
      [['obligations', 'obligation'], ['penalties', 'penalty'], ['discretions', 'discretion']].forEach(function (p) {
        k[p[1]].forEach(function (r) { counts[r][p[0]]++; spans[p[0]][r].push(span); });
      });
      k.indemnity.forEach(function (x) { indemnity.push({ span: span, by: x.by, for: x.for }); });
      if (k.cap) caps.push({ span: span, limits: k.cap.limits });
      k.unattributed.forEach(function (c) { unattributed.push({ span: span, category: c }); });
    });
    return {
      status: 'ok', type: det.type, roles: det.roles.map(function (r) { return { id: r.id, label: r.label, defined: r.defined }; }),
      identified: det.identified, mutual: det.mutual, yourSide: you, otherSide: other, counts: counts, spans: spans, unattributed: unattributed,
      indemnity: indemnity, liabilityCap: caps, tilt: tiltOf(counts, you, other), note: NOTE
    };
  }
  // Roles that gain or lose an against-you or for-you signal in one clause (used by compare mode).
  function signals(text, clause, det, you) {
    var k = classifyClause(text, clause, det);
    var other = det.roles.map(function (r) { return r.id; }).filter(function (r) { return r !== you; })[0];
    return { against: k.penalty.indexOf(you) >= 0 || k.discretion.indexOf(other) >= 0, forYou: k.penalty.indexOf(other) >= 0 || k.discretion.indexOf(you) >= 0 };
  }
  // Authored export lines. Only role labels and numbers, no document text.
  function exportLines(b) {
    if (!b || b.status !== 'ok') return [];
    var label = {};
    b.roles.forEach(function (r) { label[r.id] = r.label; });
    var lines = ['Your side: ' + label[b.yourSide] + '. ' + b.tilt.text + '.'];
    b.roles.forEach(function (r) {
      var c = b.counts[r.id];
      lines.push(r.label + ': ' + c.obligations + ' obligations, ' + c.penalties + ' penalties, ' + c.discretions + ' discretions.');
    });
    b.indemnity.forEach(function (x) { lines.push('Indemnity clause by ' + (x.by.map(function (r) { return label[r]; }).join(' and ') || 'an unnamed party') + (x.for ? ' for ' + label[x.for] : '') + ': worth checking.'); });
    b.liabilityCap.forEach(function (x) { lines.push('Liability cap' + (x.limits.length ? ' limiting ' + x.limits.map(function (r) { return label[r]; }).join(' and ') : '') + ': worth checking.'); });
    lines.push(b.note);
    return lines;
  }
  return { analyse: analyse, classifyClause: classifyClause, signals: signals, tiltOf: tiltOf, exportLines: exportLines, NOTE: NOTE, CATS: CATS };
});
