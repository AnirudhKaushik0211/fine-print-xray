/* Vague-language flags (addendum 21.2). Rule patterns for ambiguity markers, with the party the vagueness favours when it can be read. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.vague = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var KINDS = ['discretion', 'open_ended', 'undefined_standard'];
  var MODAL_RE = /\b(?:may|shall|will|can|reserves?|is\s+entitled|are\s+entitled|entitled|has\s+the\s+right|have\s+the\s+right)\b/i;
  var AFTER_RE = /^\s*(?:(?:of|by)\s+)?(?:the\s+)?/i;
  var NO_ROLE_TEXT = 'Unclear who benefits; ask for a definition.';
  function validate(v) {
    if (!v || v.schemaVersion !== 1 || !Array.isArray(v.markers)) throw new Error('VAGUE_INVALID: schema');
    var ids = {};
    v.markers.forEach(function (m) {
      if (!m || typeof m.id !== 'string' || ids[m.id]) throw new Error('VAGUE_INVALID: id');
      ids[m.id] = true;
      if (KINDS.indexOf(m.kind) < 0) throw new Error('VAGUE_INVALID: kind ' + m.id);
      if (typeof m.note !== 'string' || typeof m.question !== 'string' || typeof m.label !== 'string') throw new Error('VAGUE_INVALID: text ' + m.id);
      try { new RegExp(m.pattern, m.flags || ''); } catch (e) { throw new Error('VAGUE_INVALID: pattern ' + m.id); }
      var ph = m.question.match(/\{[^}]*\}/g) || [];
      ph.forEach(function (p) { if (p !== '{role}') throw new Error('VAGUE_INVALID: placeholder ' + p); });
    });
    return v;
  }
  // roles: [{ id, label, patterns: string[] }] for one document type (first role = consumer side). Returns compiled role regexes.
  function compileRoles(roles) {
    return (roles || []).map(function (r) {
      return { id: r.id, label: r.label, re: new RegExp('(?<![A-Za-z])(?:' + r.patterns.join('|') + ')(?![A-Za-z])', 'gi') };
    });
  }
  // All role mentions inside [start, end) of text, sorted by position.
  function mentions(text, start, end, croles) {
    var out = [];
    croles.forEach(function (r) {
      var re = new RegExp(r.re.source, 'gi');
      var seg = text.slice(start, end);
      var m;
      while ((m = re.exec(seg))) {
        out.push({ role: r.id, label: r.label, start: start + m.index, end: start + m.index + m[0].length });
        if (m[0].length === 0) re.lastIndex++;
      }
    });
    out.sort(function (a, b) { return a.start - b.start; });
    return out;
  }
  // Role that holds a discretion marker: named right after the marker ("sole discretion of the Landlord"), else the last role
  // mentioned before the marker with a modal verb between the mention and the marker.
  function favoursOf(text, clause, mStart, mEnd, croles) {
    if (!croles.length) return null;
    var after = text.slice(mEnd, Math.min(clause.end, mEnd + 60));
    var am = AFTER_RE.exec(after);
    if (am) {
      var base = mEnd + am[0].length;
      var near = mentions(text, base, Math.min(clause.end, base + 40), croles).filter(function (x) { return x.start === base; });
      if (near.length) return near[0].role;
    }
    var before = mentions(text, clause.start, mStart, croles);
    for (var i = before.length - 1; i >= 0; i--) {
      var between = text.slice(before[i].end, mEnd);
      if (MODAL_RE.test(between)) return before[i].role;
    }
    return null;
  }
  // res: pipeline result (text, clauses). data: { vague, roles } where roles = types map. Returns VagueFlag[].
  function analyse(res, data) {
    var text = res.text;
    var type = res.docType && res.docType.type;
    var rolesForType = data.roles && data.roles.types && type ? data.roles.types[type] : null;
    var croles = compileRoles(rolesForType);
    var labelOf = {};
    croles.forEach(function (r) { labelOf[r.id] = r.label; });
    var out = [];
    (res.clauses || []).forEach(function (cl) {
      var ctext = text.slice(cl.start, cl.end);
      data.vague.markers.forEach(function (mk) {
        var re = new RegExp(mk.pattern, 'g' + (mk.flags || '').replace(/[gy]/g, ''));
        var m;
        while ((m = re.exec(ctext))) {
          var s = cl.start + m.index;
          var e = s + m[0].length;
          if (m[0].length === 0) { re.lastIndex++; continue; }
          var fav = mk.kind === 'discretion' ? favoursOf(text, cl, s, e, croles) : null;
          var label = fav ? labelOf[fav] : null;
          out.push({
            markerId: mk.id, label: mk.label, kind: mk.kind, span: { start: cl.start, end: cl.end }, matchSpan: { start: s, end: e },
            favours: fav, favoursLabel: label, note: mk.note,
            text: fav ? 'This gives the ' + label + ' room to decide; it favours them.' : NO_ROLE_TEXT,
            question: mk.question.replace('{role}', label ? label : 'other side')
          });
        }
      });
    });
    out.sort(function (a, b) { return a.matchSpan.start - b.matchSpan.start; });
    return out;
  }
  return { validate: validate, analyse: analyse, compileRoles: compileRoles, mentions: mentions, NO_ROLE_TEXT: NO_ROLE_TEXT };
});
