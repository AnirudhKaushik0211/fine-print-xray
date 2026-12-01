'use strict';
// Indian-law notes (design 21.11, gate G22): every shipped entry has a source URL and a date checked, an exact citation and "may conflict" wording.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../js/analysis/law.js');
const A = require('../js/analysis/addendum.js');
const report = require('../js/export/report.js');
const leak = require('../js/export/leakcheck.js');
const R = require('../js/pii/redaction.js');
const { raw, data, analyse, fake } = require('./helpers/addendum-fixtures.cjs');
const { checklists } = require('./helpers/analysis-fixtures.cjs');

const FILE = path.join(__dirname, '..', 'data', 'law', 'india-redflags.json');
const list = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const today = new Date().toISOString().slice(0, 10);
function itemIds() {
  const ids = {};
  Object.keys(checklists).forEach((t) => checklists[t].items.forEach((i) => { ids[i.id] = true; }));
  return ids;
}

test('G22: every shipped entry has a source URL and a date checked (fails if any entry lacks either)', () => {
  assert.ok(list.entries.length >= 1);
  list.entries.forEach((e) => {
    assert.ok(typeof e.sourceUrl === 'string' && e.sourceUrl.length > 0, e.id + ' has no source URL');
    assert.ok(typeof e.checkedOn === 'string' && e.checkedOn.length > 0, e.id + ' has no date checked');
  });
});

test('G22: the shipped list validates: allowed hosts, valid past dates, exact citation, "may conflict" and "check with a lawyer" wording, known item ids', () => {
  const v = L.validate(list, { itemIds: itemIds(), today });
  assert.equal(v.entries.length, 5);
  list.entries.forEach((e) => {
    assert.equal(L.problems(e, { itemIds: itemIds(), today }).length, 0, e.id);
    assert.match(e.note, /may conflict with/);
    assert.match(e.caveat, /check with a lawyer/i);
    assert.ok(e.instrument && e.provision, e.id + ' lacks an exact citation');
  });
});

test('the list holds exactly the five verified entries and not the Model Tenancy Act', () => {
  assert.deepEqual(list.entries.map((e) => e.id).sort(), ['cpa_2019_s2_46_unfair_contract', 'ica_s27_restraint', 'ica_s74_penalty', 'rbi_kfs_2024', 'rbi_penal_charges_2023']);
  assert.ok(!/tenancy/i.test(JSON.stringify(list.entries)), 'Model Tenancy Act must not be an entry');
});

test('the validator rejects an entry without a source URL, without a date checked, with a bad host, a future date or conclusive wording', () => {
  const base = list.entries[0];
  const mut = (f) => { const e = JSON.parse(JSON.stringify(base)); f(e); return { entries: [e] }; };
  assert.throws(() => L.validate(mut((e) => { delete e.sourceUrl; })), /source URL/);
  assert.throws(() => L.validate(mut((e) => { e.sourceUrl = ''; })), /source URL/);
  assert.throws(() => L.validate(mut((e) => { delete e.checkedOn; })), /date checked/);
  assert.throws(() => L.validate(mut((e) => { e.checkedOn = ''; })), /date checked/);
  assert.throws(() => L.validate(mut((e) => { e.checkedOn = '30 Nov 2026'; })), /date checked/);
  assert.throws(() => L.validate(mut((e) => { e.checkedOn = '2999-01-01'; }), { today }), /date checked/);
  assert.throws(() => L.validate(mut((e) => { e.sourceUrl = 'https://example.com/a.pdf'; })), /allowed host/);
  assert.throws(() => L.validate(mut((e) => { e.sourceUrl = 'http://www.indiacode.nic.in/a.pdf'; })), /allowed host/);
  assert.throws(() => L.validate(mut((e) => { e.note = 'This clause is illegal'; })), /may conflict|conclusion/);
  assert.throws(() => L.validate(mut((e) => { e.caveat = 'Read it carefully.'; })), /check with a lawyer/i);
  assert.throws(() => L.validate(mut((e) => { delete e.provision; })), /provision|citation/);
  assert.throws(() => L.validate(mut((e) => { e.trigger.itemsFound = ['no_such_item']; }), { itemIds: itemIds() }), /unknown item id/);
  assert.doesNotThrow(() => L.validate(mut(() => {}), { itemIds: itemIds(), today }));
});

test('trigger patterns are bounded: each runs in well under 50 ms on a 100 KB adversarial clause', () => {
  const evil = ['penal interest ' + 'x '.repeat(50000), 'shall not ' + 'compete '.repeat(12000), 'terminate ' + 'a'.repeat(100000), 'prepayment ' + ' '.repeat(100000)];
  list.entries.forEach((e) => (e.trigger.patterns || []).concat(e.trigger.excludePatterns || []).forEach((p) => {
    const re = new RegExp(p, 'i');
    evil.forEach((s) => { const t0 = Date.now(); re.test(s); assert.ok(Date.now() - t0 < 50, e.id + ' pattern too slow'); });
  }));
});

