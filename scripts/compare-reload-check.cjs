'use strict';
// DOM check for the Compare tab across several documents in ONE page session (headless Edge over CDP, 127.0.0.1 only). Not part of npm test.
// Usage: node scripts/compare-reload-check.cjs
// Loads document A, adds version B on the Changes tab, then Start over and the next document, in both orders and across the moment the
// in-browser model turns ready. Checks that the compare panes render every time, that no stale panes from the previous document show,
// and that no text is sent to the embedding worker twice within one document (concurrent callers must share a pending request; the
// duplicated batches are what kept the tab on "Analysing version B..." for 15 to 30 s right after the model became ready).
// Kills only the Edge process tree it started. After a run, restart Explorer as the brief says (not done by this script).
const fs = require('fs');
const path = require('path');
const { start } = require('./serve.cjs');
const { openEdge } = require('./browser.cjs');
const ROOT = path.resolve(__dirname, '..');
const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail && !ok ? ' :: ' + detail : '')); }
const sample = (n) => fs.readFileSync(path.join(ROOT, 'data', 'samples', n + '.txt'), 'utf8');
const fixture = (e) => path.join(ROOT, 'test', 'fixtures', 'rental-fixture.' + e);
const bump = (t) => t.replace(/(\d+)\s+months?/, (m, n) => (Number(n) + 1) + ' months');
// Records every text posted to the embedding worker, per document (the log is cut at each Start over).
const PRELOAD = `(function(){ window.__posted = []; var W0 = window.Worker; if (!W0) return;
  window.Worker = function (u, o) { var w = new W0(u, o); var pm = w.postMessage.bind(w);
    w.postMessage = function (m) { if (m && m.type === 'embed') window.__posted.push.apply(window.__posted, m.texts); return pm(m); }; return w; }; })();`;
async function until(b, expr, ms, label) {
  const r = await b.waitFor(async () => { try { return await b.evaluate(expr); } catch (e) { return false; } }, ms || 20000, 150);
  if (!r) throw new Error('timeout waiting for ' + (label || expr));
  return r;
}
const paste = (b, text) => b.evaluate('(() => { const ta = document.getElementById("paste-box"); ta.value = ' + JSON.stringify(text) + '; ta.dispatchEvent(new Event("paste")); return true; })()');
const panesExpr = '!!document.getElementById("compare-panes") && !/Analysing|Comparing/.test(document.querySelector("[data-ext=compare]").innerText)';
async function startOver(b) { await b.evaluate('document.getElementById("start-over").click(); window.__posted = []; true'); }
async function analysed(b, label) { await until(b, '/^analysed_/.test(document.body.getAttribute("data-state"))', 40000, label); }
async function duplicates(b) {
  return JSON.parse(await b.evaluate('JSON.stringify((() => { const seen = {}; let d = 0; window.__posted.forEach((t) => { if (seen[t]) d++; seen[t] = 1; }); return { dup: d, total: window.__posted.length }; })())'));
}
async function round(b, label, loadA, addB) {
  await loadA();
  await analysed(b, label + ' A');
  await b.evaluate('document.getElementById("tab-compare").click()');
  const stale = await b.evaluate('!!document.getElementById("compare-panes")');
  check(label + ': no stale compare panes before version B is added', !stale);
  await addB();
  let ok = true;
  try { await until(b, panesExpr, 60000, label + ' compare panes'); } catch (e) { ok = false; }
  const info = JSON.parse(await b.evaluate('JSON.stringify({ model: document.getElementById("model-status").getAttribute("data-status"), tail: (document.querySelector("[data-ext=compare]").innerText || "").replace(/\\s+/g, " ").slice(-160) })'));
  check(label + ': compare panes render (model ' + info.model + ')', ok && !/could not|failed/i.test(info.tail), info.tail);
  // Let the model stage of A and the re-comparison finish too (so no work of this document runs on after Start over), then count
  // texts sent twice within this document.
  await b.sleep(1500);
  if (await b.evaluate('document.getElementById("model-status").getAttribute("data-status") === "ready"')) {
    await until(b, 'document.body.getAttribute("data-state") === "analysed_model"', 60000, label + ' model stage of A');
    await until(b, panesExpr, 60000, label + ' compare after the model stage');
    await b.sleep(1500);
  }
  const d = await duplicates(b);
  check(label + ': no text embedded twice within the document (' + d.total + ' sent)', d.dup === 0, d.dup + ' duplicates of ' + d.total);
}
async function main(srv) {
  const b = await openEdge({});
  try {
    await b.addPreload(PRELOAD);
    await b.goto(srv.url + 'index.html');
    await until(b, 'document.body.getAttribute("data-ready") === "true"', 20000, 'page ready');
    const pasted = (x) => [() => paste(b, sample(x)), () => b.evaluate('(() => { const ta = document.getElementById("compare-paste"); ta.value = ' + JSON.stringify(bump(sample(x))) + '; document.getElementById("compare-go").click(); return true; })()')];
    const files = (a, v) => [() => b.setFiles('#file-input', [fixture(a)]), () => b.setFiles('#compare-file', [fixture(v)])];
    const plan = [
      ['paste rental', pasted('rental')], ['file txt then pdf', files('txt', 'pdf')], ['paste employment', pasted('employment')],
      ['file pdf then docx', files('pdf', 'docx')], ['file docx then txt', files('docx', 'txt')], ['paste loan', pasted('loan')],
      ['paste rental again', pasted('rental')], ['file txt then docx', files('txt', 'docx')], ['paste employment again', pasted('employment')]
    ];
    let first = true;
    for (const [label, [loadA, addB]] of plan) {
      if (!first) await startOver(b);
      first = false;
      await round(b, label, loadA, addB);
    }
    const ready = await b.evaluate('document.getElementById("model-status").getAttribute("data-status")');
    check('model reached ready during the session (so both sides of the transition were covered)', ready === 'ready', ready);
    check('no console errors', b.errors.length === 0, b.errors.slice(0, 3).join(' | '));
  } finally { await b.close(); }
}
(async () => {
  const srv = await start({ port: 4423 });
  let failed = false;
  try { await main(srv); } catch (e) { console.error('compare-reload-check aborted: ' + e.message); failed = true; } finally { await srv.close(); }
  const bad = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - bad.length) + ' passed, ' + bad.length + ' failed');
  process.exit(failed || bad.length ? 1 : 0);
})();
