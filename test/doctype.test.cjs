'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../js/analysis/doctype.js');
const { segment } = require('../js/analysis/segment.js');
const { doctypes, params, bowEmbedder, RENTAL, LOAN } = require('./helpers/analysis-fixtures.cjs');
test('rules-only detection accepts clear documents', () => {
  assert.equal(D.detectRulesOnly(RENTAL, doctypes, params).type, 'rental');
  assert.equal(D.detectRulesOnly(LOAN, doctypes, params).type, 'loan');
});
test('gibberish and near-ties are unsure', () => {
  const d = D.detectRulesOnly('Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(10), doctypes, params);
  assert.equal(d.type, 'unsure');
  assert.equal(d.ranked.length, 8);
});
test('rules-only and blended modes use separate acceptance constants (initial constants, not the tuned file)', () => {
  const scores = { rental: 0.2, loan: 0.05 };
  assert.equal(D.decide(scores, 'rules-only', D.DEFAULTS).type, 'rental');
  assert.equal(D.decide(scores, 'blended', D.DEFAULTS).type, 'unsure');
  assert.equal(D.decide({ rental: 0.4, loan: 0.35 }, 'blended', D.DEFAULTS).type, 'unsure');
  assert.equal(D.decide({ rental: 0.4, loan: 0.1 }, 'blended', D.DEFAULTS).type, 'rental');
});
test('confidence label comes from the margin', () => {
  assert.equal(D.decide({ a: 0.6, b: 0.2 }, 'blended', params).confidence, 'high');
  assert.equal(D.decide({ a: 0.6, b: 0.38 }, 'blended', params).confidence, 'medium');
  assert.equal(D.decide({ a: 0.6, b: 0.45 }, 'blended', params).confidence, 'low');
});
test('clause sampling: first 12 long clauses plus 12 spread over the rest', () => {
  const text = Array.from({ length: 60 }, (_, i) => 'Clause number ' + i + ' says that something specific must be done by the parties here.').join('\n\n');
  const s = D.sampleClauses(text, segment(text));
  assert.equal(s.length, 24);
  assert.ok(s[0].includes('number 0 '));
});
test('blended detection with a fake embedder agrees on a clear document', async () => {
  const emb = bowEmbedder();
  const d = await D.detectBlended(RENTAL, segment(RENTAL), doctypes, params, emb);
  assert.equal(d.mode, 'blended');
  assert.equal(d.best, 'rental');
});
