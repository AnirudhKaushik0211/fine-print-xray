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