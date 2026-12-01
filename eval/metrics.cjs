'use strict';
// Metric definitions (design 16.4, limited to the gates in docs/eval/GATES.md). Pure functions, no I/O.
// Offsets: gold spans and predicted spans are compared in ORIGINAL text offsets (findings are mapped back from R before they get here).
const STRUCTURED = ['AADHAAR', 'PAN', 'PHONE', 'EMAIL', 'UPI', 'IFSC', 'BANK_ACCOUNT', 'CARD', 'GSTIN'];
const HEURISTIC = ['NAME', 'ADDRESS', 'DOB', 'ID_NUMBER'];
const NAME_LEAK_FORMS = ['honorific', 'label'];
function overlap(a, b) { return Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start)); }
// Match rule: overlap of at least 50 percent of the shorter span.
function spanMatch(a, b) {
  const m = Math.min(a.end - a.start, b.end - b.start);
  return m > 0 && overlap(a, b) >= 0.5 * m;
}
// Wilson 95 percent interval for k of n.
function wilson(k, n) {
  if (!n) return { k, n, p: null, lo: null, hi: null };
  const z = 1.959964;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { k, n, p, lo: Math.max(0, c - h), hi: Math.min(1, c + h) };
}
function fBeta(p, r, beta) {
  const b2 = beta * beta;
  const den = b2 * p + r;
  return den > 0 ? ((1 + b2) * p * r) / den : 0;
}
// goldItems: { itemId: { present, spans } }, findings: [{ itemId, source, span }] in original offsets.
function evalClauses(goldItems, findings) {
  const instances = [];
  Object.keys(goldItems || {}).forEach((id) => {
    const g = goldItems[id];
    if (!g || !g.present) return;
    const hits = findings.filter((f) => f.itemId === id && g.spans.some((s) => spanMatch(f.span, s)));
    instances.push({ itemId: id, matched: hits.length > 0, sources: Array.from(new Set(hits.map((h) => h.source))) });
  });
  const fs = findings.map((f) => {
    const g = goldItems && goldItems[f.itemId];
    const tp = !!(g && g.present && g.spans.some((s) => spanMatch(f.span, s)));
    return { itemId: f.itemId, source: f.source, tp };
  });
  return { instances, findings: fs };
}
// Mandatory (mustState, not riskOnly) items that the gold marks absent, against the item ids the run reported missing.
function evalMissing(goldItems, mandatoryIds, reportedIds) {
  const absent = mandatoryIds.filter((id) => goldItems[id] && goldItems[id].present === false);
  const hit = absent.filter((id) => reportedIds.indexOf(id) >= 0);
  const reportedOk = reportedIds.filter((id) => absent.indexOf(id) >= 0);
  return { absent, hit, reported: reportedIds.slice(), reportedOk };
}
function coverage(span, spans) {
  let n = 0;
  for (let i = span.start; i < span.end; i++) if (spans.some((s) => i >= s.start && i < s.end)) n++;
  return n / (span.end - span.start);
}
function evalPii(planted, activeSpans) {
  return planted.map((p) => ({ type: p.type, form: p.form, expectedMiss: !!p.expectedMiss, redacted: coverage(p, activeSpans) >= 0.9 }));
}
function evalProtected(protectedSpans, activeSpans) {
  return protectedSpans.filter((p) => activeSpans.some((s) => overlap(p, s) > 0)).length;
}
function falsePositives(activeSpans, planted) {
  return activeSpans.filter((s) => !planted.some((p) => overlap(p, s) > 0)).length;
}
const EPS = 1e-6;
// goldNumbers: { key: value }, findings: [{ numbers: [{ key, value, ambiguous, y, m, d }] }].
function evalNumbers(goldNumbers, findings) {
  const all = [];
  findings.forEach((f) => (f.numbers || []).forEach((n) => all.push(n)));
  const keys = Object.keys(goldNumbers || {});
  const items = keys.map((key) => {
    const want = goldNumbers[key];
    const cands = all.filter((n) => n.key === key && !n.ambiguous && n.value !== null && n.value !== undefined);
    const ok = cands.some((n) => {
      if (typeof want === 'string') return n.y !== undefined && want === n.y + '-' + String(n.m).padStart(2, '0') + '-' + String(n.d).padStart(2, '0');
      return Math.abs(n.value - want) <= EPS;
    });
    return { key, matched: ok };
  });
  const extra = Array.from(new Set(all.filter((n) => !n.ambiguous && n.value !== null && keys.indexOf(n.key) < 0).map((n) => n.key))).length;
  return { items, extra };
}
// goldCost: [{ calculator, expect }], results: CostResult[] (status, value, unit, id).
function evalCost(goldCost, results) {
  return (goldCost || []).map((c) => {
    const r = results.filter((x) => x.id === c.calculator)[0];
    if (c.expect.status === 'cannot_compute') {
      const refused = !!r && r.status === 'cannot_compute' && (r.value === undefined || r.value === null);
      return { calculator: c.calculator, kind: 'refuse', pass: refused, got: r ? r.status : 'not run' };
    }
    let pass = false;
    if (r && r.status === 'ok' && typeof r.value === 'number') {
      if (c.expect.valuePaise !== undefined) pass = Math.abs(r.value - c.expect.valuePaise) <= 100;
      else if (c.expect.valuePct !== undefined) pass = Math.abs(r.value - c.expect.valuePct) <= 0.05;
    }
    return { calculator: c.calculator, kind: 'compute', pass, got: r ? (r.status === 'ok' ? r.value : r.status) : 'not run' };
  });
}
function sum(a, f) { return a.reduce((s, x) => s + f(x), 0); }
// Aggregates per-document observations into gate inputs. docs: [{ id, type, rules, model, pii }]; mode objects may be null (not run).
function aggregate(docs) {
  const out = { docs: docs.length, modes: {} };
  ['rules', 'model'].forEach((mode) => {
    const ds = docs.filter((d) => d[mode]);
    if (!ds.length) { out.modes[mode] = null; return; }
    const inst = [].concat.apply([], ds.map((d) => d[mode].clauses.instances));
    const fnd = [].concat.apply([], ds.map((d) => d[mode].clauses.findings));
    const modelF = fnd.filter((f) => f.source === 'model');
    const m = {
      recall: wilson(inst.filter((i) => i.matched).length, inst.length),
      precision: wilson(fnd.filter((f) => f.tp).length, fnd.length),
      modelPrecision: wilson(modelF.filter((f) => f.tp).length, modelF.length),
      missingRecall: wilson(sum(ds, (d) => d[mode].missing.hit.length), sum(ds, (d) => d[mode].missing.absent.length)),
      missingPrecision: wilson(sum(ds, (d) => d[mode].missing.reportedOk.length), sum(ds, (d) => d[mode].missing.reported.length)),
      docType: wilson(ds.filter((d) => d[mode].docType.ok).length, ds.length),
      grounding: wilson(sum(ds, (d) => d[mode].grounding.checked - d[mode].grounding.violations), sum(ds, (d) => d[mode].grounding.checked)),
      numbers: wilson(sum(ds, (d) => d[mode].numbers.items.filter((x) => x.matched).length), sum(ds, (d) => d[mode].numbers.items.length)),
      numbersExtra: sum(ds, (d) => d[mode].numbers.extra),
      costCompute: wilson(sum(ds, (d) => d[mode].cost.filter((x) => x.kind === 'compute' && x.pass).length), sum(ds, (d) => d[mode].cost.filter((x) => x.kind === 'compute').length)),
      costRefuse: wilson(sum(ds, (d) => d[mode].cost.filter((x) => x.kind === 'refuse' && x.pass).length), sum(ds, (d) => d[mode].cost.filter((x) => x.kind === 'refuse').length)),
      instances: inst.length,
      findings: fnd.length,
      modelFindings: modelF.length
    };
    out.modes[mode] = m;
  });
  const r = out.modes.rules;
  const mo = out.modes.model;
  if (r && mo) {
    const both = docs.filter((d) => d.rules && d.model);
    const missedByRules = [];
    both.forEach((d) => d.rules.clauses.instances.forEach((ri, i) => { if (!ri.matched) missedByRules.push(d.model.clauses.instances[i]); }));
    const recoveredCount = missedByRules.filter((x) => x && x.matched).length;
    out.lift = {
      value: mo.recall.p - r.recall.p,
      rulesMissed: wilson(recoveredCount, missedByRules.length)
    };
  }
  // PII (independent of analysis mode)
  const items = [].concat.apply([], docs.map((d) => d.pii.items));
  const gated = items.filter((i) => !i.expectedMiss);
  const structured = gated.filter((i) => STRUCTURED.indexOf(i.type) >= 0);
  const perType = {};
  HEURISTIC.forEach((t) => {
    const xs = gated.filter((i) => i.type === t);
    perType[t] = Object.assign(wilson(xs.filter((i) => i.redacted).length, xs.length), { misses: xs.filter((i) => !i.redacted).length });
  });
  const structPerType = {};
  STRUCTURED.forEach((t) => {
    const xs = structured.filter((i) => i.type === t);
    structPerType[t] = wilson(xs.filter((i) => i.redacted).length, xs.length);
  });
  const nameForms = gated.filter((i) => i.type === 'NAME' && NAME_LEAK_FORMS.indexOf(i.form) >= 0);
  out.pii = {
    structured: wilson(structured.filter((i) => i.redacted).length, structured.length),
    structuredPerType: structPerType,
    structuredLeaks: structured.filter((i) => i.leaked).length,
    heuristicPerType: perType,
    nameFormLeaks: nameForms.filter((i) => i.leaked).length,
    nameForms: nameForms.length,
    knownMiss: items.filter((i) => i.expectedMiss).map((i) => ({ type: i.type, form: i.form, redacted: i.redacted, leaked: !!i.leaked })),
    protectedRedacted: sum(docs, (d) => d.pii.protectedRedacted),
    protectedTotal: sum(docs, (d) => d.pii.protectedTotal),
    falsePositivesPerDoc: docs.length ? sum(docs, (d) => d.pii.falsePositives) / docs.length : null,
    exportsBuilt: docs.filter((d) => d.pii.exportBuilt).length
  };
  return out;
}
module.exports = { STRUCTURED, HEURISTIC, overlap, spanMatch, wilson, fBeta, evalClauses, evalMissing, evalPii, evalProtected, falsePositives,
  evalNumbers, evalCost, coverage, aggregate };
