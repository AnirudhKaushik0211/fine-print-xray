'use strict';
// js/analysis/classify.js: validation table, scoring, tie rules, rule items untouched, confidence tiers.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/analysis/classify.js');
const SHA = 'a'.repeat(64);
const zeros = () => new Array(384).fill(0);
const head = (over) => Object.assign({ tau: 0.5, bias: 0, w: zeros() }, over || {});
const file = (heads, over) => Object.assign({ schemaVersion: 1, modelSha256: SHA, heads: heads || {} }, over || {});
test('validate accepts a good file and a zero-head file', () => {
  const ok = file({ 'vendor.liability_cap': head(), 'employment.non_compete': head({ tau: 0.9 }) });
  assert.equal(C.validate(ok, SHA), ok);
  assert.equal(C.headCount(ok), 2);
  assert.equal(C.headCount(C.validate(file({}), SHA)), 0);
});
test('validate refuses every bad shape with code CLF_INVALID', () => {
  const bad = {
    'null': null,
    'array': [],
    'schema 2': file({}, { schemaVersion: 2 }),
    'no schema': { modelSha256: SHA, heads: {} },
    'other model': file({}, { modelSha256: 'b'.repeat(64) }),
    'no heads': { schemaVersion: 1, modelSha256: SHA },
    'heads is array': file([]),
    'key without docType': file({ liability_cap: head() }),
    'unknown docType': file({ 'rental.liability_cap': head() }),
    'upper-case item': file({ 'vendor.Liability': head() }),
    'digit in item': file({ 'vendor.cap2': head() }),
    'head is null': file({ 'vendor.liability_cap': null }),
    'w too short': file({ 'vendor.liability_cap': head({ w: new Array(383).fill(0) }) }),
    'w too long': file({ 'vendor.liability_cap': head({ w: new Array(385).fill(0) }) }),
    'w not array': file({ 'vendor.liability_cap': head({ w: 'x' }) }),
    'w has NaN': file({ 'vendor.liability_cap': head({ w: zeros().map((x, i) => (i === 5 ? NaN : x)) }) }),
    'w has Infinity': file({ 'vendor.liability_cap': head({ w: zeros().map((x, i) => (i === 5 ? Infinity : x)) }) }),
    'w has string': file({ 'vendor.liability_cap': head({ w: zeros().map((x, i) => (i === 5 ? '1' : x)) }) }),
    'tau 0': file({ 'vendor.liability_cap': head({ tau: 0 }) }),
    'tau 1': file({ 'vendor.liability_cap': head({ tau: 1 }) }),
    'tau negative': file({ 'vendor.liability_cap': head({ tau: -0.1 }) }),
    'tau string': file({ 'vendor.liability_cap': head({ tau: '0.5' }) }),
    'bias missing': file({ 'vendor.liability_cap': { tau: 0.5, w: zeros() } }),
    'bias NaN': file({ 'vendor.liability_cap': head({ bias: NaN }) })
  };
  Object.keys(bad).forEach((name) => {
    assert.throws(() => C.validate(bad[name], SHA), (e) => e.code === 'CLF_INVALID', name);
  });
  assert.throws(() => C.validate(file({}), undefined), (e) => e.code === 'CLF_INVALID');
});
// A head that scores p = sigmoid(10 * x0 - 5): x0 = 1 gives ~0.993, x0 = 0.5 gives 0.5, x0 = 0 gives ~0.007.
const w0 = zeros(); w0[0] = 10;
const W = { heads: { 'vendor.liability_cap': { tau: 0.5, bias: -5, w: w0 }, 'vendor.ip_deliverables': { tau: 0.5, bias: -5, w: w0 } } };
const cv = (id, x0) => { const v = new Float32Array(384); v[0] = x0; return { clause: { id }, vec: v }; };
test('score returns the top 2 clauses per item with p >= tau, ordered by p then clause id, in match.js shape', () => {
  const vecs = [cv(1, 0.2), cv(2, 0.9), cv(3, 1), cv(4, 0.9), cv(5, 0.5), cv(6, 0.45)];
  const out = C.score(vecs, W, 'vendor', ['liability_cap', 'auto_renewal'], {});
  assert.deepEqual(out.candidates.map((c) => c.clauseId), [3, 2]);
  assert.deepEqual(out.used, ['liability_cap']);
  assert.deepEqual(out.closest, []);
  const c = out.candidates[0];
  assert.equal(c.itemId, 'liability_cap');
  assert.equal(c.source, 'model');
  assert.ok(c.score > 0.99 && c.score <= 1);
  assert.deepEqual(Object.keys(c).sort(), ['clauseId', 'confidence', 'itemId', 'score', 'source']);
});
test('equal probabilities are ordered by clause id; a clause below tau is never returned', () => {
  const out = C.score([cv(9, 0.9), cv(4, 0.9), cv(7, 0.9), cv(2, 0.4)], W, 'vendor', ['ip_deliverables'], {});
  assert.deepEqual(out.candidates.map((c) => c.clauseId), [4, 7]);
  assert.equal(C.score([cv(1, 0.4)], W, 'vendor', ['ip_deliverables'], {}).candidates.length, 0);
});
test('rule items give nothing and items without a head are skipped; other doc types have no heads', () => {
  const vecs = [cv(1, 1)];
  assert.equal(C.score(vecs, W, 'vendor', ['liability_cap'], { liability_cap: true }).candidates.length, 0);
  assert.deepEqual(C.score(vecs, W, 'vendor', ['liability_cap'], { liability_cap: true }).used, []);
  assert.equal(C.score(vecs, W, 'vendor', ['auto_renewal'], {}).candidates.length, 0);
  assert.equal(C.score(vecs, W, 'employment', ['liability_cap'], {}).candidates.length, 0);
  assert.equal(C.score(vecs, { heads: {} }, 'vendor', ['liability_cap'], null).candidates.length, 0);
});
test('confidence tiers are relative to the headroom 1 - tau and reachable for any tau', () => {
  assert.equal(C.label(0.99, 0.5), 'high');
  assert.equal(C.label(0.75, 0.5), 'high');
  assert.equal(C.label(0.7499, 0.5), 'medium');
  assert.equal(C.label(0.625, 0.5), 'medium');
  assert.equal(C.label(0.6249, 0.5), 'low');
  assert.equal(C.label(0.5, 0.5), 'low');
  assert.equal(C.label(0.98, 0.95), 'high');
  assert.equal(C.label(0.97, 0.95), 'medium');
  assert.equal(C.label(0.96, 0.95), 'low');
});
