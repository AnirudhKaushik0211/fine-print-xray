'use strict';
// Pre-registration guard tests (design 16.3 and 17). Runs preflight against temporary git fixtures and re-checks the real commit order.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { preflight, frozenRegionSha, sha256 } = require('../eval/preflight.cjs');

const REPO = path.join(__dirname, '..');
const GATES_MD = '# Gates\n\n<!-- FROZEN:BEGIN -->\n\n| Id | Metric | Threshold | Applies to |\n|---|---|---|---|\n| G2 | Recall | at least 0.80 | held-out |\n\n<!-- FROZEN:END -->\n';

function git(dir, args) {
  return execFileSync('git', ['-C', dir, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', '-c', 'core.autocrlf=false'].concat(args), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
function write(dir, rel, text) {
  const p = path.join(dir, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
}
function makeFixture(order) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpx-prereg-'));
  git(dir, ['init', '-q']);
  const docs = { 'eval/corpus/dev/a-01.txt': 'alpha text\n', 'eval/corpus/dev/a-01.gold.json': '{"id":"a-01"}\n', 'eval/corpus/split.json': '{"a-01":"dev"}\n' };
  const commitDocs = () => { write(dir, 'docs/eval/GATES.md', GATES_MD); git(dir, ['add', '-A']); git(dir, ['commit', '-q', '-m', 'gates doc']); };
  const commitCorpus = () => { Object.keys(docs).forEach((k) => write(dir, k, docs[k])); git(dir, ['add', '-A']); git(dir, ['commit', '-q', '-m', 'corpus']); };
  const corpus = {};
  Object.keys(docs).forEach((k) => { corpus[k] = sha256(Buffer.from(docs[k])); });
  const gates = { schemaVersion: 1, gatesDoc: { file: 'docs/eval/GATES.md', frozenRegionSha256: frozenRegionSha(GATES_MD) }, gates: [{ id: 'G2', rule: { op: '>=', value: 0.8 } }], corpus };
  const commitGates = () => { write(dir, 'eval/gates.json', JSON.stringify(gates, null, 2) + '\n'); git(dir, ['add', '-A']); git(dir, ['commit', '-q', '-m', 'gates']); };
  if (order === 'good') { commitDocs(); Object.keys(docs).forEach((k) => write(dir, k, docs[k])); commitGates(); }
  else if (order === 'corpus-first') { commitDocs(); commitCorpus(); commitGates(); }
  return { dir, gates, commitGates };
}
const cleanup = (dir) => fs.rmSync(dir, { recursive: true, force: true });

test('preflight passes on a clean temporary git fixture with gates committed first', () => {
  const f = makeFixture('good');
  try {
    const r = preflight(f.dir, { split: 'dev' });
    assert.deepEqual(r.errors, []);
    assert.equal(r.ok, true);
    const h = preflight(f.dir, { split: 'heldout', singleRunFlag: true });
    assert.equal(h.ok, false, 'held-out needs a committed model-params.json');
    assert.ok(h.errors.some((e) => /model-params/.test(e)));
  } finally { cleanup(f.dir); }
});

test('preflight fails when the corpus is committed before the gates', () => {
  const f = makeFixture('corpus-first');
  try {
    const r = preflight(f.dir, { split: 'dev' });
    assert.equal(r.ok, false);
    assert.ok(r.errors.some((e) => /committed before the gates commit/.test(e)), r.errors.join('; '));
  } finally { cleanup(f.dir); }
});

test('preflight fails when gate values changed after the corpus commit (uncommitted and committed edits)', () => {
  const f = makeFixture('good');
  try {
    const gp = path.join(f.dir, 'eval', 'gates.json');
    const changed = JSON.parse(fs.readFileSync(gp, 'utf8'));
    changed.gates[0].rule.value = 0.5;
    fs.writeFileSync(gp, JSON.stringify(changed, null, 2) + '\n');
    let r = preflight(f.dir, { split: 'dev' });
    assert.equal(r.ok, false);
    assert.ok(r.errors.some((e) => /uncommitted or modified/.test(e)), r.errors.join('; '));
    git(f.dir, ['add', '-A']);
    git(f.dir, ['commit', '-q', '-m', 'edit gates']);
    r = preflight(f.dir, { split: 'dev' });
    assert.equal(r.ok, false);
    assert.ok(r.errors.some((e) => /after the gates commit/.test(e)), r.errors.join('; '));
  } finally { cleanup(f.dir); }
});

test('preflight fails on a changed, missing or unlisted corpus file and on an edited frozen region', () => {
  const f = makeFixture('good');
  try {
    fs.writeFileSync(path.join(f.dir, 'eval/corpus/dev/a-01.txt'), 'changed\n');
    let r = preflight(f.dir, { split: 'dev' });
    assert.ok(r.errors.some((e) => /hash differs/.test(e)));
    git(f.dir, ['checkout', '-q', '--', 'eval/corpus/dev/a-01.txt']);
    fs.writeFileSync(path.join(f.dir, 'eval/corpus/dev/extra.txt'), 'x\n');
    r = preflight(f.dir, { split: 'dev' });
    assert.ok(r.errors.some((e) => /not listed/.test(e)));
    fs.rmSync(path.join(f.dir, 'eval/corpus/dev/extra.txt'));
    fs.writeFileSync(path.join(f.dir, 'docs/eval/GATES.md'), GATES_MD.replace('0.80', '0.70'));
    r = preflight(f.dir, { split: 'dev' });
    assert.ok(r.errors.some((e) => /frozen region/.test(e)));
  } finally { cleanup(f.dir); }
});

test('preflight fails when a result file exists before the gates or a held-out result already exists', () => {
  const f = makeFixture('good');
  try {
    write(f.dir, 'data/model-params.json', '{"T":0.6}\n');
    git(f.dir, ['add', '-A']);
    git(f.dir, ['commit', '-q', '-m', 'params']);
    assert.equal(preflight(f.dir, { split: 'heldout', singleRunFlag: true }).ok, true);
    assert.equal(preflight(f.dir, { split: 'heldout', singleRunFlag: false }).ok, false);
    write(f.dir, 'eval/results/heldout-model-browser-1.json', '{}\n');
    const r = preflight(f.dir, { split: 'heldout', singleRunFlag: true });
    assert.ok(r.errors.some((e) => /held-out result file already exists/.test(e)));
    assert.equal(preflight(f.dir, { split: 'dev' }).ok, true, 'a result written after the gates commit is allowed for dev');
  } finally { cleanup(f.dir); }
});

test('real repo: gates.json lists every GATES.md gate verbatim and matches the corpus hashes', () => {
  const gates = JSON.parse(fs.readFileSync(path.join(REPO, 'eval', 'gates.json'), 'utf8'));
  const md = fs.readFileSync(path.join(REPO, 'docs', 'eval', 'GATES.md'), 'utf8').replace(/\r\n/g, '\n');
  // gates.json pre-registers the gate table of the frozen region; the verdict table (section 6) and amendments sit outside it.
  const frozen = md.slice(md.indexOf('<!-- FROZEN:BEGIN -->'), md.indexOf('<!-- FROZEN:END -->'));
  const rows = frozen.split('\n').map((l) => /^\| (G\d+[a-c]?) \| (.*) \| (.*) \| (.*) \|$/.exec(l)).filter(Boolean);
  assert.equal(rows.length, gates.gates.length);
  rows.forEach((m, i) => {
    assert.equal(gates.gates[i].id, m[1]);
    assert.equal(gates.gates[i].metric, m[2]);
    assert.equal(gates.gates[i].threshold, m[3]);
    assert.equal(gates.gates[i].appliesTo, m[4]);
  });
  assert.equal(gates.gatesDoc.frozenRegionSha256, frozenRegionSha(md));
  assert.equal(gates.modelRuntime, 'browser');
  assert.equal(gates.fallbackRuntime, 'node');
  assert.equal(gates.initialParams.T, 0.6);
  assert.equal(gates.initialParams.M, 0.03);
  const files = Object.keys(gates.corpus);
  assert.equal(files.length, 69, '34 documents + 34 gold files + split.json');
  files.forEach((rel) => assert.equal(sha256(fs.readFileSync(path.join(REPO, rel))), gates.corpus[rel], rel));
  assert.ok(files.includes('eval/corpus/split.json'));
  assert.ok(!files.some((f) => /corpus-addendum/.test(f)));
});

test('real repo: GATES.md frozen region equals the region committed in 7351466; GATES precedes the corpus', (t) => {
  let inRepo = true;
  try { git(REPO, ['rev-parse', '--git-dir']); } catch (e) { inRepo = false; }
  if (!inRepo) return t.skip('not inside a git repository');
  let old = null;
  try { old = git(REPO, ['show', '7351466:docs/eval/GATES.md']); } catch (e) { return t.skip('commit 7351466 not available'); }
  assert.equal(frozenRegionSha(old), frozenRegionSha(fs.readFileSync(path.join(REPO, 'docs', 'eval', 'GATES.md'), 'utf8')));
  const adds = (p) => { const o = git(REPO, ['log', '--diff-filter=A', '--format=%H', '--', p]); return o ? o.split('\n') : []; };
  const g = adds('docs/eval/GATES.md');
  assert.ok(g.length >= 1);
  const gatesCommit = g[g.length - 1];
  adds('eval/corpus').forEach((h) => {
    assert.notEqual(h, gatesCommit);
    execFileSync('git', ['-C', REPO, 'merge-base', '--is-ancestor', gatesCommit, h]);
  });
});
