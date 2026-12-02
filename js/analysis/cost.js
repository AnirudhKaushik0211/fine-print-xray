/* Cost calculators (design 10). Integer paise for money; a calculator returns cannot_compute with a reason, never a guess. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { numbers: require('./numbers.js') } : { numbers: root.FPX.numbers };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.cost = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var DEFAULT_USER = { month: 6, claim: 100000 };
  function rs(paise) { return deps.numbers.formatMoney(Math.round(paise / 100) * 100); }
  function pct2(x) { return (Math.round(x * 100) / 100).toFixed(2) + '%'; }
  // ---- user input validation: invalid input keeps the previous value and reports a message ----
  function validateUser(input, prev) {
    var cur = Object.assign({}, DEFAULT_USER, prev || {});
    var errors = {};
    var inp = input || {};
    if (inp.month !== undefined) {
      if (Number.isInteger(inp.month) && inp.month >= 1 && inp.month <= 120) cur.month = inp.month;
      else errors.month = 'Month must be a whole number from 1 to 120.';
    }
    if (inp.claim !== undefined) {
      if (Number.isInteger(inp.claim) && inp.claim >= 1 && inp.claim <= 1000000000) cur.claim = inp.claim;
      else errors.claim = 'Claim must be a whole number of rupees from 1 to 1,000,000,000.';
    }
    return { values: cur, errors: errors };
  }
  // ---- lookups over findings ----
  function inItems(f, itemIds) { return !itemIds || itemIds.indexOf(f.itemId) >= 0; }
  function findRef(findings, key, itemIds) {
    var fallback = null;
    for (var i = 0; i < findings.length; i++) {
      if (!inItems(findings[i], itemIds)) continue;
      var nums = findings[i].numbers;
      for (var j = 0; j < nums.length; j++) {
        if (nums[j].key !== key) continue;
        if (!nums[j].ambiguous && nums[j].value !== null) return { ref: nums[j], finding: findings[i] };
        if (!fallback) fallback = { ref: nums[j], finding: findings[i] };
      }
    }
    return fallback;
  }
  // Fact merged over findings of the named items: a value, 'conflict', or undefined.
  function factOf(findings, itemIds, name) {
    var val;
    findings.forEach(function (f) {
      if (!inItems(f, itemIds) || !Object.prototype.hasOwnProperty.call(f.facts || {}, name)) return;
      var v = f.facts[name];
      if (val === undefined) val = v;
      else if (val !== v) val = 'conflict';
    });
    return val;
  }
  function Run(id, title, unit, ctx) { this.id = id; this.title = title; this.unit = unit; this.ctx = ctx; this.inputs = []; this.steps = []; }
  Run.prototype.need = function (key, label, itemIds, itemTitle, opts) {
    var o = opts || {};
    var hit = findRef(this.ctx.findings, key, itemIds);
    if (!hit) return { ok: false, reason: 'Needs ' + label + '; not found in ' + itemTitle };
    if (hit.ref.ambiguous) return { ok: false, reason: 'Two different amounts for ' + label };
    if (hit.ref.value === null || hit.ref.value === undefined) {
      return { ok: false, reason: hit.ref.reason === 'WORDS_ONLY' ? label + ' is written only in words' : 'Needs ' + label + '; not found in ' + itemTitle };
    }
    this.inputs.push({ key: key, label: label, value: hit.ref.value, findingId: hit.finding.id, numberRefId: hit.ref.id });
    return { ok: true, value: hit.ref.value, ref: hit.ref, finding: hit.finding };
  };
  Run.prototype.optional = function (key, label, itemIds) {
    var hit = findRef(this.ctx.findings, key, itemIds);
    if (!hit || hit.ref.ambiguous || hit.ref.value === null) return hit && hit.ref.ambiguous ? { ok: false, ambiguous: true, reason: 'Two different amounts for ' + label } : null;
    this.inputs.push({ key: key, label: label, value: hit.ref.value, findingId: hit.finding.id, numberRefId: hit.ref.id });
    return { ok: true, value: hit.ref.value, ref: hit.ref, finding: hit.finding };
  };
  Run.prototype.cannot = function (reason) {
    return { id: this.id, title: this.title, status: 'cannot_compute', unit: this.unit, formula: '', steps: this.steps, inputs: this.inputs, reason: reason };
  };
  Run.prototype.ok = function (value, formula, extra) {
    return Object.assign({ id: this.id, title: this.title, status: 'ok', value: value, unit: this.unit, formula: formula, steps: this.steps, inputs: this.inputs }, extra || {});
  };
  function monthsNote(ref, label) { return ref.converted ? label + ' = ' + ref.original + ' (at 30 days per month) = ' + ref.value + ' months' : null; }

  // ---------------- rental ----------------
  var PENALTY_ITEMS = ['early_exit_cost', 'penalties_forfeiture'];
  function earlyExit(ctx) {
    var r = new Run('rental.early_exit', 'Cost of leaving early (estimate)', 'paise', ctx);
    var m = ctx.user.month;
    var rent = r.need('rent_monthly', 'monthly rent', ['rent_amount'], 'Rent amount');
    if (!rent.ok) return r.cannot(rent.reason);
    var L = r.need('lock_in_months', 'lock-in period', ['lock_in'], 'Lock-in period');
    if (!L.ok) return r.cannot(L.reason);
    if (m >= L.value) {
      r.steps.push('Month ' + m + ' is after the lock-in of ' + L.value + ' months, so no early-exit cost applies.');
      return r.ok(0, 'exit cost = 0 (month ' + m + ' is after the lock-in)');
    }
    var kind = factOf(ctx.findings, PENALTY_ITEMS, 'penaltyKind');
    var syms = [];
    var nums = [];
    var total = 0;
    var P;
    if (kind === undefined || kind === 'conflict') return r.cannot('Penalty basis not stated');
    if (kind === 'fixed') {
      P = r.need('exit_penalty_amount', 'fixed penalty amount', PENALTY_ITEMS, 'Cost of leaving early');
      if (!P.ok) return r.cannot(P.reason);
      syms.push('penalty'); nums.push(rs(P.value)); total += P.value;
    } else if (kind === 'multiple') {
      P = r.need('exit_penalty_multiple', 'penalty in months of rent', PENALTY_ITEMS, 'Cost of leaving early');
      if (!P.ok) return r.cannot(P.reason);
      var amt = Math.round(P.value * rent.value);
      syms.push('K x rent'); nums.push(P.value + ' x ' + rs(rent.value)); total += amt;
    } else {
      var rem = L.value - m;
      syms.push('(L - m) x rent'); nums.push('(' + L.value + ' - ' + m + ') x ' + rs(rent.value)); total += rem * rent.value;
    }
    var forfeit = factOf(ctx.findings, ['security_deposit', 'penalties_forfeiture', 'early_exit_cost'], 'forfeitDeposit');
    if (forfeit === true) {
      var dep = r.optional('deposit_amount', 'deposit amount', ['security_deposit']);
      var depAmt = null;
      if (dep && dep.ok) depAmt = dep.value;
      else {
        var mult = r.optional('deposit_multiple', 'deposit in months of rent', ['security_deposit']);
        if (mult && mult.ok) depAmt = Math.round(mult.value * rent.value);
      }
      if (depAmt === null) return r.cannot('Deposit amount not stated');
      syms.push('deposit'); nums.push(rs(depAmt)); total += depAmt;
      r.steps.push('The deposit is forfeited, so it is added.');
    }
    var lieu = factOf(ctx.findings, ['notice_period', 'early_exit_cost'], 'inLieuOfNotice');
    if (lieu === true) {
      var N = r.optional('notice_months', 'notice period', ['notice_period', 'early_exit_cost']);
      if (!N || !N.ok) return r.cannot('Notice period not stated');
      syms.push('N x rent'); nums.push(N.value + ' x ' + rs(rent.value)); total += Math.round(N.value * rent.value);
      var note = monthsNote(N.ref, 'N');
      if (note) r.steps.push(note);
    }
    r.steps.push('Month of leaving m = ' + m + ' (change it to test another month).');
    return r.ok(total, 'exit cost = ' + syms.join(' + ') + ' = ' + nums.join(' + ') + ' = ' + rs(total));
  }
  function rentProjection(ctx) {
    var r = new Run('rental.rent_projection', 'Rent over 36 months', 'paise', ctx);
    var rent = r.need('rent_monthly', 'monthly rent', ['rent_amount'], 'Rent amount');
    if (!rent.ok) return r.cannot(rent.reason);
    var e = r.need('escalation_pct', 'yearly rent increase', ['rent_escalation'], 'Rent escalation');
    if (!e.ok) return r.cannot(e.reason);
    var iv = r.optional('escalation_interval_months', 'increase interval', ['rent_escalation']);
    var I = iv && iv.ok && iv.value >= 1 ? iv.value : 12;
    var total = 0;
    var at = {};
    for (var k = 1; k <= 36; k++) {
      var mr = Math.round(rent.value * Math.pow(1 + e.value / 100, Math.floor((k - 1) / I)));
      total += mr;
      at[k] = mr;
    }
    r.steps.push('Rent at month 1: ' + rs(at[1]));
    r.steps.push('Rent at month 13: ' + rs(at[13]));
    r.steps.push('Rent at month 25: ' + rs(at[25]));
    return r.ok(total, 'total = sum over 36 months of rent x (1 + ' + e.value + '/100)^floor((month - 1) / ' + I + ') = ' + rs(total),
      { details: { month1: at[1], month13: at[13], month25: at[25], intervalMonths: I } });
  }
  function depositLocked(ctx) {
    var r = new Run('rental.deposit_locked', 'Money locked in the deposit', 'paise', ctx);
    var d = r.optional('deposit_amount', 'deposit amount', ['security_deposit']);
    if (d && d.ok) return r.ok(d.value, 'deposit = ' + rs(d.value));
    if (d && d.ambiguous) return r.cannot(d.reason);
    var mult = r.optional('deposit_multiple', 'deposit in months of rent', ['security_deposit']);
    if (mult && mult.ok) {
      var rent = r.need('rent_monthly', 'monthly rent', ['rent_amount'], 'Rent amount');
      if (!rent.ok) return r.cannot(rent.reason);
      var v = Math.round(mult.value * rent.value);
      return r.ok(v, 'deposit = ' + mult.value + ' x ' + rs(rent.value) + ' = ' + rs(v));
    }
    return r.cannot('Needs deposit amount; not found in Security deposit');
  }

  // ---------------- employment ----------------
  function noticeBuyout(ctx) {
    var r = new Run('employment.notice_buyout', 'Notice buy-out (estimate using CTC / 12; check which salary component the clause uses)', 'paise', ctx);
    if (factOf(ctx.findings, ['notice_period'], 'inLieuOfNotice') !== true) return r.cannot('The document does not say notice can be bought out');
    var N = r.need('notice_duration', 'notice period', ['notice_period'], 'Notice period');
    if (!N.ok) return r.cannot(N.reason);
    var ctc = findRef(ctx.findings, 'ctc_annual', ['ctc_amount']);
    if (!ctc) return r.cannot('CTC is not stated as an annual figure');
    var c = r.need('ctc_annual', 'annual CTC', ['ctc_amount'], 'Compensation (CTC)');
    if (!c.ok) return r.cannot(c.reason);
    var note = monthsNote(N.ref, 'N');
    if (note) r.steps.push(note);
    var v = Math.round(N.value * c.value / 12);
    return r.ok(v, 'buy-out = N x CTC / 12 = ' + N.value + ' x ' + rs(c.value) + ' / 12 = ' + rs(v));
  }
  function clawbackExposure(ctx) {
    var r = new Run('employment.clawback_exposure', 'Clawback exposure if you leave early', 'paise', ctx);
    var m = ctx.user.month;
    var pairs = [['joining_bonus_amount', 'joining_bonus_clawback_months', 'joining bonus', 'joining_bonus_clawback', 'Joining bonus clawback'],
      ['relocation_amount', 'relocation_clawback_months', 'relocation amount', 'relocation_clawback', 'Relocation clawback']];
    var total = 0;
    var any = false;
    for (var i = 0; i < pairs.length; i++) {
      var p = pairs[i];
      var amt = findRef(ctx.findings, p[0], [p[3]]);
      if (!amt) continue;
      any = true;
      var a = r.need(p[0], p[2] + ' amount', [p[3]], p[4]);
      if (!a.ok) return r.cannot(a.reason);
      var per = r.need(p[1], p[2] + ' clawback period', [p[3]], p[4]);
      if (!per.ok) return r.cannot(per.reason);
      if (per.value > m) { total += a.value; r.steps.push(p[2] + ': ' + rs(a.value) + ' is repayable because the clawback period (' + per.value + ' months) is longer than month ' + m + '.'); }
      else r.steps.push(p[2] + ': not repayable at month ' + m + ' (period ' + per.value + ' months).');
    }
    if (!any) return r.cannot('No joining bonus or relocation clawback amount found');
    return r.ok(total, 'exposure at month ' + m + ' = ' + rs(total));
  }

  // ---------------- credit ----------------
  var CREDIT_TERMS = ['loan_terms', 'emi_terms'];
  var CREDIT_RATE = ['apr_effective_rate', 'stated_interest_rate'];
  // Solves Q = sum E / (1+i)^k for the monthly rate i by bisection. Amounts in rupees (floats). Returns { i } or { error }.
  function solveRate(Q, E, n, advance) {
    var total = n * E;
    if (Math.abs(total - Q) < 0.01) return { i: 0 };
    function f(i) {
      var pv = E * (1 - Math.pow(1 + i, -n)) / i;
      return (advance ? pv * (1 + i) : pv) - Q;
    }
    if (total < Q) return { error: 'payments do not exceed amount received' };
    var lo = 1e-9;
    var hi = 1.0;
    if (!(f(lo) > 0)) return { error: 'payments do not exceed amount received' };
    if (!(f(hi) < 0)) return { error: 'rate above 100 percent per month' };
    for (var k = 0; k < 200 && hi - lo >= 1e-12; k++) {
      var mid = (lo + hi) / 2;
      if (f(mid) > 0) lo = mid; else hi = mid;
    }
    return { i: (lo + hi) / 2 };
  }
  function annuity(P, n, i) { return i === 0 ? P / n : P * i * Math.pow(1 + i, n) / (Math.pow(1 + i, n) - 1); }
  function rateMethod(ctx, rateRef) {
    var f = factOf(ctx.findings, CREDIT_RATE.concat(CREDIT_TERMS), 'rateMethod');
    if (f === 'flat' || f === 'reducing') return f;
    if (f === 'conflict') return 'conflict';
    return rateRef && rateRef.method && rateRef.method !== 'unspecified' ? rateRef.method : 'unspecified';
  }
  function effectiveRate(ctx) {
    var r = new Run('credit.effective_rate', 'Effective annual rate', 'percent', ctx);
    var P = r.need('principal', 'amount financed', CREDIT_TERMS, 'Loan terms');
    if (!P.ok) return r.cannot(P.reason);
    var n = r.need('tenure_months', 'tenure', CREDIT_TERMS, 'Loan terms');
    if (!n.ok) return r.cannot(n.reason);
    var Pr = P.value / 100;
    var E;
    var derived = false;
    var emi = findRef(ctx.findings, 'emi_amount', CREDIT_TERMS);
    if (emi) {
      var e = r.need('emi_amount', 'EMI', CREDIT_TERMS, 'Loan terms');
      if (!e.ok) return r.cannot(e.reason);
      E = e.value / 100;
    } else {
      var rr = r.need('stated_rate_pct', 'stated annual rate', CREDIT_RATE, 'Interest rate');
      if (!rr.ok) return r.cannot('Needs the EMI or a stated annual rate; neither was found');
      var method = rateMethod(ctx, rr.ref);
      if (method === 'conflict' || method === 'unspecified') return r.cannot('Rate method (flat or reducing balance) is not stated');
      if (method === 'flat') E = Pr * (1 + (rr.value / 100) * (n.value / 12)) / n.value;
      else E = rr.value === 0 ? Pr / n.value : annuity(Pr, n.value, rr.value / 1200);
      derived = true;
      r.steps.push('EMI derived, not stated: ' + rs(Math.round(E * 100)) + ' (' + method + ' rate ' + rr.value + '%).');
    }
    // Upfront charges that reduce what the borrower really gets.
    var U = 0;
    var feeItem = ctx.findings.filter(function (f) { return f.itemId === 'processing_fee'; });
    if (feeItem.length) {
      var fa = r.optional('processing_fee_amount', 'processing fee', ['processing_fee']);
      // A fee quoted per day (or per month) is a running charge, not the one-time upfront fee this formula needs.
      if (fa && fa.ok && fa.ref && (fa.ref.basis === 'daily' || fa.ref.basis === 'monthly' || fa.ref.basis === 'annual')) return r.cannot('The processing fee is quoted per ' + (fa.ref.basis === 'daily' ? 'day' : fa.ref.basis === 'monthly' ? 'month' : 'year') + ', not as a one-time amount');
      var fp = fa && fa.ok ? null : r.optional('processing_fee_pct', 'processing fee percentage', ['processing_fee']);
      var fee = null;
      if (fa && fa.ok) fee = fa.value / 100;
      else if (fp && fp.ok) fee = Pr * fp.value / 100;
      if (fee === null) return r.cannot('Processing fee amount not stated');
      var g = r.optional('fee_gst_pct', 'GST on fee', ['processing_fee']);
      if (g && g.ok) { fee = fee * (1 + g.value / 100); r.steps.push('GST of ' + g.value + '% on the fee is included.'); }
      else r.steps.push('No GST on the fee is stated, so none is added.');
      U += fee;
    }
    var insItem = ctx.findings.filter(function (f) { return f.itemId === 'bundled_insurance'; });
    if (insItem.length) {
      var ins = r.optional('insurance_premium_amount', 'insurance premium', ['bundled_insurance']);
      if (!ins || !ins.ok) return r.cannot('Bundled insurance premium not stated');
      U += ins.value / 100;
    }
    var Q = Pr - U;
    if (!(Q > 0)) return r.cannot('Upfront charges are not smaller than the amount financed');
    var advance = factOf(ctx.findings, CREDIT_TERMS, 'emiInAdvance') === true;
    var sol = solveRate(Q, E, n.value, advance);
    if (sol.error) return r.cannot('Cannot compute: ' + sol.error);
    var i = sol.i;
    var nominal = 12 * i;
    var ear = Math.pow(1 + i, 12) - 1;
    r.steps.push('Amount received Q = P - upfront charges = ' + rs(Math.round(Pr * 100)) + ' - ' + rs(Math.round(U * 100)) + ' = ' + rs(Math.round(Q * 100)));
    r.steps.push('Monthly rate i solves Q = sum of E / (1 + i)^k over ' + n.value + ' payments' + (advance ? ' (first EMI in advance)' : '') + ': i = ' + (i * 100).toFixed(4) + '%');
    r.steps.push('Nominal annual rate = 12 x i = ' + pct2(nominal * 100));
    return r.ok(ear * 100, 'EAR = (1 + i)^12 - 1 = ' + pct2(ear * 100) + ' with E = ' + rs(Math.round(E * 100)) + (derived ? ' (derived)' : ''),
      { details: { i: i, nominal: nominal, ear: ear, emi: E, upfront: U, received: Q, advance: advance, derivedEmi: derived } });
  }
  // ---- the rate the document prints (field-test fix B4) ----
  // Card and loan documents often print "3.75% per month [45% per annum]" without an amount and a tenure to solve a rate from. The printed rate is
  // then shown with its annual equivalent and its compounded annual rate. Penal, late, cash-advance and other special rates are not the base rate.
  var RATE_CTX_RE = /(?:finance|interest|service)\s+charges?|interest\s+rate|rate\s+of\s+(?:interest|finance)|effective\s+rate/i;
  var RATE_EXCL_RE = /\b(?:late|overdue|penal|default|revised|delayed|cash|advance|processing|bounce|foreclos\w*|prepay\w*|waiv\w*|reversal)\b/i;
  var UPTO_RE = /\bup\s?to\s*$/i;
  function printedRates(text) {
    var out = { monthly: [], annual: [] };
    if (typeof text !== 'string' || !text) return out;
    deps.numbers.extractPercent(text).forEach(function (p) {
      if ((p.basis !== 'monthly' && p.basis !== 'annual') || !(p.value > 0)) return;
      if (p.basis === 'monthly' && p.value > 20) return;
      if (p.basis === 'annual' && p.value > 240) return;
      var ctx = text.slice(Math.max(0, p.start - 130), p.start);
      if (!RATE_CTX_RE.test(ctx) || RATE_EXCL_RE.test(ctx.slice(-70))) return;
      out[p.basis].push({ value: p.value, start: p.start, end: p.end, upto: UPTO_RE.test(ctx.slice(-12)) });
    });
    return out;
  }
  function printedRate(ctx) {
    var pr = printedRates(ctx.text);
    if (!pr.monthly.length && !pr.annual.length) return null;
    var r = new Run('credit.printed_rate', 'Rate printed in the document, as an annual cost', 'percent', ctx);
    var m = null;
    var a = null;
    var multi = false;
    if (pr.monthly.length) {
      m = pr.monthly[0];
      multi = pr.monthly.some(function (x) { return x.value !== m.value; });
      var after = pr.annual.filter(function (x) { return x.start >= m.end && x.start - m.end <= 80; })[0];
      a = after || null;
    } else {
      a = pr.annual[0];
      multi = pr.annual.some(function (x) { return x.value !== a.value; });
    }
    var mv = m ? m.value : a.value / 12;
    var nominal = m ? 12 * m.value : a.value;
    var ear = (Math.pow(1 + mv / 100, 12) - 1) * 100;
    if (m) { r.inputs.push({ key: 'monthly_rate_pct', label: 'monthly rate printed', value: m.value }); r.steps.push('The document prints ' + (m.upto ? 'up to ' : '') + m.value + '% a month.'); }
    if (a) {
      r.inputs.push({ key: 'annual_rate_pct', label: 'annual rate printed', value: a.value });
      r.steps.push(m ? 'It also prints ' + a.value + '% a year' + (Math.abs(a.value - nominal) > 0.6 ? '; 12 x the monthly rate is ' + pct2(nominal) + ', so the two printed figures differ.' : ', which equals 12 x the monthly rate.')
        : 'The document prints ' + a.value + '% a year and no monthly rate, so the monthly rate is taken as ' + pct2(mv) + ' (annual / 12).');
    }
    if (m && !a) r.steps.push('Annual equivalent (12 x monthly) = ' + pct2(nominal) + '.');
    r.steps.push('Compounded over 12 months, interest on interest makes ' + pct2(ear) + ' a year. A bill paid late pays this on the unpaid balance month after month.');
    if (multi) r.steps.push('The document prints other rates as well (for example for other card types or loan products). The first rate printed is used here; check which one applies to you.');
    // Worked example when the document gives an amount (and a tenure): one month's charge, and the EMI and total interest on a reducing balance.
    var P = findRef(ctx.findings, 'principal', CREDIT_TERMS);
    var n = findRef(ctx.findings, 'tenure_months', CREDIT_TERMS);
    var Pv = P && !P.ref.ambiguous && P.ref.value ? P.ref.value / 100 : null;
    var nv = n && !n.ref.ambiguous && n.ref.value ? n.ref.value : null;
    if (Pv) {
      r.inputs.push({ key: 'principal', label: 'amount financed', value: P.ref.value, findingId: P.finding.id, numberRefId: P.ref.id });
      r.steps.push('Example: one month of charges on ' + rs(Math.round(Pv * 100)) + ' at ' + mv + '% is ' + rs(Math.round(Pv * mv)) + '.');
      if (nv) {
        r.inputs.push({ key: 'tenure_months', label: 'tenure', value: nv, findingId: n.finding.id, numberRefId: n.ref.id });
        var E = annuity(Pv, nv, mv / 100);
        r.steps.push('Example: repaid over ' + nv + ' months on a reducing balance, the EMI would be ' + rs(Math.round(E * 100)) + ' and the total interest ' + rs(Math.round((E * nv - Pv) * 100)) + '.');
      }
    } else r.steps.push('No loan amount is printed, so no rupee example is worked out. Enter the amount you plan to owe to see the cost.');
    var res = r.ok(ear, 'compounded annual rate = (1 + monthly rate)^12 - 1 = (1 + ' + mv + '/100)^12 - 1 = ' + pct2(ear), { details: { monthly: mv, nominal: nominal, ear: ear, printedAnnual: a ? a.value : null } });
    // A rate solved from the payments (credit.effective_rate) is the better headline when it exists.
    var eff = effectiveRate({ docType: ctx.docType, findings: ctx.findings, user: ctx.user });
    res.suppressHeadline = eff.status === 'ok';
    return res;
  }
  // Outstanding principal after m payments, in rupees. r is the annual percent; r = 0 uses P (n - m) / n.
  function outstanding(P, n, r, m) {
    if (r === 0) return P * (n - m) / n;
    var i = r / 1200;
    var E = annuity(P, n, i);
    var g = Math.pow(1 + i, m);
    return P * g - E * (g - 1) / i;
  }
  function prepaymentCost(ctx) {
    var r = new Run('credit.prepayment_cost', 'Cost of closing the credit early', 'paise', ctx);
    var m = ctx.user.month;
    var pc = r.need('prepayment_pct', 'prepayment charge percentage', ['prepayment_foreclosure', 'foreclosure_charges'], 'Prepayment and foreclosure');
    if (!pc.ok) return r.cannot(pc.reason);
    var P = r.need('principal', 'amount financed', CREDIT_TERMS, 'Loan terms');
    if (!P.ok) return r.cannot(P.reason);
    var n = r.need('tenure_months', 'tenure', CREDIT_TERMS, 'Loan terms');
    if (!n.ok) return r.cannot(n.reason);
    if (m >= n.value) return r.cannot('Month ' + m + ' is not before the end of the ' + n.value + '-month tenure');
    var rate = r.need('stated_rate_pct', 'stated annual rate', CREDIT_RATE, 'Interest rate');
    if (!rate.ok) return r.cannot(rate.reason);
    var Pr = P.value / 100;
    var B;
    var label;
    if (rate.value === 0) {
      B = Pr * (n.value - m) / n.value;
      label = 'outstanding principal at 0% interest = P (n - m) / n';
    } else {
      var method = rateMethod(ctx, rate.ref);
      if (method !== 'reducing') return r.cannot('Rate method not stated as reducing balance');
      var emi = findRef(ctx.findings, 'emi_amount', CREDIT_TERMS);
      var Ed = annuity(Pr, n.value, rate.value / 1200);
      if (emi && emi.ref.value !== null && !emi.ref.ambiguous && Math.abs(emi.ref.value / 100 - Ed) > 0.01 * Ed) {
        return r.cannot('Stated EMI does not match the stated reducing-balance rate');
      }
      B = outstanding(Pr, n.value, rate.value, m);
      label = 'outstanding principal B_m = P (1 + i)^m - E ((1 + i)^m - 1) / i';
    }
    if (B < 0) B = 0;
    var cost = Math.round(B * 100 * pc.value / 100);
    r.steps.push(label + ' = ' + rs(Math.round(B * 100)) + ' at month ' + m);
    return r.ok(cost, 'cost = ' + pc.value + '% x ' + rs(Math.round(B * 100)) + ' = ' + rs(cost), { details: { outstanding: Math.round(B * 100) } });
  }

  // ---------------- insurance, nda, tos ----------------
  function copayExample(ctx) {
    var r = new Run('insurance.copay_example', 'What a co-payment means on a sample claim', 'paise', ctx);
    var p = r.need('copay_pct', 'co-payment percentage', ['co_pay'], 'Co-payment');
    if (!p.ok) return r.cannot(p.reason);
    var C = ctx.user.claim;
    var v = Math.round(C * 100 * p.value / 100);
    return r.ok(v, 'you pay = ' + p.value + '% x ' + rs(C * 100) + ' = ' + rs(v));
  }
  function renewalExposure(ctx) {
    var r = new Run('renewal.exposure', 'Cost of missing the cancellation window', 'paise', ctx);
    var fee = r.need('renewal_fee_amount', 'renewal fee', ['auto_renewal'], 'Auto-renewal');
    if (!fee.ok) return r.cannot(fee.reason);
    var per = r.optional('renewal_period_months', 'renewal period', ['auto_renewal']);
    if (per && per.ok) r.steps.push('The renewal period is ' + per.value + ' months.');
    return r.ok(fee.value, 'missing the window costs ' + rs(fee.value) + (per && per.ok ? ' for the next ' + per.value + ' months' : ''));
  }

  var CALCULATORS = [
    { id: 'rental.early_exit', title: 'Cost of leaving early', docTypes: ['rental'], headline: true, inputs: [{ key: 'month', label: 'Month of leaving', source: 'user', default: 6, min: 1, max: 120 }], run: earlyExit },
    { id: 'rental.rent_projection', title: 'Rent over 36 months', docTypes: ['rental'], headline: false, inputs: [], run: rentProjection },
    { id: 'rental.deposit_locked', title: 'Money locked in the deposit', docTypes: ['rental'], headline: false, inputs: [], run: depositLocked },
    { id: 'employment.notice_buyout', title: 'Notice buy-out', docTypes: ['employment'], headline: true, inputs: [], run: noticeBuyout },
    { id: 'employment.clawback_exposure', title: 'Clawback exposure', docTypes: ['employment'], headline: true, inputs: [{ key: 'month', label: 'Month of leaving', source: 'user', default: 6, min: 1, max: 120 }], run: clawbackExposure },
    { id: 'credit.effective_rate', title: 'Effective annual rate', docTypes: ['loan', 'card_emi'], headline: true, inputs: [], run: effectiveRate },
    { id: 'credit.prepayment_cost', title: 'Cost of closing early', docTypes: ['loan', 'card_emi'], headline: true, inputs: [{ key: 'month', label: 'Month of closing', source: 'user', default: 6, min: 1, max: 120 }], run: prepaymentCost },
    { id: 'credit.printed_rate', title: 'Rate printed in the document, as an annual cost', docTypes: ['loan', 'card_emi'], headline: true, inputs: [], run: printedRate },
    { id: 'insurance.copay_example', title: 'Co-payment on a sample claim', docTypes: ['insurance'], headline: false, inputs: [{ key: 'claim', label: 'Claim amount (Rs)', source: 'user', default: 100000, min: 1, max: 1000000000 }], run: copayExample },
    { id: 'renewal.exposure', title: 'Cost of missing the cancellation window', docTypes: ['nda', 'tos'], headline: true, inputs: [], run: renewalExposure }
  ];
  // ctx: { docType, findings, user }. Returns CostResult[] for the calculators that apply to docType.
  function runAll(ctx) {
    var user = validateUser(ctx.user).values;
    return CALCULATORS.filter(function (c) { return c.docTypes.indexOf(ctx.docType) >= 0; }).map(function (c) {
      var res = c.run({ docType: ctx.docType, findings: ctx.findings, user: user, text: ctx.text });
      if (!res) return null; // a calculator that finds nothing to work from is left out, not shown as "cannot compute"
      res.headline = c.headline && !res.suppressHeadline;
      return res;
    }).filter(Boolean);
  }
  return { runAll: runAll, validateUser: validateUser, solveRate: solveRate, outstanding: outstanding, annuity: annuity, CALCULATORS: CALCULATORS, DEFAULT_USER: DEFAULT_USER };
});
