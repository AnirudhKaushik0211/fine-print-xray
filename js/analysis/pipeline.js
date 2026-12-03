/* Analysis pipeline (design 7): rules stage first, model stage second, rules-only fallback. Runs on the REDACTED text R only. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? {
    segment: require('./segment.js'), numbers: require('./numbers.js'), dates: require('../core/dates.js'), rules: require('./rules.js'),
    doctype: require('./doctype.js'), match: require('./match.js'), grounding: require('./grounding.js'), missing: require('./missing.js'),
    cost: require('./cost.js'), summary: require('./summary.js'), checklist: require('./checklist.js'), ask: require('./ask.js')
  } : {
    segment: root.FPX.segment, numbers: root.FPX.numbers, dates: root.FPX.dates, rules: root.FPX.rules, doctype: root.FPX.doctype,
    match: root.FPX.match, grounding: root.FPX.grounding, missing: root.FPX.missing, cost: root.FPX.cost, summary: root.FPX.summary,
    checklist: root.FPX.checklist, ask: root.FPX.ask
  };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.pipeline = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var NEAR_DISTANCE = 60;
  function warn(code, itemId) { if (typeof console !== 'undefined' && console.warn) console.warn('[fpx]', code, itemId || ''); }
  function getText(doc) { return typeof doc === 'string' ? doc : (doc && typeof doc.text === 'string' ? doc.text : ''); }

  // ---- number selection for one item spec inside one clause ----
  function nearRanges(spec, ctext, offset) {
    if (!spec.near) return null;
    var re = new RegExp(spec.near, 'gi');
    var out = [];
    var m;
    while ((m = re.exec(ctext)) && out.length < 20) {
      out.push([offset + m.index, offset + m.index + m[0].length]);
      if (m[0].length === 0) re.lastIndex++;
    }
    return out;
  }
  function distance(ref, ranges) {
    var best = Infinity;
    ranges.forEach(function (r) {
      var d = Math.max(0, ref.start - r[1], r[0] - ref.end);
      if (d < best) best = d;
    });
    return best;
  }
  function basisOk(spec, ref) {
    if (!spec.basis || spec.basis === 'any') return true;
    if (spec.kind === 'money') return spec.basis === 'annual' ? (ref.basis === 'annual' || ref.basis === 'any') : (ref.basis === 'monthly' || ref.basis === 'any');
    if (spec.kind === 'percent') return spec.basis === 'annual' ? (ref.basis === 'annual' || ref.basis === 'unspecified') : (ref.basis === 'monthly' || ref.basis === 'unspecified');
    return true;
  }
  function toValue(spec, ref) {
    var out = { key: spec.key, kind: ref.kind, start: ref.start, end: ref.end, ambiguous: false };
    if (ref.kind === 'money') { out.value = ref.value; out.unit = 'paise'; out.basis = ref.basis; if (ref.reason) out.reason = ref.reason; }
    else if (ref.kind === 'percent') { out.value = ref.value; out.unit = 'percent'; out.basis = ref.basis; out.method = ref.method; }
    else if (ref.kind === 'duration') {
      if (spec.unit === 'months') {
        out.unit = 'months';
        if (ref.unit === 'days' || ref.unit === 'weeks') {
          var days = ref.unit === 'days' ? ref.value : ref.value * 7;
          out.value = Math.round(days / 30 * 1000) / 1000; out.converted = true; out.original = ref.value + ' ' + ref.unit;
          out.months = out.value;
        } else { out.value = ref.months; out.months = ref.months; }
      } else { out.value = ref.value; out.unit = ref.unit; out.months = ref.months; }
    } else if (ref.kind === 'multiple') { out.value = ref.value; out.unit = 'months'; out.base = ref.base; }
    else if (ref.kind === 'date') { out.value = deps.dates.toDays(ref.y, ref.m, ref.d); out.unit = 'days'; out.y = ref.y; out.m = ref.m; out.d = ref.d; }
    else { out.value = ref.value === undefined ? null : ref.value; }
    return out;
  }
  // Within one item, a ref of a kind goes only to the spec of that kind whose keyword is closest to it (so principal and EMI do not clash).
  function assignRefs(item, refs, span, ctext) {
    var specs = item.numbers || [];
    var ranges = {};
    specs.forEach(function (s) { ranges[s.key] = nearRanges(s, ctext, span.start); });
    var out = {};
    specs.forEach(function (s) { out[s.key] = []; });
    refs.forEach(function (r) {
      if (r.start < span.start || r.end > span.end) return;
      var best = {};
      specs.forEach(function (s) {
        if (s.kind !== r.kind || !ranges[s.key]) return;
        var d = distance(r, ranges[s.key]);
        if (best[s.kind] === undefined || d < best[s.kind]) best[s.kind] = d;
      });
      specs.forEach(function (s) {
        if (s.kind !== r.kind) return;
        if (ranges[s.key]) { var d = distance(r, ranges[s.key]); if (d !== best[s.kind]) return; }
        out[s.key].push(r);
      });
    });
    return out;
  }
  // soleOfKind: the item has no other number spec of this kind. Then a clause whose wording has none of the spec's keywords (a paraphrase,
  // often found by the model) still gives its number, and two different values of that kind make it ambiguous instead of guessed.
  function selectNumber(spec, refs, span, ctext, soleOfKind) {
    var ranges = nearRanges(spec, ctext, span.start);
    var fallback = !!(ranges && !ranges.length && soleOfKind);
    if (fallback) ranges = null;
    var cands = refs.filter(function (r) {
      return r.kind === spec.kind && r.start >= span.start && r.end <= span.end && basisOk(spec, r);
    }).map(function (r) { return { ref: r, d: ranges ? distance(r, ranges) : 0 }; });
    if (ranges) cands = cands.filter(function (c) { return c.d <= NEAR_DISTANCE; });
    // A final-instalment figure ("last Y") is dropped when a regular amount is present.
    if (cands.some(function (c) { return !c.ref.isLast; })) cands = cands.filter(function (c) { return !c.ref.isLast; });
    if (spec.unit === 'months') cands = cands.filter(function (c) { return c.ref.unit === 'months' || c.ref.unit === 'years' || c.ref.unit === 'days' || c.ref.unit === 'weeks'; });
    if (!cands.length) return null;
    var how = spec.pick || 'first';
    var check = fallback || (spec.ambiguityCheck === undefined ? (spec.kind === 'money' || spec.kind === 'percent') : !!spec.ambiguityCheck);
    var valued = cands.filter(function (c) { return c.ref.value !== null && c.ref.value !== undefined; });
    var chosen;
    if (how === 'first') {
      cands.sort(function (a, b) { return ranges ? (a.d - b.d || a.ref.start - b.ref.start) : a.ref.start - b.ref.start; });
      chosen = toValue(spec, cands[0].ref);
      if (check && cands.some(function (c) { return c.ref.value !== cands[0].ref.value; })) chosen.ambiguous = true;
      return chosen;
    }
    if (how === 'last') { cands.sort(function (a, b) { return a.ref.start - b.ref.start; }); return toValue(spec, cands[cands.length - 1].ref); }
    if (!valued.length) return toValue(spec, cands[0].ref);
    if (how === 'max' || how === 'min') {
      valued.sort(function (a, b) { return how === 'max' ? b.ref.value - a.ref.value : a.ref.value - b.ref.value; });
      return toValue(spec, valued[0].ref);
    }
    if (how === 'sum') {
      valued.sort(function (a, b) { return a.ref.start - b.ref.start; });
      var o = toValue(spec, valued[0].ref);
      o.value = valued.reduce(function (s, c) { return s + toValue(spec, c.ref).value; }, 0);
      o.end = valued[valued.length - 1].ref.end;
      return o;
    }
    return null;
  }
  // 6 equal monthly instalments and 12 EMIs give a tenure in months (numbers.js only reads explicit months and years).
  var INSTAL_RE = /(?<![A-Za-z\d.])(\d{1,3})\s+(?:equal\s+|equated\s+|monthly\s+|fixed\s+){0,3}(?:instal?lments?|emis|sums|payments|repayments|parts)(?![A-Za-z])/gi;
  function extractInstalments(text) {
    var out = [];
    var m;
    INSTAL_RE.lastIndex = 0;
    while ((m = INSTAL_RE.exec(text))) {
      var n = parseInt(m[1], 10);
      if (n >= 1 && n <= 600) out.push({ kind: 'duration', value: n, unit: 'months', months: n, start: m.index, end: m.index + m[0].length });
    }
    return out;
  }
  function compareValue(n) {
    if (n.value === null || n.value === undefined) return null;
    return n.kind === 'money' ? n.value / 100 : n.value;
  }
  function evalFlags(item, numbers, ctext) {
    var active = [];
    (item.flags || []).forEach(function (fl) {
      if (fl.when) {
        var n = numbers.filter(function (x) { return x.key === fl.when.key; })[0];
        var v = n && !n.ambiguous ? compareValue(n) : null;
        if (v === null) return;
        var ok = fl.when.op === '>=' ? v >= fl.when.value : fl.when.op === '>' ? v > fl.when.value : fl.when.op === '<=' ? v <= fl.when.value
          : fl.when.op === '<' ? v < fl.when.value : v === fl.when.value;
        if (ok) active.push(fl.id);
      } else if (new RegExp(fl.pattern, 'i').test(ctext)) active.push(fl.id);
    });
    return active;
  }
  // Worked examples and closure illustrations print figures that are not the contract's own (an EMI that is really the principal left when
  // an EMI plan is closed, a fee charged on an invented statement). Their amounts are not read into these keys.
  var EXAMPLE_KEYS = { emi_amount: true, annual_fee_amount: true };
  var EXAMPLE_IN_CLAUSE_RE = /\b(?:for\s+e\.?\s?g\.?|examples?|illustrat\w+|assum(?:e|es|ed|ing|ption)|EMI\s+service\s+is\s+closed|principal\s+outstanding\s+remaining)\b/i;
  var EXAMPLE_LEAD_RE = /\bexample\s*\d*\s*[\u2013\u2014:\-]/i;
  var EXAMPLE_LOOKBACK = 400;
  function inExample(text, clause) {
    if (EXAMPLE_IN_CLAUSE_RE.test(text.slice(clause.start, clause.end))) return true;
    return EXAMPLE_LEAD_RE.test(text.slice(Math.max(0, clause.start - EXAMPLE_LOOKBACK), clause.start));
  }
  function ruleConfidence(score) { return score >= 0.9 ? 'high' : score >= 0.8 ? 'medium' : 'low'; }

  // ---- quote vetting for model candidates (B5) ----
  // A model match is a similarity score, not proof that the clause is about the item. Before it is shown as a finding:
  //   1. a page header, footer or boilerplate line is never a finding;
  //   2. a low or medium confidence clause must contain a term of the item's keyword family (its title words and the keywords of its number specs);
  //   3. a low confidence clause that would be the item's only finding is dropped, so the item stays on the missing list (its closest passage is still offered).
  // High confidence model matches are exempt from rule 2 because they are the paraphrases the keyword family cannot see. Rules-only runs are unaffected.
  var TERM_SKIP = { terms: 1, with: 1, from: 1, this: 1, that: 1, clause: 1, first: 1, after: 1, until: 1, begin: 1, start: 1, only: 1, once: 1, within: 1, before: 1, period: 1, other: 1, your: 1, their: 1 };
  var termCache = {};
  function itemTermRe(item) {
    var key = item.id;
    if (termCache[key] && termCache[key].src === item) return termCache[key].re;
    var words = {};
    function add(w) { w = w.toLowerCase(); if (w.length >= 4 && !TERM_SKIP[w]) words[w.replace(/(?:ing|ed|es|s|al|ation)$/, '').slice(0, 8)] = true; }
    (String(item.title).match(/[A-Za-z]+/g) || []).forEach(add);
    (item.numbers || []).forEach(function (n) { if (n.near) (String(n.near).replace(/\\./g, ' ').match(/[A-Za-z]{4,}/g) || []).forEach(add); });
    var list = Object.keys(words).filter(function (w) { return w.length >= 3; });
    var re = list.length ? new RegExp('\\b(?:' + list.map(function (w) { return w.replace(/[^a-z]/g, ''); }).join('|') + ')', 'i') : null;
    termCache[key] = { src: item, re: re };
    return re;
  }
  function hasItemTerm(item, ctext) { var re = itemTermRe(item); return re ? re.test(ctext) : true; }
  function isBoilerplateClause(ctext) { return deps.rules.isBoilerplateClause(ctext); }
  // candidates: model candidates (source 'model'); haveRule: itemIds with rule findings. Returns the candidates that may become findings.
  function vetModelCandidates(analysis, checklist, candidates, haveRule) {
    var itemMap = {};
    checklist.items.forEach(function (it) { itemMap[it.id] = it; });
    var clauseMap = {};
    analysis.clauses.forEach(function (c) { clauseMap[c.id] = c; });
    var kept = candidates.filter(function (c) {
      var item = itemMap[c.itemId];
      var clause = clauseMap[c.clauseId];
      if (!item || !clause) return true; // buildFindings drops it
      var ctext = analysis.text.slice(clause.start, clause.end);
      if (isBoilerplateClause(ctext)) return false;
      if (c.confidence === 'high') return true;
      return hasItemTerm(item, ctext);
    });
    var strong = {};
    kept.forEach(function (c) { if (c.confidence !== 'low') strong[c.itemId] = true; });
    return kept.filter(function (c) { return c.confidence !== 'low' || strong[c.itemId] || (haveRule && haveRule[c.itemId]); });
  }
  // Builds frozen Findings from candidates. A candidate that violates grounding is dropped with a warning.
  function buildFindings(analysis, checklist, candidates, refs) {
    var out = [];
    var itemMap = {};
    checklist.items.forEach(function (it) { itemMap[it.id] = it; });
    var clauseMap = {};
    analysis.clauses.forEach(function (c) { clauseMap[c.id] = c; });
    candidates.forEach(function (c) {
      var item = itemMap[c.itemId];
      var clause = clauseMap[c.clauseId];
      if (!item || !clause) return;
      var ctext = analysis.text.slice(clause.start, clause.end);
      var numbers = [];
      var assigned = assignRefs(item, refs, clause, ctext);
      var example = null;
      (item.numbers || []).forEach(function (spec) {
        if (EXAMPLE_KEYS[spec.key]) {
          if (example === null) example = inExample(analysis.text, clause);
          if (example) return;
        }
        var sole = (item.numbers || []).filter(function (s) { return s.kind === spec.kind; }).length === 1;
        var n = selectNumber(spec, assigned[spec.key], clause, ctext, sole);
        if (n) numbers.push(n);
      });
      try {
        out.push(deps.grounding.makeFinding(analysis, {
          itemId: c.itemId, docType: checklist.docType, source: c.source, ruleId: c.ruleId, score: c.score,
          confidence: c.source === 'rule' ? ruleConfidence(c.score) : c.confidence, span: { start: clause.start, end: clause.end },
          matchSpan: c.matchSpan, numbers: numbers, facts: c.facts, flags: evalFlags(item, numbers, ctext)
        }));
      } catch (e) { warn('GROUNDING_VIOLATION', c.itemId); }
    });
    out.sort(function (a, b) { return a.span.start - b.span.start || (a.itemId < b.itemId ? -1 : 1); });
    return out;
  }

  // Derives everything that depends on the merged findings. Never patched, always recomputed.
  function derive(base, findings, evidence, closest) {
    var po = base.opts && base.opts.params;
    var checklist = base.checklist;
    var missing = deps.missing.compute({ checklist: checklist, findings: findings, evidence: evidence, textLength: base.text.length,
      typeConfidence: base.docType.confidence, closest: closest, checks: base.familyChecks, unclearAt: po && typeof po.U === 'number' ? po.U : undefined });
    var costs = deps.cost.runAll({ docType: checklist.docType, findings: findings, user: base.user, text: base.text });
    var summary = deps.summary.build({ checklist: checklist, findings: findings, missing: missing, costs: costs });
    return { missing: missing, costs: costs, summary: summary };
  }
  function closestWithSpans(closest, clauses) {
    var out = {};
    Object.keys(closest || {}).forEach(function (id) {
      var c = clauses.filter(function (x) { return x.id === closest[id].clauseId; })[0];
      if (c) out[id] = { span: { start: c.start, end: c.end }, score: closest[id].score };
    });
    return out;
  }
  function assemble(base, findings, evidence, model, closest, stage, extra) {
    var verified = deps.grounding.dropViolations({ analysis: base.analysis, findings: findings });
    verified.violations.forEach(function (v) { warn('GROUNDING_VIOLATION', v.itemId); });
    var d = derive(base, verified.findings, evidence, closest);
    return Object.assign({
      runId: base.runId, stage: stage, text: base.text, clauses: base.clauses, truncated: base.truncated, analysis: base.analysis,
      docType: base.docType, checklist: base.checklist, findings: verified.findings, evidence: evidence, model: model,
      missing: d.missing, costs: d.costs, summary: d.summary, violations: verified.violations, warnings: base.warnings.slice(),
      rulesCandidates: base.rulesCandidates, needsTypePick: false, suggestion: null
    }, extra || {});
  }
  function hide(res, base) { Object.defineProperty(res, '_base', { value: base, enumerable: false }); return res; }
  function typeInfo(decision, mode, override) {
    return { type: decision.type, label: null, mode: mode, confidence: decision.confidence, score: decision.score, ranked: decision.ranked,
      unsure: decision.type === 'unsure', overridden: !!override };
  }
  function modelState(embedder, used, note) {
    return { used: !!used, status: embedder ? embedder.status : 'unavailable', reason: embedder && embedder.reason ? embedder.reason : null, note: note || null };
  }
  function emptyResult(base, stage, evidence, model) {
    return assemble(Object.assign({}, base, { checklist: { docType: 'unsure', items: [] } }), [], evidence, model, {}, stage, { needsTypePick: true });
  }

  // Stage 1. Resolves to a result; with an unsure type it holds no findings and needsTypePick is true.
  function runStage1(opts) {
    var o = opts;
    var text = getText(o.redactedDoc);
    var runId = o.runId === undefined ? 1 : o.runId;
    var clauses = deps.segment.segment(text);
    var limited = deps.segment.limitForEmbedding(clauses);
    var warnings = [];
    if (limited.truncated) warnings.push('Only the first ' + deps.segment.MAX_EMBED_CLAUSES + ' clauses are used by the model; the rules saw all of them.');
    var embedder = o.embedder || null;
    var ready = embedder && embedder.status === 'ready';
    var rulesDecision = deps.doctype.detectRulesOnly(text, o.doctypes, o.params);
    var typeP;
    if (o.docTypeOverride) {
      typeP = Promise.resolve({ decision: { type: o.docTypeOverride, confidence: 'high', score: 1, ranked: rulesDecision.ranked }, mode: 'override', override: true });
    } else if (ready) {
      typeP = deps.doctype.detectBlended(text, clauses, o.doctypes, o.params, embedder, rulesDecision.rulesScores).then(function (b) {
        return b ? { decision: b, mode: 'blended' } : { decision: rulesDecision, mode: 'rules-only' };
      }, function () { return { decision: rulesDecision, mode: 'rules-only' }; });
    } else typeP = Promise.resolve({ decision: rulesDecision, mode: 'rules-only' });
    return typeP.then(function (t) {
      var docType = typeInfo(t.decision, t.mode, t.override);
      docType.rulesOnlyType = rulesDecision.type;
      if (docType.type !== 'unsure') docType.label = o.doctypes[docType.type] ? o.doctypes[docType.type].label : docType.type;
      var analysis = deps.grounding.makeAnalysis(text, clauses, runId);
      var base = { runId: runId, text: text, clauses: clauses, truncated: limited.truncated, analysis: analysis, docType: docType, warnings: warnings,
        user: o.user, checklist: null, rulesCandidates: [], refs: null, rulesDecision: rulesDecision, opts: o };
      var model = modelState(embedder, false);
      if (docType.type === 'unsure') return emptyResult(base, 1, 'rules-only', model);
      var checklist = o.checklists[docType.type];
      base.checklist = checklist;
      base.refs = deps.numbers.extractAll(text).concat(extractInstalments(text));
      var ruleCands = deps.rules.run(text, clauses, checklist);
      var haveRule = {};
      ruleCands.forEach(function (c) { haveRule[c.itemId] = true; });
      // Keyword-family search for items the item rules did not match, so "not found" is only shown after the whole text was searched.
      var fam = deps.rules.runFamily(text, clauses, checklist, haveRule);
      base.familyChecks = fam.checks;
      base.rulesCandidates = ruleCands.concat(fam.candidates);
      var findings = buildFindings(analysis, checklist, base.rulesCandidates, base.refs);
      var res = assemble(base, findings, 'rules-only', model, {}, 1);
      return hide(res, base);
    });
  }
  // Stage 2: needs a ready embedder. Adds model findings for items with no rule candidate; never switches the type by itself.
  // o.classifier (optional validated weights) replaces zero-shot matching for items that have a trained head.
  function runStage2(stage1, opts) {
    var o = opts || stage1._base.opts;
    var embedder = o.embedder;
    var base = stage1._base;
    if (!base || stage1.needsTypePick || !embedder || embedder.status !== 'ready') return Promise.resolve(stage1);
    var ruleItems = {};
    stage1.rulesCandidates.forEach(function (c) { ruleItems[c.itemId] = true; });
    var suggestionP = Promise.resolve(null);
    if (stage1.docType.mode === 'rules-only') {
      suggestionP = deps.doctype.detectBlended(base.text, base.clauses, o.doctypes, o.params, embedder, base.rulesDecision.rulesScores).then(function (b) {
        if (b && b.type !== 'unsure' && b.type !== stage1.docType.type) return { type: b.type, label: o.doctypes[b.type].label };
        return null;
      }, function () { return null; });
    }
    return Promise.all([suggestionP, deps.match.run(base.text, base.clauses, base.checklist, ruleItems, embedder, o.params, o.classifier || null)]).then(function (res) {
      var m = res[1];
      var vetted = vetModelCandidates(base.analysis, base.checklist, m.candidates.filter(function (c) { return c.source === 'model'; }), ruleItems)
        .concat(m.candidates.filter(function (c) { return c.source !== 'model'; }));
      var modelFindings = buildFindings(base.analysis, base.checklist, vetted, base.refs);
      var merged = stage1.findings.concat(modelFindings);
      merged.sort(function (a, b) { return a.span.start - b.span.start || (a.itemId < b.itemId ? -1 : 1); });
      var out = assemble(base, merged, 'rules+model', modelState(embedder, true), closestWithSpans(m.closest, base.clauses), 2,
        { suggestion: res[0] });
      return hide(out, base);
    }, function (err) {
      var out = assemble(base, stage1.findings, 'rules-only', modelState({ status: 'unavailable', reason: 'INFERENCE_ERROR' }, false, 'Model stage failed; rules-only results kept.'), {}, 1);
      warn('INFERENCE_ERROR', err && err.message);
      return hide(out, base);
    });
  }
  // run(opts) -> final result. opts.onStage(result) is called after each stage.
  function run(opts) {
    return runStage1(opts).then(function (s1) {
      if (typeof opts.onStage === 'function') opts.onStage(s1);
      if (s1.needsTypePick) return s1;
      return runStage2(s1, opts).then(function (s2) {
        if (s2 !== s1 && typeof opts.onStage === 'function') opts.onStage(s2);
        return s2;
      });
    });
  }
  return { run: run, runStage1: runStage1, runStage2: runStage2, vetModelCandidates: vetModelCandidates, hasItemTerm: hasItemTerm, selectNumber: selectNumber, evalFlags: evalFlags };
});
