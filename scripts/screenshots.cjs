'use strict';
// Captures the README screenshots into docs/screenshots/ with headless Edge over CDP. Serves the project on 127.0.0.1 only (serve.cjs).
// Usage: node scripts/screenshots.cjs [--skip-model-wait]   (rules-only results are enough; the model is not waited for)
// Kills only the Edge process tree it started. After a run, restart Explorer as the brief says (not done by this script).
// Sample text is data/samples only. Planted personal details in the samples must not appear in any captured view.
const fs = require('fs');
const path = require('path');
const { start } = require('./serve.cjs');
const { openEdge } = require('./browser.cjs');
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'docs', 'screenshots');
const DL = fs.mkdtempSync(path.join(require('os').tmpdir(), 'fpx-shots-dl-'));
const PLANTED = ['Ramesh Iyer', 'Kavita Rao', '9876543210', 'ramesh.iyer@example.com', 'BNZPM2501F', '2345 6789 0124', 'Lotus Residency',
  'Anand Testwala', 'Meera Demokar', 'anand.testwala@example.com', 'Sample Heights'];
const leaks = (s) => PLANTED.filter((p) => String(s).indexOf(p) >= 0);
const results = [];
function check(name, ok, detail) { results.push({ name, ok: !!ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail && !ok ? ' :: ' + detail : '')); }
const PRELOAD = `(function(){ var top = window.top; top.__fpxViolations = top.__fpxViolations || [];
  window.print = function(){};
  document.addEventListener('securitypolicyviolation', function(e){ top.__fpxViolations.push(e.violatedDirective + ' ' + e.blockedURI); }); })();`;
