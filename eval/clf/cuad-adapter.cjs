'use strict';
// CUAD adapter for the AI-feature evals. The label-to-item mapping is copied verbatim from docs/eval/EXTERNAL-BENCHMARK-PROTOCOL.md
// section 3.1 (it is the same table eval/external-benchmark/run-external.cjs uses). test/prereg-ai.test.cjs pins its SHA-256 to the value
// recorded in docs/eval/AI-FEATURES-PROTOCOL.md. Gold spans are in the original text T (CUAD "context").
const fs = require('fs');
const path = require('path');
const { sha256Text } = require('../lib/hash.cjs');
const CUAD_MAP = {
  vendor: {
    term_and_start: ['Effective Date', 'Expiration Date'],
    auto_renewal: ['Renewal Term', 'Notice Period To Terminate Renewal'],
    liability_cap: ['Cap On Liability'],
    arbitration_jurisdiction: ['Governing Law'],
    termination_kill_fee: ['Termination For Convenience'],
    ip_deliverables: ['Ip Ownership Assignment']
  },
  employment: { non_compete: ['Non-Compete'], non_solicit: ['No-Solicit Of Customers', 'No-Solicit Of Employees'] }
};
function mappingHash() { return sha256Text(JSON.stringify(CUAD_MAP)); }
function cuadFile(externalDir) { return path.join(externalDir, 'CUAD_v1', 'CUAD_v1', 'CUAD_v1.json'); }
function readData(externalDir) {
  const f = cuadFile(externalDir);
  if (!fs.existsSync(f)) { const e = new Error('CUAD file not found: ' + f); e.code = 'EXTERNAL_MISSING'; throw e; }
  return JSON.parse(fs.readFileSync(f, 'utf8')).data;
}
// Titles and contexts only: no label is returned from here.
function loadTitlesContexts(externalDir) {
  return readData(externalDir).map((d) => ({ title: d.title, context: d.paragraphs[0].context }));
}
// Full documents with the mapped units, for training and for the held-out run (never for the carve).
function loadDocs(externalDir, titles) {
  const want = titles ? new Set(titles) : null;
  const out = [];
  readData(externalDir).forEach((d) => {
    if (want && !want.has(d.title)) return;
    const par = d.paragraphs[0];
    const labels = {};
    par.qas.forEach((q) => { labels[q.id.split('__').pop()] = q.answers || []; });
    const units = [];
    Object.keys(CUAD_MAP).forEach((dt) => Object.keys(CUAD_MAP[dt]).forEach((item) => {
      const spans = [];
      CUAD_MAP[dt][item].forEach((lab) => (labels[lab] || []).forEach((a) => { if (a.text) spans.push({ start: a.answer_start, end: a.answer_start + a.text.length }); }));
      units.push({ docType: dt, itemId: item, goldPresent: spans.length > 0, goldSpans: spans });
    }));
    out.push({ id: d.title, text: par.context, labels, units });
  });
  return out;
}
module.exports = { CUAD_MAP, mappingHash, loadTitlesContexts, loadDocs, cuadFile };