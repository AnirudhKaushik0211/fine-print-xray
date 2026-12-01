/* Questions to ask before signing (addendum 21.6). Authored templates keyed to missing mustState items, active red flags, vague wording,
 * overreach patterns, a renewal without a notice window and a distant forum. Text holds authored words, checklist titles and role labels only. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.questions = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var SEV = { high: 3, medium: 2, low: 1 };
  var SCREEN_MAX = 15;
  function lower(s) { return String(s).charAt(0).toLowerCase() + String(s).slice(1); }
  function polite(q) { return String(q).replace(/^Can you /, 'Could you please '); }
  // res: pipeline result. extra: { vague: VagueFlag[], overreach: [], deadline: result, jurisdiction: { items } }.
  // Returns { all: Question[], screen: Question[], counts: { missing, flags } }. Question = { id, text, source, sourceRef, score, order }.
  function build(res, extra) {
    var ex = extra || {};
    var items = (res.checklist && res.checklist.items) || [];
    var itemIndex = {};
    items.forEach(function (it, i) { itemIndex[it.id] = i; });
    var core = [];
    var sideQs = [];
    var missingIds = {};
    ((res.missing && res.missing.items) || []).forEach(function (m) {
      if (missingIds[m.itemId]) return;
      missingIds[m.itemId] = true;
      var it = items[itemIndex[m.itemId]];
      var text = m.question ? polite(m.question) : 'Could you please state the ' + lower(m.title) + ' in writing?';
      core.push({ id: 'q-missing-' + m.itemId, text: text, source: 'missing', sourceRef: { type: 'missing', itemId: m.itemId }, score: SEV[(it && it.severity) || m.severity] || 1, order: itemIndex[m.itemId] });
    });
    var flagIds = {};
    (res.findings || []).forEach(function (f) {
      var it = items[itemIndex[f.itemId]];
      if (!it) return;
      (it.flags || []).forEach(function (fl) {
        if (f.flags.indexOf(fl.id) < 0 || flagIds[fl.id]) return;
        flagIds[fl.id] = true;
        var text = fl.question ? polite(fl.question) : 'Could you please explain why the ' + lower(it.title) + ' term is set this way, and whether it can be changed?';
        core.push({ id: 'q-flag-' + fl.id, text: text, source: 'flag', sourceRef: { type: 'finding', findingId: f.id, itemId: f.itemId, flagId: fl.id, span: { start: f.span.start, end: f.span.end } },
          score: SEV[it.severity] || 1, order: itemIndex[f.itemId] });
      });
    });
    var seen = {};
    (ex.vague || []).forEach(function (v) {
      if (seen[v.markerId]) return;
      seen[v.markerId] = true;
      sideQs.push({ id: 'q-vague-' + v.markerId, text: v.question, source: 'vague', sourceRef: { type: 'vague', markerId: v.markerId, span: v.matchSpan }, score: 1, order: 1000 + v.matchSpan.start });
    });
    (ex.overreach || []).forEach(function (o) {
      if (seen['o-' + o.id]) return;
      seen['o-' + o.id] = true;
      sideQs.push({ id: 'q-overreach-' + o.id, text: o.question, source: 'overreach', sourceRef: { type: 'overreach', patternId: o.id, span: o.matchSpan }, score: SEV[o.severity] || 2, order: 2000 + o.matchSpan.start });
    });
    var dl = ex.deadline;
    if (dl && dl.status === 'cannot_compute' && dl.missing === 'notice_window') {
      sideQs.push({ id: 'q-deadline-notice', text: 'Could you please state in writing how much notice is needed to stop the renewal?', source: 'deadline', sourceRef: { type: 'deadline' }, score: 2, order: 3000 });
    }
    var jur = ex.jurisdiction;
    if (jur && jur.items) {
      var d = jur.items.filter(function (x) { return x.distant === true; })[0];
      if (d) sideQs.push({ id: 'q-jurisdiction', text: 'Could you please agree to a forum for disputes that is closer to where I live, or to a remote hearing?', source: 'jurisdiction', sourceRef: { type: 'jurisdiction', span: d.span }, score: 2, order: 4000 });
    }
    // Dedupe only across sources: item and flag questions are never dropped.
    var coreText = {};
    core.forEach(function (q) { coreText[q.text] = true; });
    var all = core.concat(sideQs.filter(function (q) { return !coreText[q.text]; }));
    all.sort(function (a, b) { return b.score - a.score || a.order - b.order; });
    return { all: all, screen: all.slice(0, SCREEN_MAX), counts: { missing: Object.keys(missingIds).length, flags: Object.keys(flagIds).length } };
  }
  function toPlainText(questions) {
    return questions.map(function (q, i) { return (i + 1) + '. ' + q.text; }).join('\n');
  }
  return { build: build, toPlainText: toPlainText, SCREEN_MAX: SCREEN_MAX };
});
