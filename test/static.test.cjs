'use strict';
// Static checks over js/: no browser storage, no network listeners, vendored guard is byte-identical to its provenance record.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const JS = path.join(__dirname, '..', 'js');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
test('js/ never uses localStorage, sessionStorage, indexedDB, cookies or caches', () => {
  const bad = /\b(localStorage|sessionStorage|indexedDB|document\.cookie|caches\.|CacheStorage)\b/;
  for (const f of walk(JS).filter((x) => x.endsWith('.js'))) {
    assert.ok(!bad.test(fs.readFileSync(f, 'utf8')), f);
  }
});
test('js/ contains no listen( call and no remote URLs', () => {
  for (const f of walk(JS).filter((x) => x.endsWith('.js') && !x.includes(path.join('pii', 'vendor')))) {
    const s = fs.readFileSync(f, 'utf8');
    assert.ok(!/\.listen\(/.test(s), f);
    assert.ok(!/https?:\/\//.test(s.replace(/xmlns:w="[^"]*"/g, '')), f);
  }
});
test('vendored guard files match PROVENANCE.md hashes', () => {
  const prov = fs.readFileSync(path.join(JS, 'pii', 'vendor', 'PROVENANCE.md'), 'utf8');
  const rows = [...prov.matchAll(/\| (\w+\.js) \| (indiapii-guard\/js\/\w+\.js) \| ([0-9a-f]{64}) \|/g)];
  assert.equal(rows.length, 5);
  for (const [, file, , hash] of rows) {
    const got = crypto.createHash('sha256').update(fs.readFileSync(path.join(JS, 'pii', 'vendor', file))).digest('hex');
    assert.equal(got, hash, file);
  }
});
test('ASCII-safe docs and inclusive language in js/ and data/', () => {
  const banned = /\b(master|slave|whitelist|blacklist)\b/i;
  for (const f of walk(JS).concat(walk(path.join(__dirname, '..', 'data')))) {
    if (f.includes(path.join('pii', 'vendor')) && !f.endsWith('PROVENANCE.md')) continue;
    assert.ok(!banned.test(fs.readFileSync(f, 'utf8')), f);
  }
});
// ---- FEAT-003 additions: CSP, assets, host scan, server, DOM hooks, extension points ----
const { spawnSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
test('index.html CSP: required directives, REPORT_CSS hash, no inline script, no style attributes', () => {
  const html = read('index.html');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html);
  assert.ok(csp, 'CSP meta missing');
  const want = ["default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "worker-src 'self'", "img-src 'self' data:", "connect-src 'self'",
    "font-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-src 'self'"];
  for (const d of want) assert.ok(csp[1].includes(d), d);
  assert.ok(!csp[1].includes('unsafe-inline') && !/(?<!wasm-)unsafe-eval/.test(csp[1]));
  const hash = crypto.createHash('sha256').update(require('../js/export/report.js').REPORT_CSS, 'utf8').digest('base64');
  assert.ok(csp[1].includes("style-src 'self' 'sha256-" + hash + "'"), 'style-src hash differs from REPORT_CSS');
  assert.ok(/<meta name="referrer" content="no-referrer">/.test(html));
  for (const f of ['index.html', 'eval.html']) {
    const s = read(f);
    assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/i.test(s), f + ' has an inline script');
    assert.ok(!/\sstyle=/.test(s), f + ' has a style attribute');
    assert.ok(!/\son[a-z]+=/i.test(s), f + ' has an inline handler');
  }
});
test('report HTML style hash matches REPORT_CSS and one style element', () => {
  const rep = require('../js/export/report.js');
  const out = rep.buildHtml({ text: 'x', counts: { details: 0, occurrences: 0 }, typeCounts: {} }, { docType: {}, findings: [], costs: [], missing: { items: [] }, summary: { top: [], headline: null } }, {});
  assert.equal((out.text.match(/<style>/g) || []).length, 1);
  assert.ok(out.text.includes('<style>' + rep.REPORT_CSS + '</style>'));
});
test('vendored assets match vendor/MANIFEST.json', () => {
  assert.deepEqual(require('../scripts/verify-assets.cjs').verify(), []);
});
test('host scan (selfscan.cjs) reports no FAIL', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'selfscan.cjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});
test('only serve.cjs and browser.cjs call listen(', () => {
  const needle = 'listen' + '(';
  for (const f of walk(path.join(ROOT, 'scripts')).filter((x) => x.endsWith('.cjs'))) {
    const base = path.basename(f);
    if (base === 'serve.cjs' || base === 'browser.cjs' || base === 'selfscan.cjs') continue;
    assert.ok(!fs.readFileSync(f, 'utf8').includes(needle), base);
  }
  const serve = read('scripts/serve.cjs');
  for (const line of serve.split('\n').filter((l) => l.includes(needle))) assert.ok(line.includes("'127.0.0.1'"), line);
});
test('serve.cjs refuses non-loopback hosts and bad ports, and binds 127.0.0.1', async () => {
  const run = (args, env) => spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'serve.cjs')].concat(args), { encoding: 'utf8', timeout: 8000, env: Object.assign({}, process.env, env || {}) });
  assert.equal(run(['--host', '0.0.0.0', '--port', '45999']).status, 2);
  assert.equal(run(['--port', '45999'], { HOST: '192.168.1.5' }).status, 2);
  assert.equal(run(['--port', '80']).status, 2);
  assert.equal(run(['--port', '70000']).status, 2);
  assert.equal(run(['--port', 'abc']).status, 2);
  const serve = require('../scripts/serve.cjs');
  assert.equal(serve.validateHost('localhost'), true);
  assert.equal(serve.validateHost('0.0.0.0'), false);
  await assert.rejects(serve.start({ port: 80 }), /Invalid port/);
  await assert.rejects(serve.start({ port: 45998, host: '10.0.0.1' }), /Invalid host/);
  const s = await serve.start({ port: 0 });
  try {
    assert.equal(s.server.address().address, '127.0.0.1');
    const http = require('node:http');
    const code = await new Promise((resolve) => { const rq = http.request({ host: '127.0.0.1', port: s.port, method: 'POST', path: '/' }, (res) => { res.resume(); resolve(res.statusCode); }); rq.end(); });
    assert.equal(code, 405);
    const trav = await new Promise((resolve) => { const rq = http.request({ host: '127.0.0.1', port: s.port, method: 'GET', path: '/..%2f..%2fpackage.json' }, (res) => { res.resume(); resolve(res.statusCode); }); rq.end(); });
    assert.ok(trav === 403 || trav === 404, String(trav));
    const wasm = await new Promise((resolve) => { const rq = http.request({ host: '127.0.0.1', port: s.port, method: 'HEAD', path: '/vendor/ort/ort-wasm-simd-threaded.jsep.wasm' }, (res) => { res.resume(); resolve(res.headers['content-type']); }); rq.end(); });
    assert.equal(wasm, 'application/wasm');
  } finally { await s.close(); }
});
test('index.html has the required DOM hooks and empty extension mounts', () => {
  const html = read('index.html');
  for (const id of ['doc-view', 'redaction-banner', 'results', 'aha', 'missing-list', 'cost-results', 'export-format', 'export-preview', 'model-status', 'disclaimer', 'show-original']) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.ok(html.includes('<section id="doc-view" data-view="redacted"'));
  for (const name of ['costs-deadlines', 'balance', 'vague-wording', 'questions', 'law-notes', 'compare']) {
    assert.ok(new RegExp('data-ext="' + name + '"[^>]*></section>').test(html), 'mount ' + name + ' missing or not empty');
  }
  const rep = require('../js/export/report.js');
  assert.ok(html.replace(/\s+/g, ' ').includes(rep.DISCLAIMER), 'fixed disclaimer text differs');
});
test('js/ never assigns innerHTML or outerHTML or writes with document.write', () => {
  for (const f of walk(JS).filter((x) => x.endsWith('.js') && !x.includes(path.join('pii', 'vendor')))) {
    assert.ok(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write/.test(fs.readFileSync(f, 'utf8')), f);
  }
});
test('inclusive language in scripts, css, html and docs', () => {
  const banned = /\b(master|slave|whitelist|blacklist)\b/i;
  const list = ['index.html', 'eval.html', 'css/app.css'].map((x) => path.join(ROOT, x)).concat(walk(path.join(ROOT, 'scripts')));
  if (fs.existsSync(path.join(ROOT, 'docs'))) list.push(...walk(path.join(ROOT, 'docs')).filter((x) => x.endsWith('.md')));
  for (const f of list) assert.ok(!banned.test(fs.readFileSync(f, 'utf8')), f);
});
test('docs are ASCII only', () => {
  const docs = fs.existsSync(path.join(ROOT, 'docs')) ? walk(path.join(ROOT, 'docs')).filter((x) => x.endsWith('.md')) : [];
  for (const f of docs.concat(fs.existsSync(path.join(ROOT, 'README.md')) ? [path.join(ROOT, 'README.md')] : [])) {
    assert.ok(!/[^\x00-\x7F]/.test(fs.readFileSync(f, 'utf8')), f);
  }
});
test('sample documents exist for all eight types and carry visible fake details', async () => {
  const redaction = require('../js/pii/redaction.js');
  const ids = ['rental', 'employment', 'loan', 'card_emi', 'insurance', 'nda', 'tos', 'vendor'];
  for (const id of ids) {
    const t = read('data/samples/' + id + '.txt');
    assert.ok(t.length > 400, id);
    assert.ok(redaction.applyRedactions(redaction.buildRedactionSet(t)).counts.details >= 3, id + ' shows too little redaction');
  }
});
test('index.html: drop zone has a button role and name; input notice sits after the analysis note; type picker label has an id', () => {
  const html = read('index.html');
  assert.ok(/<div id="drop-zone"[^>]*role="button"[^>]*aria-label="Choose a file or drop one here \(\.txt, \.pdf or \.docx\)"/.test(html));
  assert.ok(/<p id="analysis-note"[^>]*><\/p>\s*<p id="input-notice" class="warn" role="status" hidden><\/p>/.test(html));
  assert.ok(html.includes('<label id="type-picker-label" for="type-select">Document type not identified. Pick one:</label>'));
});
test('app.js wording: type picker label and redaction group button names', () => {
  const vm = require('node:vm');
  const sb = { FPX: {}, document: { readyState: 'loading', addEventListener() {} }, setTimeout };
  sb.self = sb;
  vm.createContext(sb);
  vm.runInContext(read('js/ui/app.js'), sb);
  const t = sb.FPX.appText;
  assert.equal(t.typePickLabel(true), 'Document type not identified. Pick one:');
  assert.equal(t.typePickLabel(false), 'Document type: pick a different one if this is wrong.');
  assert.equal(t.groupButtonLabel({ active: true, ph: '[NAME_1]', type: 'NAME' }), 'Keep [NAME_1] visible');
  assert.equal(t.groupButtonLabel({ active: false, ph: '[NAME_1]', type: 'NAME' }), 'Hide NAME again');
});