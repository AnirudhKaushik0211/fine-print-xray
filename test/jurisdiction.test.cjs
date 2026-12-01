'use strict';
// Distant-jurisdiction flag (jurisdiction.js): aliases, countries, unknown city, placeholder case, export text.
const test = require('node:test');
const assert = require('node:assert/strict');
const J = require('../js/analysis/jurisdiction.js');
const { raw, fake } = require('./helpers/addendum-fixtures.cjs');
const places = J.compile(raw.places);
const run = (text, city) => J.analyse(fake(text, 'rental'), places, city);
test('places file: about 120 Indian cities, 30 countries, 20 foreign cities; validation rejects shared names', () => {
  const cities = raw.places.places.filter((p) => p.kind === 'city' && p.india);
  const countries = raw.places.places.filter((p) => p.kind === 'country');
  const foreign = raw.places.places.filter((p) => p.kind === 'city' && !p.india);
  assert.ok(cities.length >= 110 && cities.length <= 140, String(cities.length));
  assert.ok(countries.length >= 28 && countries.length <= 40, String(countries.length));
  assert.ok(foreign.length >= 18 && foreign.length <= 25, String(foreign.length));
  assert.throws(() => J.validate({ schemaVersion: 1, places: [{ id: 'a', names: ['Pune'], kind: 'city' }, { id: 'b', names: ['pune'], kind: 'city' }] }), /shared name/);
});
test('city input validation', () => {
  assert.deepEqual(J.validateCity('  Pune '), { ok: true, value: 'Pune' });
  assert.deepEqual(J.validateCity(''), { ok: true, value: '' });
  assert.equal(J.validateCity('x').ok, false);
  assert.equal(J.validateCity('<script>').ok, false);
  assert.equal(J.validateCity('a'.repeat(61)).ok, false);
  assert.equal(J.validateCity("Hubli-Dharwad St. John's").ok, true);
});
const CLAUSE = 'Any dispute shall be subject to the exclusive jurisdiction of the courts at Mumbai alone.';
test('different city is flagged and the text names the forum, not the entered city', () => {
  const r = run(CLAUSE, 'Pune');
  assert.equal(r.items[0].distant, true);
  assert.equal(r.items[0].text, 'Disputes would be heard in Mumbai, which differs from the city you entered.');
  assert.ok(!/Pune/.test(r.items[0].exportText));
  assert.equal(r.items[0].exportText, 'The forum clause names a place that differs from the city you entered.');
});
test('aliases resolve to one place: Bombay is Mumbai, Bangalore is Bengaluru, Delhi is New Delhi', () => {
  assert.equal(run(CLAUSE, 'Bombay').items[0].distant, false);
  assert.equal(run(CLAUSE.replace('Mumbai', 'Bangalore'), 'Bengaluru').items[0].distant, false);
  assert.equal(run(CLAUSE.replace('Mumbai', 'New Delhi'), 'delhi').items[0].distant, false);
  assert.equal(run(CLAUSE.replace('Mumbai', 'Bombay'), 'Mumbai').items[0].distant, false);
});
test('a foreign city or a country other than India is distant for an Indian city', () => {
  assert.equal(run('The seat of arbitration shall be Singapore.', 'Chennai').items[0].distant, true);
  assert.equal(run('The seat of arbitration shall be London.', 'Chennai').items[0].distant, true);
  assert.equal(run('Courts in the United States only shall have exclusive jurisdiction.', 'Chennai').items[0].distant, true);
});
test('India named as a country does not flag an Indian city', () => {
  const r = run('The courts in India shall have exclusive jurisdiction.', 'Kolkata');
  assert.equal(r.items[0].distant, false);
  assert.equal(r.items[0].state, 'same');
});
test('a city that is not in the list is compared by spelling and says so', () => {
  const r = run(CLAUSE, 'Smalltown');
  assert.equal(r.items[0].distant, true);
  assert.match(r.items[0].text, /Could not recognise your city; compared by spelling\.$/);
  const same = run(CLAUSE, 'mumbai');
  assert.equal(same.items[0].distant, false);
});
test('the entered city, when the place named is a different one, still never appears in the export text', () => {
  const r = run(CLAUSE.replace('Mumbai', 'Navi Mumbai'), 'Mumbai');
  assert.equal(r.items[0].distant, true);
  assert.ok(!/Mumbai/.test(r.items[0].exportText));
});
test('no city entered: names the place and asks for the city', () => {
  const r = run(CLAUSE, '');
  assert.equal(r.items[0].state, 'no_city');
  assert.equal(r.items[0].distant, null);
  assert.match(r.items[0].text, /Enter your city/);
});
test('no place named: cannot check; a redacted address placeholder gives the redaction wording', () => {
  assert.equal(run('The courts shall have exclusive jurisdiction over any dispute.', 'Pune').items[0].text, 'Cannot check: no city or country is named.');
  const r = run('The courts at [ADDRESS_1] shall have exclusive jurisdiction.', 'Pune');
  assert.equal(r.items[0].text, 'Cannot check: the place may be inside redacted text.');
  assert.equal(r.items[0].distant, null);
});
test('no forum clause at all gives status none; word boundaries hold (Pune in "opune")', () => {
  assert.equal(run('The rent is Rs 20,000.', 'Pune').status, 'none');
  assert.deepEqual(run('Exclusive jurisdiction of the courts at Opuneville only.', 'Pune').items[0].places, []);
});
test('place spans slice back to the place name', () => {
  const r = run(CLAUSE, 'Pune');
  const p = r.items[0].places[0];
  assert.equal(CLAUSE.slice(p.span.start, p.span.end), 'Mumbai');
});
