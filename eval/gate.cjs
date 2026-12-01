'use strict';
// Gate verdicts (GATES.md section 5): PASS, FAIL or NOT MEASURED. Thresholds come from eval/gates.json, never from this file.
// Usage: node eval/gate.cjs <result.json> [--g16 pass|fail|na] [--g17 pass|fail|na] [--g19 pass|fail|na] [--md]
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
function pct(w) { return w && w.p !== null ? w.p.toFixed(3) + ' [' + w.lo.toFixed(3) + ', ' + w.hi.toFixed(3) + '] (' + w.k + '/' + w.n + ')' : 'n/a (0/0)'; }
function num(x, d) { return x === null || x === undefined ? 'n/a' : x.toFixed(d === undefined ? 3 : d); }
function cmp(op, a, b) { return op === '>=' ? a >= b : op === '==' ? a === b : op === '>' ? a > b : false; }
const NM = (why) => ({ verdict: 'NOT MEASURED', value: why, reduced: why });
function modeGate(w, rule) {
  if (!w) return NM('mode was not run');
  if (w.p === null) return NM('no instances');
  return { verdict: cmp(rule.op, w.p, rule.value) ? 'PASS' : 'FAIL', value: pct(w) };
}
// metrics: output of metrics.aggregate. gates: eval/gates.json. opts: { statics: { G16, G17, G19 }, runtimeLabel }.
function evaluate(metrics, gates, opts) {
  const o = opts || {};
  const M = metrics.modes;
  const rules = M.rules;
  const model = M.model;
  const rt = o.runtimeLabel ? ' [' + o.runtimeLabel + ']' : '';
  const out = [];
  gates.gates.forEach((g) => {
    const r = g.rule;
    let v;
    switch (g.id) {
      case 'G1': {
        const ws = [rules && rules.grounding, model && model.grounding].filter(Boolean);
        if (!ws.length || ws.some((w) => w.n === 0)) { v = NM('no findings were produced to check'); break; }
        v = { verdict: ws.every((w) => w.k === w.n) ? 'PASS' : 'FAIL', value: ws.map((w) => w.k + '/' + w.n).join(' and ') + ' checked items grounded' };
        break;
      }
      case 'G2': v = model ? modeGate(model.recall, r) : NM('model mode not run'); if (model) v.value += rt; break;
      case 'G3': v = model ? modeGate(model.precision, r) : NM('model mode not run'); if (model) v.value += rt; break;
      case 'G4': v = modeGate(rules && rules.precision, r); break;
      case 'G5': v = modeGate(rules && rules.recall, r); break;
      case 'G6': {
        if (!model || !rules || !metrics.lift) { v = NM('needs both modes'); break; }
        const rm = metrics.lift.rulesMissed;
        const liftOk = metrics.lift.value >= r.liftMin;
        if (rm.n === 0) { v = { verdict: liftOk ? 'PASS' : 'FAIL', value: 'lift ' + num(metrics.lift.value) + '; the rules missed no instance, so the rules-missed subset is empty' + rt }; break; }
        const subOk = rm.p >= r.rulesMissedRecallMin;
        v = { verdict: liftOk && subOk ? 'PASS' : 'FAIL', value: 'lift ' + num(metrics.lift.value) + ' (need >= ' + r.liftMin + '); model recall on rules-missed ' + pct(rm) + ' (need >= ' + r.rulesMissedRecallMin + ')' + rt };
        if (metrics.lift.value < r.liftMin) v.note = 'Lift is below 0.10: the honest conclusion is that rules suffice.';
        break;
      }
      case 'G7': v = model ? modeGate(model.modelPrecision, r) : NM('model mode not run'); if (model) v.value += rt; break;
      case 'G8': v = model ? modeGate(model.missingRecall, r) : NM('model mode not run'); if (model) v.value += rt; break;
      case 'G9': v = model ? modeGate(model.missingPrecision, r) : NM('model mode not run'); if (model) v.value += rt; break;
      case 'G10': v = model ? modeGate(model.docType, r) : NM('model mode not run'); if (model) v.value += rt; break;
      case 'G10b': v = modeGate(rules && rules.docType, r); break;
      case 'G11a': {
        const p = metrics.pii;
        if (!p.structured.n) { v = NM('no planted structured identifiers'); break; }
        if (!p.exportsBuilt) { v = NM('no export was built, so leaks were not measured'); break; }
        v = { verdict: p.structured.k === p.structured.n && p.structuredLeaks === 0 ? 'PASS' : 'FAIL', value: 'recall ' + pct(p.structured) + '; leaks ' + p.structuredLeaks };
        break;
      }
      case 'G11b': {
        const p = metrics.pii;
        const types = Object.keys(p.heuristicPerType);
        const have = types.filter((t) => p.heuristicPerType[t].n > 0);
        if (!have.length) { v = NM('no planted heuristic types'); break; }
        const ok = have.every((t) => p.heuristicPerType[t].p >= r.recallPerTypeMin) && p.nameFormLeaks <= r.honorificOrLabelledNameLeaks;
        v = { verdict: ok ? 'PASS' : 'FAIL', value: have.map((t) => t + ' ' + pct(p.heuristicPerType[t])).join('; ') + '; honorific/labelled NAME leaks ' + p.nameFormLeaks + ' of ' + p.nameForms };
        break;
      }
      case 'G11c': {
        const k = metrics.pii.knownMiss;
        v = { verdict: 'REPORT ONLY', value: k.length + ' planted known-miss values: ' + k.filter((x) => x.redacted).length + ' redacted, ' + k.filter((x) => x.leaked).length + ' leaked' };
        break;
      }
      case 'G12': {
        const p = metrics.pii;
        if (p.falsePositivesPerDoc === null) { v = NM('no documents'); break; }
        const ok = p.protectedRedacted <= r.protectedSpansRedacted && p.falsePositivesPerDoc <= r.nonPiiFalsePositivesPerDocMax;
        v = { verdict: ok ? 'PASS' : 'FAIL', value: p.protectedRedacted + ' of ' + p.protectedTotal + ' protected spans redacted; non-PII false positives ' + num(p.falsePositivesPerDoc, 2) + ' per document' };
        break;
      }
      case 'G13': { const w = (model || rules).numbers; v = modeGate(w, r); if (v.verdict !== 'NOT MEASURED') v.value += '; extra numbers ' + (model || rules).numbersExtra; break; }
      case 'G14': v = modeGate((model || rules).costCompute, r); break;
      case 'G15': v = modeGate((model || rules).costRefuse, r); break;
      case 'G16': case 'G17': case 'G19': {
        const s = o.statics && o.statics[g.id];
        v = s === 'pass' ? { verdict: 'PASS', value: 'static check passed' } : s === 'fail' ? { verdict: 'FAIL', value: 'static check failed' } : NM('static check was not run in this step');
        if (o.staticNotes && o.staticNotes[g.id]) v.value += ': ' + o.staticNotes[g.id];
        break;
      }
      default: v = NM('no evaluator');
    }
    out.push(Object.assign({ id: g.id, metric: g.metric, threshold: g.threshold }, v));
  });
  return out;
}
function toMarkdown(verdicts) {
  const esc = (s) => String(s).replace(/\|/g, '/');
  const rows = ['| Id | Verdict | Measured value (Wilson 95 percent interval where a proportion) | Threshold |', '|---|---|---|---|'];
  verdicts.forEach((v) => rows.push('| ' + v.id + ' | ' + v.verdict + ' | ' + esc(v.value) + (v.note ? ' ' + esc(v.note) : '') + ' | ' + esc(v.threshold) + ' |'));
  return rows.join('\n');
}
module.exports = { evaluate, toMarkdown, pct };
if (require.main === module) {
  const { preflight } = require('./preflight.cjs');
  const { aggregate } = require('./metrics.cjs');
  const a = process.argv.slice(2);
  // Integrity checks only: the held-out specific checks guard the RUN, and a held-out result file exists by now.
  const pf = preflight(ROOT, { split: 'dev' });
  if (!pf.ok) { pf.errors.forEach((e) => console.error('preflight: ' + e)); process.exit(1); }
  const file = a.find((x) => !x.startsWith('--'));
  if (!file) { console.error('usage: node eval/gate.cjs <result.json>'); process.exit(2); }
  const res = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  const gates = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'gates.json'), 'utf8'));
  const flag = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined; };
  const statics = { G16: flag('--g16'), G17: flag('--g17'), G19: flag('--g19') };
  const metrics = res.metrics || aggregate(res.docs);
  const label = res.runtime === 'node' ? 'node-ort, not the shipping runtime' : '';
  const v = evaluate(metrics, gates, { statics, runtimeLabel: label });
  if (a.indexOf('--md') >= 0) console.log(toMarkdown(v));
  else v.forEach((x) => console.log(x.id + '\t' + x.verdict + '\t' + x.value));
}
