'use strict';
// Writes base64(sha256(REPORT_CSS)) into the style-src of the CSP meta tag in index.html (design 4).
// Usage: node scripts/build-csp.cjs [--check]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const INDEX = path.resolve(__dirname, '..', 'index.html');
function cssHash() {
  const css = require('../js/export/report.js').REPORT_CSS;
  return crypto.createHash('sha256').update(css, 'utf8').digest('base64');
}
function current(html) {
  const m = /style-src 'self' 'sha256-([^']*)'/.exec(html);
  return m ? m[1] : null;
}
function check() {
  const html = fs.readFileSync(INDEX, 'utf8');
  const want = cssHash();
  return current(html) === want ? [] : ['index.html style-src hash differs from REPORT_CSS (run npm run build-csp)'];
}
function build() {
  const html = fs.readFileSync(INDEX, 'utf8');
  const out = html.replace(/style-src 'self' 'sha256-[^']*'/, "style-src 'self' 'sha256-" + cssHash() + "'");
  if (out === html && current(html) !== cssHash()) throw new Error('no style-src entry found in index.html');
  fs.writeFileSync(INDEX, out);
  return cssHash();
}
if (require.main === module) {
  if (process.argv.includes('--check')) { const p = check(); if (p.length) { console.error(p.join('\n')); process.exit(1); } console.log('build-csp: ok'); }
  else console.log('REPORT_CSS hash written: ' + build());
}
module.exports = { check, build, cssHash };