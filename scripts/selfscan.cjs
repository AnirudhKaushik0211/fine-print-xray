'use strict';
// Self scan (design 18). Run before the final build report. Prints every hit with "allowlisted" or "FAIL"; exit code 1 on any FAIL.
// 1. host scan: all-interfaces address, listen( calls and --host outside the allowlist
// 2. URL scan: http:// or https:// outside the allowlist
// 3. storage identifiers in js/
// The patterns are assembled from pieces so this file does not match its own scan.
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const ALL_IF = '0.0.' + '0.0';
const LISTEN = 'listen' + '(';
const HOST_FLAG = '--' + 'host';
const STORAGE = new RegExp('\\b(local' + 'Storage|session' + 'Storage|indexed' + 'DB|document\\.cook' + 'ie|history\\.push' + 'State|caches\\.|Cache' + 'Storage)\\b|location\\.hash\\s*=[^=]');
const SKIP_DIRS = new Set(['node_modules', '.git', '.worktrees', 'vendor']);
function walk(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), out); } else out.push(path.join(dir, e.name));
  }
  return out;
}
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
const files = walk(ROOT, []).filter((f) => /\.(js|cjs|mjs|html|css|json|md|txt)$/.test(f) && !/package-lock\.json$/.test(f));
const hits = [];
function record(kind, f, n, line, allowed) { hits.push({ kind, file: rel(f), line: n, text: line.trim().slice(0, 100), allowed }); }
function hostAllowed(r, line) {
  if (r === 'scripts/serve.cjs' || r === 'scripts/browser.cjs') return line.includes('127.0.0.1') || /\/\/ host-validate\s*$/.test(line);
  return r === 'README.md' || r.startsWith('docs/') || r.startsWith('.agents/');
}
function urlAllowed(r, line) {
  if (/https?:\/\/(127\.0\.0\.1|localhost)/.test(line)) return true;
  if (/xmlns|schemas\.openxmlformats\.org|purl\.org|w3\.org/.test(line)) return true;
  if (r === 'scripts/fetch-assets.cjs') return true; // developer-run once, never at runtime
  if (r.startsWith('data/law/') || r === 'README.md' || r.startsWith('docs/')) return true;
  return false;
}
for (const f of files) {
  const r = rel(f);
  if (r === 'scripts/selfscan.cjs') continue;
  const lines = fs.readFileSync(f, 'utf8').split(/\r?\n/);
  const isApp = /^(index\.html|eval\.html|css\/|js\/|data\/|scripts\/)/.test(r) && !r.startsWith('js/pii/vendor/');
  lines.forEach((line, i) => {
    if (r.startsWith('test/') || r.startsWith('eval/')) {
      // tests and eval scripts may mention the patterns they check; they are scanned for listen( only
      if (line.includes(LISTEN) && !/^test\//.test(r)) record('host', f, i + 1, line, false);
      return;
    }
    if (line.includes(ALL_IF) || line.includes(LISTEN) || line.includes(HOST_FLAG)) record('host', f, i + 1, line, hostAllowed(r, line));
    if (isApp && /https?:\/\//.test(line)) record('url', f, i + 1, line, urlAllowed(r, line));
    if (r.startsWith('js/') && !r.startsWith('js/pii/vendor/') && f.endsWith('.js') && STORAGE.test(line)) record('storage', f, i + 1, line, false);
  });
}
hits.forEach((h) => console.log((h.allowed ? 'allowlisted ' : 'FAIL ') + h.kind + ' ' + h.file + ':' + h.line + '  ' + h.text));
const fails = hits.filter((h) => !h.allowed);
// CSP meta must match REPORT_CSS (build-csp --check)
const cspProblems = fs.existsSync(path.join(ROOT, 'index.html')) ? require('./build-csp.cjs').check() : [];
cspProblems.forEach((p) => console.log('FAIL csp ' + p));
console.log('selfscan: ' + hits.length + ' hits, ' + fails.length + ' FAIL, ' + cspProblems.length + ' CSP problems');
process.exit(fails.length || cspProblems.length ? 1 : 0);
