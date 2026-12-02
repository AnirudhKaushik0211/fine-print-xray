'use strict';
// Pure metric and gate computation for the single held-out run of feature A (docs/eval/AI-FEATURES-PROTOCOL.md section 6.5).
// Unit = (document, docType, item). Each unit record: { docId, docType, itemId, goldPresent, rules, zero, clf } where each mode holds
// { detected, loc } (loc = evidence span overlaps a gold span, null when not applicable). Pooled micro numbers, Wilson 95% intervals.
const { wilson } = require('../metrics.cjs');
const MODES = ['rules', 'zero', 'clf'];
const WEAK_MAPPING = ['arbitration_jurisdiction', 'termination_kill_fee'];
const WEAK_SPOTS = ['non_compete', 'non_solicit', 'ip_deliverables', 'termination_kill_fee', 'liability_cap'];
function recallOf(units, mode) {
  const g = units.filter((u) => u.goldPresent);
  return wilson(g.filter((u) => u[mode].detected).length, g.length);
}
function precisionOf(units, mode) {
  const d = units.filter((u) => u[mode].detected);
  return wilson(d.filter((u) => u.goldPresent).length, d.length);
}
const num = (w) => (w.p === null ? null : w.p);
const diff = (a, b) => (a === null || b === null ? null : a - b);
function check(rule, value) {
  if (value === null || value === undefined) return false;
  if (rule.op === '>=') return value >= rule.value - 1e-12;
  if (rule.op === '<=') return value <= rule.value + 1e-12;
  return value === rule.value;
}
// units: unit records. nDocs: held-out documents. gatesA: the "A" block of eval/ai-gates.json.
function compute(units, nDocs, gatesA) {
  const rec = {}; const prec = {};
  MODES.forEach((m) => { rec[m] = recallOf(units, m); prec[m] = precisionOf(units, m); });
  const missed = units.filter((u) => u.goldPresent && !u.rules.detected);
  const recovered = wilson(missed.filter((u) => u.clf.detected).length, missed.length);
  const modelAdded = units.filter((u) => !u.rules.detected && u.clf.detected);
  const modelAddedFalse = modelAdded.filter((u) => !u.goldPresent);
  const det = units.filter((u) => u.goldPresent && u.clf.detected);
  const loc = wilson(det.filter((u) => u.clf.loc).length, det.length);
  const values = {
    A1: diff(num(rec.clf), num(rec.rules)),
    A2: num(recovered),
    A3a: num(prec.clf),
    A3b: diff(num(prec.clf), num(prec.rules)),
    A3c: nDocs ? modelAddedFalse.length / nDocs : null,
    A4: num(loc),
    A5a: diff(num(rec.clf), num(rec.zero)),
    A5b: diff(num(prec.clf), num(prec.zero))
  };
  const gates = gatesA.gates.map((g) => ({ id: g.id, statement: g.statement, rule: g.rule, value: values[g.id], pass: check(g.rule, values[g.id]) }));
  const pass = {};
  gates.forEach((g) => { pass[g.id] = g.pass; });
  const ships = gatesA.shipRequires.every((id) => pass[id]);
  const items = Array.from(new Set(units.map((u) => u.itemId))).sort();
  const perItem = items.map((id) => {
    const us = units.filter((u) => u.itemId === id);
    const nGold = us.filter((u) => u.goldPresent).length;
    const row = { itemId: id, docType: us[0].docType, goldPresent: nGold, units: us.length, inconclusive: nGold < gatesA.inconclusiveBelowGoldPresentUnits, weakMapping: WEAK_MAPPING.indexOf(id) >= 0 };
    MODES.forEach((m) => { row[m] = { recall: recallOf(us, m), precision: precisionOf(us, m) }; });
    return row;
  });
  return {
    pooled: { goldPresentUnits: units.filter((u) => u.goldPresent).length, units: units.length, documents: nDocs, recall: rec, precision: prec, recovered, localisation: loc },
    gates, ships,
    shipText: ships ? 'ships behind Deeper scan' + (pass.A1 && pass.A2 ? '' : ' (did not reach the lift mark: A1 ' + (pass.A1 ? 'pass' : 'fail') + ', A2 ' + (pass.A2 ? 'pass' : 'fail') + ')') : 'does not ship: ' + gatesA.shipRequires.filter((id) => !pass[id]).join(', ') + ' failed',
    perItem, weakSpots: perItem.filter((r) => WEAK_SPOTS.indexOf(r.itemId) >= 0),
    modelAdded: { detections: modelAdded.length, false: modelAddedFalse.length, perDocFalse: nDocs ? modelAddedFalse.length / nDocs : null },
    zeroShotLift: diff(num(rec.zero), num(rec.rules))
  };
}
// Area under the ROC curve (Mann-Whitney, ties count half). null without both classes.
function auc(scores, labels) {
  const pos = []; const neg = [];
  scores.forEach((s, i) => (labels[i] ? pos : neg).push(s));
  if (!pos.length || !neg.length) return null;
  const idx = scores.map((s, i) => i).sort((a, b) => scores[a] - scores[b]);
  const rank = new Array(scores.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && scores[idx[j + 1]] === scores[idx[i]]) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) rank[idx[k]] = r;
    i = j + 1;
  }
  let sum = 0;
  labels.forEach((l, i) => { if (l) sum += rank[i]; });
  return (sum - pos.length * (pos.length + 1) / 2) / (pos.length * neg.length);
}
module.exports = { compute, auc, recallOf, precisionOf, MODES, WEAK_SPOTS, WEAK_MAPPING };
