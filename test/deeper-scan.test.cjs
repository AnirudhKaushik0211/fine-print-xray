'use strict';
// Deeper scan: the in-browser model is opt-in and OFF by default; rules-only output is unchanged.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const deeper = require('../js/analysis/deeper.js');
const pipeline = require('../js/analysis/pipeline.js');
const redaction = require('../js/pii/redaction.js');
const { checklists, doctypes, params, bowEmbedder, RENTAL } = require('./helpers/analysis-fixtures.cjs');
const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function counting() {
  const log = { created: 0, inits: 0, retries: 0, cleared: 0, raw: null };
  const ctl = deeper.create({
    create() {
      log.created++;
      log.raw = Object.assign(bowEmbedder({ status: 'idle' }), {
        init() { log.inits++; this.status = 'ready'; return Promise.resolve(this); },
        retry() { log.retries++; return this.init(); }
      });
      return log.raw;
    },
    wrap(raw) { return { get status() { return raw.status; }, raw, clear() { log.cleared++; }, embed: (t) => raw.embed(t) }; }
  });
  return { ctl, log };
}
const run = (embedder) => pipeline.run({ redactedDoc: RENTAL, checklists, doctypes, params, user: {}, embedder, runId: 1 });

test('(a) default config does not create, load or initialise the model', () => {
  const { ctl, log } = counting();
  assert.equal(ctl.enabled, false);
  assert.equal(ctl.loaded, false);
  assert.equal(ctl.embedder(), null);
  assert.equal(log.created, 0);
  assert.equal(log.inits, 0);
  ctl.clear();
  assert.equal(log.cleared, 0);
});

test('(a) the page starts with the box unticked and only the box handler turns the model on', () => {
  const html = read('index.html');
  const box = /<input id="deeper-scan" type="checkbox"([^>]*)>/.exec(html);
  assert.ok(box, 'checkbox present');
  assert.ok(!/checked/.test(box[1]), 'not checked by default');
  assert.match(html, /Deeper scan \(experimental, downloads ~\d+ MB once\)/);
  assert.match(html, /liability caps[^<]*false flags/);
  const app = read('js/ui/app.js');
  assert.equal((app.match(/deeper\.enable\(/g) || []).length, 1, 'one call site');
  assert.ok(/function setDeeper\(on\) \{\s*if \(on\) deeper\.enable\(\)/.test(app), 'only setDeeper enables it');
  assert.ok(!/\.init\(\)/.test(app), 'the app never calls init() directly');
  assert.ok(!/ensureEmbedder/.test(app));
  assert.ok(/\$\('deeper-scan'\)\.checked = false/.test(app), 'forced off at start');
  assert.ok(!/(local|session)Storage|indexedDB|cookie/.test(app), 'no persistence added');
});

test('(b) turning on loads the model once; turning off hides it again and keeps the loaded copy', () => {
  const { ctl, log } = counting();
  ctl.enable();
  assert.equal(ctl.enabled, true);
  assert.equal(log.created, 1);
  assert.equal(log.inits, 1);
  assert.ok(ctl.embedder());
  ctl.disable();
  assert.equal(ctl.embedder(), null);
  ctl.enable();
  assert.equal(log.created, 1, 'not created twice');
  assert.equal(log.inits, 2, 'init is idempotent in the real embedder');
  ctl.raw().status = 'unavailable';
  ctl.enable();
  assert.equal(log.retries, 1, 'enabling after a failure retries');
});

test('(b) on gives rules+model results; off restores the exact rules-only output', async () => {
  const { ctl } = counting();
  const rulesOnly = JSON.stringify(await run(ctl.embedder()));
  assert.equal(rulesOnly, JSON.stringify(await run(null)));
  await ctl.enable();
  const withModel = await run(ctl.embedder());
  assert.equal(withModel.evidence, 'rules+model');
  assert.equal(withModel.model.used, true);
  ctl.disable();
  assert.equal(JSON.stringify(await run(ctl.embedder())), rulesOnly);
});

test('(c) rules-only output on the dev corpus is byte-identical to before the change', async () => {
  const table = JSON.parse(read('eval/corpus/split.json'));
  const ids = Object.keys(table).filter((i) => table[i] === 'dev').sort();
  assert.equal(ids.length, 18);
  const { ctl } = counting();
  const h = crypto.createHash('sha256');
  for (const id of ids) {
    const doc = redaction.applyRedactions(redaction.buildRedactionSet(read('eval/corpus/dev/' + id + '.txt')));
    const r = await pipeline.run({ redactedDoc: doc.text, checklists, doctypes, params, user: {}, embedder: ctl.embedder(), runId: 1 });
    h.update(id + '\n' + JSON.stringify(r) + '\n');
  }
  // Digest taken on master (embedder null, same inputs) before the Deeper scan switch existed.
  // Updated 2026-12 for the field-test fixes (fix/field-test-b1-b4): the rules-only result now also carries a "credit.printed_rate" cost card on two dev
  // documents (a printed monthly or annual rate) and a "daily" basis on per-day amounts. The dev findings and not-found lists are unchanged (see the commit message).
  // The previous digest was 55fbaac4be75881391fec5ab3300f4bbd22fa6ae9f9a7c73024026c8044130a2.
  // Updated 2026-12-03 for full-test-3 (M2): the loan and card checklists gained a per-month stated-rate spec and the found text now says
  // "a year" or "a month" after the rate, so the 4 dev card/loan results change. Figures, findings and not-found lists are unchanged.
  // This digest is a test constant only; it is not quoted in docs/eval or eval/. The previous digest was 3f6165be1093b4cb702217f652024a4e108a354c91b89ff06cf9fb4268894dcf.
  // Updated 2026-12-03 for B5/B6/B7 (fix/b5-b7): the insurance checklist gained two waiting-period rules, so the checklist inside the result changes for the
  // 2 insurance dev documents. Findings on the dev corpus are unchanged (no document lost or gained a finding; checked by comparing findings before and after).
  // The previous digest was 4614b3ac03e4a4d6198955b0279b0c32bd742d35bd4a4af67f9879f80a8069be.
  // Updated 2026-12-03 for the waiting-period wording fix: 'applies of' -> 'applies for' in the insurance found text, so the 2 insurance dev results change.
  // Findings and not-found lists are unchanged. This digest is a test constant only; it is not quoted in docs/eval or eval/. The previous digest was f7f8d4dc3f032f998f6370390b0b8cd2aa35b50e34c9973b5e358475b7726dc4.
  assert.equal(h.digest('hex'), '9c6436e8bc1d8d1f886400036997cfc29653a5211898d40721c20e25811ad808');
});

test('selfscan and the repo ignore file skip .worktrees', () => {
  assert.match(read('scripts/selfscan.cjs'), /'\.worktrees'/);
  assert.match(read('.gitignore'), /^\.worktrees\/\r?$/m);
});
