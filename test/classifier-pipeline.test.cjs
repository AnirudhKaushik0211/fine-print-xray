'use strict';
// Pipeline with the optional classifier: null keeps today's output, a fixture classifier adds model findings only for items without a rule.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const P = require('../js/analysis/pipeline.js');
const { checklists, doctypes, params, bowEmbedder } = require('./helpers/analysis-fixtures.cjs');
const VENDOR = fs.readFileSync(path.join(__dirname, '..', 'data', 'samples', 'vendor.txt'), 'utf8');
const opts = (extra) => Object.assign({ redactedDoc: VENDOR, checklists, doctypes, params, user: {}, docTypeOverride: 'vendor', runId: 1 }, extra || {});
const ids = checklists.vendor.items.map((i) => i.id);
// Every clause scores p ~ 1 for every vendor head (bias 20, zero weights), so the head decides alone which items get a model finding.
const fixture = () => { const heads = {}; ids.forEach((id) => { heads['vendor.' + id] = { tau: 0.5, bias: 20, w: new Array(256).fill(0) }; }); return { schemaVersion: 1, modelSha256: 'x', heads }; };
test('classifier null, missing and zero-head all give exactly the zero-shot output', async () => {
  const base = JSON.stringify(await P.run(opts({ embedder: bowEmbedder() })));
  assert.equal(JSON.stringify(await P.run(opts({ embedder: bowEmbedder(), classifier: null }))), base);
  assert.equal(JSON.stringify(await P.run(opts({ embedder: bowEmbedder(), classifier: { schemaVersion: 1, modelSha256: 'x', heads: {} } }))), base);
});
test('without a ready embedder the classifier is never used (rules-only path unchanged)', async () => {
  const off = JSON.stringify(await P.run(opts()));
  assert.equal(JSON.stringify(await P.run(opts({ classifier: fixture() }))), off);
});
test('fixture classifier: rule findings unchanged, model findings only for items without a rule candidate', async () => {
  const rules = await P.run(opts());
  const ruleItems = new Set(rules.findings.map((f) => f.itemId));
  const zero = await P.run(opts({ embedder: bowEmbedder() }));
  const withClf = await P.run(opts({ embedder: bowEmbedder(), classifier: fixture() }));
  assert.equal(withClf.model.used, true);
  assert.deepEqual(withClf.findings.filter((f) => f.source === 'rule').map((f) => [f.itemId, f.span.start, f.span.end]), rules.findings.map((f) => [f.itemId, f.span.start, f.span.end]));
  const modelF = withClf.findings.filter((f) => f.source === 'model');
  assert.ok(modelF.length > 0);
  modelF.forEach((f) => { assert.ok(!ruleItems.has(f.itemId), 'model finding for rule item ' + f.itemId); assert.equal(f.confidence, 'high'); });
  const perItem = {};
  modelF.forEach((f) => { perItem[f.itemId] = (perItem[f.itemId] || 0) + 1; });
  Object.keys(perItem).forEach((id) => assert.ok(perItem[id] <= 2, id));
  // every non-rule item with a head is decided by the head alone, so the zero-shot model findings do not carry over
  const nonRule = ids.filter((id) => !ruleItems.has(id));
  assert.ok(nonRule.length > 0 && nonRule.every((id) => perItem[id] >= 1), 'each non-rule item has a classifier finding');
  assert.notEqual(JSON.stringify(withClf.findings), JSON.stringify(zero.findings));
});
test('items without a head keep their zero-shot result', async () => {
  const zero = await P.run(opts({ embedder: bowEmbedder() }));
  const rules = await P.run(opts());
  const ruleItems = new Set(rules.findings.map((f) => f.itemId));
  const nonRule = ids.filter((id) => !ruleItems.has(id));
  const keep = nonRule[0];
  const clf = fixture();
  Object.keys(clf.heads).forEach((k) => { if (k !== 'vendor.' + keep) delete clf.heads[k]; });
  const withClf = await P.run(opts({ embedder: bowEmbedder(), classifier: clf }));
  const pick = (r, f) => r.findings.filter((x) => f(x)).map((x) => [x.itemId, x.source, x.span.start, x.span.end, x.score]);
  assert.deepEqual(pick(withClf, (x) => x.itemId !== keep), pick(zero, (x) => x.itemId !== keep));
  assert.ok(withClf.findings.some((x) => x.itemId === keep && x.source === 'model'));
});