const sample = (n) => fs.readFileSync(path.join(ROOT, 'data', 'samples', n + '.txt'), 'utf8');
async function until(b, expr, ms, label) {
  const r = await b.waitFor(async () => { try { return await b.evaluate(expr); } catch (e) { return false; } }, ms || 20000, 150);
  if (!r) throw new Error('timeout waiting for ' + (label || expr));
  return r;
}
async function paste(b, text) {
  await b.evaluate('(() => { const ta = document.getElementById("paste-box"); ta.value = ' + JSON.stringify(text) + '; ta.dispatchEvent(new Event("paste")); return true; })()');
}
async function shot(b, name, scrollSel) {
  if (scrollSel) await b.evaluate('(() => { const e = document.querySelector(' + JSON.stringify(scrollSel) + '); if (e) e.scrollIntoView({ block: "start" }); window.scrollBy(0, -12); return true; })()');
  else await b.evaluate('window.scrollTo(0, 0)');
  await b.sleep(350);
  const png = await b.screenshot();
  fs.writeFileSync(path.join(OUT, name), png);
  check('screenshot written: ' + name, png.length > 5000, String(png.length));
}
async function tab(b, id) { await b.evaluate('document.getElementById(' + JSON.stringify(id) + ').click()'); await b.sleep(250); }
async function main(srv) {
  fs.mkdirSync(OUT, { recursive: true });
  const b = await openEdge({ downloadDir: DL });
  try {
    await b.addPreload(PRELOAD);
    await b.setViewport(1400, 1000);
    await b.goto(srv.url + 'index.html');
    await until(b, 'document.body.getAttribute("data-ready") === "true"', 20000, 'page ready');
    // Use the rental sample with a name inside a clause so placeholders show in quotes.
    const text = sample('rental').replace('1. The Licensee shall pay', '1. Ms. Kavita Rao, the Licensee, shall pay');
    await paste(b, text);
    await until(b, 'document.getElementById("doc-view") && !document.getElementById("doc-view").hidden', 3000, 'doc view');
    const view = await b.evaluate('document.getElementById("doc-view").getAttribute("data-view")');
    check('DOM: #doc-view data-view is redacted by default right after upload', view === 'redacted', view);
    const early = await b.evaluate('document.body.innerText');
    check('DOM: no planted original on screen right after upload', leaks(early).length === 0, leaks(early).join(','));
    await shot(b, '01-redacted-view.png');
    await until(b, '/^analysed_/.test(document.body.getAttribute("data-state"))', 30000, 'analysis');
    await b.sleep(400);
    await shot(b, '02-results-aha.png', '#aha');
    // Balance meter
    await tab(b, 'tab-balance');
    const bal = await b.evaluate('document.querySelectorAll("[data-ext=balance] meter").length');
    check('balance meter rendered', bal >= 6, String(bal));
    await shot(b, '04-balance-meter.png', '[data-ext=balance]');
    // Deadline and .ics card: the bundled sample rental_renewal, chosen from the sample list like a user would.
    // Hand check: start 1 May 2026 + 11 months - 1 day = 31 Mar 2027 (end of term); 31 Mar 2027 - 30 days = 1 Mar 2027 (cancel-by).
    await b.goto(srv.url + 'index.html');
    await until(b, 'document.body.getAttribute(\"data-ready\") === \"true\"', 20000, 'page ready');
    await b.evaluate('(() => { const s = document.getElementById("sample-select"); s.value = "rental_renewal"; s.dispatchEvent(new Event("change")); return s.value; })()');
    await until(b, '/^analysed_/.test(document.body.getAttribute("data-state"))', 30000, 'analysis of the rental_renewal sample');
    await tab(b, 'tab-costs');
    const dlCard = JSON.parse(await b.evaluate('JSON.stringify({ text: document.querySelector("[data-ext=costs-deadlines]").innerText, ics: Array.from(document.querySelectorAll("[data-ext=costs-deadlines] button")).some(x => /Add to calendar/.test(x.textContent)), body: document.body.innerText })'));
    check('deadline card with Add to calendar (.ics) rendered (sample: rental_renewal)', dlCard.ics);
    check('deadline card says cancel by 1 Mar 2027 with the worked formula', /Cancel by 1 Mar 2027 or it renews for 11 months\./.test(dlCard.text) && /1 May 2026 \+ 11 months - 1 day = 31 Mar 2027/.test(dlCard.text) && /end date - 30 days = 1 Mar 2027/.test(dlCard.text), dlCard.text.slice(0, 300));
    check('DOM: no planted original on screen for rental_renewal', leaks(dlCard.body).length === 0, leaks(dlCard.body).join(','));
    await b.evaluate('Array.from(document.querySelectorAll("[data-ext=costs-deadlines] button")).find(x => /Add to calendar/.test(x.textContent)).click()');
    const icsFile = path.join(DL, 'fine-print-xray-deadline.ics');
    const icsText = await b.waitFor(async () => (fs.existsSync(icsFile) && fs.statSync(icsFile).size > 0 ? fs.readFileSync(icsFile, 'utf8') : null), 10000, 150);
    check('.ics downloaded: all-day event on 1 Mar 2027 (DTSTART 20270301, DTEND 20270302), reminder 7 days before, no planted original',
      !!icsText && icsText.includes('DTSTART;VALUE=DATE:20270301') && icsText.includes('DTEND;VALUE=DATE:20270302') && icsText.includes('TRIGGER:-P7D') && leaks(icsText.replace(/\r\n /g, '')).length === 0,
      String(icsText).slice(0, 400));
    await shot(b, '05-deadline-ics.png', '[data-ext=costs-deadlines]');
    // Back to the rental sample for compare and export.
    await b.goto(srv.url + 'index.html');
    await until(b, 'document.body.getAttribute(\"data-ready\") === \"true\"', 20000, 'page ready');
    await paste(b, text);
    await until(b, '/^analysed_/.test(document.body.getAttribute("data-state"))', 30000, 'analysis');
    const textB = text.replace(/(\d+)\s+months?/, (m, n) => (Number(n) + 1) + ' months');
    await tab(b, 'tab-compare');
    await b.evaluate('(() => { const ta = document.getElementById("compare-paste"); ta.value = ' + JSON.stringify(textB) + '; document.getElementById("compare-go").click(); return true; })()');
    await until(b, '!!document.getElementById("compare-panes")', 30000, 'compare panes');
    const cv = JSON.parse(await b.evaluate('JSON.stringify({ views: Array.from(document.querySelectorAll("#compare-panes [data-view]")).map(e => e.getAttribute("data-view")), body: document.body.innerText })'));
    check('compare panes are both redacted and show no planted original', cv.views.length === 2 && cv.views.every((v) => v === 'redacted') && leaks(cv.body).length === 0, JSON.stringify(cv.views));
    await shot(b, '06-compare-view.png', '[data-ext=compare]');
    // Export preview
    await tab(b, 'tab-export');
    await b.evaluate('(() => { const s = document.getElementById("export-format"); s.value = "markdown"; s.dispatchEvent(new Event("change")); })()');
    const ex = JSON.parse(await b.evaluate('JSON.stringify({ pre: document.getElementById("export-preview").textContent, ok: document.getElementById("leak-status").getAttribute("data-ok"), body: document.body.innerText })'));
    check('DOM: export preview has placeholders and no planted originals', /\[NAME_\d+\]/.test(ex.pre) && leaks(ex.pre).length === 0 && leaks(ex.body).length === 0, leaks(ex.pre).join(','));
    check('DOM: export leak check passes', ex.ok === 'true');
    await shot(b, '03-export-preview.png', '#panel-export');
    // Ask your document: needs the real in-browser model (Deeper scan on), served from this repository. Not a stub.
    await b.goto(srv.url + 'index.html');
    await until(b, 'document.body.getAttribute("data-ready") === "true"', 20000, 'page ready');
    await paste(b, text);
    await until(b, '/^analysed_/.test(document.body.getAttribute("data-state"))', 30000, 'analysis');
    await b.evaluate('(() => { const c = document.getElementById("deeper-scan"); c.checked = true; c.dispatchEvent(new Event("change")); return true; })()');
    await until(b, 'document.getElementById("model-status").getAttribute("data-status") === "ready"', 150000, 'model ready');
    await until(b, 'document.body.getAttribute("data-state") === "analysed_model"', 60000, 'stage 2 results');
    await tab(b, 'tab-ask');
    await until(b, '!!document.getElementById("ask-input")', 5000, 'ask input');
    await b.evaluate('(() => { const i = document.getElementById("ask-input"); i.value = "How much notice do I have to give to cancel?"; document.getElementById("ask-go").click(); return true; })()');
    await until(b, 'document.querySelectorAll("#panel-ask .ask-result").length > 0', 30000, 'ask results');
    const askBody = await b.evaluate('document.body.innerText');
    check('DOM: no planted original on screen in the Ask tab', leaks(askBody).length === 0, leaks(askBody).join(','));
    await shot(b, '07-ask-document.png', '#panel-ask');
    // Simplify: a stub LanguageModel (no real model is available here), injected before the page scripts. The stub echoes the highlight.
    const LM_STUB = `(function(){ if (window !== window.top) return; window.LanguageModel = { availability: function(){ return Promise.resolve('available'); },
      create: function(){ return Promise.resolve({ prompt: function(p){ var i = p.lastIndexOf('HIGHLIGHT:\\n'); return Promise.resolve(p.slice(i + 11)); }, destroy: function(){} }); } }; })();`;
    await b.addPreload(LM_STUB);
    await b.goto(srv.url + 'index.html');
    await until(b, 'document.body.getAttribute("data-ready") === "true"', 20000, 'page ready');
    await paste(b, text);
    await until(b, '/^analysed_/.test(document.body.getAttribute("data-state"))', 30000, 'analysis');
    await b.evaluate('(() => { const c = document.getElementById("simplify-on"); c.checked = true; c.dispatchEvent(new Event("change")); return true; })()');
    await until(b, '(() => { const g = document.getElementById("simplify-go"); return !!g && !g.disabled; })()', 8000, 'simplify button enabled');
    const len = Number(await b.evaluate('document.getElementById("doc-view").textContent.length'));
    const a0 = Math.floor(len / 3);
    await b.evaluate('(() => { const v = document.getElementById("doc-view"); const w = document.createTreeWalker(v, NodeFilter.SHOW_TEXT); let n; let tot = 0; let started = false; const r = document.createRange(); const a = ' + a0 + ', e = ' + (a0 + 160) + ';' +
      ' while ((n = w.nextNode())) { const l = n.nodeValue.length; if (!started && a <= tot + l) { r.setStart(n, a - tot); started = true; } if (started && e <= tot + l) { r.setEnd(n, e - tot); break; } tot += l; }' +
      ' const s = getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString(); })()');
    await until(b, 'FPX.simplifyUi.state().hasSelection', 5000, 'selection seen');
    await b.evaluate('document.getElementById("simplify-go").click()');
    await until(b, '!!document.querySelector("#simplify-result .simplify-output")', 15000, 'simplify result');
    const simBody = await b.evaluate('document.body.innerText');
    check('DOM: no planted original on screen in the Simplify panel', leaks(simBody).length === 0, leaks(simBody).join(','));
    await shot(b, '08-simplify-panel.png', '#simplify-box');
    const vio = await b.evaluate('(window.__fpxViolations || []).length');
    check('no CSP violation and no console errors', vio === 0 && b.errors.length === 0, vio + ' ' + b.errors.slice(0, 2).join(' | '));
    const bad = b.requests.filter((u) => !u.startsWith(srv.url));
    check('only 127.0.0.1 requests', bad.length === 0, bad.slice(0, 3).join(' '));
  } finally { await b.close(); fs.rmSync(DL, { recursive: true, force: true }); }
}
(async () => {
  const srv = await start({ port: 4422 });
  let failed = false;
  try { await main(srv); } catch (e) { console.error('screenshots aborted: ' + e.message); failed = true; } finally { await srv.close(); }
  const bad = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - bad.length) + ' passed, ' + bad.length + ' failed');
  process.exit(failed || bad.length ? 1 : 0);
})();
