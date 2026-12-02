'use strict';
// Deterministic sample selection for the external benchmark (protocol: docs/eval/EXTERNAL-BENCHMARK-PROTOCOL.md).
// Selects ids only. It reads dataset file names and ids, never runs the tool, never reads any label for scoring.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const EXT = path.join(__dirname, '..', 'external');
const OUT = path.join(__dirname, '..', 'external-benchmark', 'SAMPLE.json');
const SEED = 20261202;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function pick(ids, nDev, nMeasure, seed) {
  const a = ids.slice().sort();
  const r = mulberry32(seed);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return { pool: ids.length, dev: a.slice(0, nDev), measure: a.slice(nDev, nDev + nMeasure) };
}
const cuad = JSON.parse(fs.readFileSync(path.join(EXT, 'CUAD_v1', 'CUAD_v1', 'CUAD_v1.json'), 'utf8'));
const nliTest = JSON.parse(fs.readFileSync(path.join(EXT, 'contract-nli', 'test.json'), 'utf8'));
const nliDev = JSON.parse(fs.readFileSync(path.join(EXT, 'contract-nli', 'dev.json'), 'utf8'));
const clau = fs.readdirSync(path.join(EXT, 'claudette-ToS', 'ToS', 'Labels_A')).filter((f) => f.endsWith('.txt')).map((f) => f.replace(/\.txt$/, ''));

const out = {
  seed: SEED,
  algorithm: 'ids sorted lexicographically, Fisher-Yates shuffle (descending i) with mulberry32(seed), first nDev = dev slice, next nMeasure = measured sample',
  cuad: pick(cuad.data.map((d) => d.title), 5, 50, SEED),
  contractnli: {
    dev: pick(nliDev.documents.map((d) => String(d.id)), 3, 0, SEED + 1).dev,
    measure: pick(nliTest.documents.map((d) => String(d.id)), 0, 20, SEED + 2).measure,
    pools: { dev_split: nliDev.documents.length, test_split: nliTest.documents.length }
  },
  claudette: pick(clau, 3, 47, SEED + 3)
};
const json = JSON.stringify(out, null, 2) + '\n';
fs.writeFileSync(OUT, json);
console.log('sha256', crypto.createHash('sha256').update(json).digest('hex'));
console.log(out.cuad.dev.length, out.cuad.measure.length, out.contractnli.dev.length, out.contractnli.measure.length, out.claudette.dev.length, out.claudette.measure.length);