test('a restraint clause in an employment contract fires the Section 27 note, linked to its clause, with the source and date', async () => {
  const text = 'EMPLOYMENT AGREEMENT\nThe Employee shall not compete with the Company or work for any competitor for a period of 24 months after leaving.\nSalary is Rs. 50,000 per month.';
  const res = await analyse(text, 'employment');
  const out = L.analyse(res, L.validate(list));
  const n = out.notes.find((x) => x.id === 'ica_s27_restraint');
  assert.ok(n, 'Section 27 note should fire');
  assert.match(n.text, /may conflict with Section 27 of the Indian Contract Act, 1872 - check with a lawyer\./);
  assert.ok(n.span && res.text.slice(n.span.start, n.span.end).includes('shall not compete'));
  assert.equal(n.checkedOn, '2026-11-30');
  assert.match(n.sourceUrl, /^https:\/\/www\.indiacode\.nic\.in\//);
});

test('a note fires only for a document type in appliesTo, and not when its excludePatterns match', async () => {
  const v = L.validate(list);
  const rentalRes = await analyse('RENTAL AGREEMENT\nThe Tenant shall not compete with anyone for a period of 24 months.', 'rental');
  assert.ok(!L.analyse(rentalRes, v).notes.some((x) => x.id === 'ica_s27_restraint'));
  const penalExcluded = fake('The Borrower shall pay penal interest at 2% per month. Penal charges are also levied.', 'loan');
  assert.ok(!L.analyse(penalExcluded, v).notes.some((x) => x.id === 'rbi_penal_charges_2023'));
  const penal = fake('The Borrower shall pay penal interest at 2% per month on overdue amounts.', 'loan');
  const hit = L.analyse(penal, v).notes.find((x) => x.id === 'rbi_penal_charges_2023');
  assert.ok(hit && hit.source === 'pattern');
  assert.match(hit.text, /may conflict with the RBI penal charges circular of 18 August 2023/);
});

test('no entry fires on a document with no matching term; an unsure type returns nothing', async () => {
  const v = L.validate(list);
  const res = await analyse('NOTICE\nThe office is open on weekdays. Please be polite.', 'employment');
  assert.equal(L.analyse(res, v).status, 'none');
  assert.equal(L.analyse({ text: 'x', needsTypePick: true, docType: { type: 'unsure' } }, v).status, 'none');
});

test('the export section carries wording, citation, source URL and date checked, and passes the leak check with the notes included', () => {
  const v = L.validate(list);
  const text = 'LOAN AGREEMENT\nThe Borrower shall pay penal interest at 2% per month on overdue amounts.\nCall 9876543210 for support.';
  const set = R.buildRedactionSet(text);
  const doc = R.applyRedactions(set);
  const res = fake(doc.text, 'loan');
  const law = L.analyse(res, v);
  assert.equal(law.status, 'ok');
  const lines = L.exportLines(law);
  assert.ok(lines.some((l) => /may conflict with/.test(l) && /check with a lawyer/.test(l)));
  assert.ok(lines.some((l) => l.includes('https://www.rbi.org.in/') && l.includes('checked 2026-11-30')));
  const a = A.compute(res, Object.assign(data(), { law: v }), {});
  assert.ok(a.sections.some((s) => /Indian-law notes/.test(s.title)));
  const built = report.buildReport(doc, Object.assign({}, res, { addendum: a }), {});
  ['markdown', 'html', 'summary'].forEach((k) => {
    assert.ok(k === 'summary' || /Indian-law notes/.test(built[k].text), k + ' lacks the law section');
    assert.ok(!built[k].text.includes('9876543210'), k + ' leaks the phone number');
    const r = leak.check({ text: built[k].text, regions: built[k].regions || [], originals: [{ value: '9876543210', type: 'PHONE', placeholder: '[PHONE_1]' }], detect: () => [] });
    assert.equal(r.hits.length, 0, k);
  });
});

test('a hidden law module (tier hide rule) removes the notes from the composer and the export', () => {
  const v = L.validate(list);
  const res = fake('The Borrower shall pay penal interest at 2% per month on overdue amounts.', 'loan');
  const a = A.compute(res, Object.assign(data(), { law: v }), { hidden: { law: true } });
  assert.equal(a.law, null);
  assert.ok(!a.sections.some((s) => /Indian-law/.test(s.title)));
});

test('the law view renders with textContent only (no innerHTML) and the link is rel=noopener noreferrer', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'ui', 'view-law.js'), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(src));
  assert.match(src, /noopener noreferrer/);
  assert.ok(raw.glossary);
});
