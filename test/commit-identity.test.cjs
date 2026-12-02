'use strict';
// Every commit of this work carries the noreply identity, and this work sits on top of master as recorded (design section 10).
// Fails, never skips, when baseCommit is missing or not an ancestor of HEAD.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { EXPECTED } = require('../eval/lib/identity.cjs');
const ROOT = path.join(__dirname, '..');
const git = (args) => execFileSync('git', ['-C', ROOT].concat(args), { encoding: 'utf8' }).trim();
const prov = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'ai-gates.json'), 'utf8')).provenance;
test('baseCommit is a full SHA, an ancestor of HEAD, and master..baseCommit is empty', () => {
  assert.match(prov.baseCommit, /^[0-9a-f]{40}$/);
  assert.match(prov.masterSha, /^[0-9a-f]{40}$/);
  execFileSync('git', ['-C', ROOT, 'merge-base', '--is-ancestor', prov.baseCommit, 'HEAD']);
  assert.equal(git(['rev-list', prov.masterSha + '..' + prov.baseCommit]), '', 'this work must not rewrite any commit of master');
});
test('every commit in baseCommit..HEAD has the noreply author and committer email', () => {
  const rows = git(['log', '--format=%H %ae %ce', prov.baseCommit + '..HEAD']).split(/\r?\n/).filter(Boolean);
  assert.ok(rows.length >= 1, 'no commits of this work found');
  const bad = rows.filter((r) => { const p = r.split(' '); return p[1] !== EXPECTED || p[2] !== EXPECTED; });
  assert.deepEqual(bad, []);
});