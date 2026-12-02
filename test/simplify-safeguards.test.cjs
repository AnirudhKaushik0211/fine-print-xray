'use strict';
// Feature D safeguards (design 8.4 items 1 and 2): preservation, no new terms, obligation and negation.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sg = require('../js/simplify/safeguards.js');
sg.setCommonWords(fs.readFileSync(path.join(__dirname, '..', 'data', 'common-words.txt'), 'utf8').split(/\r?\n/));
const classes = (t) => sg.modals(t).classes;
const ctx = (highlight, output, more) => Object.assign({ highlight, output, defined: [], glossary: [], clause: '' }, more || {});
// ---------- lexicon ----------
test('lexicon: every phrase in both positions (highlight and output)', () => {
  assert.equal(sg.LEXICON.length, 3);
  sg.LEXICON.forEach(([cls, phrases]) => {
    phrases.forEach((p) => {
      const withP = 'The tenant ' + p + ' pay the rent.';
      const without = 'The tenant pays the rent.';
      assert.deepEqual(classes(withP), [cls], p);
      assert.equal(sg.checkObligation(withP, withP).ok, true, 'same phrase ' + p);
      assert.equal(sg.checkObligation(withP, without).ok, false, 'phrase dropped from the output: ' + p);
      assert.equal(sg.checkObligation(without, withP).ok, false, 'phrase added to the output: ' + p);
      assert.equal(sg.check(ctx(withP, without)).reason, 'obligation_negation', p);
    });
  });
});
test('lexicon: precedence, "may not" is PROHIBIT only and each match consumes its characters', () => {
  assert.deepEqual(classes('The tenant may not sublet.'), ['PROHIBIT']);
  assert.deepEqual(classes('The tenant shall not sublet.'), ['PROHIBIT']);
  assert.deepEqual(classes('The tenant will not sublet.'), ['PROHIBIT']);
  assert.deepEqual(classes('The tenant must pay and may leave.'), ['OBLIGE', 'PERMIT']);
  assert.deepEqual(classes('The tenant is not permitted to sublet.'), ['PROHIBIT']);
  assert.deepEqual(classes('The tenant is required to pay.'), ['OBLIGE']);
});
test('lexicon: boundary rows from design 8.4(2)', () => {
  const rows = [
    ['scan the page', [], false], ['cancel the order', [], false], ['the mayor', [], false], ['a willing buyer', [], false],
    ['May 1, 2025', [], false], ['May 2025', [], false], ['May the tenant leave', ['PERMIT'], false], ['the tenant may leave', ['PERMIT'], false],
    ["can't", ['PROHIBIT'], true], ['can not', ['PROHIBIT'], true], ['cannot', ['PROHIBIT'], true], ["won't", ['PROHIBIT'], true],
    ["don't", [], true], ['needs to pay', ['OBLIGE'], false], ['can\u2019t', ['PROHIBIT'], true]
  ];
  rows.forEach(([t, cls, neg]) => {
    const m = sg.modals(t);
    assert.deepEqual(m.classes, cls, t);
    assert.equal(m.negation, neg, 'negation of ' + t);
  });
});
test('lexicon: capital May is a month only before a day number or a four-digit year; placeholders are ignored', () => {
  assert.deepEqual(classes('Payment is due on May 31 each year.'), []);
  assert.deepEqual(classes('May 1st is the date.'), []);
  assert.deepEqual(classes('May the tenant leave.'), ['PERMIT']);
  assert.deepEqual(classes('May [NAME_1] leave?'), ['PERMIT']);
  assert.deepEqual(classes('[PERSON_1] [MAY_1] pay'), []);
  assert.deepEqual(classes('the tenant may 2025'), ['PERMIT']);
});
test('negation: not, no, never, neither, nor, without, cannot, n\'t and unless; the flag must match', () => {
  ['not', 'no', 'never', 'neither', 'nor', 'without', 'unless'].forEach((w) => assert.equal(sg.modals('Pay ' + w + ' later.').negation, true, w));
  assert.equal(sg.modals('Pay later.').negation, false);
  assert.equal(sg.checkObligation('The tenant shall pay unless the landlord agrees.', 'The tenant must pay.').ok, false);
  assert.equal(sg.checkObligation('The tenant shall not pay.', 'The tenant must pay.').ok, false);
  assert.equal(sg.checkObligation('The tenant shall pay.', 'The tenant must pay.').ok, true);
});
// ---------- preservation ----------
test('preservation: one year does not satisfy 12 months, in either direction', () => {
  assert.equal(sg.check(ctx('The Tenant shall pay within 12 months.', 'The Tenant must pay within one year.')).reason, 'number');
  assert.equal(sg.check(ctx('The Tenant shall pay within one year.', 'The Tenant must pay within 12 months.')).reason, 'number');
  assert.equal(sg.check(ctx('The Tenant shall pay within 12 months.', 'The Tenant must pay within twelve months.')).ok, true);
  assert.equal(sg.check(ctx('The Tenant shall pay within 12 months.', 'The Tenant must pay within 12-month time.')).ok, true);
});
test('preservation: amounts, percentages, durations, dates, number words and placeholders', () => {
  const ok = (h, o) => assert.equal(sg.check(ctx(h, o)).ok, true, h + ' => ' + o);
  const bad = (h, o) => assert.equal(sg.check(ctx(h, o)).reason, 'number', h + ' => ' + o);
  ok('Pay Rs. 1,50,000 now.', 'Pay Rs 150000 now.');
  ok('Pay Rs. 5,000 now.', 'Pay 5,000 rupees now.');
  ok('Pay Rs. 5,000 now.', 'Pay \u20B95000 now.');
  bad('Pay Rs. 5,000 now.', 'Pay Rs. 5,00 now.');
  bad('Pay Rs. 5,000 now.', 'Pay now.');
  ok('Interest is 5% a year.', 'Interest is five percent a year.');
  bad('Interest is 5% a year.', 'Interest is 6% a year.');
  ok('Notice of thirty (30) days.', 'Notice of 30 days.');
  ok('Notice of thirty days.', 'Notice of 30 days.');
  bad('Notice of 30 days.', 'Notice of 30 weeks.');
  ok('Due on 1 January 2025.', 'Due on January 1, 2025.');
  ok('Due on 01/03/2025.', 'Due on 1 March 2025.');
  ok('Due on 2025-03-01.', 'Due on 1 March 2025.');
  bad('Due on 1 January 2025.', 'Due on 2 January 2025.');
  ok('Pay twenty-five days later.', 'Pay 25 days later.');
  ok('Pay one hundred and five now.', 'Pay 105 now.');
  ok('[PERSON_1] shall pay [AMOUNT_2].', '[PERSON_1] must pay [AMOUNT_2].');
  bad('[PERSON_1] shall pay.', 'The person must pay.');
});
test('preservation: "one" counts only before a unit or magnitude, month names only beside a day or year', () => {
  assert.equal(sg.check(ctx('No one may enter.', 'Any person may enter.')).reason, 'obligation_negation');
  assert.deepEqual(sg.extractTokens('No one may enter in March or May.'), []);
  assert.ok(sg.extractTokens('Pay one time only.').indexOf('Q:1:time') >= 0);
  assert.ok(sg.extractTokens('Pay one month later.').indexOf('Q:1:month') >= 0);
  assert.equal(sg.check(ctx('The tenant pays one time.', 'The tenant pays once.')).reason, 'number');
  assert.ok(sg.extractTokens('Due on 1 May 2025.').indexOf('D:2025-05-01') >= 0);
  assert.ok(sg.extractTokens('Due in May 2025.').indexOf('D:2025-05') >= 0);
});
test('no new numbers: an added number, amount, date or placeholder fails; numbers of the clause context do not help', () => {
  assert.equal(sg.check(ctx('The Tenant shall pay rent.', 'The Tenant must pay rent of 5000.', { clause: 'Rent is Rs. 5000.' })).reason, 'number');
  assert.equal(sg.check(ctx('The Tenant shall pay rent.', 'The Tenant must pay rent within 30 days.')).reason, 'number');
  assert.equal(sg.check(ctx('The Tenant shall pay rent.', 'The Tenant must pay [AMOUNT_1].')).reason, 'number');
  assert.equal(sg.check(ctx('The Tenant shall pay rent.', 'The Tenant must pay rent by 1 January 2025.')).reason, 'number');
  assert.equal(sg.check(ctx('The Tenant shall pay rent.', 'The Tenant must pay rent in rupees.')).reason, 'number');
});
// ---------- no new terms ----------
test('no new terms: capitalised, ALL-CAPS and quoted terms must come from the allowed set', () => {
  const h = 'The Tenant shall pay the Rent to the Landlord.';
  assert.equal(sg.check(ctx(h, 'The Tenant must pay the Rent to the Landlord.')).ok, true);
  assert.equal(sg.check(ctx(h, 'The Tenant must pay the Rent to Acme.')).reason, 'new_term');
  assert.equal(sg.check(ctx(h, 'The Tenant must pay the EMI to the Landlord.')).reason, 'new_term');
  assert.equal(sg.check(ctx(h, 'The Tenant must pay the Rent to the "Owner".')).reason, 'new_term');
  assert.equal(sg.check(ctx(h, 'The Tenant must pay the Rent to the "landlord".')).ok, true);
  assert.equal(sg.check(ctx(h, 'Landlord gets the Rent. The Tenant must pay.')).ok, true);
});
test('no new terms: defined terms, glossary terms and the clause capitals extend the allowed set; lower-case ideas pass (known limit)', () => {
  const h = 'The Tenant shall pay the rent.';
  const o = 'The Tenant must pay the rent to the Lessor under the Indemnity.';
  assert.equal(sg.check(ctx(h, o)).reason, 'new_term');
  assert.equal(sg.check(ctx(h, o, { defined: [{ term: 'Lessor', definition: 'the owner of the flat' }], glossary: [{ term: 'Indemnity' }] })).ok, true);
  assert.equal(sg.check(ctx(h, o, { clause: 'The Lessor and the Indemnity are described here.' })).ok, true);
  assert.equal(sg.check(ctx(h, 'The Tenant must pay the rent and any penalty or insurance cost.')).ok, true);
});
test('no new terms: sentence-initial words are checked unless they are function words or in common-words.txt', () => {
  const h = 'The Tenant shall pay the rent.';
  assert.equal(sg.check(ctx(h, 'The Tenant must pay the rent. You must pay on time.')).ok, true);
  assert.equal(sg.check(ctx(h, 'The Tenant must pay the rent. Penalties apply.')).reason, 'new_term');
  assert.equal(sg.check(ctx(h, 'The Tenant must pay the rent. Notice is needed.')).ok, true);
  assert.equal(sg.checkNewTerms('Rent is due. Notice is given.', { highlight: '' }).ok, true);
});
test('check order: number first, then new term, then obligation and negation', () => {
  assert.equal(sg.check(ctx('The Tenant shall pay 5 days.', 'Acme can pay 6 days.')).reason, 'number');
  assert.equal(sg.check(ctx('The Tenant shall pay 5 days.', 'Acme can pay 5 days.')).reason, 'new_term');
  assert.equal(sg.check(ctx('The Tenant shall pay 5 days.', 'The Tenant can pay 5 days.')).reason, 'obligation_negation');
  assert.equal(sg.check(ctx('The Tenant shall pay 5 days.', 'The Tenant must pay 5 days.')).ok, true);
});
