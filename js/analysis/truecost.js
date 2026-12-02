/* Headline vs true cost (addendum 21.4): stated figure beside the computed one, with the formula. Deterministic arithmetic over numbers
 * already extracted into findings; "cannot compute" when an input is missing, never a guess. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { numbers: require('./numbers.js'), cost: require('./cost.js') } : { numbers: root.FPX.numbers, cost: root.FPX.cost };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.truecost = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var ZERO_RE = /\b(?:0|zero)(?:\.0+)?\s*%\s*(?:interest|emi|rate)|\bno[- ]?cost\s+emi\b|\bzero[- ]?(?:cost|interest)\b/i;
  var INTRO_RE = /\b(?:introductory|teaser|promotional|initial|special)\b|\bfor\s+the\s+first\b|\bfirst\s+\d+\s+(?:months?|emis?|instal?lments?)\b/i;
  var STEP_RE = /\b(?:thereafter|after\s+(?:that|which|the\s+(?:introductory|first|teaser|promotional)|\d+\s+months?)|then\s+(?:the\s+rate|at|revert)|revert\w*|reset\w*|step[- ]?up)\b/i;
  var FIRST_N_RE = /\bfirst\s+(\d{1,3})\s+(?:months?|emis?|instal?lments?)\b/i;
  var TENURE_ADJ_RE = /\btenure\b[^.]{0,40}\b(?:extended|adjusted|increased|revised)\b|\b(?:extend|adjust|increase|revise)\w*\s+(?:the\s+)?tenure\b|\bemi\b[^.]{0,30}\bremain\w*\s+(?:unchanged|same|constant)\b/i;
  var CREDIT = ['loan', 'card_emi'];
  function rs(paise) { return deps.numbers.formatMoney(Math.round(paise / 100) * 100); }
  function pct(x) { return (Math.round(x * 100) / 100).toFixed(2) + '%'; }
  function findRef(findings, key, itemIds) {
    for (var i = 0; i < findings.length; i++) {
      if (itemIds && itemIds.indexOf(findings[i].itemId) < 0) continue;
      var nums = findings[i].numbers;
      for (var j = 0; j < nums.length; j++) {
        if (nums[j].key === key && !nums[j].ambiguous && nums[j].value !== null) return { ref: nums[j], finding: findings[i] };
      }
    }
    return null;
  }
  function hasItem(findings, id) { return findings.some(function (f) { return f.itemId === id; }); }
  function cannot(id, title, reason, inputs) { return { id: id, title: title, status: 'cannot_compute', reason: reason, headline: null, formula: '', steps: [], inputs: inputs || [] }; }
  function ok(id, title, headline, formula, steps, inputs, extra) {
    return Object.assign({ id: id, title: title, status: 'ok', reason: null, headline: headline, formula: formula, steps: steps || [], inputs: inputs || [] }, extra || {});
  }
  function inp(label, text, ref) { return { label: label, text: text, span: ref && ref.span ? { start: ref.span.start, end: ref.span.end } : null }; }
  // Effective annual rate of a payment list: solves Q = sum flows[k] / (1 + i)^(k + 1) for the monthly rate i by bisection.
  function solveFlows(Q, flows) {
    var total = flows.reduce(function (s, x) { return s + x; }, 0);
    if (Math.abs(total - Q) < 0.01) return { i: 0 };
    if (total < Q) return { error: 'payments do not exceed amount received' };
    function f(i) { var pv = 0; for (var k = 0; k < flows.length; k++) pv += flows[k] / Math.pow(1 + i, k + 1); return pv - Q; }
    var lo = 1e-9;
    var hi = 1.0;
    if (!(f(lo) > 0)) return { error: 'payments do not exceed amount received' };
    if (!(f(hi) < 0)) return { error: 'rate above 100 percent per month' };
    for (var n = 0; n < 200 && hi - lo >= 1e-12; n++) { var mid = (lo + hi) / 2; if (f(mid) > 0) lo = mid; else hi = mid; }
    return { i: (lo + hi) / 2 };
  }
  // Month-by-month payment list for a teaser rate t% for N months, then y% on the outstanding balance for the remaining n - N months.
  function teaserSchedule(P, n, N, t, y) {
    var C = deps.cost;
    var e1 = C.annuity(P, n, t / 1200);
    var bal = C.outstanding(P, n, t, N);
    var e2 = C.annuity(bal, n - N, y / 1200);
    var flows = [];
    for (var k = 0; k < n; k++) flows.push(k < N ? e1 : e2);
    return { flows: flows, emiBefore: e1, emiAfter: e2, balance: bal };
  }
  function creditCards(res) {
    var findings = res.findings || [];
    var clauses = res.clauses || [];
    var text = res.text;
    var out = [];
    var effective = (res.costs || []).filter(function (c) { return c.id === 'credit.effective_rate'; })[0] || null;
    // ---- stated vs true rate ----
    var rate = findRef(findings, 'stated_rate_pct', ['stated_interest_rate', 'apr_effective_rate']);
    var zeroClause = null;
    clauses.forEach(function (c) { if (!zeroClause && ZERO_RE.test(text.slice(c.start, c.end))) zeroClause = c; });
    var title = 'Stated rate vs true rate';
    var printed = (res.costs || []).filter(function (c) { return c.id === 'credit.printed_rate' && c.status === 'ok'; })[0] || null;
    if (printed && (!effective || effective.status !== 'ok')) {
      // The document prints a monthly or annual rate but not enough to solve a rate from the payments: show the printed rate and what it compounds to.
      var d = printed.details;
      var ann = d.printedAnnual !== null && d.printedAnnual !== undefined ? d.printedAnnual : d.nominal;
      var phead = 'Stated: ' + (Math.round(d.monthly * 100) / 100) + '% a month (' + (Math.round(ann * 100) / 100) + '% a year' + (d.printedAnnual !== null && d.printedAnnual !== undefined ? ' as printed' : ', 12 x the monthly rate') +
        '). True: ' + pct(d.ear) + ' a year once interest on interest is counted.';
      out.push(ok('truecost.rate', title, phead, printed.formula, printed.steps.slice(), [inp('Monthly rate', (Math.round(d.monthly * 100) / 100) + '%', null)],
        { statedPct: d.monthly, truePct: d.ear, printed: true }));
    } else if (!rate && !zeroClause) out.push(cannot('truecost.rate', title, 'No stated interest rate or "0% / no cost EMI" wording was found.'));
    else if (!effective || effective.status !== 'ok') out.push(cannot('truecost.rate', title, 'True rate cannot be computed: ' + (effective && effective.reason ? effective.reason : 'the cost calculator did not run'),
      rate ? [inp('Stated rate', rate.ref.value + '%', rate.ref)] : []));
    else {
      var stated = zeroClause && !rate ? '0%' : rate.ref.value + '%';
      var up = effective.details ? effective.details.upfront : 0;
      var why = up > 0 ? 'once the ' + rs(Math.round(up * 100)) + ' of upfront charges is counted' : 'once every payment is counted';
      var head = 'Stated: ' + stated + '. True: ' + pct(effective.value) + ' a year ' + why + '.';
      out.push(ok('truecost.rate', title, head, effective.formula, effective.steps.slice(), rate ? [inp('Stated rate', rate.ref.value + '%', rate.ref)] : [],
        { statedPct: zeroClause && !rate ? 0 : rate.ref.value, truePct: effective.value }));
    }
    // ---- teaser rate step-up ----
    var tc = null;
    clauses.forEach(function (c) {
      if (tc) return;
      var ct = text.slice(c.start, c.end);
      if (INTRO_RE.test(ct) && STEP_RE.test(ct)) {
        var ps = deps.numbers.extractAll(text).filter(function (r) { return r.kind === 'percent' && r.start >= c.start && r.end <= c.end && r.value !== null; });
        if (ps.length >= 2) tc = { clause: c, percents: ps };
      }
    });
    if (tc) {
      var ct2 = text.slice(tc.clause.start, tc.clause.end);
      var t = tc.percents[0];
      var yv = tc.percents[1];
      var tt = 'Introductory rate step-up';
      var adj = TENURE_ADJ_RE.test(ct2) || clauses.some(function (c) { return TENURE_ADJ_RE.test(text.slice(c.start, c.end)); });
      var fm = FIRST_N_RE.exec(ct2);
      var P = findRef(findings, 'principal', ['loan_terms', 'emi_terms']);
      var n = findRef(findings, 'tenure_months', ['loan_terms', 'emi_terms']);
      var inputs = [inp('Introductory rate', t.value + '%', null), inp('Rate afterwards', yv.value + '%', null)];
      inputs[0].span = { start: t.start, end: t.end };
      inputs[1].span = { start: yv.start, end: yv.end };
      if (adj) out.push(cannot('truecost.teaser', tt, 'cannot compute: the document changes the tenure instead of the EMI', inputs));
      else if (!fm) out.push(cannot('truecost.teaser', tt, 'The number of introductory months could not be read.', inputs));
      else if (!P || !n) out.push(cannot('truecost.teaser', tt, 'Needs the amount financed and the tenure; ' + (!P ? 'amount financed' : 'tenure') + ' not found.', inputs));
      else {
        var N = parseInt(fm[1], 10);
        var Pr = P.ref.value / 100;
        if (!(N >= 1 && N < n.ref.value)) out.push(cannot('truecost.teaser', tt, 'The introductory period is not shorter than the tenure.', inputs));
        else {
          var sch = teaserSchedule(Pr, n.ref.value, N, t.value, yv.value);
          var total = sch.flows.reduce(function (s, x) { return s + x; }, 0);
          var upf = effective && effective.status === 'ok' && effective.details ? effective.details.upfront : 0;
          var sol = solveFlows(Pr - upf, sch.flows);
          inputs.push(inp('Amount financed', rs(P.ref.value), P.ref), inp('Tenure', n.ref.value + ' months', n.ref), inp('Introductory months', String(N), null));
          if (sol.error) out.push(cannot('truecost.teaser', tt, 'cannot compute: ' + sol.error, inputs));
          else {
            var ear = (Math.pow(1 + sol.i, 12) - 1) * 100;
            out.push(ok('truecost.teaser', tt,
              'EMI is ' + rs(Math.round(sch.emiBefore * 100)) + ' for ' + N + ' months, then ' + rs(Math.round(sch.emiAfter * 100)) + '. Total interest ' + rs(Math.round((total - Pr) * 100)) +
              '. True rate over the whole tenure: ' + pct(ear) + ' a year.',
              'EMI1 = P x i1 x (1 + i1)^n / ((1 + i1)^n - 1) with i1 = ' + t.value + '/1200; after ' + N + ' months EMI2 is recomputed on the outstanding balance ' + rs(Math.round(sch.balance * 100)) +
              ' at i2 = ' + yv.value + '/1200 for ' + (n.ref.value - N) + ' months; true rate = (1 + i)^12 - 1 where i solves amount received = sum of payments / (1 + i)^k',
              ['This assumes the EMI is recalculated when the rate changes, as most agreements state; check yours.'], inputs,
              { emiBefore: sch.emiBefore, emiAfter: sch.emiAfter, totalInterest: total - Pr, truePct: ear, months: N }));
          }
        }
      }
    }
    // ---- card annual fee ----
    var af = findRef(findings, 'annual_fee_amount', ['annual_fee']);
    if (res.docType && res.docType.type === 'card_emi' && af) {
      out.push(ok('truecost.annual_fee', 'Annual fee', rs(af.ref.value) + ' a year on top of purchases.', 'Annual fee as stated in the document', [], [inp('Annual fee', rs(af.ref.value), af.ref)]));
    }
    return out;
  }
  function rentalCard(res) {
    var findings = res.findings || [];
    var title = 'Stated rent vs monthly cost';
    var rent = findRef(findings, 'rent_monthly', ['rent_amount']);
    if (!rent) return [cannot('truecost.rent', title, 'Needs the monthly rent; not found in the document.')];
    var inputs = [inp('Monthly rent', rs(rent.ref.value), rent.ref)];
    var mFinding = findings.filter(function (f) { return f.itemId === 'maintenance_charges'; });
    var m = findRef(findings, 'maintenance_monthly', ['maintenance_charges']);
    if (mFinding.length && !m) return [cannot('truecost.rent', title, 'The document mentions maintenance but gives no monthly amount, so the monthly cost cannot be computed.', inputs)];
    if (!m) {
      return [ok('truecost.rent', title, 'Stated rent: ' + rs(rent.ref.value) + '. No maintenance charge was found, so the monthly cost on the stated figures is ' + rs(rent.ref.value) + '.',
        'monthly cost = rent', ['Ask whether maintenance, water and society charges are included in the rent.'], inputs, { rent: rent.ref.value, monthly: rent.ref.value })];
    }
    inputs.push(inp('Monthly maintenance', rs(m.ref.value), m.ref));
    var total = rent.ref.value + m.ref.value;
    return [ok('truecost.rent', title, 'Stated rent: ' + rs(rent.ref.value) + '. Monthly cost with maintenance: ' + rs(total) + '.',
      'monthly cost = rent + maintenance = ' + rs(rent.ref.value) + ' + ' + rs(m.ref.value) + ' = ' + rs(total),
      ['One-time non-refundable charges are not spread over the term.'], inputs, { rent: rent.ref.value, maintenance: m.ref.value, monthly: total })];
  }
  // Checklist extras: teaser step-ups, maintenance, late fees and the annual fee, each found or not found.
  function extras(res, cards) {
    var findings = res.findings || [];
    var type = res.docType && res.docType.type;
    var list = [];
    function add(id, label, found, text) { list.push({ id: id, label: label, found: found, text: found ? text : 'Not found in the document. Ask about it before you sign.' }); }
    if (CREDIT.indexOf(type) >= 0) {
      var teaser = cards.some(function (c) { return c.id === 'truecost.teaser'; });
      add('teaser_rate', 'Introductory rate that steps up', teaser, 'The document gives a low rate for a while and a different rate after it.');
      var lf = findRef(findings, 'late_fee_amount', ['late_fee']);
      add('late_fee', 'Late fee', hasItem(findings, 'late_fee'), lf ? 'Late fee of ' + rs(lf.ref.value) + ' per late payment.' : 'A late fee is mentioned; the amount is not clear.');
      if (type === 'card_emi') add('annual_fee', 'Annual fee', hasItem(findings, 'annual_fee'), 'An annual fee is mentioned.');
    }
    if (type === 'rental') {
      add('maintenance_charges', 'Maintenance charges', hasItem(findings, 'maintenance_charges'), 'Maintenance is charged on top of the rent.');
      var lf2 = findRef(findings, 'late_fee_amount', ['late_fee']);
      add('late_fee', 'Late fee', hasItem(findings, 'late_fee'), lf2 ? 'Late fee of ' + rs(lf2.ref.value) + ' per late payment.' : 'A late fee is mentioned; the amount is not clear.');
    }
    return list;
  }
  function analyse(res) {
    var type = res.docType && res.docType.type;
    var cards = [];
    if (CREDIT.indexOf(type) >= 0) cards = creditCards(res);
    else if (type === 'rental') cards = rentalCard(res);
    return { cards: cards, extras: extras(res, cards) };
  }
  return { analyse: analyse, solveFlows: solveFlows, teaserSchedule: teaserSchedule };
});
