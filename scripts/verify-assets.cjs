'use strict';
// Recomputes SHA-256 of every vendored file against vendor/MANIFEST.json; fails on any difference, missing or extra file, or a file over 95 MB.
// Also checks the REPORT_CSS hash in index.html when index.html exists. Usage: node scripts/verify-assets.cjs
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const VENDOR = path.resolve(__dirname, '..', 'vendor');
const MAX_FILE = 95 * 1024 * 1024;
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
function verify() {
  const problems = [];
  const mf = path.join(VENDOR, 'MANIFEST.json');
  if (!fs.existsSync(mf)) return ['vendor/MANIFEST.json is missing'];
  const manifest = JSON.parse(fs.readFileSync(mf, 'utf8'));
  const seen = new Set();
  for (const [rel, info] of Object.entries(manifest.files)) {
    const f = path.join(VENDOR, rel);
    seen.add(rel);
    if (!fs.existsSync(f)) { problems.push('missing: ' + rel); continue; }
    const buf = fs.readFileSync(f);
    if (buf.length > MAX_FILE) problems.push('over 95 MB: ' + rel);
    if (buf.length !== info.size) problems.push('size differs: ' + rel);
    if (crypto.createHash('sha256').update(buf).digest('hex') !== info.sha256) problems.push('hash differs: ' + rel);
    if (!info.licence) problems.push('no licence recorded: ' + rel);
  }
  for (const f of walk(VENDOR)) {
    const rel = path.relative(VENDOR, f).split(path.sep).join('/');
    if (rel !== 'MANIFEST.json' && !seen.has(rel)) problems.push('not in manifest: ' + rel);
  }
  return problems;
}
if (require.main === module) {
  const problems = verify();
  const idx = path.resolve(__dirname, '..', 'index.html');
  if (fs.existsSync(idx)) problems.push.apply(problems, require('./build-csp.cjs').check());
  if (problems.length) { problems.forEach((p) => console.error('FAIL ' + p)); process.exit(1); }
  console.log('verify-assets: ok (' + Object.keys(JSON.parse(fs.readFileSync(path.join(VENDOR, 'MANIFEST.json'), 'utf8')).files).length + ' files)');
}
module.exports = { verify };