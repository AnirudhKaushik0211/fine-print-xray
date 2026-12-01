'use strict';
// Questions to ask before signing (questions.js): one per missing item id and per active flag id, dedupe across sources only, order, cap.
const test = require('node:test');
const assert = require('node:assert/strict');
const Q = require('../js/analysis/questions.js');
const V = require('../js/analysis/vague.js');
const { analyse, raw, data } = require('./helpers/addendum-fixtures.cjs');
const { RENTAL } = require('./helpers/analysis-fixtures.cjs');
test('exactly one question per missing mustState item id and one per active flag id (G27 counting)', async () => {
  const res = await analyse(RENTAL, 'rental');
  const q = Q.build(res, {});
  const missingIds = res.missing.items.map((m) => m.itemId);
  const flagIds = new Set();
  const items = Object.fromEntries(res.checklist.items.map((i) => [i.id, i]));
  for (const f of res.findings) for (const fl of items[f.itemId].flags || []) if (f.flags.includes(fl.id)) flagIds.add(fl.id);
  assert.ok(missingIds.length >= 1 && flagIds.size >= 1, 'fixture should have both');
  assert.equal(q.counts.missing, missingIds.length);
  assert.equal(q.counts.flags, flagIds.size);
  for (const id of missingIds) assert.equal(q.all.filter((x) => x.id === 'q-missing-' + id).length, 1, id);
  for (const id of flagIds) assert.equal(q.all.filter((x) => x.id === 'q-flag-' + id).length, 1, id);
  assert.equal(q.all.length, missingIds.length + flagIds.size);
});
test('questions are polite first-person sentences with no leftover template markers', async () => {
  const res = await analyse(RENTAL, 'rental');
  const vague = V.analyse(res, { vague: raw.vague, roles: raw.roles });
  const q = Q.build(res, { vague });
  assert.ok(q.all.length >= 3, String(q.all.length));
  for (const x of q.all) {
    assert.ok(!/[{}]/.test(x.text), x.text);
    assert.ok(/\?$/.test(x.text), x.text);
    assert.ok(!/^Can you /.test(x.text), 'polite wording: ' + x.text);
  }
  assert.ok(q.all.some((x) => /^Could you please /.test(x.text)));
});
test('order: higher severity first, then checklist order; screen is capped at 15 but all remain', () => {
  const items = [];
  const missing = [];
  for (let i = 0; i < 20; i++) {
    items.push({ id: 'i' + i, title: 'Item ' + i, severity: i % 2 ? 'high' : 'low', flags: [] });
    missing.push({ itemId: 'i' + i, title: 'Item ' + i, severity: i % 2 ? 'high' : 'low', question: 'Can you state item ' + i + ' in writing?' });
  }
  const q = Q.build({ checklist: { items }, missing: { items: missing }, findings: [] }, {});
  assert.equal(q.all.length, 20);
  assert.equal(q.screen.length, Q.SCREEN_MAX);
  assert.equal(q.all[0].id, 'q-missing-i1');
  assert.equal(q.all[9].id, 'q-missing-i19');
  assert.equal(q.all[10].id, 'q-missing-i0');
});
test('cross-source dedupe drops the side question and never an item or flag question', () => {
  const items = [{ id: 'a', title: 'Alpha', severity: 'medium', flags: [] }];
  const res = { checklist: { items }, missing: { items: [{ itemId: 'a', title: 'Alpha', severity: 'medium', question: 'Could you please define reasonable?' }] }, findings: [] };
  const vague = [{ markerId: 'reasonable', question: 'Could you please define reasonable?', matchSpan: { start: 0, end: 4 } }, { markerId: 'x', question: 'Another one?', matchSpan: { start: 5, end: 6 } }];
  const q = Q.build(res, { vague });
  assert.deepEqual(q.all.map((x) => x.id), ['q-missing-a', 'q-vague-x']);
  const two = Q.build({ checklist: { items }, missing: { items: [{ itemId: 'a', title: 'Alpha', severity: 'medium', question: 'Same?' }, { itemId: 'a', title: 'Alpha', severity: 'medium', question: 'Same?' }] }, findings: [] }, {});
  assert.equal(two.all.length, 1, 'one per item id');
});
test('a vague marker that repeats gives one question; deadline and jurisdiction questions appear when needed', () => {
  const v = (id, s) => ({ markerId: id, question: 'Q ' + id + '?', matchSpan: { start: s, end: s + 1 } });
  const q = Q.build({ checklist: { items: [] }, missing: { items: [] }, findings: [] }, {
    vague: [v('a', 0), v('a', 5), v('b', 9)],
    deadline: { status: 'cannot_compute', missing: 'notice_window' },
    jurisdiction: { items: [{ distant: true, span: { start: 1, end: 3 } }] }
  });
  assert.deepEqual(q.all.map((x) => x.id).sort(), ['q-deadline-notice', 'q-jurisdiction', 'q-vague-a', 'q-vague-b']);
  assert.ok(q.all.find((x) => x.id === 'q-jurisdiction').sourceRef.span);
});
test('the jurisdiction question never contains the entered city', () => {
  const q = Q.build({ checklist: { items: [] }, missing: { items: [] }, findings: [] }, { jurisdiction: { items: [{ distant: true, span: { start: 1, end: 3 } }] } });
  assert.ok(!/Mumbai|Pune|Delhi/.test(q.all[0].text));
});
test('toPlainText numbers the questions', () => {
  assert.equal(Q.toPlainText([{ text: 'A?' }, { text: 'B?' }]), '1. A?\n2. B?');
});
test('every authored vague and overreach question contains no placeholder but {role}', () => {
  for (const m of raw.vague.markers) assert.deepEqual((m.question.match(/\{[^}]*\}/g) || []).filter((p) => p !== '{role}'), [], m.id);
  for (const p of data().overreach.patterns) assert.ok(!/[{}]/.test(p.question), p.id);
});
