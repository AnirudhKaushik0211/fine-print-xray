'use strict';
// Pre-registration guard (design 16.3 plus the frozen GATES.md region check). First call of run.cjs, tune.cjs and gate.cjs.
// Usage: node eval/preflight.cjs --split dev|heldout [--i-understand-single-run]
// Exits 0 when every check holds, 1 otherwise. No network, no model, no corpus content is printed.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const guard = require('./lib/heldout-guard.cjs');
const { execFileSync } = require('child_process');

const GATES_FILE = 'eval/gates.json';
const SPLIT_FILE = 'eval/corpus/split.json';
const GATES_DOC = 'docs/eval/GATES.md';
const MARK_BEGIN = '<!-- FROZEN:BEGIN -->';
const MARK_END = '<!-- FROZEN:END -->';

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function git(repo, args, opts) {
  try {
    return execFileSync('git', ['-C', repo].concat(args), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch (e) {
    if (opts && opts.allowFail) return null;
    throw e;
  }
}
function isAncestor(repo, a, b) {
  try { execFileSync('git', ['-C', repo, 'merge-base', '--is-ancestor', a, b], { stdio: 'ignore' }); return true; } catch (e) { return false; }
}
// SHA-256 of the frozen region (markers included), line endings normalised to LF.
function frozenRegionSha(text) {
  const t = String(text).replace(/\r\n/g, '\n');
  const s = t.indexOf(MARK_BEGIN);
  const e = t.indexOf(MARK_END);
  if (s < 0 || e < s) return null;
  return sha256(Buffer.from(t.slice(s, e + MARK_END.length), 'utf8'));
}
function walk(dir, base, out) {
  if (!fs.existsSync(dir)) return out;
  fs.readdirSync(dir, { withFileTypes: true }).forEach((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) walk(p, base, out);
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  });
  return out;
}
function commitsAdding(repo, p) {
  const out = git(repo, ['log', '--diff-filter=A', '--format=%H', '--', p], { allowFail: true });
  return out ? out.split(/\r?\n/).filter(Boolean) : [];
}

// opts: { split, singleRunFlag }. Returns { ok, errors, gatesCommit }.
function preflight(repo, opts) {
  const o = opts || {};
  const errors = [];
  const fail = (m) => errors.push(m);
  let gates = null;
  const gatesPath = path.join(repo, GATES_FILE);
  // 1. committed and unmodified
  const dirty = git(repo, ['status', '--porcelain', '--', GATES_FILE, SPLIT_FILE], { allowFail: true });
  if (dirty === null) fail('git status failed');
  else if (dirty) fail('gates.json or split.json is uncommitted or modified: ' + dirty.replace(/\s+/g, ' '));
  if (!fs.existsSync(gatesPath)) { fail('eval/gates.json is missing'); return { ok: false, errors, gatesCommit: null }; }
  try { gates = JSON.parse(fs.readFileSync(gatesPath, 'utf8')); } catch (e) { fail('eval/gates.json is not valid JSON'); return { ok: false, errors, gatesCommit: null }; }
  // 2. gates commit exists and is an ancestor of HEAD
  const adds = commitsAdding(repo, GATES_FILE);
  const C = adds.length ? adds[adds.length - 1] : null;
  if (!C) { fail('eval/gates.json was never committed'); return { ok: false, errors, gatesCommit: null }; }
  if (!isAncestor(repo, C, 'HEAD')) fail('the gates commit is not an ancestor of HEAD');
  const later = git(repo, ['log', '--format=%H', C + '..HEAD', '--', GATES_FILE, SPLIT_FILE], { allowFail: true });
  if (later) fail('gates.json or split.json changed in a commit after the gates commit');
  // GATES.md was committed strictly before the gates commit (written before any corpus authoring)
  const docAdds = commitsAdding(repo, GATES_DOC);
  const G = docAdds.length ? docAdds[docAdds.length - 1] : null;
  if (!G) fail('docs/eval/GATES.md was never committed');
  else if (G === C || !isAncestor(repo, G, C)) fail('GATES.md must be committed before the gates commit');
  // 3. no results at or before the gates commit; no uncommitted result older than it
  commitsAdding(repo, 'eval/results').forEach((h) => {
    if (h === C || !isAncestor(repo, C, h)) fail('eval/results was added in or before the gates commit: ' + h.slice(0, 7));
  });
  const ctime = Number(git(repo, ['show', '-s', '--format=%ct', C], { allowFail: true }) || 0) * 1000;
  walk(path.join(repo, 'eval', 'results'), path.join(repo, 'eval', 'results'), []).forEach((f) => {
    const st = fs.statSync(path.join(repo, 'eval', 'results', f));
    if (st.mtimeMs < ctime) fail('result file predates the gates commit: eval/results/' + f);
  });
  // 4. corpus integrity: every listed file hashes equal, none missing, none unlisted
  const listed = gates.corpus || {};
  Object.keys(listed).forEach((rel) => {
    const p = path.join(repo, rel);
    if (!fs.existsSync(p)) fail('listed corpus file is missing: ' + rel);
    else if (guard.sha256File(p) !== listed[rel]) fail('corpus file hash differs: ' + rel);
  });
  walk(path.join(repo, 'eval', 'corpus'), repo, []).forEach((rel) => {
    if (!Object.prototype.hasOwnProperty.call(listed, rel)) fail('corpus file is not listed in gates.json: ' + rel);
  });
  // corpus files are not older than the gates commit (they arrive in it or later)
  Object.keys(listed).forEach((rel) => {
    commitsAdding(repo, rel).forEach((h) => { if (h !== C && isAncestor(repo, h, C)) fail('corpus file committed before the gates commit: ' + rel); });
  });
  // frozen region of GATES.md is byte-identical to the recorded hash
  const docPath = path.join(repo, GATES_DOC);
  const rec = gates.gatesDoc && gates.gatesDoc.frozenRegionSha256;
  if (!rec) fail('gates.json has no frozenRegionSha256');
  else if (!fs.existsSync(docPath)) fail('docs/eval/GATES.md is missing');
  else if (frozenRegionSha(fs.readFileSync(docPath, 'utf8')) !== rec) fail('the frozen region of GATES.md differs from the recorded hash');
  // held-out extras
  if (o.split === 'heldout') {
    const mp = 'data/model-params.json';
    const tracked = git(repo, ['ls-files', '--error-unmatch', mp], { allowFail: true });
    if (tracked === null) fail('data/model-params.json is not committed');
    else if (git(repo, ['status', '--porcelain', '--', mp], { allowFail: true })) fail('data/model-params.json is modified');
    const resDir = path.join(repo, 'eval', 'results');
    if (fs.existsSync(resDir) && fs.readdirSync(resDir).some((f) => /^heldout-/.test(f))) fail('a held-out result file already exists (one run only)');
    if (!o.singleRunFlag) fail('the flag --i-understand-single-run is required for the held-out split');
  } else if (o.split === 'heldout-v2') {
    // Run 2 (GATES.md AMENDMENT 2): same gates and thresholds; its own corpus folder and manifest; exactly one run.
    const mp = 'data/model-params.json';
    if (git(repo, ['ls-files', '--error-unmatch', mp], { allowFail: true }) === null) fail('data/model-params.json is not committed');
    else if (git(repo, ['status', '--porcelain', '--', mp], { allowFail: true })) fail('data/model-params.json is modified');
    const V2 = 'eval/corpus-heldout-v2';
    if (git(repo, ['status', '--porcelain', '--', V2], { allowFail: true })) fail('eval/corpus-heldout-v2 is uncommitted or modified');
    const manPath = path.join(repo, V2, 'MANIFEST.json');
    if (!fs.existsSync(manPath)) fail('eval/corpus-heldout-v2/MANIFEST.json is missing');
    else {
      const man = JSON.parse(fs.readFileSync(manPath, 'utf8')).files;
      Object.keys(man).forEach((f) => { const p = path.join(repo, V2, f); if (!fs.existsSync(p)) fail('heldout-v2 file missing: ' + f); else if (guard.sha256File(p) !== man[f]) fail('heldout-v2 file hash differs: ' + f); });
      walk(path.join(repo, V2), path.join(repo, V2), []).forEach((f) => { if (f !== 'MANIFEST.json' && !man[f]) fail('heldout-v2 file not in manifest: ' + f); });
    }
    const docText = fs.existsSync(docPath) ? fs.readFileSync(docPath, 'utf8') : '';
    if (docText.indexOf('## AMENDMENT 2') < 0) fail('GATES.md has no AMENDMENT 2 (run 2 pre-registration)');
    if (git(repo, ['status', '--porcelain', '--', GATES_DOC], { allowFail: true })) fail('GATES.md is uncommitted or modified');
    const v2Adds = commitsAdding(repo, V2 + '/MANIFEST.json');
    const amend = git(repo, ['log', '-S', '## AMENDMENT 2', '--format=%H', '--', GATES_DOC], { allowFail: true });
    const amendC = amend ? amend.split(/\r?\n/).filter(Boolean).pop() : null;
    if (!amendC) fail('the AMENDMENT 2 commit was not found');
    else if (!v2Adds.length || !isAncestor(repo, v2Adds[v2Adds.length - 1], amendC)) fail('heldout-v2 must be committed before AMENDMENT 2');
    const resDir = path.join(repo, 'eval', 'results');
    if (fs.existsSync(resDir) && fs.readdirSync(resDir).some((f) => /^heldout-v2-/.test(f))) fail('a heldout-v2 result file already exists (one run only)');
    if (!o.singleRunFlag) fail('the flag --i-understand-single-run is required for the heldout-v2 split');
  } else if (o.split !== 'dev') {
    fail('split must be dev, heldout or heldout-v2');
  }
  return { ok: errors.length === 0, errors, gatesCommit: C };
}

module.exports = { preflight, frozenRegionSha, sha256, walk, GATES_FILE, SPLIT_FILE, GATES_DOC };

if (require.main === module) {
  const a = process.argv.slice(2);
  const i = a.indexOf('--split');
  const split = i >= 0 ? a[i + 1] : undefined;
  const repo = path.resolve(__dirname, '..');
  const r = preflight(repo, { split, singleRunFlag: a.indexOf('--i-understand-single-run') >= 0 });
  if (!r.ok) {
    r.errors.forEach((e) => console.error('preflight: ' + e));
    process.exit(1);
  }
  console.log('preflight ok (gates commit ' + r.gatesCommit.slice(0, 7) + ')');
}
