'use strict';
// Prints a Markdown summary of one result file. Dev results carry the label "tuned on this data, not evidence".
// Usage: node eval/report.cjs <result.json> [--g16 pass|fail|na] [--g17 ...] [--g19 ...]
const fs = require('fs');
const path = require('path');
const gate = require('./gate.cjs');
const { aggregate } = require('./metrics.cjs');
const a = process.argv.slice(2);
const file = a.find((x) => !x.startsWith('--') && x !== a[a.indexOf('--g16') + 1] && x !== a[a.indexOf('--g17') + 1] && x !== a[a.indexOf('--g19') + 1]);
if (!file) { console.error('usage: node eval/report.cjs <result.json>'); process.exit(2); }
const res = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
const gates = JSON.parse(fs.readFileSync(path.join(__dirname, 'gates.json'), 'utf8'));
const flag = (n) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : undefined; };
const v = gate.evaluate(res.metrics || aggregate(res.docs), gates, { statics: { G16: flag('--g16'), G17: flag('--g17'), G19: flag('--g19') },
  runtimeLabel: res.runtime === 'node' ? 'node-ort, not the shipping runtime' : '' });
const title = res.split === 'dev' ? 'Dev results (tuned on this data, not evidence)' : 'Held-out results (single run; wide intervals, 16 documents)';
console.log('### ' + title + '\n');
console.log('Split ' + res.split + ', mode ' + res.mode + ', runtime ' + res.runtime + ', documents ' + res.docs.length + ', model SHA-256 ' + (res.model ? res.model.sha256 : 'n/a') + '.\n');
console.log(gate.toMarkdown(v));
