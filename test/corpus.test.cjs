'use strict';
// Corpus structure tests (design 16.2, GATES.md section 2). No measurement and no pipeline run.
// Held-out files are read for structure only (offsets, counts); no held-out text is printed or asserted on by content.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const CORPUS = path.join(ROOT, 'eval', 'corpus');
const EXPECTED = { rental: [3, 2], employment: [3, 2], loan: [2, 2], card_emi: [2, 2], insurance: [2, 2], nda: [2, 2], tos: [2, 2], vendor: [2, 2] };
const split = JSON.parse(fs.readFileSync(path.join(CORPUS, 'split.json'), 'utf8'));
const typeOf = (id) => id.replace(/-\d+$/, '');
const ids = Object.keys(split);
const load = (id) => {
  const dir = path.join(CORPUS, split[id]);
  return {
    text: fs.readFileSync(path.join(dir, id + '.txt'), 'utf8'),
    gold: JSON.parse(fs.readFileSync(path.join(dir, id + '.gold.json'), 'utf8'))
  };
};
const checklist = (t) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'checklists', t + '.json'), 'utf8'));

test('split counts per type match GATES.md section 2 (18 dev, 16 held-out)', () => {
  const got = {};
  ids.forEach((id) => {
    const t = typeOf(id);
    got[t] = got[t] || [0, 0];
    got[t][split[id] === 'dev' ? 0 : 1]++;
    assert.ok(split[id] === 'dev' || split[id] === 'heldout', id);
  });
  assert.deepEqual(got, EXPECTED);
  assert.equal(ids.filter((i) => split[i] === 'dev').length, 18);
  assert.equal(ids.filter((i) => split[i] === 'heldout').length, 16);
});

test('each id is in exactly one split and its files exist only in that split directory', () => {
  const seen = new Set();
  ['dev', 'heldout'].forEach((s) => {
    const names = fs.readdirSync(path.join(CORPUS, s));
    names.filter((n) => n.endsWith('.txt')).forEach((n) => {
      const id = n.replace(/\.txt$/, '');
      assert.ok(!seen.has(id), 'duplicate id ' + id);
      seen.add(id);
      assert.equal(split[id], s, 'split table disagrees for ' + id);
      assert.ok(names.includes(id + '.gold.json'), 'gold missing for ' + id);
    });
    assert.equal(names.length % 2, 0);
  });
  assert.deepEqual([...seen].sort(), ids.slice().sort());
});

test('gold files: header fields, offsets in range, pii and protected values equal text slices', () => {
  ids.forEach((id) => {
    const { text, gold } = load(id);
    assert.equal(gold.id, id);
    assert.equal(gold.type, typeOf(id), id);
    assert.equal(gold.split, split[id], id);
    assert.ok(text.length >= 1500 && text.length <= 6000, id + ' length');
    assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(text), id + ' is not ASCII');
    const inRange = (s, e) => Number.isInteger(s) && Number.isInteger(e) && s >= 0 && e > s && e <= text.length;
    gold.pii.forEach((p, k) => {
      assert.ok(inRange(p.start, p.end), `${id} pii[${k}] range`);
      assert.equal(text.slice(p.start, p.end), p.value, `${id} pii[${k}] value`);
      assert.equal(typeof p.expectedMiss, 'boolean', `${id} pii[${k}] expectedMiss`);
      assert.ok(p.form && p.type, `${id} pii[${k}] form/type`);
    });
    gold.protected.forEach((p, k) => {
      assert.ok(inRange(p.start, p.end), `${id} protected[${k}] range`);
      assert.ok(['money', 'percent', 'duration', 'date', 'multiple'].includes(p.kind), `${id} protected[${k}] kind`);
    });
    Object.entries(gold.items).forEach(([item, v]) => {
      if (!v.present) return;
      assert.ok(v.spans.length >= 1, `${id}.${item} spans`);
      v.spans.forEach((s, k) => assert.ok(inRange(s.start, s.end), `${id}.${item} span[${k}]`));
      assert.ok(['body', 'annexure'].includes(v.region), `${id}.${item} region`);
    });
  });
});

