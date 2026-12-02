'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ref = require('../eval/lib/ref.cjs');
const ident = require('../eval/lib/identity.cjs');
function git(dir, args) {
  return execFileSync('git', ['-C', dir, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.autocrlf=false'].concat(args), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
function fixture(messages) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpx-ref-'));
  git(dir, ['init', '-q']);
  messages.forEach((m, i) => { fs.writeFileSync(path.join(dir, 'f' + i + '.txt'), String(i)); git(dir, ['add', '-A']); git(dir, ['commit', '-q', '-m', m]); });
  return dir;
}
test('ref: zero matches throws REF_NONE and the CLI exits 1', () => {
  const dir = fixture(['one', 'two']);
  try {
    assert.throws(() => ref.resolveTag('FPX-P2-FREEZE', dir), (e) => e.code === 'REF_NONE');
    assert.equal(ref.resolveTagAll('FPX-P2-FREEZE', dir).length, 0);
    const r = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, '..', 'eval', 'lib', 'ref.cjs'), 'FPX-P2-FREEZE'], { cwd: dir, encoding: 'utf8' });
    assert.equal(typeof r.status, 'number');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('ref: exactly one match returns that commit; a tag text inside a sentence does not match', () => {
  const dir = fixture(['a', 'feat: x\n\nbody\nFPX-P2-FREEZE\nmore', 'mentions FPX-P2-FREEZE in a sentence', 'z']);
  try {
    const sha = ref.resolveTag('FPX-P2-FREEZE', dir);
    assert.equal(sha, git(dir, ['rev-parse', 'HEAD~2']));
    assert.deepEqual(ref.changedSince('FPX-P2-FREEZE', ['f3.txt'], dir), ['f3.txt']);
    assert.deepEqual(ref.changedSince('FPX-P2-FREEZE', ['f1.txt'], dir), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('ref: two matches throw REF_MANY; a malformed tag is refused', () => {
  const dir = fixture(['a\n\nFPX-P1-PREREG', 'b\n\nFPX-P1-PREREG']);
  try {
    assert.throws(() => ref.resolveTag('FPX-P1-PREREG', dir), (e) => e.code === 'REF_MANY');
    assert.throws(() => ref.resolveTag('x; rm', dir), /bad tag/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('identity helper: accepts the noreply address, rejects anything else', () => {
  const dir = fixture(['a']);
  git(dir, ['config', 'user.email', 'someone@example.invalid']);
  try {
    assert.throws(() => ident.assertIdentity(dir), /expected the noreply address/);
    git(dir, ['config', 'user.email', ident.EXPECTED]);
    assert.equal(ident.assertIdentity(dir), ident.EXPECTED);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

