'use strict';
// A-SHIP hard gate, part 1 (docs/eval/AI-FEATURES-PROTOCOL.md section 6.5). Exit 0 only when all of these hold for the candidate file:
//   - classify.validate(weights, data/model-params.json modelSha256) passes
//   - the file is under 100 KB (100000 bytes)
//   - every head key is one of the eight heads listed in eval/ai-gates.json
//   - sha256 of the file text (CRLF folded) appears in the FPX-P2-FREEZE commit message, and in eval/clf/results/*.json when a results file exists
//   node eval/clf/verify-weights.cjs <candidate> [--structure-only]     (--structure-only skips the freeze and results comparison)
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { sha256Text } = require('../lib/hash.cjs');
const classify = require('../../js/analysis/classify.js');
const ROOT = path.resolve(__dirname, '..', '..');
const MAX_BYTES = 100000;
// Pure: returns the list of problems (empty = ok). inp: { text, modelSha256, heads, structureOnly, freezeMessage, resultsTexts }.
function verify(inp) {
  const bad = [];
  const bytes = Buffer.byteLength(inp.text);
  if (bytes >= MAX_BYTES) bad.push('file is ' + bytes + ' bytes, limit is under ' + MAX_BYTES);
  let w = null;
  try { w = classify.validate(JSON.parse(inp.text), inp.modelSha256); } catch (e) { bad.push('validate failed: ' + (e && e.message)); }
  if (w) Object.keys(w.heads).forEach((k) => { if (inp.heads.indexOf(k) < 0) bad.push('head key not in the eight: ' + k); });
  if (!inp.structureOnly) {
    const h = sha256Text(inp.text);
    if (!inp.freezeMessage) bad.push('FPX-P2-FREEZE commit not found');
    else if (inp.freezeMessage.indexOf(h) < 0) bad.push('weights sha256 ' + h + ' is not recorded in the P2 freeze commit message');
    (inp.resultsTexts || []).forEach((t) => { if (t.indexOf(h) < 0) bad.push('weights sha256 is not recorded in a results file'); });
  }
  return bad;
}
function gather(file, structureOnly) {
  const text = fs.readFileSync(file, 'utf8');
  const gates = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'ai-gates.json'), 'utf8'));
  const params = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'model-params.json'), 'utf8'));
  const inp = { text, modelSha256: params.modelSha256, heads: gates.A.heads, structureOnly };
  if (!structureOnly) {
    try {
      const sha = require('../lib/ref.cjs').resolveTag('FPX-P2-FREEZE', ROOT);
      inp.freezeMessage = execFileSync('git', ['-C', ROOT, 'log', '-1', '--format=%B', sha], { encoding: 'utf8' });
    } catch (e) { inp.freezeMessage = null; }
    const dir = path.join(ROOT, 'eval', 'clf', 'results');
    inp.resultsTexts = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')) : [];
  }
  return inp;
}
module.exports = { verify, gather, MAX_BYTES };
if (require.main === module) {
  const file = process.argv[2];
  if (!file || file.startsWith('--')) { console.error('usage: verify-weights.cjs <candidate> [--structure-only]'); process.exit(2); }
  try {
    const bad = verify(gather(path.resolve(file), process.argv.indexOf('--structure-only') >= 0));
    if (bad.length) { bad.forEach((b) => console.error('FAIL ' + b)); process.exit(1); }
    console.log('verify-weights: ok sha256 ' + sha256Text(fs.readFileSync(path.resolve(file), 'utf8')));
  } catch (e) { console.error(String(e && e.message || e)); process.exit(1); }
}
