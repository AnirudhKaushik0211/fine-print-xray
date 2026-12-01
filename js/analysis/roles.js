/* Party-role detection (addendum 21.9). Finds which roles of the document type appear in the redacted text, adds labels the document defines
 * for itself ("(hereinafter referred to as the Tenant)"), and finds role mentions inside a span. Pure; works on the redacted text only. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.roles = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var BOTH = '*';
  function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function validate(d) {
    if (!d || d.schemaVersion !== 1 || !d.types || !d.families) throw new Error('ROLES_INVALID: schema');
    ['obligation', 'penalty', 'discretion', 'indemnity', 'liabilityCap', 'both', 'definition'].forEach(function (k) {
      if (typeof d.families[k] !== 'string') throw new Error('ROLES_INVALID: family ' + k);
      try { new RegExp(d.families[k], 'i'); } catch (e) { throw new Error('ROLES_INVALID: pattern ' + k); }
    });
    return d;
  }
  function families(d) {
    var f = d.families;
    var out = {};
    ['obligation', 'penalty', 'discretion', 'indemnity', 'liabilityCap', 'both', 'definition'].forEach(function (k) { out[k] = new RegExp(f[k], 'gi'); });
    return out;
  }
  function fullMatch(patterns, label) {
    return patterns.some(function (p) { return new RegExp('^(?:' + p + ')$', 'i').test(label); });
  }
  // Labels the document defines, mapped to roles. res: { text, docType }. Returns { roleId: [labels] }.
  function definedLabels(text, roles, defRe) {
    var out = {};
    var unmatched = [];
    var re = new RegExp(defRe.source, 'gi');
    var m;
    while ((m = re.exec(text))) {
      var label = m[1].trim();
      var explicit = /\bhereinafter\b|\bhereafter\b|\(\s*the\b/i.test(m[0]);
      var role = roles.filter(function (r) { return fullMatch(r.patterns, label); })[0];
      if (role) { (out[role.id] = out[role.id] || []).push(label); continue; }
      if (!explicit) continue;
      var before = text.slice(Math.max(0, m.index - 40), m.index);
      if (/\[[A-Z_]+_\d+\]\s*$/.test(before)) unmatched.push(label);
    }
    // A label that follows a placeholder name and matches no default pattern goes to the one role that has no definition yet.
    var free = roles.filter(function (r) { return !out[r.id]; });
    if (unmatched.length && free.length === 1) out[free[0].id] = unmatched.slice(0, 1);
    return out;
  }
  // res: { text, docType: { type } }; data: roles.json. Returns a detection or null when the type has no roles.
  function detect(res, data) {
    var type = res && res.docType && res.docType.type;
    var defs = type && data && data.types ? data.types[type] : null;
    if (!defs || !res.text) return null;
    var fam = families(data);
    var roles = defs.map(function (r) { return { id: r.id, label: r.label, patterns: r.patterns.slice(), defined: [], mentions: 0 }; });
    var defined = definedLabels(res.text, roles, fam.definition);
    roles.forEach(function (r) {
      (defined[r.id] || []).forEach(function (l) { r.defined.push(l); r.patterns.push(esc(l)); });
      r.re = new RegExp('(?<![A-Za-z])(?:' + r.patterns.join('|') + ')(?![A-Za-z])', 'gi');
    });
    var det = { type: type, roles: roles, fam: fam, text: res.text, mutual: false, bothCount: 0 };
    roles.forEach(function (r) { r.mentions = mentions(res.text, 0, res.text.length, { roles: [r], fam: fam }, true).length; });
    var both = res.text.match(new RegExp(fam.both.source, 'gi'));
    det.bothCount = both ? both.length : 0;
    det.mutual = /\bmutual\b/i.test(res.text) || (type === 'nda' && det.bothCount > 0);
    det.identified = roles.filter(function (r) { return r.mentions > 0; }).map(function (r) { return r.id; });
    return det;
  }
  // All role mentions in [start, end), sorted. A mention of "each party" or "the Parties" has role BOTH ('*') and counts for every role.
  function mentions(text, start, end, det, skipBoth) {
    var seg = text.slice(start, end);
    var out = [];
    det.roles.forEach(function (r) {
      var re = new RegExp(r.re ? r.re.source : '(?<![A-Za-z])(?:' + r.patterns.join('|') + ')(?![A-Za-z])', 'gi');
      var m;
      while ((m = re.exec(seg))) {
        out.push({ role: r.id, start: start + m.index, end: start + m.index + m[0].length });
        if (m[0].length === 0) re.lastIndex++;
      }
    });
    if (!skipBoth) {
      var bre = new RegExp(det.fam.both.source, 'gi');
      var b;
      while ((b = bre.exec(seg))) out.push({ role: BOTH, start: start + b.index, end: start + b.index + b[0].length });
    }
    out.sort(function (a, b2) { return a.start - b2.start || b2.end - a.end; });
    // A role mention inside a both-mention ("each party") is dropped so it does not count twice.
    return out.filter(function (x, i, arr) { return x.role === BOTH || !arr.some(function (y) { return y.role === BOTH && y.start <= x.start && y.end >= x.end; }); });
  }
  // Role ids that act as the subject at position pos: the nearest mention that ends before pos. BOTH expands to all roles.
  function subjectBefore(ms, pos, det) {
    for (var i = ms.length - 1; i >= 0; i--) {
      if (ms[i].end <= pos) return ms[i].role === BOTH ? det.roles.map(function (r) { return r.id; }) : [ms[i].role];
    }
    return [];
  }
  return { validate: validate, detect: detect, mentions: mentions, subjectBefore: subjectBefore, families: families, BOTH: BOTH };
});
