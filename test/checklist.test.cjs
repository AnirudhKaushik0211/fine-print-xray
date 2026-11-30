'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/analysis/checklist.js');
const { ADVERSARIAL } = require('./helpers/adversarial.cjs');
const { checklists } = require('./helpers/analysis-fixtures.cjs');
const base = () => JSON.parse(JSON.stringify(checklists.rental));
const mini = () => ({
  schemaVersion: 1, docType: 'insurance', label: 'x',
  items: [{ id: 'co_pay', title: 'Co-pay', severity: 'low', mustState: false, missingRank: 1, rules: [{ id: 'a', pattern: 'co-?pay', flags: 'i', confidence: 0.9 }],
    exemplars: ['You pay a share of every claim yourself.', 'A percentage of each claim is borne by you.', 'Co-payment applies to all claims made.', 'The insured contributes part of each bill.'],
    numbers: [{ key: 'copay_pct', kind: 'percent' }], text: { found: 'Found {copay_pct? at {copay_pct}}.', missing: 'Missing.', whyMatters: 'Why.' } }]
});
const bad = (mut, re) => { const c = mini(); mut(c); assert.throws(() => C.validate(c, { adversarial: ADVERSARIAL }), (e) => e.code === 'CHECKLIST_INVALID' && (!re || re.test(e.message))); };
test('every shipped checklist validates against the closed schema and the regex safety set', () => {
  assert.deepEqual(Object.keys(checklists).sort(), ['card_emi', 'employment', 'insurance', 'loan', 'nda', 'rental', 'tos', 'vendor']);
  for (const [t, c] of Object.entries(checklists)) assert.ok(c.items.length >= 6, t);
});
test('exemplar counts and lengths, distinct, never mustState riskOnly, questions present', () => {
  for (const c of Object.values(checklists)) {
    for (const it of c.items) {
      assert.ok(it.exemplars.length >= 4 && it.exemplars.length <= 8, it.id);
      assert.equal(new Set(it.exemplars.map((e) => e.toLowerCase())).size, it.exemplars.length);
      it.exemplars.forEach((e) => assert.ok(e.length >= 20 && e.length <= 200, e));
      if (it.mustState || (it.flags || []).length) assert.ok(it.question, it.id);
      if (it.kind === 'riskOnly') assert.equal(it.mustState, false);
    }
  }
});
test('checklist item lists match the brief for each type', () => {
  const ids = (t) => checklists[t].items.map((i) => i.id);
  for (const id of ['rent_amount', 'lock_in', 'notice_period', 'rent_escalation', 'security_deposit', 'deposit_refund_timeline', 'maintenance_charges', 'penalties_forfeiture', 'early_exit_cost', 'renewal']) assert.ok(ids('rental').includes(id), id);
  for (const id of ['notice_period', 'non_compete', 'non_solicit', 'joining_bonus_clawback', 'probation', 'ip_assignment', 'termination', 'arbitration_jurisdiction']) assert.ok(ids('employment').includes(id), id);
  for (const t of ['loan', 'card_emi']) for (const id of ['processing_fee', 'late_fee', 'penal_interest', 'bundled_insurance', 'auto_debit']) assert.ok(ids(t).includes(id), t + id);
  for (const id of ['exclusions', 'waiting_period', 'co_pay', 'sub_limits', 'claim_deadline']) assert.ok(ids('insurance').includes(id), id);
  for (const t of ['nda', 'tos']) for (const id of ['auto_renewal', 'data_sharing', 'liability_cap', 'unilateral_changes', 'arbitration_jurisdiction']) assert.ok(ids(t).includes(id), t + id);
  for (const id of ['payment_schedule', 'termination_kill_fee', 'ip_deliverables', 'liability_cap', 'confidentiality', 'change_requests']) assert.ok(ids('vendor').includes(id), id);
});
test('calculator keys of each type are declared and the facts table is closed', () => {
  for (const [t, keys] of Object.entries(C.CALC_KEYS)) {
    const declared = new Set(checklists[t].items.flatMap((i) => (i.numbers || []).map((n) => n.key)));
    keys.forEach((k) => assert.ok(declared.has(k), t + ' ' + k));
  }
  assert.deepEqual(Object.keys(C.FACTS).sort(), ['autoRenew', 'emiInAdvance', 'exclusiveForum', 'forfeitDeposit', 'inLieuOfNotice', 'penaltyKind', 'rateMethod', 'teaser', 'tenureAdjusts']);
  const c = base();
  c.items = c.items.filter((i) => i.id !== 'lock_in');
  assert.throws(() => C.validate(c), /lock_in_months/);
});
test('refs resolve; unresolved refs and rank overrides', () => {
  const packs = { 'packs/legal-common': { items: [mini().items[0]] } };
  const c = mini();
  c.items = [{ $ref: 'packs/legal-common#co_pay', overrides: { missingRank: 5 } }];
  assert.equal(C.validate(c, { packs }).items[0].missingRank, 5);
  c.items = [{ $ref: 'packs/legal-common#nope' }];
  assert.throws(() => C.validate(c, { packs }), /unresolved/);
});
test('closed schema rejects unknown fields, bad facts, bad regexes, bad templates', () => {
  bad((c) => { c.items[0].colour = 1; }, /unknown field/);
  bad((c) => { c.extra = 1; }, /unknown field/);
  bad((c) => { c.items[0].rules[0].set = { penaltyKind: 'huge' }; }, /fact/);
  bad((c) => { c.items[0].rules[0].set = { madeUp: true }; }, /fact/);
  bad((c) => { c.items[0].rules[0].pattern = 'a.*b'; }, /unbounded/);
  bad((c) => { c.items[0].rules[0].pattern = 'a.+b'; }, /unbounded/);
  bad((c) => { c.items[0].rules[0].pattern = '(unclosed'; }, /compile/);
  bad((c) => { c.items[0].rules[0].flags = 'g'; }, /flags/);
  bad((c) => { c.items[0].rules[0].confidence = 0.2; }, /confidence/);
  bad((c) => { c.items[0].exemplars = ['too short']; }, /exemplar/);
  bad((c) => { c.items[0].text.found = 'Needs {nokey}.'; }, /unknown template key/);
  bad((c) => { c.items[0].text.found = 'Unbalanced {copay_pct'; }, /template|placeholder|unterminated/);
  bad((c) => { c.items[0].mustState = true; c.items[0].kind = 'riskOnly'; }, /riskOnly/);
  bad((c) => { c.items[0].mustState = true; }, /question/);
  bad((c) => { c.items[0].numbers.push({ key: 'copay_pct', kind: 'percent' }); }, /duplicate/);
  bad((c) => { c.items[0].flags = [{ id: 'f', text: 'x', when: { key: 'zzz', op: '>=', value: 1 } }]; }, /when/);
});
test('a catastrophic pattern fails the adversarial budget', () => {
  bad((c) => { c.items[0].rules[0].pattern = 'a*a*a*b'; c.items[0].rules[0].flags = ''; }, /slow/);
});
test('every shipped regex is fast on the adversarial set', () => {
  for (const c of Object.values(checklists)) {
    for (const it of c.items) {
      const pats = (it.rules || []).flatMap((r) => [r.pattern, ...(r.requires || []), ...(r.excludes || [])]).concat((it.numbers || []).filter((n) => n.near).map((n) => n.near), (it.flags || []).filter((f) => f.pattern).map((f) => f.pattern));
      for (const p of pats) for (const s of ADVERSARIAL) { const t0 = Date.now(); new RegExp(p, 'i').test(s.slice(0, 600)); assert.ok(Date.now() - t0 < 500, p); }
    }
  }
});
test('templates render with optional segments', () => {
  assert.equal(C.renderTemplate('A{x? for {x}}.', {}), 'A.');
  assert.equal(C.renderTemplate('A{x? for {x}}.', { x: { kind: 'duration', value: 11, unit: 'months' } }), 'A for 11 months.');
  assert.equal(C.renderTemplate('Rent {r}.', { r: { kind: 'money', value: 1440000 } }), 'Rent Rs 14,400.');
  assert.equal(C.renderTemplate('Rent {r}.', {}), 'Rent (not stated).');
});
