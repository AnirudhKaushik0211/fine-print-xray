'use strict';
// Structure tests for the separate addendum corpus (eval/corpus-addendum). No measurement; nothing here runs a feature.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DIR = path.join(__dirname, '..', 'eval', 'corpus-addendum');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const read = (p) => fs.readFileSync(path.join(DIR, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const walk = (d, out) => { fs.readdirSync(path.join(DIR, d), { withFileTypes: true }).forEach((e) => { const r = path.posix.join(d, e.name); if (e.isDirectory()) walk(r, out); else out.push(r); }); return out; };
const split = json('split.json');
const replSplit = json('split-replacements.json');
const replManifest = json('MANIFEST-replacements.json').files;
const REPL_FILES = Object.keys(replManifest).concat(['MANIFEST-replacements.json', 'split-replacements.json']);
const ids = (dir) => fs.readdirSync(path.join(DIR, dir)).filter((f) => f.endsWith('.gold.json')).map((f) => f.replace('.gold.json', ''));

test('manifest lists every addendum file with its SHA-256 and nothing else', () => {
  const m = json('MANIFEST.json').files;
  const all = [];
  fs.readdirSync(DIR, { withFileTypes: true }).forEach((e) => { if (e.isDirectory()) walk(e.name, all); else if (e.name !== 'MANIFEST.json') all.push(e.name); });
  assert.deepEqual(Object.keys(m).sort(), all.filter((f) => REPL_FILES.indexOf(f) < 0).sort());
  Object.keys(m).forEach((f) => assert.equal(sha(fs.readFileSync(path.join(DIR, f))), m[f], f));
});

test('the addendum is separate from the core corpus and gates', () => {
  const gates = json('../../eval/gates.json');
  assert.ok(!Object.keys(gates.corpus).some((f) => /corpus-addendum/.test(f)));
  const coreSplit = JSON.parse(fs.readFileSync(path.join(DIR, '..', 'corpus', 'split.json'), 'utf8'));
  Object.keys(split).forEach((id) => assert.ok(!(id in coreSplit), id));
  assert.ok(Object.values(split).every((s) => s === 'dev' || s === 'heldout'));
});

test('every case has a split entry; counts match the README', () => {
  assert.equal(ids('deadline').length, 11);
  assert.equal(ids('vague').length, 8);
  assert.equal(ids('buried').length, 6);
  assert.equal(ids('balance').length, 6 + 3); // 3 replacements for the contaminated held-out balance-04 to 06
  const pairs = fs.readdirSync(path.join(DIR, 'pairs'));
  assert.equal(pairs.length, 7 + 1); // pair-loan-02 replaces the contaminated pair-loan-01
  [].concat(ids('deadline'), ids('vague'), ids('buried'), ids('balance'), pairs).forEach((id) => assert.ok(split[id] || replSplit[id], id));
  assert.equal(Object.keys(split).length, 11 + 8 + 6 + 6 + 7);
  assert.equal(Object.keys(replSplit).length, 4);
});

