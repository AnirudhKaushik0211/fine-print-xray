'use strict';
// Resolve a pre-registration tag line (FPX-*) to the single commit whose message holds that line on a line of its own.
//   node eval/lib/ref.cjs FPX-P2-FREEZE        prints the SHA, exits 1 unless exactly one commit on HEAD's history matches
// Tags are never stored as SHAs, so a rebase does not break any check that uses them.
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
function resolveTagAll(tag, cwd) {
  if (!/^FPX-[A-Z0-9-]+$/.test(String(tag))) throw new Error('bad tag: ' + tag);
  const out = execFileSync('git', ['-C', cwd || ROOT, 'log', '--format=%H', '--grep=^' + tag + '$'], { encoding: 'utf8' }).trim();
  return out ? out.split(/\r?\n/) : [];
}
// Returns the SHA, or throws with .code REF_NONE / REF_MANY when the count is not exactly one.
function resolveTag(tag, cwd) {
  const all = resolveTagAll(tag, cwd);
  if (all.length !== 1) {
    const e = new Error('tag ' + tag + ' matches ' + all.length + ' commits (exactly one required)');
    e.code = all.length === 0 ? 'REF_NONE' : 'REF_MANY';
    throw e;
  }
  return all[0];
}
// Files that differ between the tagged commit and HEAD inside a guarded set (paths or directories).
function changedSince(tag, set, cwd) {
  const ref = resolveTag(tag, cwd);
  const out = execFileSync('git', ['-C', cwd || ROOT, 'diff', '--name-only', ref, 'HEAD', '--'].concat(set), { encoding: 'utf8' }).trim();
  return out ? out.split(/\r?\n/) : [];
}
module.exports = { resolveTag, resolveTagAll, changedSince };
if (require.main === module) {
  try { process.stdout.write(resolveTag(process.argv[2]) + '\n'); } catch (e) { process.stderr.write(String(e.message) + '\n'); process.exit(1); }
}
