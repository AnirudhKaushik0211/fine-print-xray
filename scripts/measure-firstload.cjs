'use strict';
// Measures what the page downloads: loads index.html in headless Edge (cache disabled), pastes the rental sample, waits for the analysis,
// then sums the on-disk size of every distinct file the browser requested from the local server. Not part of npm test.
// Usage: node scripts/measure-firstload.cjs [--deeper]   (--deeper ticks the Deeper scan box and waits for the model)
// Kills only the Edge it started. Restart Explorer afterwards as the brief says.
const fs = require('fs');
const path = require('path');
const { start } = require('./serve.cjs');
const { openEdge } = require('./browser.cjs');
const ROOT = path.resolve(__dirname, '..');
// Size of the file as GitHub Pages serves it. The repository stores text files with LF line endings (git converts to CRLF in a Windows checkout), so a
// CR before LF is not counted. Files under vendor/ and js/pii/vendor/ are marked -text in .gitattributes and are counted as stored.
function servedSize(p) {
  const buf = fs.readFileSync(path.join(ROOT, p));
  if (/^(?:vendor\/|js\/pii\/vendor\/)/.test(p) || !/\.(?:html|js|css|json|txt|md|cjs|svg|webmanifest)$/i.test(p)) return buf.length;
  let cr = 0;
  for (let i = 0; i < buf.length - 1; i++) if (buf[i] === 13 && buf[i + 1] === 10) cr++;
  return buf.length - cr;
}
async function until(b, expr, ms, label) {
  const r = await b.waitFor(async () => { try { return await b.evaluate(expr); } catch (e) { return false; } }, ms, 150);
  if (!r) throw new Error('timeout waiting for ' + label);
}
(async () => {
  const deeper = process.argv.includes('--deeper');
  const srv = await start({ port: 0 });
  const b = await openEdge({});
  try {
    await b.goto(srv.url + 'index.html');
    await until(b, 'document.body.getAttribute("data-ready") === "true"', 20000, 'page ready');
    const t = fs.readFileSync(path.join(ROOT, 'data', 'samples', 'rental.txt'), 'utf8');
    await b.evaluate('(() => { const ta = document.getElementById("paste-box"); ta.value = ' + JSON.stringify(t) + '; ta.dispatchEvent(new Event("paste")); return true; })()');
    await until(b, '/^analysed_/.test(document.body.getAttribute("data-state"))', 30000, 'analysis');
    const before = new Set(b.requests);
    if (deeper) {
      await b.evaluate('(() => { const c = document.getElementById("deeper-scan"); c.checked = true; c.dispatchEvent(new Event("change")); return true; })()');
      await until(b, 'document.body.getAttribute("data-state") === "analysed_model"', 180000, 'model results');
    } else await b.evaluate('new Promise((r) => setTimeout(() => r(true), 4000))');
    const urls = Array.from(new Set(b.requests)).filter((u) => u.startsWith(srv.url));
    const external = b.requests.filter((u) => !u.startsWith(srv.url));
    let total = 0;
    let atLoad = 0;
    const rows = urls.map((u) => {
      const p = decodeURIComponent(new URL(u).pathname).replace(/^\//, '') || 'index.html';
      let n = 0;
      try { n = servedSize(p); } catch (e) { n = 0; }
      total += n;
      if (before.has(u)) atLoad += n;
      return { p, n };
    });
    rows.sort((x, y) => y.n - x.n);
    rows.slice(0, 8).forEach((r) => console.log(String(r.n).padStart(10) + '  ' + r.p));
    console.log('files requested: ' + urls.length + ', external requests: ' + external.length);
    console.log('mode: ' + (deeper ? 'deeper scan ticked' : 'default') + ', bytes before ticking: ' + atLoad + ', total bytes: ' + total + ' (' + (total / 1048576).toFixed(1) + ' MiB, ' + (total / 1e6).toFixed(1) + ' MB)');
  } finally { await b.close(); await srv.close(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
