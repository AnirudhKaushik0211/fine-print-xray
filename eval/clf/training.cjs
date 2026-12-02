'use strict';
// Pure training code for the clause classifier (docs/eval/AI-FEATURES-PROTOCOL.md section 6.4). No file or git access, no randomness:
// the same inputs always give the same weights. Hand-written logistic regression with Adam, so no ML library is added.
//   loss = sum_i s_i * logloss_i / sum_i s_i + (lambda / 2) * |w|^2      (bias is not regularised)
//   s_i = posWeight for a positive clause, 1 otherwise; posWeight = min(10, sqrt(Nneg / Npos)) on the rows being fitted
//   Adam: lr 0.05, beta1 0.9, beta2 0.999, eps 1e-8, 400 full-batch steps, zero initialisation
const STEPS = 400;
const LR = 0.05;
const LAMBDAS = [0.001, 0.01, 0.1, 1];
const GRID = []; // 0.05 .. 0.95 step 0.05
for (let i = 1; i <= 19; i++) GRID.push(Math.round(i * 5) / 100);
const MIN_PRECISION = 0.60;
const MIN_DETECTIONS = 10;
const round4 = (x) => Math.round(x * 10000) / 10000 + 0;
function posWeightOf(y, rows) {
  let pos = 0;
  for (let k = 0; k < rows.length; k++) if (y[rows[k]]) pos++;
  const neg = rows.length - pos;
  return pos === 0 ? 1 : Math.min(10, Math.sqrt(neg / pos));
}
// X: Float32Array n*d (row-major), y: 0/1 per row, rows: Int32Array of the rows to fit. Returns { w: number[d], b } rounded to 4 decimals.
function fitLogistic(X, d, y, rows, lambda, opts) {
  const o = Object.assign({ steps: STEPS, lr: LR }, opts || {});
  const pw = posWeightOf(y, rows);
  const w = new Float64Array(d);
  const gw = new Float64Array(d);
  const m = new Float64Array(d);
  const v = new Float64Array(d);
  let b = 0; let mb = 0; let vb = 0;
  let sumS = 0;
  for (let k = 0; k < rows.length; k++) sumS += y[rows[k]] ? pw : 1;
  const b1 = 0.9; const b2 = 0.999; const eps = 1e-8;
  for (let t = 1; t <= o.steps; t++) {
    gw.fill(0);
    let gb = 0;
    for (let k = 0; k < rows.length; k++) {
      const r = rows[k];
      const off = r * d;
      let z = b;
      for (let j = 0; j < d; j++) z += w[j] * X[off + j];
      const p = 1 / (1 + Math.exp(-z));
      const e = (y[r] ? pw : 1) * (p - (y[r] ? 1 : 0));
      gb += e;
      for (let j = 0; j < d; j++) gw[j] += e * X[off + j];
    }
    const c1 = 1 - Math.pow(b1, t);
    const c2 = 1 - Math.pow(b2, t);
    for (let j = 0; j < d; j++) {
      const g = gw[j] / sumS + lambda * w[j];
      m[j] = b1 * m[j] + (1 - b1) * g;
      v[j] = b2 * v[j] + (1 - b2) * g * g;
      w[j] -= o.lr * (m[j] / c1) / (Math.sqrt(v[j] / c2) + eps);
    }
    const g0 = gb / sumS;
    mb = b1 * mb + (1 - b1) * g0;
    vb = b2 * vb + (1 - b2) * g0 * g0;
    b -= o.lr * (mb / c1) / (Math.sqrt(vb / c2) + eps);
  }
  return { w: Array.from(w, round4), b: round4(b) };
}
// Same arithmetic order as js/analysis/classify.js prob().
function probRow(X, row, d, w, b) {
  const off = row * d;
  let z = b;
  for (let j = 0; j < d; j++) z += w[j] * X[off + j];
  return 1 / (1 + Math.exp(-z));
}
// Average precision of a ranking: mean of precision at every positive. Ties are ordered by index (deterministic). null without positives.
function averagePrecision(scores, labels) {
  const idx = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b);
  let tp = 0; let sum = 0;
  idx.forEach((i, rank) => { if (labels[i]) { tp++; sum += tp / (rank + 1); } });
  return tp === 0 ? null : sum / tp;
}
// Unit-level threshold choice (design 6.4 step 3). units: [{ goldPresent, rulesDetected, maxP }] (maxP = highest out-of-fold p of the document).
// Returns { tau|null, table: [{ tau, detections, tp, precision }] }. A model-added detection is a unit rules did not detect with maxP >= tau.
function chooseTau(units) {
  const table = GRID.map((tau) => {
    let det = 0; let tp = 0;
    units.forEach((u) => { if (!u.rulesDetected && u.maxP >= tau) { det++; if (u.goldPresent) tp++; } });
    return { tau, detections: det, tp, precision: det ? tp / det : null };
  });
  const ok = table.filter((r) => r.detections >= MIN_DETECTIONS && r.precision >= MIN_PRECISION)[0];
  const missed = units.filter((u) => !u.rulesDetected && u.goldPresent).length;
  return { tau: ok ? ok.tau : null, table, rulesMissedGoldPresent: missed };
}
// head: { key, y: Uint8Array per row, docs: [{ fold, goldPresent, rulesDetected }] }.
// data: { X, d, n, docOf: Int32Array (row -> doc index) }. fitter(headKey, lambda, excludeFold) -> Promise<{ w, b }> (fold -1 = all docs).
async function trainHead(data, head, fitter, cfg) {
  const c = Object.assign({ lambdas: LAMBDAS, folds: 5 }, cfg || {});
  const { X, d, n, docOf } = data;
  const rowsOfFold = [];
  for (let f = 0; f < c.folds; f++) rowsOfFold.push([]);
  for (let r = 0; r < n; r++) rowsOfFold[head.docs[docOf[r]].fold].push(r);
  let nPos = 0;
  for (let r = 0; r < n; r++) if (head.y[r]) nPos++;
  const report = { key: head.key, rows: n, positives: nPos, apByLambda: {}, lambda: null, tau: null, enabled: false, reason: null };
  if (nPos < 2) { report.reason = 'fewer than 2 positive clauses'; return { report, head: null }; }
  const oofByLambda = {};
  for (const lam of c.lambdas) {
    const oof = new Float64Array(n);
    const aps = [];
    const models = await Promise.all(rowsOfFold.map((_, f) => fitter(head.key, lam, f)));
    rowsOfFold.forEach((rows, f) => {
      const mdl = models[f];
      const sc = []; const lb = [];
      rows.forEach((r) => { const p = probRow(X, r, d, mdl.w, mdl.b); oof[r] = p; sc.push(p); lb.push(head.y[r]); });
      const ap = averagePrecision(sc, lb);
      if (ap !== null) aps.push(ap);
    });
    oofByLambda[lam] = oof;
    report.apByLambda[lam] = aps.length ? aps.reduce((s, x) => s + x, 0) / aps.length : null;
  }
  // Best mean out-of-fold AP; a tie goes to the larger lambda (lambdas are visited in ascending order and >= keeps the later one).
  let best = null;
  c.lambdas.forEach((lam) => {
    const ap = report.apByLambda[lam];
    if (ap === null) return;
    if (best === null || ap >= report.apByLambda[best] - 1e-12) best = lam;
  });
  report.lambda = best;
  if (best === null) { report.reason = 'no fold had a positive clause'; return { report, head: null }; }
  const oof = oofByLambda[best];
  const maxP = head.docs.map(() => 0);
  for (let r = 0; r < n; r++) { const di = docOf[r]; if (oof[r] > maxP[di]) maxP[di] = oof[r]; }
  const units = head.docs.map((dd, i) => ({ goldPresent: dd.goldPresent, rulesDetected: dd.rulesDetected, maxP: maxP[i] }));
  const ch = chooseTau(units);
  report.thresholdTable = ch.table;
  report.rulesMissedGoldPresent = ch.rulesMissedGoldPresent;
  if (ch.tau === null) { report.reason = 'no threshold reaches model-added precision ' + MIN_PRECISION + ' with ' + MIN_DETECTIONS + ' detections'; return { report, head: null }; }
  const row = ch.table.filter((t) => t.tau === ch.tau)[0];
  report.tau = ch.tau;
  report.oof = { detections: row.detections, tp: row.tp, precision: row.precision, recall: ch.rulesMissedGoldPresent ? row.tp / ch.rulesMissedGoldPresent : null };
  const fin = await fitter(head.key, best, -1);
  report.enabled = true;
  return { report, head: { tau: ch.tau, bias: fin.b, w: fin.w } };
}
// In-process fitter over one shared dataset (used by tests and as the single-thread fallback).
function localFitter(data, heads, cfg) {
  const byKey = {};
  heads.forEach((h) => { byKey[h.key] = h; });
  const c = Object.assign({}, cfg || {});
  return async function (key, lambda, excludeFold) {
    const h = byKey[key];
    const rows = [];
    for (let r = 0; r < data.n; r++) if (excludeFold < 0 || h.docs[data.docOf[r]].fold !== excludeFold) rows.push(r);
    return fitLogistic(data.X, data.d, h.y, Int32Array.from(rows), lambda, c);
  };
}
module.exports = { fitLogistic, probRow, averagePrecision, chooseTau, trainHead, localFitter, posWeightOf, round4, STEPS, LR, LAMBDAS, GRID, MIN_PRECISION, MIN_DETECTIONS };
