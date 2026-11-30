'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const NG = require('../js/analysis/netguard.js');
function fakeGlobal() {
  const calls = [];
  function XMLHttpRequest() {}
  XMLHttpRequest.prototype.open = function (m, u) { calls.push(['xhr', u]); };
  return { calls, location: { origin: 'http://127.0.0.1:4401', href: 'http://127.0.0.1:4401/index.html' }, XMLHttpRequest,
    fetch: function (u) { calls.push(['fetch', typeof u === 'string' ? u : u.url]); return Promise.resolve('ok'); } };
}
const blocked = (e) => e.code === 'NETWORK_BLOCKED';
test('same-origin and relative URLs pass; other origins throw before a request', async () => {
  const g = fakeGlobal();
  NG.guardNetwork(g);
  assert.equal(await g.fetch('http://127.0.0.1:4401/vendor/models/x.onnx'), 'ok');
  assert.equal(await g.fetch('vendor/models/x.onnx'), 'ok');
  assert.equal(await g.fetch('/data/doctypes.json'), 'ok');
  assert.throws(() => g.fetch('http://example.org/x'), blocked);
  assert.throws(() => g.fetch('//evil.example/x'), blocked);
  assert.throws(() => g.fetch({ url: 'http://127.0.0.1:4402/x' }), blocked);
  assert.equal(g.calls.length, 4 - 1);
});
test('XMLHttpRequest.open is guarded and restore() undoes the guard', () => {
  const g = fakeGlobal();
  const guard = NG.guardNetwork(g);
  const x = new g.XMLHttpRequest();
  x.open('GET', '/a.json');
  assert.throws(() => x.open('GET', 'http://example.org/a'), blocked);
  guard.restore();
  x.open('GET', 'http://example.org/a');
  assert.equal(g.calls.length, 2);
});
