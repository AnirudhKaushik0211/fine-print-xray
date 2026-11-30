'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../js/analysis/grounding.js');
const P = require('../js/analysis/pipeline.js');
const { segment } = require('../js/analysis/segment.js');
const { checklists, doctypes, params, bowEmbedder, RENTAL, LOAN } = require('./helpers/analysis-fixtures.cjs');
const text = 'The lock-in period is 11 months from the start date.\n\nThe deposit is refundable within 30 days of vacating.';
const mk = () => { const clauses = segment(text); return { a: G.makeAnalysis(text, clauses, 3), clauses }; };
const fields = (c, extra) => Object.assign({ itemId: 'lock_in', docType: 'rental', source: 'rule', ruleId: 'r', score: 0.9, confidence: 'high', span: { start: c.start, end: c.end } }, extra || {});
test('a finding quote is the slice of R and the object is frozen', () => {
  const { a, clauses } = mk();
  const f = G.makeFinding(a, fields(clauses[0], { matchSpan: { start: 4, end: 11 }, numbers: [{ key: 'lock_in_months', kind: 'duration', value: 11, unit: 'months', start: 27, end: 36 }] }));
  assert.equal(G.quoteOf(a, f.span), text.slice(clauses[0].start, clauses[0].end));
  assert.ok(Object.isFrozen(f) && Object.isFrozen(f.span) && Object.isFrozen(f.numbers[0]));
  assert.equal(f.numbers[0].textLength, 9);
  assert.deepEqual(G.verifyGrounded({ analysis: a, findings: [f] }), []);
});
test('bounds, clause-boundary and containment rules are enforced', () => {
  const { a, clauses } = mk();
  const bad = (x) => assert.throws(() => G.makeFinding(a, x), (e) => e.code === 'GROUNDING_VIOLATION');
  bad(fields(clauses[0], { span: { start: 0, end: 5 } }));
  bad(fields(clauses[0], { span: { start: 0, end: text.length + 5 } }));
  bad(fields(clauses[0], { span: { start: 5, end: 5 } }));
  bad(fields(clauses[0], { matchSpan: { start: 0, end: text.length } }));
  bad(fields(clauses[0], { numbers: [{ key: 'k', kind: 'money', value: 1, start: clauses[1].start, end: clauses[1].start + 3 }] }));
  bad(fields(clauses[0], { source: 'guess' }));
  bad(fields(clauses[0], { confidence: 'sure' }));
});
test('verifyGrounded flags tampered and unfrozen findings, and violations are dropped', () => {
  const { a, clauses } = mk();
  const good = G.makeFinding(a, fields(clauses[0]));
  const loose = Object.assign({}, good);
  const outside = Object.freeze(Object.assign({}, good, { id: 'x', span: Object.freeze({ start: 0, end: 4 }) }));
  const v = G.verifyGrounded({ analysis: a, findings: [good, loose, outside] });
  assert.ok(v.some((x) => /not frozen/.test(x.message)));
  assert.ok(v.some((x) => /clause boundary/.test(x.message)));
  assert.equal(G.dropViolations({ analysis: a, findings: [good, outside] }).findings.length, 1);
});
test('verifyGrounded finds no violations on pipeline output, rules-only and with the fake model', async () => {
  for (const emb of [null, bowEmbedder()]) {
    for (const t of [RENTAL, LOAN]) {
      const r = await P.run({ redactedDoc: t, checklists, doctypes, params, embedder: emb, user: {} });
      assert.deepEqual(G.verifyGrounded({ analysis: r.analysis, findings: r.findings }), []);
      assert.equal(r.violations.length, 0);
      assert.ok(r.findings.length > 5);
    }
  }
});
