'use strict';
// Pre-registration order and content checks for the AI features (design section 10). Every order check resolves commits through the FPX-*
// tag lines in commit messages (git log --grep, git merge-base --is-ancestor), never through stored SHAs, so a rebase does not break it.
// A check that needs a later tag skips with a printed notice only while that tag does not exist yet; once the tag exists it always runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const ref = require('../eval/lib/ref.cjs');
const { sha256File } = require('../eval/lib/hash.cjs');
const ROOT = path.join(__dirname, '..');
const git = (args) => execFileSync('git', ['-C', ROOT].concat(args), { encoding: 'utf8' }).trim();
const gitOk = (args) => { try { execFileSync('git', ['-C', ROOT].concat(args), { stdio: 'ignore' }); return true; } catch (e) { return false; } };
const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const gates = readJson('eval/ai-gates.json');
const tagSha = (tag) => ref.resolveTag(tag, ROOT);
const tagExists = (tag) => ref.resolveTagAll(tag, ROOT).length > 0;
const isAncestor = (a, b) => gitOk(['merge-base', '--is-ancestor', a, b]);
function needTag(t, tag) {
  if (tagExists(tag)) return true;
  t.skip('notice: ' + tag + ' commit does not exist yet; this check runs as soon as it does');
  return false;
}
const RESULT_DIRS = ['eval/clf/results', 'eval/ask/results', 'eval/simplify/results'];
test('P0, P1a and P1 tag lines each match exactly one commit, in this order', (t) => {
  const p0 = tagSha('FPX-P0-BASELINE');
  const p1a = tagSha('FPX-P1A-PROBE');
  assert.ok(isAncestor(p0, p1a) && p0 !== p1a, 'P0 before P1a');
  if (!needTag(t, 'FPX-P1-PREREG')) return;
  const p1 = tagSha('FPX-P1-PREREG');
  assert.ok(isAncestor(p1a, p1) && p1a !== p1, 'P1a before P1');
});
test('later tags, when present, keep the order P1 < P2 < every results commit; A-SHIP comes after P2', (t) => {
  if (!tagExists('FPX-P1-PREREG')) { t.skip('notice: P1 commit does not exist yet'); return; }
  const p1 = tagSha('FPX-P1-PREREG');
  if (tagExists('FPX-P2-FREEZE')) {
    const p2 = tagSha('FPX-P2-FREEZE');
    assert.ok(isAncestor(p1, p2) && p1 !== p2);
    ['FPX-A-SHIP', 'FPX-RESULT-A', 'FPX-RESULT-C', 'FPX-RESULT-D'].forEach((tag) => {
      if (tagExists(tag)) { const s = tagSha(tag); assert.ok(isAncestor(p2, s) && p2 !== s, tag + ' must come after P2'); }
    });
    if (tagExists('FPX-A-SHIP') && tagExists('FPX-RESULT-A')) assert.ok(isAncestor(tagSha('FPX-RESULT-A'), tagSha('FPX-A-SHIP')), 'A-SHIP after the A result');
  } else {
    ['FPX-A-SHIP', 'FPX-RESULT-A', 'FPX-RESULT-C', 'FPX-RESULT-D'].forEach((tag) => assert.ok(!tagExists(tag), tag + ' exists without a P2 freeze'));
  }
});
test('the probe JSON first appears in the P1 commit and was not committed earlier', (t) => {
  if (!needTag(t, 'FPX-P1-PREREG')) return;
  const added = git(['log', '--diff-filter=A', '--format=%H', '--', 'docs/eval/BUILTIN-AI-PROBE.json']).split(/\r?\n/).filter(Boolean);
  assert.deepEqual(added, [tagSha('FPX-P1-PREREG')]);
});
test('no results file exists in any commit before P2 (or anywhere, while P2 does not exist)', () => {
  if (tagExists('FPX-P2-FREEZE')) {
    const p2 = tagSha('FPX-P2-FREEZE');
    const early = git(['log', '--format=%H', p2, '--'].concat(RESULT_DIRS)).split(/\r?\n/).filter(Boolean);
    assert.deepEqual(early, [], 'results committed at or before P2');
  } else {
    const any = git(['log', '--format=%H', 'HEAD', '--'].concat(RESULT_DIRS)).split(/\r?\n/).filter(Boolean);
    assert.deepEqual(any, [], 'results committed before the P2 freeze');
    RESULT_DIRS.forEach((d) => assert.ok(!fs.existsSync(path.join(ROOT, d)), d + ' exists before P2'));
  }
});
test('HELDOUT.json is unchanged since P1 and matches the recorded hash', (t) => {
  assert.equal(sha256File(path.join(ROOT, gates.inputs.heldoutFile.path)), gates.inputs.heldoutFile.sha256);
  if (!needTag(t, 'FPX-P1-PREREG')) return;
  assert.deepEqual(ref.changedSince('FPX-P1-PREREG', ['eval/clf/HELDOUT.json', 'eval/ai-gates.json', 'eval/ask/questions.json', 'eval/simplify/D-SET.json', 'eval/external-benchmark/SAMPLE.json'], ROOT), []);
});
test('A-SHIP touches only data/clf-weights.json', (t) => {
  if (!needTag(t, 'FPX-A-SHIP')) return;
  const files = git(['show', '--name-only', '--format=', tagSha('FPX-A-SHIP')]).split(/\r?\n/).filter(Boolean);
  assert.deepEqual(files, ['data/clf-weights.json']);
});
test('weights file: zero-head and valid until A-SHIP; with heads, its hash equals the hash recorded in the P2 commit', (t) => {
  const w = readJson('data/clf-weights.json');
  assert.equal(w.schemaVersion, 1);
  assert.equal(w.modelSha256, readJson('data/model-params.json').modelSha256);
  assert.ok(w.heads && typeof w.heads === 'object');
  if (Object.keys(w.heads).length === 0) { assert.deepEqual(Object.keys(w).sort(), ['heads', 'modelSha256', 'schemaVersion']); return; }
  if (!needTag(t, 'FPX-P2-FREEZE')) { assert.fail('weights have heads but no P2 freeze commit exists'); return; }
  const msg = git(['show', '-s', '--format=%B', tagSha('FPX-P2-FREEZE')]);
  const m = /weights[ _-]?sha-?256[:= ]+([0-9a-f]{64})/i.exec(msg);
  assert.ok(m, 'P2 commit message must record the weights SHA-256');
  assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'data/clf-weights.json'))).digest('hex'), m[1].toLowerCase());
});
test('CUAD mapping hash equals the value recorded in the protocol', () => {
  const proto = fs.readFileSync(path.join(ROOT, 'docs/eval/AI-FEATURES-PROTOCOL.md'), 'utf8');
  const m = /JSON\.stringify of that table \(CUAD_MAP\): ([0-9a-f]{64})/.exec(proto);
  assert.ok(m, 'protocol must record the mapping hash');
  assert.equal(require('../eval/clf/cuad-adapter.cjs').mappingHash(), m[1]);
});
test('ai-gates.json: every input hash matches its file; provenance and every gate are present', () => {
  ['heldoutFile', 'sampleFile', 'questionsFile', 'dSetFile'].forEach((k) => assert.equal(sha256File(path.join(ROOT, gates.inputs[k].path)), gates.inputs[k].sha256, k));
  assert.equal(gates.inputs.modelSha256, readJson('data/model-params.json').modelSha256);
  ['baseCommit', 'masterSha', 'originMasterSha'].forEach((k) => assert.match(gates.provenance[k], /^[0-9a-f]{40}$/));
  assert.deepEqual(gates.A.gates.map((g) => g.id), ['A1', 'A2', 'A3a', 'A3b', 'A3c', 'A4', 'A5a', 'A5b']);
  assert.deepEqual(gates.C.gates.map((g) => g.id), ['C1', 'C2']);
  assert.deepEqual(gates.D.gates.map((g) => g.id), ['D1', 'D2', 'D3', 'D4', 'D5']);
  assert.deepEqual(gates.A.shipRequires, ['A3a', 'A3b', 'A3c', 'A5a', 'A5b']);
  assert.deepEqual(gates.guards.A.set, ['js', 'data']);
  assert.ok(gates.guards.C.set.includes('js/analysis/ask.js') && gates.guards.D.set.includes('js/simplify'));
  assert.ok(gates.guards.C.notGuarded.includes('data/ask-note.json'));
  const marks = {};
  gates.A.gates.concat(gates.C.gates, gates.D.gates).forEach((g) => { marks[g.id] = g.rule.value; });
  assert.deepEqual([marks.A1, marks.A2, marks.A3a, marks.A3b, marks.A3c, marks.A4, marks.A5a, marks.A5b], [0.10, 0.25, 0.60, -0.05, 0.50, 0.50, -0.02, -0.05]);
  assert.deepEqual([marks.C1, marks.C2, marks.D3, marks.D4, marks.D5], [0.50, 0.00, 10, 0.50, 0.90]);
});
test('every gate id of ai-gates.json appears in docs/eval/GATES.md outside the frozen region, after AMENDMENT 5', () => {
  const md = fs.readFileSync(path.join(ROOT, 'docs/eval/GATES.md'), 'utf8').replace(/\r\n/g, '\n');
  const end = md.indexOf('<!-- FROZEN:END -->');
  const a5 = md.indexOf('## AMENDMENT 5');
  assert.ok(end > 0 && a5 > end && md.indexOf('## AMENDMENT 6') > a5 && md.indexOf('## AMENDMENT 7') > md.indexOf('## AMENDMENT 6'));
  const tail = md.slice(a5);
  gates.A.gates.concat(gates.C.gates, gates.D.gates).forEach((g) => assert.ok(tail.indexOf('| ' + g.id + ' |') >= 0, g.id));
  assert.ok(tail.indexOf(gates.provenance.masterSha) >= 0, 'AMENDMENT text quotes masterSha');
});
test('HELDOUT.json: at least 150 held-out documents, disjoint ids, hashes present', () => {
  const h = readJson('eval/clf/HELDOUT.json');
  assert.ok(h.heldout.length >= 150);
  const ids = new Set(h.heldout.map((r) => r.id));
  h.train.forEach((r) => assert.ok(!ids.has(r.id)));
  const sample = readJson('eval/external-benchmark/SAMPLE.json');
  sample.cuad.dev.concat(sample.cuad.measure).forEach((i) => assert.ok(!ids.has(i) && !h.train.some((r) => r.id === i)));
  assert.equal(h.heldout.length + h.train.length, 455);
  assert.equal(h.cDev.length, 25);
  [].concat(h.heldout, h.train).forEach((r) => assert.match(r.sha256_of_context_utf8, /^[0-9a-f]{64}$/));
  assert.equal(h.sampleSha256, sha256File(path.join(ROOT, 'eval/external-benchmark/SAMPLE.json')));
});
test('questions: 36 fixed questions with unique wording; stop list present', () => {
  const q = readJson('eval/ask/questions.json');
  assert.equal(q.questions.length, 36);
  assert.equal(new Set(q.questions.map((x) => x.text)).size, 36);
  assert.equal(new Set(q.questions.map((x) => x.label)).size, 36);
  assert.equal(q.questions[0].text, 'When does this agreement start?');
  assert.equal(q.questions[35].text, "Can the licensee's affiliates use the licence?");
  q.excludedLabels.forEach((l) => assert.ok(!q.questions.some((x) => x.label === l)));
  assert.ok(readJson('eval/ask/stoplist.json').stopwords.length > 100);
});
test('D-SET.json: 36 highlights; the numeric count matches its recorded shortfall note', () => {
  const d = readJson('eval/simplify/D-SET.json');
  assert.equal(d.highlights.length, 36);
  assert.equal(d.counts.total, 36);
  assert.equal(d.highlights.filter((h) => h.numeric).length, d.counts.numeric);
  if (d.counts.numeric < 24) assert.ok(d.numericShortfall && /of the 24 required/.test(d.numericShortfall));
  else assert.equal(d.counts.numeric, 24);
  assert.equal(d.heldoutFileSha256, gates.inputs.heldoutFile.sha256);
  const perDoc = {};
  d.highlights.forEach((h) => { const k = h.source + '|' + h.docId; perDoc[k] = (perDoc[k] || 0) + 1; assert.match(h.sha256, /^[0-9a-f]{64}$/); });
  Object.keys(perDoc).forEach((k) => assert.ok(perDoc[k] <= 2, k));
  const held = readJson('eval/clf/HELDOUT.json');
  const heldIds = new Set(held.heldout.map((r) => r.id));
  d.highlights.filter((h) => h.source === 'CUAD cDev').forEach((h) => assert.ok(held.cDev.includes(h.docId) && !heldIds.has(h.docId)));
  const proto = fs.readFileSync(path.join(ROOT, 'docs/eval/AI-FEATURES-PROTOCOL.md'), 'utf8');
  assert.ok(proto.indexOf('Numeric ' + d.counts.numeric + ', non-numeric ' + d.counts.nonNumeric) >= 0, 'protocol records the numeric count');
});
test('probe JSON and the amendment agree on the verdict; ask-note ships with a null caveat until the C run', () => {
  const probe = readJson('docs/eval/BUILTIN-AI-PROBE.json');
  assert.ok(['RUN', 'NOT RUN'].includes(probe.verdict.decision));
  assert.equal(gates.D.probeDecision, probe.verdict.decision);
  const note = readJson('data/ask-note.json');
  if (!tagExists('FPX-RESULT-C')) assert.deepEqual(note, { caveat: null });
});
test('protocol holds the carve sizing sentence and the interpretation note', () => {
  const p = fs.readFileSync(path.join(ROOT, 'docs/eval/AI-FEATURES-PROTOCOL.md'), 'utf8');
  assert.ok(/Sizing note, stated openly/.test(p));
  assert.ok(/informed only the held-out size \(150\), never which documents are in it/.test(p));
  assert.ok(/Interpretation note, written into the protocol/.test(p));
});
