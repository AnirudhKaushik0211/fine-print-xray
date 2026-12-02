'use strict';
// Held-out guard. Calibration and tuning scripts must never read a held-out document. This helper knows every held-out path:
//   - the core held-out split (eval/corpus/heldout/)
//   - the second held-out set (eval/corpus-heldout-v2/)
//   - the addendum held-out files (ids marked "heldout" in eval/corpus-addendum/split.json, plus the replacement split file)
//   - the four addendum files that were opened during feat-A2 calibration (eval/lib/contaminated.json)
// and refuses to read any of them unless the runner was started in its explicit single-run held-out mode.
// install({ singleRun }) patches fs reads for the whole process, so a script that calls it cannot read held-out text by accident.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..', '..');

class HeldoutAccessError extends Error {
  constructor(p) { super('held-out file refused outside single-run held-out mode: ' + path.relative(ROOT, p).split(path.sep).join('/')); this.code = 'HELDOUT_REFUSED'; this.path = p; }
}
const rawReadFileSync = fs.readFileSync.bind(fs);
function readJsonRaw(rel) { return JSON.parse(rawReadFileSync(path.join(ROOT, rel), 'utf8')); }
function norm(p) { return path.resolve(String(p)).split(path.sep).join('/').toLowerCase(); }
function contaminated() { return readJsonRaw('eval/lib/contaminated.json'); }
// Absolute, normalised path prefixes (directories end with "/") and exact files that are held-out.
let cache = null;
function heldoutMatchers() {
  if (cache) return cache;
  const dirs = [norm(path.join(ROOT, 'eval', 'corpus', 'heldout')) + '/', norm(path.join(ROOT, 'eval', 'corpus-heldout-v2')) + '/'];
  const ids = [];
  ['eval/corpus-addendum/split.json', 'eval/corpus-addendum/split-replacements.json'].forEach((rel) => {
    const f = path.join(ROOT, rel);
    if (!fs.existsSync(f)) return;
    const s = JSON.parse(rawReadFileSync(f, 'utf8'));
    Object.keys(s).forEach((id) => { if (s[id] === 'heldout') ids.push(id); });
  });
  contaminated().files.forEach((id) => { if (ids.indexOf(id) < 0) ids.push(id); });
  cache = { dirs, ids };
  return cache;
}
function addendumId(abs) {
  const n = norm(abs);
  const base = norm(path.join(ROOT, 'eval', 'corpus-addendum')) + '/';
  if (n.indexOf(base) !== 0) return null;
  const rel = n.slice(base.length).split('/');
  if (rel.length >= 3 && rel[0] === 'pairs') return rel[1];
  const m = /^([a-z]+-\d+)(?:\.|$)/.exec(rel[rel.length - 1] || '');
  return m ? m[1] : null;
}
function isHeldOut(p) {
  const abs = path.resolve(String(p));
  const n = norm(abs);
  const mt = heldoutMatchers();
  if (mt.dirs.some((d) => n.indexOf(d) === 0 || n + '/' === d)) return true;
  const id = addendumId(abs);
  return !!id && mt.ids.indexOf(id) >= 0;
}
function isContaminated(p) {
  const id = addendumId(path.resolve(String(p)));
  return !!id && contaminated().files.indexOf(id) >= 0;
}
let mode = { singleRun: false, installed: false };
function check(p) {
  if (typeof p !== 'string' && !(p instanceof URL) && !Buffer.isBuffer(p)) return;
  const s = p instanceof URL ? require('url').fileURLToPath(p) : String(p);
  if (!mode.singleRun && isHeldOut(s)) throw new HeldoutAccessError(path.resolve(s));
}
// Patches fs.readFileSync, fs.readFile, fs.createReadStream and fs.promises.readFile for this process.
function install(opts) {
  if (mode.installed) return mode; // the first call wins, so a later import can never loosen the guard
  mode.singleRun = !!(opts && opts.singleRun);
  mode.installed = true;
  const rf = fs.readFileSync;
  fs.readFileSync = function (p) { check(p); return rf.apply(fs, arguments); };
  const rfa = fs.readFile;
  fs.readFile = function (p) { check(p); return rfa.apply(fs, arguments); };
  const crs = fs.createReadStream;
  fs.createReadStream = function (p) { check(p); return crs.apply(fs, arguments); };
  const prf = fs.promises.readFile;
  fs.promises.readFile = function (p) { check(p); return prf.apply(fs.promises, arguments); };
  return mode;
}
// Reads a held-out aware path through the guard, regardless of whether install() ran.
function guardedRead(p, enc) { check(p); return fs.readFileSync(p, enc); }
// Hash only: used by manifest checks, which must not reveal the content.
function sha256File(p) { return crypto.createHash('sha256').update(rawReadFileSync(p)).digest('hex'); }
module.exports = { install, check, guardedRead, isHeldOut, isContaminated, sha256File, HeldoutAccessError, state: mode, ROOT };