test('deadline gold: computable cases carry ISO dates, refusals carry a reason and no date', () => {
  let ok = 0;
  let cannot = 0;
  ids('deadline').forEach((id) => {
    const g = json(`deadline/${id}.gold.json`);
    const text = read(`deadline/${id}.txt`);
    const e = g.deadline.expect;
    if (e.status === 'ok') {
      ok++;
      assert.match(e.endDate, /^\d{4}-\d{2}-\d{2}$/);
      assert.match(e.cancelBy, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(e.cancelBy < e.endDate, id);
    } else {
      cannot++;
      assert.equal(e.status, 'cannot_compute');
      assert.ok(e.missing && !e.cancelBy && !e.endDate, id);
    }
    Object.values(g.deadline.inputsEvidence).forEach((s) => assert.equal(text.slice(s.start, s.end), s.value, id));
  });
  assert.equal(ok, 7);
  assert.equal(cannot, 4);
});

test('vague, buried and balance gold: offsets in range and values equal slices', () => {
  ids('vague').forEach((id) => {
    const g = json(`vague/${id}.gold.json`);
    const text = read(`vague/${id}.txt`);
    g.vague.forEach((v) => {
      assert.equal(text.slice(v.start, v.end), v.value, id);
      assert.ok(v.clauseStart <= v.start && v.clauseEnd >= v.end, id);
    });
    assert.equal(g.expectedFlagCount, g.vague.length);
  });
  ids('buried').forEach((id) => {
    const g = json(`buried/${id}.gold.json`);
    const text = read(`buried/${id}.txt`);
    assert.ok(g.buried.some((b) => b.buried), id);
    g.buried.forEach((b) => { assert.ok(b.start >= 0 && b.end <= text.length && b.end > b.start, id); assert.equal(b.buried, b.region !== 'body'); });
  });
  ids('balance').forEach((id) => {
    const g = json(`balance/${id}.gold.json`);
    const text = read(`balance/${id}.txt`);
    assert.equal(g.parties.roles.length, 2);
    Object.values(g.parties.spans).forEach((byRole) => Object.values(byRole).forEach((arr) => arr.forEach((s) => assert.ok(s.end <= text.length && s.end > s.start, id))));
    assert.ok(['against_user', 'for_user', 'balanced'].includes(g.expectTilt.result));
  });
});

test('pair gold: 6 to 10 changes, at least 2 cosmetic, at least 3 decidable, spans on the right side', () => {
  fs.readdirSync(path.join(DIR, 'pairs')).forEach((p) => {
    const A = read(`pairs/${p}/A.txt`);
    const B = read(`pairs/${p}/B.txt`);
    const g = json(`pairs/${p}/changes.gold.json`);
    assert.ok(g.changes.length >= 6 && g.changes.length <= 10, p);
    assert.ok(g.changes.filter((c) => c.kind === 'cosmetic').length >= 2, p);
    assert.ok(g.changes.filter((c) => c.decidable).length >= 3, p);
    g.changes.forEach((c) => {
      assert.ok(['changed', 'added', 'removed', 'moved', 'cosmetic'].includes(c.kind));
      assert.ok(['favourable', 'unfavourable', 'neutral'].includes(c.label));
      if (c.kind === 'cosmetic') assert.equal(c.label, 'neutral');
      if (c.kind !== 'added') assert.ok(c.a && c.a.end <= A.length && c.a.end > c.a.start, c.id);
      if (c.kind !== 'removed') assert.ok(c.b && c.b.end <= B.length && c.b.end > c.b.start, c.id);
      if (c.kind === 'moved') assert.equal(A.slice(c.a.start, c.a.end), B.slice(c.b.start, c.b.end), c.id);
      if (c.kind === 'cosmetic') assert.equal(A.slice(c.a.start, c.a.end).toLowerCase().replace(/[^a-z0-9]/g, ''), B.slice(c.b.start, c.b.end).toLowerCase().replace(/[^a-z0-9]/g, ''), c.id);
    });
  });
});

test('addendum files are ASCII only and use inclusive language', () => {
  const all = [];
  fs.readdirSync(DIR, { withFileTypes: true }).forEach((e) => { if (e.isDirectory()) walk(e.name, all); else all.push(e.name); });
  all.forEach((f) => {
    const t = read(f);
    assert.ok(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(t), f);
    assert.ok(!/\b(master|slave|whitelist|blacklist)\b/i.test(t), f);
  });
});

test('replacement files: hashes match their own manifest and the replacements are held-out', () => {
  Object.keys(replManifest).forEach((f) => assert.equal(sha(fs.readFileSync(path.join(DIR, f))), replManifest[f], f));
  assert.ok(Object.values(replSplit).every((s) => s === 'heldout'));
  Object.keys(replSplit).forEach((id) => assert.ok(!(id in split), id));
});
