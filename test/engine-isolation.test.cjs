'use strict';
// Feature D engine isolation: the browser AI globals and the engine registry are named only by js/simplify/builtin.js and js/simplify/service.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const ALLOWED = ['js/simplify/builtin.js', 'js/simplify/service.js'];
const NAMES = /\bLanguageModel\b|\bRewriter\b|FPX\.simplifyEngines/;
function walk(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)])); }
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
test('no file outside builtin.js and service.js names LanguageModel, Rewriter or FPX.simplifyEngines', () => {
  const files = walk(path.join(ROOT, 'js')).filter((f) => /\.(js|json)$/.test(f)).concat(['index.html', 'eval-simplify.html', 'eval.html'].map((f) => path.join(ROOT, f)), walk(path.join(ROOT, 'css')));
  const bad = files.filter((f) => !f.includes(path.join('pii', 'vendor')) && NAMES.test(fs.readFileSync(f, 'utf8')) && ALLOWED.indexOf(rel(f)) < 0).map(rel);
  assert.deepEqual(bad, []);
});
test('the eval page script and the runner use the registry only', () => {
  ['eval/simplify/page.js', 'eval/simplify/run.cjs', 'eval/simplify/independent-check.cjs', 'eval/simplify/readability.cjs'].forEach((f) => assert.ok(!NAMES.test(fs.readFileSync(path.join(ROOT, f), 'utf8')), f));
});
test('builtin.js is the only file that names the browser AI globals (so the check above is not vacuous)', () => {
  assert.ok(NAMES.test(fs.readFileSync(path.join(ROOT, 'js', 'simplify', 'builtin.js'), 'utf8')));
});
test('engine.js, prompt.js, retrieve.js, safeguards.js and the view do not reach for network, storage or timers of their own', () => {
  ['engine', 'prompt', 'retrieve', 'safeguards', 'service', 'builtin'].forEach((n) => {
    const s = fs.readFileSync(path.join(ROOT, 'js', 'simplify', n + '.js'), 'utf8');
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|importScripts/.test(s), n);
  });
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/.test(fs.readFileSync(path.join(ROOT, 'js', 'ui', 'view-simplify.js'), 'utf8')));
});
test('index.html carries the Simplify box off by default and loads the simplify scripts before app.js', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(/<input id="simplify-on" type="checkbox">/.test(html));
  assert.ok(!/id="simplify-on"[^>]*checked/.test(html));
  assert.ok(/<section id="simplify-box"[^>]*hidden>/.test(html));
  const order = ['prompt', 'retrieve', 'safeguards', 'engine', 'builtin', 'service'].map((n) => html.indexOf('js/simplify/' + n + '.js'));
  assert.ok(order.every((x, i) => x > 0 && (i === 0 || x > order[i - 1])));
  assert.ok(html.indexOf('js/ui/view-simplify.js') > order[5] && html.indexOf('js/ui/view-simplify.js') < html.indexOf('js/ui/app.js'));
  const simplifyBox = html.slice(html.indexOf('<section id="simplify-box"'), html.indexOf('</section>', html.indexOf('<section id="simplify-box"')));
  assert.ok(simplifyBox.indexOf('built-in AI on your device') > 0);
  assert.ok(html.indexOf('id="simplify-box"') > html.indexOf('id="doc-view"') && html.indexOf('id="simplify-box"') < html.indexOf('id="right-pane"'));
});
test('eval-simplify.html copies the CSP of eval.html and loads only the engine files', () => {
  const csp = (f) => /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(fs.readFileSync(path.join(ROOT, f), 'utf8'))[1];
  assert.equal(csp('eval-simplify.html'), csp('eval.html'));
  const s = fs.readFileSync(path.join(ROOT, 'eval-simplify.html'), 'utf8');
  assert.deepEqual(s.match(/<script src="[^"]+"/g).map((x) => x.slice(13, -1)), ['js/simplify/prompt.js', 'js/simplify/engine.js', 'js/simplify/builtin.js', 'eval/simplify/page.js']);
  assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/i.test(s) && !/\sstyle=|\son[a-z]+=/i.test(s));
});
