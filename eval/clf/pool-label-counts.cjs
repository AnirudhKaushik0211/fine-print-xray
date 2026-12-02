'use strict';
// Prints, for the 455-document pool (CUAD minus SAMPLE.json), how many documents carry each mapped label (pool level only).
// Labels only; no tool output. The counts informed the held-out SIZE (150) only, never its membership (protocol section 6.1).
const fs = require('fs');
const A = require('./cuad-adapter.cjs');
const C = require('./carve.cjs');
const sample = JSON.parse(fs.readFileSync(C.SAMPLE, 'utf8'));
const S = new Set(sample.cuad.dev.concat(sample.cuad.measure));
const docs = A.loadDocs(require('../lib/external-dir.cjs').externalDir()).filter((d) => !S.has(d.id));
const out = {};
docs.forEach((d) => d.units.forEach((u) => {
  const k = u.docType + '.' + u.itemId;
  out[k] = out[k] || { pool: 0 };
  if (u.goldPresent) out[k].pool++;
}));
console.log(JSON.stringify(out, null, 1));