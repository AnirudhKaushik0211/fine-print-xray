'use strict';
// Default-view DOM snapshot (design section 10, step 0): proves that with Deeper scan off the rendered analysis is unchanged.
//   node scripts/dom-snapshot.cjs --write    takes the snapshot into eval/clf/BASELINE-DOM.json (P0 only)
//   node scripts/dom-snapshot.cjs --check    compares the current page with it (exit 1 on any difference)
// Compared region (and nothing else): textContent of #results, #doc-view and every tab panel body, for three samples.
// ALLOWED names the only nodes this work adds inside that region; they are removed before textContent is taken. A tab panel whose only content is an
// ALLOWED node (the Ask panel wrapper) is skipped as part of that node.
// Headless Edge started by this script only. After a run, restart Explorer as the brief says.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { start } = require('./serve.cjs');
const { openEdge } = require('./browser.cjs');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'eval', 'clf', 'BASELINE-DOM.json');
const ALLOWED = ['[data-ext-tab="ask"]', '[data-ext="ask"]'];
const SAMPLES = ['rental', 'vendor', 'tos'];
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const PAGE_FN = '(function(allowed){ function txt(el){ var c = el.cloneNode(true); allowed.forEach(function(s){ Array.prototype.slice.call(c.querySelectorAll(s)).forEach(function(n){ n.remove(); }); }); return c.textContent; } ' +
  'function onlyAllowed(p){ if (!allowed.some(function(s){ return p.querySelector(s); })) return false; var c = p.cloneNode(true); allowed.forEach(function(s){ Array.prototype.slice.call(c.querySelectorAll(s)).forEach(function(n){ n.remove(); }); }); return c.children.length === 0 && c.textContent.trim() === ""; } ' +
  'var out = { results: txt(document.getElementById("results")), doc: txt(document.getElementById("doc-view")), panels: {} }; ' +
  'Array.prototype.slice.call(document.querySelectorAll("[role=tabpanel]")).forEach(function(p){ if (onlyAllowed(p)) return; out.panels[p.id] = txt(p); }); return JSON.stringify(out); })(' + JSON.stringify(ALLOWED) + ')';
async function take() {
  const srv = await start({ port: 0 });
  const res = {};
  try {
    for (const name of SAMPLES) {
      const b = await openEdge({});
      try {
        await b.goto(srv.url + 'index.html');
        await b.waitFor(async () => b.evaluate('document.body.getAttribute("data-ready") === "true"'), 20000, 150);
        const text = fs.readFileSync(path.join(ROOT, 'data', 'samples', name + '.txt'), 'utf8');
        await b.evaluate('(() => { const ta = document.getElementById("paste-box"); ta.value = ' + JSON.stringify(text) + '; ta.dispatchEvent(new Event("paste")); return true; })()');
        const ok = await b.waitFor(async () => b.evaluate('/^analysed_/.test(document.body.getAttribute("data-state"))'), 30000, 150);
        if (!ok) throw new Error('analysis did not finish for ' + name);
        const o = JSON.parse(await b.evaluate(PAGE_FN));
        const h = { results: sha(o.results), doc: sha(o.doc), panels: {}, lengths: { results: o.results.length, doc: o.doc.length } };
        Object.keys(o.panels).sort().forEach((k) => { h.panels[k] = sha(o.panels[k]); });
        res[name] = h;
      } finally { await b.close(); }
    }
  } finally { await srv.close(); }
  return res;
}
(async () => {
  const mode = process.argv.includes('--write') ? 'write' : process.argv.includes('--check') ? 'check' : '';
  if (!mode) { console.error('usage: --write | --check'); process.exit(2); }
  const cur = await take();
  if (mode === 'write') {
    fs.writeFileSync(OUT, JSON.stringify({ schemaVersion: 1, allowed: ALLOWED, samples: cur }, null, 1) + '\n');
    console.log('wrote ' + path.relative(ROOT, OUT));
    return;
  }
  const base = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  const diffs = [];
  SAMPLES.forEach((n) => { if (JSON.stringify(base.samples[n]) !== JSON.stringify(cur[n])) diffs.push(n); });
  if (diffs.length) { console.error('DOM snapshot differs for: ' + diffs.join(', ')); process.exit(1); }
  console.log('DOM snapshot identical for ' + SAMPLES.join(', '));
})().catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