test('gold items cover exactly the checklist items; numbers are well formed; cost cases name known calculators', () => {
  const calcs = ['rental.early_exit', 'rental.rent_projection', 'rental.deposit_locked', 'employment.notice_buyout', 'employment.clawback_exposure',
    'credit.effective_rate', 'credit.prepayment_cost', 'insurance.copay_example', 'renewal.exposure'];
  ids.forEach((id) => {
    const { gold } = load(id);
    const want = checklist(gold.type).items.map((i) => i.id).sort();
    assert.deepEqual(Object.keys(gold.items).sort(), want, id);
    Object.entries(gold.numbers).forEach(([k, v]) => {
      assert.ok(typeof v === 'number' || /^\d{4}-\d{2}-\d{2}$/.test(v), `${id}.numbers.${k}`);
      if (/_amount$|_monthly$|^rent_monthly$|^principal$|^emi_amount$|^ctc_annual$|^contract_value$|^sum_insured_amount$/.test(k)) assert.ok(Number.isInteger(v), `${id}.numbers.${k} must be integer paise`);
    });
    assert.ok(gold.cost.length >= 1 || gold.type === 'vendor', id + ' has no cost case');
    gold.cost.forEach((c) => {
      assert.ok(calcs.includes(c.calculator), `${id} calculator ${c.calculator}`);
      assert.ok(c.expect && (c.expect.status === 'cannot_compute' || (c.expect.status === 'ok' && (Number.isFinite(c.expect.valuePaise) || Number.isFinite(c.expect.valuePct)))), `${id} cost expect`);
    });
  });
});

test('corpus plan: about 25 percent of mandatory items absent, a high-severity absence and a cannot-compute case per type', () => {
  let must = 0;
  let absent = 0;
  const highAbsent = {};
  const cannot = {};
  const known = {};
  ids.forEach((id) => {
    const { gold } = load(id);
    const cl = checklist(gold.type).items;
    cl.filter((i) => i.mustState).forEach((i) => {
      must++;
      if (!gold.items[i.id].present) {
        absent++;
        if (i.severity === 'high') highAbsent[gold.type] = true;
      }
    });
    if (gold.cost.some((c) => c.expect.status === 'cannot_compute')) cannot[gold.type] = true;
    if (gold.pii.some((p) => p.expectedMiss)) known[gold.type] = true;
  });
  const share = absent / must;
  assert.ok(share >= 0.2 && share <= 0.3, 'absent share ' + share.toFixed(3));
  Object.keys(EXPECTED).forEach((t) => {
    assert.ok(highAbsent[t], t + ' has no high-severity absence');
    if (t !== 'vendor') assert.ok(cannot[t], t + ' has no cannot-compute case');
  });
  assert.ok(Object.keys(known).length >= 4, 'known-miss PII planted in at least four types');
});

test('every gated planted structured form listed by design 16.1 appears in the corpus', () => {
  const have = new Set();
  ids.forEach((id) => load(id).gold.pii.filter((p) => !p.expectedMiss).forEach((p) => have.add(p.type)));
  ['AADHAAR', 'PAN', 'PHONE', 'EMAIL', 'UPI', 'IFSC', 'BANK_ACCOUNT', 'CARD', 'GSTIN', 'NAME', 'ADDRESS', 'DOB', 'ID_NUMBER'].forEach((t) => assert.ok(have.has(t), t));
  const lower = new Set();
  ids.forEach((id) => load(id).gold.pii.forEach((p) => { if (p.form === 'lowercase') lower.add(p.type); }));
  ['PAN', 'IFSC'].forEach((t) => assert.ok(lower.has(t), 'lowercase ' + t));
});
