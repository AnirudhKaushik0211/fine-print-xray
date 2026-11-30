'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../js/analysis/pipeline.js');
const { checklists, doctypes, params, bowEmbedder, RENTAL, LOAN } = require('./helpers/analysis-fixtures.cjs');
const opts = (t, extra) => Object.assign({ redactedDoc: t, checklists, doctypes, params, user: {} }, extra || {});
const shape = (o) => Object.keys(o).sort().join(',');
test('pipeline output has the same structure with the fake embedder on and off', async () => {
  for (const t of [RENTAL, LOAN]) {
    const off = await P.run(opts(t));
    const on = await P.run(opts(t, { embedder: bowEmbedder() }));
    assert.equal(shape(off), shape(on));
    assert.equal(shape(off.findings[0]), shape(on.findings[0]));
    assert.equal(shape(off.model), shape(on.model));
    assert.equal(shape(off.missing), shape(on.missing));
    assert.equal(shape(off.summary), shape(on.summary));
    assert.equal(off.costs.length, on.costs.length);
  }
});
test('source labels: rules-only results are all rule; evidence flips with the model', async () => {
  const off = await P.run(opts(RENTAL));
  assert.ok(off.findings.every((f) => f.source === 'rule'));
  assert.equal(off.evidence, 'rules-only');
  assert.equal(off.model.used, false);
  assert.match(off.missing.items[0].wording, /keyword rules/);
  const on = await P.run(opts(RENTAL, { embedder: bowEmbedder() }));
  assert.equal(on.evidence, 'rules+model');
  assert.equal(on.model.used, true);
  assert.ok(on.findings.every((f) => f.source === 'rule' || f.source === 'model'));
  assert.ok(on.findings.filter((f) => f.source === 'rule').length >= off.findings.length);
});
test('onStage reports stage 1 then stage 2; stage 1 never carries model findings', async () => {
  const stages = [];
  await P.run(opts(RENTAL, { embedder: bowEmbedder(), onStage: (r) => stages.push(r) }));
  assert.deepEqual(stages.map((s) => s.stage), [1, 2]);
  assert.ok(stages[0].findings.every((f) => f.source === 'rule'));
  assert.equal(stages[0].evidence, 'rules-only');
});
test('model findings fill items that no rule matched (fake embedder, exemplar wording)', async () => {
  const text = RENTAL + '\n\nThe tenant is bound to stay for a minimum period of 11 months from the start date.\n\nThis arrangement may be renewed for a further period on terms agreed by both sides.';
  const r = await P.run(opts(text.replace(/lock-in/gi, 'minimum stay'), { embedder: bowEmbedder() }));
  assert.ok(r.findings.some((f) => f.source === 'model'));
  assert.ok(r.findings.every((f) => r.analysis.byKey.has(f.span.start + ':' + f.span.end)));
});
test('headline cost, top three and unsure handling', async () => {
  const r = await P.run(opts(RENTAL));
  assert.equal(r.docType.type, 'rental');
  assert.equal(r.summary.headline.kind, 'rupees');
  assert.equal(r.summary.headline.result.value, 7200000);
  assert.equal(r.summary.top.length, 3);
  assert.ok(new Set(r.summary.top.map((t) => t.itemId)).size === 3);
  const u = await P.run(opts('Lorem ipsum dolor sit amet consectetur. '.repeat(30)));
  assert.equal(u.needsTypePick, true);
  assert.equal(u.docType.type, 'unsure');
  assert.equal(u.findings.length, 0);
  const forced = await P.run(opts('Lorem ipsum dolor sit amet consectetur. '.repeat(30), { docTypeOverride: 'vendor' }));
  assert.equal(forced.docType.type, 'vendor');
  assert.equal(forced.docType.overridden, true);
});
test('a ready embedder at ingest gives a blended type with no suggestion prompt', async () => {
  const r = await P.run(opts(RENTAL, { embedder: bowEmbedder() }));
  assert.equal(r.docType.mode, 'blended');
  assert.equal(r.suggestion, null);
});
test('a model suggestion after stage 1 used the rules-only type does not switch the type', async () => {
  const emb = bowEmbedder({ status: 'loading' });
  const s1 = await P.runStage1(opts(RENTAL, { embedder: emb }));
  assert.equal(s1.docType.mode, 'rules-only');
  assert.equal(s1.docType.type, 'rental');
  // Make the model prefer "loan": loan exemplars are the document's own clauses, rental exemplars are unrelated.
  const dts = JSON.parse(JSON.stringify(doctypes));
  dts.loan.exemplars = RENTAL.split('\n\n').slice(1, 8);
  dts.rental.exemplars = ['Zebra quartz jungle vortex mango pillow.', 'Whale ember saffron glacier pepper walnut.', 'Rocket orchid velvet thunder marble acorn.', 'Cactus harbor violin pebble ginger meadow.', 'Falcon lantern cobalt biscuit juniper tundra.', 'Dragon compass nectar prairie walrus ripple.'];
  emb.status = 'ready';
  const s2 = await P.runStage2(s1, opts(RENTAL, { embedder: emb, doctypes: dts, params: Object.assign({}, params, { W_RULES: 0.2 }) }));
  assert.equal(s2.docType.type, 'rental');
  assert.deepEqual(s2.suggestion && s2.suggestion.type, 'loan');
  assert.equal(s2.stage, 2);
});
test('a failing model keeps the rules-only result', async () => {
  const broken = { status: 'ready', embed: () => Promise.reject(new Error('boom')) };
  const r = await P.run(opts(RENTAL, { embedder: broken }));
  assert.equal(r.evidence, 'rules-only');
  assert.ok(r.findings.length > 5);
});
test('all eight checklists run through the pipeline on a plain sentence list', async () => {
  for (const t of Object.keys(checklists)) {
    const r = await P.run(opts('Some words here that mean little at all for the checklist. '.repeat(12), { docTypeOverride: t }));
    assert.equal(r.docType.type, t);
    assert.equal(r.violations.length, 0);
  }
});
