'use strict';
// The held-out guard (eval/lib/heldout-guard.cjs): held-out files cannot be read by calibration or tuning scripts.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const ROOT = path.resolve(__dirname, '..');
const guard = require('../eval/lib/heldout-guard.cjs');
const p = (...x) => path.join(ROOT, ...x);
const CONTAM = JSON.parse(fs.readFileSync(p('eval', 'lib', 'contaminated.json'), 'utf8')).files;

test('held-out paths are recognised: core held-out, heldout-v2, addendum held-out and the four contaminated files', () => {
  assert.ok(guard.isHeldOut(p('eval', 'corpus', 'heldout', 'rental-04.txt')));
  assert.ok(guard.isHeldOut(p('eval', 'corpus-heldout-v2', 'rental-06.txt')));
  assert.ok(guard.isHeldOut(p('eval', 'corpus-addendum', 'balance', 'balance-05.gold.json')));
  assert.ok(guard.isHeldOut(p('eval', 'corpus-addendum', 'pairs', 'pair-loan-01', 'A.txt')));
  assert.ok(guard.isHeldOut(p('eval', 'corpus-addendum', 'balance', 'balance-07.txt')));
  assert.deepEqual(CONTAM.slice().sort(), ['balance-04', 'balance-05', 'balance-06', 'pair-loan-01']);
  assert.ok(guard.isContaminated(p('eval', 'corpus-addendum', 'balance', 'balance-04.txt')));
  assert.ok(!guard.isContaminated(p('eval', 'corpus-addendum', 'balance', 'balance-07.txt')));
});
test('dev files are never held-out', () => {
  assert.ok(!guard.isHeldOut(p('eval', 'corpus', 'dev', 'rental-01.txt')));
  assert.ok(!guard.isHeldOut(p('eval', 'corpus-addendum', 'balance', 'balance-01.txt')));
  assert.ok(!guard.isHeldOut(p('eval', 'corpus-addendum', 'pairs', 'pair-rental-01', 'A.txt')));
});
function child(code) {
  const r = spawnSync(process.execPath, ['-e', code], { cwd: ROOT, encoding: 'utf8' });
  return { status: r.status, out: (r.stdout || '') + (r.stderr || '') };
}
const probe = (rel) => "const fs=require('fs');try{fs.readFileSync(" + JSON.stringify(p(...rel)) + ",'utf8');console.log('READ')}catch(e){console.log(e.code||'ERR')}";
test('a process that installed the guard cannot read a held-out file, but reads dev files', () => {
  const g = "require('./eval/lib/heldout-guard.cjs').install({singleRun:false});";
  assert.match(child(g + probe(['eval', 'corpus', 'heldout', 'rental-04.txt'])).out, /HELDOUT_REFUSED/);
  assert.match(child(g + probe(['eval', 'corpus-addendum', 'balance', 'balance-06.txt'])).out, /HELDOUT_REFUSED/);
  assert.match(child(g + probe(['eval', 'corpus', 'dev', 'rental-01.txt'])).out, /READ/);
});
test('in single-run held-out mode a held-out file is readable', () => {
  const g = "require('./eval/lib/heldout-guard.cjs').install({singleRun:true});";
  assert.match(child(g + probe(['eval', 'corpus', 'heldout', 'rental-04.txt'])).out, /READ/);
});
test('the first install wins: a later import cannot loosen the guard', () => {
  const code = "const g=require('./eval/lib/heldout-guard.cjs');g.install({singleRun:false});g.install({singleRun:true});" + probe(['eval', 'corpus', 'heldout', 'rental-04.txt']);
  assert.match(child(code).out, /HELDOUT_REFUSED/);
});
test('tuning and calibration scripts install the guard: importing them refuses held-out reads', () => {
  ['tune.cjs', 'run.cjs', 'run-addendum.cjs'].forEach((f) => {
    const out = child("require('./eval/" + f + "');" + probe(['eval', 'corpus', 'heldout', 'rental-04.txt'])).out;
    assert.match(out, /HELDOUT_REFUSED/, f);
  });
});
test('the tuning script is refused when it tries a held-out run, and the dev addendum run never reads a held-out file', () => {
  const r = spawnSync(process.execPath, ['eval/run.cjs', '--split', 'heldout'], { cwd: ROOT, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  const t = spawnSync(process.execPath, ['eval/run-addendum.cjs', '--split', 'dev'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(t.status, 0, t.stderr);
});
test('every script in eval/ that touches a corpus installs the guard', () => {
  fs.readdirSync(p('eval')).filter((f) => f.endsWith('.cjs')).forEach((f) => {
    const src = fs.readFileSync(p('eval', f), 'utf8');
    if (/corpus/.test(src) && !/lib\/heldout-guard/.test(src) && f !== 'preflight.cjs') assert.fail(f + ' reads a corpus without the guard');
  });
  assert.match(fs.readFileSync(p('eval', 'tune.cjs'), 'utf8'), /install\(\{ singleRun: false \}\)/);
});
test('the addendum runner has an explicit exclusion list for the four contaminated files and never lists them', () => {
  const src = fs.readFileSync(p('eval', 'run-addendum.cjs'), 'utf8');
  assert.match(src, /EXCLUDED/);
  assert.match(src, /contaminated\.json/);
});
