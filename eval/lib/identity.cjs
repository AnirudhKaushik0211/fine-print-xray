'use strict';
// Commit identity assertion shared by every script and runner that commits.
const path = require('path');
const { execFileSync } = require('child_process');
const EXPECTED = '352910414+AnirudhKaushik0211@users.noreply.github.com';
function assertIdentity(cwd) {
  const got = execFileSync('git', ['-C', cwd || path.resolve(__dirname, '..', '..'), 'config', 'user.email'], { encoding: 'utf8' }).trim();
  if (got !== EXPECTED) throw new Error('git user.email is "' + got + '", expected the noreply address');
  return got;
}
module.exports = { EXPECTED, assertIdentity };
if (require.main === module) {
  try { assertIdentity(); process.stdout.write('identity ok\n'); } catch (e) { process.stderr.write(e.message + '\n'); process.exit(1); }
}
