/* Addendum Tier 1 composer: runs every addendum module over one pipeline result and returns plain data for the UI and the export.
 * Each module is isolated: one that throws is reported by name only (no document text) and its part of the output is null. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? {
    glossary: require('./glossary.js'), vague: require('./vague.js'), location: require('./location.js'), truecost: require('./truecost.js'),
    deadline: require('./deadline.js'), questions: require('./questions.js'), overreach: require('./overreach.js'), jurisdiction: require('./jurisdiction.js'),
    dates: require('../core/dates.js'), balance: require('./balance.js'), law: require('./law.js')
  } : {
    glossary: root.FPX.glossary, vague: root.FPX.vague, location: root.FPX.location, truecost: root.FPX.truecost, deadline: root.FPX.deadline,
    questions: root.FPX.questions, overreach: root.FPX.overreach, jurisdiction: root.FPX.jurisdiction, dates: root.FPX.dates, balance: root.FPX.balance, law: root.FPX.law
  };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.addendum = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var SEV = { high: 3, medium: 2, low: 1 };
  function warn(code, name) { if (typeof console !== 'undefined' && console.warn) console.warn('[fpx]', code, name); }
  function guard(name, fn) { try { return fn(); } catch (e) { warn('ADDENDUM_MODULE_FAILED', name); return null; } }
  function clauseNo(res) {
    var idx = {};
    (res.clauses || []).forEach(function (c, i) { idx[c.start + ':' + c.end] = i + 1; });
    return function (span) { return idx[span.start + ':' + span.end] || '?'; };
  }
  // res: pipeline result. data: { glossary (compiled), vague, roles, places (compiled), overreach }.
  // env: { layout, toOriginal(rStart, rEnd), city, today: {y,m,d}|null, hidden: { moduleName: true } }.
  function compute(res, data, env) {
    var e = env || {};
    var hidden = e.hidden || {};
    var out = { marks: [], terms: [], vague: [], overreach: [], locations: {}, buriedLine: null, trueCost: null, deadline: null, jurisdiction: null, questions: null, balance: null, law: null, sections: [] };
    if (!res || res.needsTypePick || !res.text) return out;
    var no = clauseNo(res);
    if (!hidden.glossary && data.glossary) {
      var g = guard('glossary', function () { var m = deps.glossary.mark(data.glossary, res.text); return { marks: m, terms: deps.glossary.termsFound(data.glossary, m) }; });
      if (g) { out.marks = g.marks; out.terms = g.terms; }
    }
    if (!hidden.vague && data.vague) out.vague = guard('vague', function () { return deps.vague.analyse(res, data); }) || [];
    if (!hidden.overreach && data.overreach) out.overreach = guard('overreach', function () { return deps.overreach.analyse(res, data.overreach); }) || [];
    if (!hidden.location) {
      guard('location', function () {
        var loc = deps.location.makeLocator(res.text, { layout: e.layout, toOriginal: e.toOriginal });
        (res.findings || []).forEach(function (f) { out.locations[f.id] = loc.locate(f.span); });
        var items = {};
        ((res.checklist && res.checklist.items) || []).forEach(function (it) { items[it.id] = it; });
        var byId = {};
        (res.findings || []).forEach(function (f) { byId[f.id] = f; });
        var cands = [];
        ((res.summary && res.summary.top) || []).forEach(function (t) { if (t.kind === 'found' && byId[t.findingId]) cands.push(byId[t.findingId]); });
        (res.findings || []).slice().sort(function (a, b) { return a.span.start - b.span.start; }).forEach(function (f) {
          var it = items[f.itemId];
          if (it && it.severity === 'high') cands.push(f);
        });
        for (var i = 0; i < cands.length; i++) {
          var l = out.locations[cands[i].id];
          if (l && l.buried) { out.buriedLine = deps.location.hidingLine(l); break; }
        }
      });
    }
    if (!hidden.truecost) out.trueCost = guard('truecost', function () { return deps.truecost.analyse(res); });
    if (!hidden.deadline) {
      out.deadline = guard('deadline', function () {
        var r = deps.deadline.analyse(res, { today: e.today || null });
        r.typeLabel = res.docType && res.docType.label ? res.docType.label : null;
        return r;
      });
    }
    if (!hidden.jurisdiction && data.places) out.jurisdiction = guard('jurisdiction', function () { return deps.jurisdiction.analyse(res, data.places, e.city || ''); });
    if (!hidden.balance && data.roles && deps.balance) out.balance = guard('balance', function () { return deps.balance.analyse(res, data.roles, { yourSide: e.yourSide }); });
    if (!hidden.law && data.law && deps.law) out.law = guard('law', function () { return deps.law.analyse(res, data.law); });
    if (!hidden.questions) {
      out.questions = guard('questions', function () {
        return deps.questions.build(res, { vague: out.vague, overreach: out.overreach, deadline: out.deadline, jurisdiction: out.jurisdiction });
      });
    }
    out.sections = guard('sections', function () { return sections(res, out, no); }) || [];
    return out;
  }
  // Authored export sections. Lines never contain document text, only authored wording, checklist titles, role labels, numbers and dates.
  function sections(res, a, no) {
    var out = [];
    function add(title, lines) { if (lines && lines.length) out.push({ title: title, lines: lines }); }
    add('Questions to ask before signing', a.questions ? a.questions.all.map(function (q, i) { return (i + 1) + '. ' + q.text; }) : []);
    if (a.deadline && a.deadline.status !== 'none') {
      var d = a.deadline;
      add('Renewal and notice deadline', d.status === 'ok' ? [d.message, 'Working: ' + d.formula + '.'] : [d.message]);
    }
    if (a.trueCost) {
      var tl = [];
      a.trueCost.cards.forEach(function (c) {
        if (c.status === 'ok') { tl.push(c.title + ': ' + c.headline); tl.push('Working: ' + c.formula + '.'); c.steps.forEach(function (s) { tl.push(s); }); }
        else tl.push(c.title + ': cannot compute. ' + c.reason);
      });
      a.trueCost.extras.forEach(function (x) { tl.push(x.label + ': ' + (x.found ? 'found. ' : '') + x.text); });
      add('Headline vs true cost', tl);
    }
    add('Vague wording', a.vague.map(function (v) { return v.label + ' (clause ' + no(v.span) + '): ' + v.note + ' ' + v.text; }));
    add('IP and confidentiality overreach', a.overreach.map(function (o) { return o.label + ' (clause ' + no(o.span) + '): ' + o.note; }));
    var buried = [];
    var items = {};
    ((res.checklist && res.checklist.items) || []).forEach(function (it) { items[it.id] = it; });
    (res.findings || []).forEach(function (f) {
      var l = a.locations[f.id];
      if (l && l.buried && items[f.itemId]) buried.push(items[f.itemId].title + ': ' + deps.location.describe(l) + '.');
    });
    add('Where it was hiding', buried);
    if (a.jurisdiction && a.jurisdiction.items.length) add('Jurisdiction', a.jurisdiction.items.map(function (x) { return x.exportText; }));
    if (a.balance && a.balance.status === 'ok') add('Balance of obligations', deps.balance.exportLines(a.balance));
    if (a.law && a.law.status === 'ok') add('Indian-law notes (may conflict - check with a lawyer)', deps.law.exportLines(a.law));
    add('Terms explained', a.terms.map(function (t) { return t.term + ': ' + t.meaning; }));
    return out;
  }
  return { compute: compute, sections: sections, SEV: SEV };
});
