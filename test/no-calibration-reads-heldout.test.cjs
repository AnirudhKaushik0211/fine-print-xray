'use strict';
// Calibration and training tooling must never reference a held-out location (design 8.6). Static scan of the files that prepare data
// for training, the Ask dev tooling and the D set builder. carve.cjs is not scanned: it reads titles and contexts only (test/carve.test.cjs).
// The one exception: build-set.cjs may name eval/corpus/dev and eval/corpus/heldout (24 authored highlights from consumed splits).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
const rel = (f) => path.relative(ROOT, f).split(path.sep).join('/');
function filesIn(dir, re) {
  const abs = path.join(ROOT, dir);
  return fs.existsSync(abs) ? fs.readdirSync(abs).filter((f) => re.test(f)).map((f) => path.join(abs, f)) : [];
}
const SCAN = []
  .concat(filesIn('eval/clf', /^train.*\.cjs$/))
  .concat([path.join(ROOT, 'eval/clf/cuad-adapter.cjs')])
  .concat(filesIn('eval/ask', /\.cjs$/).filter((f) => !/run\.cjs$/.test(f)))
  .concat([path.join(ROOT, 'eval/simplify/build-set.cjs')]);
const FORBIDDEN = [/corpus-heldout-v2/, /corpus-addendum/, /heldout-guard/, /\b(held|heldout|file|json|data|carve|HELDOUT)\.heldout\b/];
const CORPUS_HELDOUT = /eval\/corpus\/heldout/;
test('the scan list is not empty and every file exists', () => {
  assert.ok(SCAN.length >= 2);
  SCAN.forEach((f) => assert.ok(fs.existsSync(f), f));
});
test('no calibration file names a held-out location or reads the held-out ids of HELDOUT.json', () => {
  SCAN.forEach((f) => {
    const src = fs.readFileSync(f, 'utf8');
    FORBIDDEN.forEach((re) => assert.ok(!re.test(src), rel(f) + ' matches ' + re));
    if (rel(f) !== 'eval/simplify/build-set.cjs') assert.ok(!CORPUS_HELDOUT.test(src), rel(f) + ' names eval/corpus/heldout');
  });
});
test('build-set.cjs reads only cDev ids from HELDOUT.json', () => {
  const src = fs.readFileSync(path.join(ROOT, 'eval/simplify/build-set.cjs'), 'utf8');
  assert.ok(/held\.cDev/.test(src));
  assert.ok(!/held\.(heldout|train|folds)/.test(src));
});
test('training scripts, when they exist, read only train ids', () => {
  filesIn('eval/clf', /^train.*\.cjs$/).forEach((f) => {
    const src = fs.readFileSync(f, 'utf8');
    assert.ok(/\.train\b/.test(src) || /\bfolds\b/.test(src), rel(f) + ' must take its documents from the train list');
  });
});