'use strict';
// Where the external datasets live. FPX_EXTERNAL_DIR, else <git common dir>/../eval/external (the main checkout, so a worktree finds it).
// The directory is git-ignored. Callers fail loudly when it is missing.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..', '..');
function externalDir() {
  let dir = process.env.FPX_EXTERNAL_DIR;
  if (!dir) {
    const common = execFileSync('git', ['-C', ROOT, 'rev-parse', '--git-common-dir'], { encoding: 'utf8' }).trim();
    dir = path.join(path.resolve(ROOT, common), '..', 'eval', 'external');
  }
  dir = path.resolve(dir);
  if (!fs.existsSync(dir)) { const e = new Error('external dataset directory not found: ' + dir + ' (set FPX_EXTERNAL_DIR)'); e.code = 'EXTERNAL_MISSING'; throw e; }
  return dir;
}
function tryExternalDir() { try { return externalDir(); } catch (e) { return null; } }
module.exports = { externalDir, tryExternalDir };