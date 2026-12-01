'use strict';
// Shared helpers for addendum tests: compiled data files and a rules-only pipeline run over a text. No network, no model.
const fs = require('node:fs');
const path = require('node:path');
const G = require('../../js/analysis/glossary.js');
const J = require('../../js/analysis/jurisdiction.js');
const DATA = path.join(__dirname, '..', '..', 'data');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), 'utf8'));
const raw = { glossary: rd('glossary.json'), vague: rd('vague.json'), roles: rd('roles.json'), places: rd('places.json'), overreach: rd('overreach.json') };
function data() {
  return { glossary: G.compile(raw.glossary), vague: raw.vague, roles: raw.roles, places: J.compile(raw.places), overreach: raw.overreach };
}
// Runs the rules-only pipeline over text that is already redacted (placeholders in place). type forces the document type.
// The checklists (validated against the adversarial regex set) are loaded only by tests that need a pipeline run.
async function analyse(text, type) {
  const P = require('../../js/analysis/pipeline.js');
  const { checklists, doctypes, params } = require('./analysis-fixtures.cjs');
  return P.run({ redactedDoc: text, checklists, doctypes, params, user: {}, docTypeOverride: type });
}
// A hand-made result: just enough for modules that read text, clauses and docType.
function fake(text, type, extra) {
  const clauses = [];
  let pos = 0;
  text.split('\n').forEach((ln) => { if (ln.trim()) clauses.push({ id: clauses.length, start: pos, end: pos + ln.length }); pos += ln.length + 1; });
  return Object.assign({ text, clauses, docType: { type, label: type }, findings: [], missing: { items: [] }, checklist: { items: [] } }, extra || {});
}
module.exports = { raw, data, analyse, fake, rd };
