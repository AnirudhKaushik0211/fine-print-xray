/* Renewal and notice deadline (addendum 21.5). Integer calendar arithmetic, no time zones. Computes a cancel-by date only when the start
 * (or stated expiry), the term and a notice window are all present in the redacted text; otherwise it says which input is missing. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { numbers: require('./numbers.js'), dates: require('../core/dates.js') } : { numbers: root.FPX.numbers, dates: root.FPX.dates };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.deadline = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var D = deps.dates;
  var AUTO_RE = /\bauto(?:matic(?:ally)?)?[-\s]?renew\w*|\brenews?\s+automatically\b|\b(?:renewed|extended)\s+automatically\b|\bautomatically\s+(?:be\s+)?(?:renewed|extended|renews?)\b|\bdeemed\s+(?:to\s+be\s+)?renewed\b|\bshall\s+(?:be\s+)?(?:deemed\s+)?(?:renewed|extended)\s+(?:for|by)\b/i;
  var NEG_BEFORE = /\b(?:not|never|no)\b[^.]{0,25}$/i;
  var ANCHOR_RE = /\b(?:notice|before|prior\s+to|at\s+least|in\s+advance|ahead\s+of|not\s+less\s+than)\b/gi;
  var ACTION_RE = /\b(?:notice|inform\w*|intimat\w*|cancel\w*|opt(?:s|ed)?[-\s]out|writes?|requests?)\b/i;
  var NOTICE_WHEN = /\b(?:before|prior\s+to|in\s+advance|ahead\s+of|at\s+least|not\s+less\s+than)\b/i;
  var NOTICE_OF = /\b(?:expir\w*|end\s+of|renew\w*|term|lapse)\b/i;
  var TERM_KW = /\b(?:term|period|tenure|valid(?:ity)?|runs?\s+for|duration)\b/i;
  var START_KW = /(?:\bcommenc\w*|\btak(?:es?|ing)\s+effect|\beffective(?:\s+from|\s+on|\s+date)?|\bw\.e\.f\.?|\bwith\s+effect\s+from|\bstart\w*|\bbegins?|\bbeginning|\bdated)\b[^.]{0,60}$/i;
  var EXPIRY_KW = /(?:\bexpir\w*|\bvalid\s+(?:until|till|upto|up\s+to)|\bends?\s+on|\bterminates?\s+on|\buntil|\btill|\bupto)\b[^.]{0,40}$/i;
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.y + '-' + pad(d.m) + '-' + pad(d.d); }
  function span(r) { return { start: r.start, end: r.end }; }
  function clauseOf(clauses, offset) {
    for (var i = 0; i < clauses.length; i++) if (offset >= clauses[i].start && offset < clauses[i].end) return clauses[i];
    return null;
  }
  function cannot(missing, text, inputs) {
    return { status: 'cannot_compute', missing: missing, message: text, formula: '', inputs: inputs || [], cancelBy: null, endDate: null, autoRenew: null, renewsForMonths: null };
  }
  var MISSING_TEXT = {
    start_date_or_expiry: 'Cannot compute a cancel-by date: the document gives no start date and no expiry date.',
    term: 'Cannot compute a cancel-by date: the document gives a start date but no term.',
    notice_window: 'Cannot compute a cancel-by date: the document does not say how much notice is needed.',
    window_longer_than_term: 'Cannot compute a cancel-by date: the notice window is longer than the term.'
  };
  function windowOf(ref) {
    if (ref.unit === 'days') return { n: ref.value, unit: 'days' };
    if (ref.unit === 'weeks') return { n: ref.value * 7, unit: 'days' };
    if (ref.months !== null && ref.months !== undefined) return { n: ref.months, unit: 'months' };
    return null;
  }
  // res: { text, clauses, docType }. opts: { today: { y, m, d } | null }.
  function analyse(res, opts) {
    var text = res.text;
    var clauses = res.clauses || [];
    var refs = deps.numbers.extractAll(text);
    var durs = refs.filter(function (r) { return r.kind === 'duration' && r.value !== null; });
    var dates = refs.filter(function (r) { return r.kind === 'date'; });
    var today = opts && opts.today ? opts.today : null;
    // auto-renewal clause
    var auto = null;
    for (var i = 0; i < clauses.length && !auto; i++) {
      var ct = text.slice(clauses[i].start, clauses[i].end);
      var am = AUTO_RE.exec(ct);
      if (am && !NEG_BEFORE.test(ct.slice(0, am.index))) auto = { clause: clauses[i], start: clauses[i].start + am.index, end: clauses[i].start + am.index + am[0].length };
    }
    // notice window: the duration nearest the word "notice" in a clause that says before/prior to ... expiry/term
    var windowRef = null;
    var noticeClause = null;
    var best = Infinity;
    clauses.forEach(function (cl) {
      var ct = text.slice(cl.start, cl.end);
      var isAuto = !!(auto && auto.clause === cl);
      if (!(/\bnotice\b/i.test(ct) || (isAuto && ACTION_RE.test(ct))) || !NOTICE_WHEN.test(ct) || !NOTICE_OF.test(ct)) return;
      var nre = new RegExp(ANCHOR_RE.source, 'gi');
      var nm;
      var ranges = [];
      while ((nm = nre.exec(ct))) ranges.push([cl.start + nm.index, cl.start + nm.index + nm[0].length]);
      durs.forEach(function (r) {
        if (r.start < cl.start || r.end > cl.end || !windowOf(r)) return;
        var d = Infinity;
        ranges.forEach(function (g) { d = Math.min(d, Math.max(0, r.start - g[1], g[0] - r.end)); });
        var sameAsAuto = auto && auto.clause === cl ? 0 : 1;
        var score = d + sameAsAuto * 1000;
        if (d <= 60 && score < best) { best = score; windowRef = r; noticeClause = cl; }
      });
    });
    // renewal period: first month or year duration after the auto-renewal phrase that is not the notice window
    var renewRef = null;
    if (auto) {
      durs.forEach(function (r) {
        if (renewRef || r.start < auto.start || r.end > auto.clause.end || r === windowRef) return;
        if (r.unit === 'months' || r.unit === 'years') renewRef = r;
      });
    }
    // expiry and start dates
    var expiry = null;
    var start = null;
    dates.forEach(function (dt) {
      var cl = clauseOf(clauses, dt.start);
      var pre = text.slice(cl ? Math.max(cl.start, dt.start - 80) : Math.max(0, dt.start - 80), dt.start);
      if (!expiry && EXPIRY_KW.test(pre)) { expiry = dt; return; }
      if (!start && START_KW.test(pre)) start = dt;
    });
    // term: first month or year duration in a term-like clause that is neither the window nor the renewal period
    var termRef = null;
    durs.forEach(function (r) {
      if (termRef || r === windowRef || r === renewRef) return;
      if (!(r.unit === 'months' || r.unit === 'years')) return;
      var cl = clauseOf(clauses, r.start);
      if (!cl) return;
      var pre = text.slice(Math.max(cl.start, r.start - 60), r.start);
      if (TERM_KW.test(pre)) termRef = r;
    });
    var inputs = [];
    if (start) inputs.push({ key: 'start_date', label: 'Start date', span: span(start), text: D.format(start) });
    if (expiry) inputs.push({ key: 'expiry_date', label: 'Expiry date', span: span(expiry), text: D.format(expiry) });
    if (termRef) inputs.push({ key: 'term', label: 'Term', span: span(termRef), text: termRef.months + ' months' });
    if (windowRef) { var w0 = windowOf(windowRef); inputs.push({ key: 'notice_window', label: 'Notice window', span: span(windowRef), text: w0.n + ' ' + w0.unit }); }
    if (renewRef) inputs.push({ key: 'renewal_period', label: 'Renewal period', span: span(renewRef), text: renewRef.months + ' months' });
    var autoRenew = !!auto;
    if (!autoRenew && !windowRef) return { status: 'none', message: 'No renewal or notice deadline was found in this document.', inputs: inputs, autoRenew: false, cancelBy: null, endDate: null, renewsForMonths: null, formula: '', missing: null };
    if (!start && !expiry) return cannot('start_date_or_expiry', MISSING_TEXT.start_date_or_expiry, inputs);
    if (!expiry && !termRef) return cannot('term', MISSING_TEXT.term, inputs);
    if (!windowRef) return cannot('notice_window', MISSING_TEXT.notice_window, inputs);
    var win = windowOf(windowRef);
    var end;
    var source;
    var endFormula;
    if (expiry) {
      end = { y: expiry.y, m: expiry.m, d: expiry.d };
      source = 'stated_expiry';
      endFormula = 'End date = stated expiry date = ' + D.format(end);
    } else {
      var s = { y: start.y, m: start.m, d: start.d };
      end = D.addDays(D.addMonths(s, termRef.months), -1);
      source = 'start_plus_term';
      endFormula = 'End date = start + term - 1 day = ' + D.format(s) + ' + ' + termRef.months + ' months - 1 day = ' + D.format(end);
      var termDays = D.diffDays(s, end) + 1;
      var winDays = win.unit === 'days' ? win.n : D.diffDays(D.addMonths(end, -win.n), end);
      if (winDays > termDays) return cannot('window_longer_than_term', MISSING_TEXT.window_longer_than_term, inputs);
    }
    var cancelBy = win.unit === 'days' ? D.addDays(end, -win.n) : D.addMonths(end, -win.n);
    var renewMonths = autoRenew && renewRef ? renewRef.months : null;
    var passed = !!today && D.diffDays(cancelBy, today) > 0;
    var message;
    if (autoRenew) message = 'Cancel by ' + D.format(cancelBy) + ' or it renews' + (renewMonths ? ' for ' + renewMonths + ' months' : '');
    else message = 'Give notice by ' + D.format(cancelBy) + ' to end the agreement at term';
    if (passed) message += '. This date has passed';
    message += '.';
    var formula = endFormula + '; cancel-by = end date - ' + win.n + ' ' + win.unit + ' = ' + D.format(cancelBy);
    return { status: 'ok', autoRenew: autoRenew, endDate: end, cancelBy: cancelBy, renewsForMonths: renewMonths, endDateSource: source, message: message,
      formula: formula, inputs: inputs, passed: passed, missing: null, iso: { endDate: iso(end), cancelBy: iso(cancelBy) } };
  }
  return { analyse: analyse, iso: iso, MISSING_TEXT: MISSING_TEXT };
});
