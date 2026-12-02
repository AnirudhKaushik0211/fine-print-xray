'use strict';
// Headless Edge smoke test over CDP (design 17). Serves the project on 127.0.0.1 through serve.cjs. Not part of npm test.
// Usage: node scripts/smoke.cjs [--skip-model-wait]
// Kills only the Edge process tree it started. After a run, restart Explorer as the brief says (not done by this script).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('./serve.cjs');
const { openEdge } = require('./browser.cjs');
const ROOT = path.resolve(__dirname, '..');
const results = [];
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail });
  console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail && !ok ? ' :: ' + detail : ''));
}
const PLANTED = ['Ramesh Iyer', 'Kavita Rao', '9876543210', 'ramesh.iyer@example.com', 'BNZPM2501F', '2345 6789 0124', 'Lotus Residency'];
function leaks(s) { return PLANTED.filter((p) => String(s).indexOf(p) >= 0); }
// Preload for every frame: records print calls (print is stubbed so headless never opens a dialog) and CSP violations.
const PRELOAD = `(function(){ var top = window.top; top.__fpxPrints = top.__fpxPrints || []; top.__fpxViolations = top.__fpxViolations || [];
  window.print = function(){ top.__fpxPrints.push(location.href); };
  document.addEventListener('securitypolicyviolation', function(e){ top.__fpxViolations.push(e.violatedDirective + ' ' + e.blockedURI); }); })();`;
// Test-only classifier file, served to the page in place of data/clf-weights.json (the shipped file stays untouched): one tiny head.
// The preload also counts how often the page asked for it, so the Deeper-off path can be shown to make no request.
const TEST_WEIGHTS = JSON.stringify({ schemaVersion: 1, modelSha256: JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'model-params.json'), 'utf8')).modelSha256,
  heads: { 'vendor.liability_cap': { tau: 0.5, bias: 0, w: new Array(384).fill(0) } } });
const CLF_PRELOAD = `(function(){ if (window !== window.top) return; var orig = window.fetch; window.__fpxClfFetches = 0;
  window.fetch = function(u){ if (/data\\/clf-weights\\.json$/.test(String(u))) { window.__fpxClfFetches++; return Promise.resolve(new Response(${JSON.stringify(TEST_WEIGHTS)}, { status: 200, headers: { 'Content-Type': 'application/json' } })); }
    return orig.apply(this, arguments); }; })();`;
function sampleText() {
  let t = fs.readFileSync(path.join(ROOT, 'data', 'samples', 'rental.txt'), 'utf8');
  // Put a name inside a finding clause so quotes carry placeholders into the export.
  t = t.replace('1. The Licensee shall pay', '1. Ms. Kavita Rao, the Licensee, shall pay');
  return t;
}
async function until(b, expr, ms, label) {
  const r = await b.waitFor(async () => { try { return await b.evaluate(expr); } catch (e) { return false; } }, ms || 20000, 150);
  if (!r) throw new Error('timeout waiting for ' + (label || expr));
  return r;
}
const q = (id, prop) => 'document.getElementById(' + JSON.stringify(id) + ').' + prop;
async function pasteText(b, text) {
  await b.evaluate('(() => { const ta = document.getElementById("paste-box"); ta.value = ' + JSON.stringify(text) + '; ta.dispatchEvent(new Event("paste")); return true; })()');
}
async function mainRun(srv) {
  const dl = fs.mkdtempSync(path.join(os.tmpdir(), 'fpx-dl-'));
  const b = await openEdge({ downloadDir: dl });
  try {
    await b.addPreload(PRELOAD);
    await b.addPreload(CLF_PRELOAD);
    await b.goto(srv.url + 'index.html');
    await until(b, 'document.body.getAttribute("data-ready") === "true"', 20000, 'page ready');
    check('page loads without console errors', b.errors.length === 0, b.errors.join(' | '));

    // ---- G: redacted view is the default right after paste ----
    const text = sampleText();
    await pasteText(b, text);
    await until(b, 'document.getElementById("doc-view") && !document.getElementById("doc-view").hidden', 3000, 'doc view after paste');
    const view = await b.evaluate('document.getElementById("doc-view").getAttribute("data-view")');
    check('redacted view is the default right after paste', view === 'redacted', view);
    const details = Number(await b.evaluate('document.getElementById("redaction-banner").getAttribute("data-details")'));
    check('banner shows detail counts', details >= 5, String(details));
    const early = await b.evaluate('JSON.stringify({ body: document.body.innerText, controls: Array.from(document.querySelectorAll("input,textarea,select")).map(e => e.value).join("|") })');
    const eo = JSON.parse(early);
    check('no planted original in body text right after paste', leaks(eo.body).length === 0, leaks(eo.body).join(','));
    check('no planted original in any form control', leaks(eo.controls).length === 0, leaks(eo.controls).join(','));

    // ---- analysis ----
    await until(b, '/^analysed_/.test(document.body.getAttribute("data-state"))', 30000, 'rules analysis');
    check('rules results shown (aha, missing list, costs)', await b.evaluate('document.getElementById("aha").querySelectorAll("li.risk").length > 0 && document.getElementById("cost-results").children.length > 0 && !!document.getElementById("missing-list")'));
    check('aha has headline cost and links', await b.evaluate('!!document.querySelector("#aha .headline") && document.querySelectorAll("#aha button[data-target]").length >= 2'));
    check('disclaimer text is fixed and visible', await b.evaluate('document.getElementById("disclaimer").offsetParent !== null && document.getElementById("disclaimer").textContent.indexOf("Not legal advice. Fine Print X-ray is a portfolio project") === 0'));
    check('A3: Law notes tab is registered and its mount holds a list or the none message', await b.evaluate('(() => { const e = document.querySelector(\"[data-ext=\\\"law-notes\\\"]\"); const t = document.querySelector(\"[data-ext-tab=\\\"law-notes\\\"]\"); return !!e && !!t && !t.hidden && e.textContent.length > 20; })()'));
    // Addendum Tier 1 (feat-A1): registered mounts render; jargon tooltips, location, deadline and questions appear; city stays out of exports.
    const ad = JSON.parse(await b.evaluate('JSON.stringify({ costs: document.querySelector("[data-ext=costs-deadlines]").textContent, vague: document.querySelector("[data-ext=vague-wording]").textContent, qs: document.querySelectorAll("[data-ext=questions] ol.questions li").length, qTab: !document.getElementById("tab-questions").hidden, vTab: !document.getElementById("tab-vague").hidden, terms: document.querySelectorAll("#findings-list button.term").length, tipOk: Array.from(document.querySelectorAll("#findings-list button.term")).every(x => { const t = document.getElementById(x.getAttribute("aria-describedby")); return t && t.getAttribute("role") === "tooltip" && t.textContent.length >= 20; }), loc: document.querySelectorAll("#findings-list .location").length, city: !!document.getElementById("user-city") })'));
    check('A1: Questions and Wording tabs shown, questions listed', ad.qTab && ad.vTab && ad.qs > 0, JSON.stringify(ad).slice(0, 300));
    check('A1: Costs tab has the true-cost card and the deadline section', /Headline vs true cost/.test(ad.costs) && /Renewal and notice deadline/.test(ad.costs), ad.costs.slice(0, 300));
    check('A1: jargon terms in quotes are buttons with a tooltip', ad.terms > 0 && ad.tipOk, String(ad.terms));
    check('A1: findings show where they are', ad.loc > 0, String(ad.loc));
    check('A1: Your city input present; Terms explained listed', ad.city && /Terms explained/.test(ad.vague));
    await b.evaluate('(() => { const i = document.getElementById("user-city"); i.value = "Pune"; i.dispatchEvent(new Event("change")); return true; })()');
    await until(b, '/differs from the city you entered/.test(document.querySelector("[data-ext=costs-deadlines]").textContent)', 5000, 'distant forum text');
    check('A1: distant forum flagged for an entered city', true);
    // Addendum Tier 3 part A (feat-A2): balance meter with Your side, compare two versions in the redacted view.
    await b.evaluate('document.getElementById("tab-balance").click()');
    const bal = JSON.parse(await b.evaluate('JSON.stringify({ tab: !document.getElementById("tab-balance").hidden, meters: document.querySelectorAll("[data-ext=balance] meter").length, side: !!document.getElementById("your-side"), tilt: (document.querySelector("[data-ext=balance] .tilt") || {}).textContent || "", flags: document.querySelectorAll("[data-ext=balance] .flag").length, vio: (window.__fpxViolations || []).length })'));
    check('A2: Balance tab shows meters, Your side and a tilt line', bal.tab && bal.meters >= 6 && bal.side && /Tilted|balanced/.test(bal.tilt), JSON.stringify(bal));
    check('A2: no CSP violation from the meters', bal.vio === 0, String(bal.vio));
    await b.evaluate('(() => { const s = document.getElementById("your-side"); s.value = s.options[1].value; s.dispatchEvent(new Event("change")); return true; })()');
    const bal2 = await b.evaluate('document.querySelector("[data-ext=balance] .tilt").textContent + "|" + document.getElementById("your-side").value');
    check('A2: changing Your side re-renders the tilt', /Tilted|balanced/.test(bal2), bal2);
    await b.evaluate('(() => { const s = document.getElementById("your-side"); s.value = s.options[0].value; s.dispatchEvent(new Event("change")); return true; })()');
    const textB = text.replace(/(\d+)\s+months?/, (m, n) => (Number(n) + 1) + ' months');
    await b.evaluate('document.getElementById("tab-compare").click()');
    await b.evaluate('(() => { const ta = document.getElementById("compare-paste"); ta.value = ' + JSON.stringify(textB) + '; document.getElementById("compare-go").click(); return true; })()');
    await until(b, '!!document.getElementById("compare-panes")', 30000, 'compare panes');
    const cmpv = JSON.parse(await b.evaluate('JSON.stringify({ views: Array.from(document.querySelectorAll("#compare-panes [data-view]")).map(e => e.getAttribute("data-view")), body: document.body.innerText, cards: document.querySelectorAll("[data-ext=compare] article.change").length, text: document.querySelector("[data-ext=compare]").textContent })'));
    check('A2: both versions are shown in the redacted view', cmpv.views.length === 2 && cmpv.views.every((v) => v === 'redacted'), JSON.stringify(cmpv.views));
    check('A2: compare lists changes and no planted original is on screen', cmpv.cards >= 1 && leaks(cmpv.body).length === 0, cmpv.cards + ' ' + leaks(cmpv.body).join(','));
    check('A2: labels are only rule-decided or "changed - review"', /changed - review|favourable|unfavourable/.test(cmpv.text));
    await b.evaluate('document.getElementById("tab-export").click()');
    await b.evaluate('(() => { const s = document.getElementById("export-format"); s.value = "markdown"; s.dispatchEvent(new Event("change")); })()');
    const cex = JSON.parse(await b.evaluate('JSON.stringify({ pre: document.getElementById("export-preview").textContent, ok: document.getElementById("leak-status").getAttribute("data-ok") })'));
    check('A2: export has balance and both-version changes, redacted, leak check passes', /Balance of obligations/.test(cex.pre) && /Changes between versions/.test(cex.pre) && leaks(cex.pre).length === 0 && cex.ok === 'true', cex.ok);
    const law = JSON.parse(await b.evaluate('JSON.stringify({ cards: document.querySelectorAll("[data-ext=law-notes] article").length, rel: Array.from(document.querySelectorAll("[data-ext=law-notes] a")).every(a => a.rel === "noopener noreferrer" && a.target === "_blank" && /^https:/.test(a.href)) })'));
    check('A3: law note links open safely and any note is in the redacted export', law.rel && (law.cards === 0 || /Indian-law notes/.test(cex.pre)), JSON.stringify(law));
    const link = await b.evaluate('(() => { const bt = document.querySelector("#aha button[data-target^=finding]"); if (!bt) return "none"; bt.click(); return document.activeElement ? document.activeElement.id : "?"; })()');
    check('aha link focuses the highlighted span', /^finding-/.test(link) || link === 'none', link);

    check('model is off and not requested by default', await b.evaluate('document.getElementById("deeper-scan").checked === false && document.getElementById("model-status").getAttribute("data-status") === "off"') && !b.requests.some((u) => /vendor\/(models|ort|transformers)\//.test(u)), b.requests.filter((u) => /vendor\/(models|ort|transformers)\//.test(u)).join(' '));
    check('AI-A: with Deeper off the classifier is not requested and no heads are loaded', await b.evaluate('window.__fpxClfFetches === 0 && FPX.app.state().classifierHeads === null'));
    if (!process.argv.includes('--skip-model-wait')) {
    await b.evaluate('(() => { const c = document.getElementById("deeper-scan"); c.checked = true; c.dispatchEvent(new Event("change")); return true; })()');
      await until(b, 'document.getElementById("model-status").getAttribute("data-status") === "ready"', 150000, 'model ready');
      await until(b, 'document.getElementById("results").getAttribute("data-stage") === "2"', 30000, 'stage 2');
      check('model ready and stage 2 results shown', await b.evaluate('document.body.getAttribute("data-state") === "analysed_model"'));
      const clfState = JSON.parse(await b.evaluate('JSON.stringify({ heads: FPX.app.state().classifierHeads, fetches: window.__fpxClfFetches, chip: document.getElementById("model-status").textContent, vio: (window.__fpxViolations || []).length, keys: Object.keys(FPX.app.state()) })'));
      check('AI-A: classifier file fetched once after the model is ready; classifierHeads equals the test file head count (1)', clfState.heads === 1 && clfState.fetches === 1, JSON.stringify(clfState));
      check('AI-A: the model chip does not say the classifier is unavailable', !/classifier unavailable/.test(clfState.chip), clfState.chip);
      check('AI-A: app.state() exposes only classifierHeads', clfState.keys.length === 1 && clfState.keys[0] === 'classifierHeads', clfState.keys.join(','));
      check('AI-A: no securitypolicyviolation while the model and classifier load', clfState.vio === 0, String(clfState.vio));
      // ---- AI-C: Ask your document (Deeper scan on, model ready) ----
      await b.evaluate('document.getElementById("tab-ask").click()');
      const askTab = JSON.parse(await b.evaluate('JSON.stringify({ shown: !document.getElementById("tab-ask").hidden, input: !!document.getElementById("ask-input") })'));
      check('AI-C: Ask tab is visible with the model on and has a question box', askTab.shown && askTab.input, JSON.stringify(askTab));
      await b.evaluate('(() => { const i = document.getElementById("ask-input"); i.value = "How much notice do I have to give to cancel?"; document.getElementById("ask-go").click(); return true; })()');
      await until(b, 'document.querySelectorAll("#panel-ask .ask-result").length > 0', 30000, 'ask results');
      const askRes = JSON.parse(await b.evaluate('JSON.stringify({ quotes: Array.from(document.querySelectorAll("#panel-ask .ask-quote")).map((q) => q.textContent), doc: document.getElementById("doc-view").textContent, labels: Array.from(document.querySelectorAll("#panel-ask .ask-match strong")).map((x) => x.textContent), vio: (window.__fpxViolations || []).length })'));
      check('AI-C: Ask returns 1 to 3 quoted clauses', askRes.quotes.length >= 1 && askRes.quotes.length <= 3, String(askRes.quotes.length));
      check('AI-C: every quote is verbatim text of the redacted document', askRes.quotes.every((q) => q.length > 0 && askRes.doc.indexOf(q) >= 0), askRes.quotes.map((q) => q.slice(0, 40)).join(' | '));
      check('AI-C: each result has a Strong, Possible or Weak label', askRes.labels.length === askRes.quotes.length && askRes.labels.every((l) => /^(Strong|Possible|Weak) match$/.test(l)), askRes.labels.join(','));
      await b.evaluate('document.querySelector("#panel-ask .ask-result button.link").click()');
      check('AI-C: Show in document highlights a place in the document view', await b.evaluate('document.getElementById("doc-view").querySelector(".ask-hit") !== null || (window.CSS && CSS.highlights && CSS.highlights.has("ask-hit"))'));
      check('AI-C: no securitypolicyviolation from Ask', askRes.vio === 0, String(askRes.vio));
      await b.evaluate('document.getElementById("tab-checklist").click()');
    }

    // ---- show original toggle ----
    await b.evaluate('(() => { const c = document.getElementById("show-original"); c.checked = true; c.dispatchEvent(new Event("change")); })()');
    const orig = await b.evaluate('JSON.stringify({ v: document.getElementById("doc-view").getAttribute("data-view"), t: document.getElementById("doc-view").innerText })');
    const o = JSON.parse(orig);
    check('show original reveals originals in the doc view only', o.v === 'original' && o.t.indexOf('Ramesh Iyer') >= 0);
    await b.evaluate('(() => { const c = document.getElementById("show-original"); c.checked = false; c.dispatchEvent(new Event("change")); })()');
    const back = await b.evaluate('JSON.stringify({ v: document.getElementById("doc-view").getAttribute("data-view"), t: document.body.innerText })');
    const bk = JSON.parse(back);
    check('toggling back restores the redacted view with no originals', bk.v === 'redacted' && leaks(bk.t).length === 0, leaks(bk.t).join(','));

    // ---- export ----
    await b.evaluate('document.getElementById("tab-export").click()');
    for (const fmt of ['markdown', 'html', 'summary']) {
      await b.evaluate('(() => { const s = document.getElementById("export-format"); s.value = ' + JSON.stringify(fmt) + '; s.dispatchEvent(new Event("change")); })()');
      const ex = JSON.parse(await b.evaluate('JSON.stringify({ pre: document.getElementById("export-preview").textContent, ok: document.getElementById("leak-status").getAttribute("data-ok"), status: document.getElementById("leak-status").textContent, dl: !document.getElementById("export-download").disabled })'));
      check('export ' + fmt + ': no originals in the string', leaks(ex.pre).length === 0, leaks(ex.pre).join(','));
      check('export ' + fmt + ': leak check passes and Download is enabled', ex.ok === 'true' && ex.dl, ex.status.slice(0, 200));
      if (fmt !== 'summary') check('export ' + fmt + ': contains placeholders', /\[NAME_\d+\]/.test(ex.pre));
      if (fmt === 'summary') check('short summary is at most 1200 characters', ex.pre.length <= 1200, String(ex.pre.length));
      if (fmt !== 'summary') check('A1: export ' + fmt + ' has questions and no entered city', /Questions to ask before signing/.test(ex.pre) && !/Pune/.test(ex.pre));
      else check('A1: summary has no entered city', !/Pune/.test(ex.pre));
    }
    const domLeaks = await b.evaluate('document.body.innerText');
    check('export DOM has no planted originals', leaks(domLeaks).length === 0, leaks(domLeaks).join(','));

    // HTML: style, print, render
    await b.evaluate('(() => { const s = document.getElementById("export-format"); s.value = "html"; s.dispatchEvent(new Event("change")); })()');
    const htmlText = await b.evaluate('document.getElementById("export-preview").textContent');
    check('HTML report has one style element and no style attributes', (htmlText.match(/<style>/g) || []).length === 1 && !/\sstyle=/.test(htmlText));
    await b.evaluate('document.getElementById("export-render").click()');
    await until(b, '(() => { const f = document.getElementById("render-frame"); return f && !f.hidden && f.contentDocument && f.contentDocument.querySelector("h1"); })()', 8000, 'render frame');
    const style = JSON.parse(await b.evaluate('(() => { const f = document.getElementById("render-frame"); const h = f.contentDocument.querySelector("h1"); const cs = f.contentWindow.getComputedStyle(h); return JSON.stringify({ size: cs.fontSize, family: cs.fontFamily }); })()'));
    check('S-STYLE: preview h1 is styled by REPORT_CSS', style.size === '26px' && /Arial/.test(style.family), JSON.stringify(style));
    await b.evaluate('document.getElementById("export-print").click()');
    await until(b, '(window.__fpxPrints || []).length >= 1', 8000, 'print call');
    const pr = JSON.parse(await b.evaluate('JSON.stringify({ n: window.__fpxPrints.length, v: window.__fpxViolations, sb: Array.from(document.querySelectorAll("iframe")).map(f => f.getAttribute("sandbox")) })'));
    check('S-PRINT: print called once, no CSP violation, exact sandbox tokens', pr.n === 1 && pr.v.length === 0 && pr.sb.every((s) => s === 'allow-same-origin allow-modals'), JSON.stringify(pr));

    // Download markdown and compare with the preview
    await b.evaluate('(() => { const s = document.getElementById("export-format"); s.value = "markdown"; s.dispatchEvent(new Event("change")); })()');
    const mdPreview = await b.evaluate('document.getElementById("export-preview").textContent');
    await b.evaluate('document.getElementById("export-download").click()');
    const file = path.join(dl, 'fine-print-xray-report.md');
    const got = await b.waitFor(async () => (fs.existsSync(file) && fs.statSync(file).size > 0 ? fs.readFileSync(file, 'utf8') : null), 8000, 200);
    check('downloaded file has the fixed name and equals the preview', got === mdPreview, got ? 'content differs' : 'no file');
    check('downloaded file has placeholders and no originals', !!got && leaks(got).length === 0 && /\[NAME_\d+\]/.test(got));

    // ---- G17: storage, caches, network ----
    const store = JSON.parse(await b.evaluate('(async () => JSON.stringify({ ls: localStorage.length, ss: sessionStorage.length, ck: document.cookie, caches: typeof caches !== "undefined" ? (await caches.keys()).length : 0, idb: indexedDB.databases ? (await indexedDB.databases()).length : 0 }))()'));
    check('G17: no document text in storage, cookies, caches or IndexedDB', store.ls === 0 && store.ss === 0 && store.ck === '' && store.caches === 0 && store.idb === 0, JSON.stringify(store));
    const bad = b.requests.filter((u) => !u.startsWith(srv.url));
    check('G17: only 127.0.0.1 requests (page and worker)', bad.length === 0, bad.slice(0, 5).join(' '));
    if (!process.argv.includes('--skip-model-wait')) check('worker requests were observed (model files fetched)', b.requests.some((u) => /vendor\/models\/.*model_quantized\.onnx/.test(u)));
    check('no console errors during the run', b.errors.length === 0, b.errors.slice(0, 3).join(' | '));

    // ---- format equivalence ----
    const eq = {};
    for (const ext of ['txt', 'docx', 'pdf']) {
      await b.evaluate('document.getElementById("start-over").click()');
      await until(b, '!document.getElementById("input-area").hidden', 3000, 'input visible');
      await b.setFiles('#file-input', [path.join(ROOT, 'test', 'fixtures', 'rental-fixture.' + ext)]);
      try {
        await until(b, '/^analysed_/.test(document.body.getAttribute("data-state")) && document.getElementById("results").getAttribute("data-doctype")', 30000, 'analysis of ' + ext);
        eq[ext] = JSON.parse(await b.evaluate('JSON.stringify({ d: document.getElementById("redaction-banner").getAttribute("data-details"), t: document.getElementById("results").getAttribute("data-doctype"), v: document.getElementById("doc-view").getAttribute("data-view") })'));
      } catch (e) { eq[ext] = { error: e.message, err: await b.evaluate('document.getElementById("input-error").textContent') }; }
    }
    check('txt, docx and pdf give equal redaction counts and type', eq.txt && eq.docx && eq.pdf && eq.txt.d && eq.txt.d === eq.docx.d && eq.txt.d === eq.pdf.d && eq.txt.t === eq.docx.t && eq.txt.t === eq.pdf.t && eq.txt.v === 'redacted', JSON.stringify(eq));
  } finally { await b.close(); fs.rmSync(dl, { recursive: true, force: true }); }
}
// Model files blocked at the network layer: the page must fall back to rules-only and still produce findings.
async function blockedRun(srv) {
  const b = await openEdge({ blockedUrls: ['*/vendor/models/*'] });
  try {
    await b.goto(srv.url + 'index.html');
    await until(b, 'document.body.getAttribute("data-ready") === "true"', 20000, 'page ready (blocked run)');
    await pasteText(b, sampleText());
    await b.evaluate('(() => { const c = document.getElementById("deeper-scan"); c.checked = true; c.dispatchEvent(new Event("change")); return true; })()');
    await until(b, 'document.getElementById("model-status").getAttribute("data-status") === "unavailable"', 60000, 'model unavailable');
    await until(b, 'document.body.getAttribute("data-state") === "analysed_rules_only"', 20000, 'rules only state');
    const r = JSON.parse(await b.evaluate('JSON.stringify({ banner: !document.getElementById("rules-only-banner").hidden, text: document.getElementById("rules-only-banner").textContent, findings: document.querySelectorAll("#findings-list article.item").length, missing: document.querySelectorAll("#missing-list li.missing-item").length, view: document.getElementById("doc-view").getAttribute("data-view"), chip: document.getElementById("model-status").textContent })'));
    check('model blocked: rules-only banner shows with a reason', r.banner && /Rules only/.test(r.text) && /unavailable \(/.test(r.chip), JSON.stringify(r));
    check('model blocked: findings still produced', r.findings > 0, String(r.findings));
    check('model blocked: missing clauses still listed', r.missing > 0, String(r.missing));
    check('model blocked: redacted view stays the default', r.view === 'redacted');
    const bad = b.requests.filter((u) => !u.startsWith(srv.url));
    check('model blocked: only 127.0.0.1 requests', bad.length === 0, bad.slice(0, 3).join(' '));
  } finally { await b.close(); }
}
// ---- AI-D: Highlight to simplify, with a stub LanguageModel injected before the page scripts (no production fake engine exists) ----
const LM_PRELOAD = `(function(){ if (window !== window.top) return; window.__fpxLm = { creates: 0, prompts: [], inits: [], destroyed: 0 };
  window.LanguageModel = { availability: function(){ return Promise.resolve('available'); },
    create: function(o){ window.__fpxLm.creates++; window.__fpxLm.inits.push(o && o.initialPrompts); return Promise.resolve({ prompt: function(p){ window.__fpxLm.prompts.push(p); var i = p.lastIndexOf('HIGHLIGHT:\\n'); return Promise.resolve(p.slice(i + 11)); }, destroy: function(){ window.__fpxLm.destroyed++; } }); } }; })();`;
// Programmatic selection of the offsets [a, b) of the redacted view text; returns the selected string.
const SELECT_JS = (a, b) => '(() => { const v = document.getElementById("doc-view"); const w = document.createTreeWalker(v, NodeFilter.SHOW_TEXT); let n; let tot = 0; let started = false; const r = document.createRange();' +
  ' while ((n = w.nextNode())) { const l = n.nodeValue.length; if (!started && ' + a + ' <= tot + l) { r.setStart(n, ' + a + ' - tot); started = true; } if (started && ' + b + ' <= tot + l) { r.setEnd(n, ' + b + ' - tot); break; } tot += l; }' +
  ' const s = getSelection(); s.removeAllRanges(); s.addRange(r); return s.toString(); })()';
async function simplifyRun(srv) {
  const b = await openEdge({});
  try {
    await b.addPreload(PRELOAD);
    await b.addPreload(LM_PRELOAD);
    await b.goto(srv.url + 'index.html');
    await until(b, 'document.body.getAttribute("data-ready") === "true"', 20000, 'page ready (simplify run)');
    check('AI-D: Simplify box is hidden before a document is loaded', await b.evaluate('document.getElementById("simplify-box").hidden === true && document.getElementById("simplify-on").checked === false'));
    await pasteText(b, sampleText());
    await until(b, '/^analysed_/.test(document.body.getAttribute("data-state"))', 30000, 'rules analysis (simplify run)');
    check('AI-D: after loading, the Simplify checkbox is off and its panel is hidden', await b.evaluate('!document.getElementById("simplify-box").hidden && document.getElementById("simplify-on").checked === false && document.getElementById("simplify-panel").hidden === true'));
    check('AI-D: the Simplify note names the built-in AI and the redacted text', await b.evaluate('/built-in AI on your device/.test(document.getElementById("simplify-note").textContent) && /Only the redacted text is used/.test(document.getElementById("simplify-note").textContent)'));
    await b.evaluate('(() => { const c = document.getElementById("simplify-on"); c.checked = true; c.dispatchEvent(new Event("change")); return true; })()');
    await until(b, '(() => { const g = document.getElementById("simplify-go"); return !!g && !g.disabled; })()', 8000, 'simplify button enabled');
    const len = Number(await b.evaluate('document.getElementById("doc-view").textContent.length'));
    const a = Math.floor(len / 3);
    const e = a + 160;
    const picked = await b.evaluate(SELECT_JS(a, e));
    await until(b, 'FPX.simplifyUi.state().hasSelection', 5000, 'selection seen');
    const offs = JSON.parse(await b.evaluate('JSON.stringify(FPX.viewDoc.selectionOffsets(document.getElementById("doc-view")))'));
    const viewText = await b.evaluate('document.getElementById("doc-view").textContent');
    check('AI-D: selectionOffsets on the redacted view gives offsets whose slice equals the selected text', offs && offs.start === a && offs.end === e && viewText.slice(a, e) === picked, JSON.stringify(offs));
    await b.evaluate('document.getElementById("simplify-go").click()');
    await until(b, '!!document.querySelector("#simplify-result .simplify-output") || !!document.querySelector("#simplify-result .simplify-msg")', 15000, 'simplify result');
    const out = JSON.parse(await b.evaluate('JSON.stringify({ out: (document.querySelector("#simplify-result .simplify-output") || {}).textContent || null, label: (document.querySelector("#simplify-result .simplify-label") || {}).textContent || null, hl: (document.querySelector("#simplify-result .simplify-highlight") || {}).textContent || null, msg: (document.querySelector("#simplify-result .simplify-msg") || {}).textContent || null, order: Array.from(document.querySelectorAll("#simplify-result .simplify-highlight, #simplify-result .simplify-output")).map((n) => n.className), entries: document.querySelectorAll("#simplify-result .simplify-entries-box").length, lm: window.__fpxLm, vio: (window.__fpxViolations || []).length })'));
    check('AI-D: the stub model was asked once and its session was destroyed', out.lm.creates === 1 && out.lm.prompts.length === 1 && out.lm.destroyed >= 1, JSON.stringify(out.lm).slice(0, 200));
    check('AI-D: the output is shown with the fixed label after the highlight', out.out === picked.trim() && out.label === 'AI simplification - check against the original. Not legal advice.' && out.hl === picked.trim() && out.order[0] === 'simplify-highlight' && out.order[1] === 'simplify-output', JSON.stringify({ msg: out.msg, order: out.order }));
    check('AI-D: the entries-used list is shown', out.entries === 1);
    check('AI-D: nothing handed to the model contains a planted original', leaks(JSON.stringify(out.lm)).length === 0, leaks(JSON.stringify(out.lm)).join(','));
    check('AI-D: the prompt follows the fixed markers', /^DEFINITIONS:\n/.test(out.lm.prompts[0]) && out.lm.prompts[0].indexOf('\n\nCLAUSE:\n') > 0 && out.lm.prompts[0].indexOf('\n\nHIGHLIGHT:\n') > 0 && out.lm.inits[0][0].role === 'system');
    check('AI-D: no securitypolicyviolation from Simplify', out.vio === 0, String(out.vio));
    await b.evaluate('(() => { const c = document.getElementById("show-original"); c.checked = true; c.dispatchEvent(new Event("change")); return true; })()');
    const so = JSON.parse(await b.evaluate('JSON.stringify({ dis: document.getElementById("simplify-go").disabled, text: document.getElementById("simplify-go").textContent })'));
    check('AI-D: with Show original on, Simplify is disabled with the switch text', so.dis === true && so.text === 'Switch to the redacted view to simplify', JSON.stringify(so));
    await b.evaluate('(() => { const c = document.getElementById("show-original"); c.checked = false; c.dispatchEvent(new Event("change")); return true; })()');
    await b.evaluate('(() => { const c = document.getElementById("simplify-on"); c.checked = false; c.dispatchEvent(new Event("change")); return true; })()');
    check('AI-D: unticking hides and empties the panel', await b.evaluate('document.getElementById("simplify-panel").hidden === true && document.getElementById("simplify-panel").childNodes.length === 0'));
    // Selection offsets on every sample document (design 8.4(4) d).
    const bad = [];
    for (const f of fs.readdirSync(path.join(ROOT, 'data', 'samples')).filter((x) => x.endsWith('.txt'))) {
      await pasteText(b, fs.readFileSync(path.join(ROOT, 'data', 'samples', f), 'utf8'));
      await until(b, '/^analysed_/.test(document.body.getAttribute("data-state")) && document.getElementById("doc-view").getAttribute("data-view") === "redacted"', 30000, 'analysis of ' + f);
      const n = Number(await b.evaluate('document.getElementById("doc-view").textContent.length'));
      const s0 = Math.floor(n / 2);
      const str = await b.evaluate(SELECT_JS(s0, s0 + 200));
      const o2 = JSON.parse(await b.evaluate('JSON.stringify(FPX.viewDoc.selectionOffsets(document.getElementById("doc-view")))'));
      const full = await b.evaluate('document.getElementById("doc-view").textContent');
      if (!(o2 && o2.start === s0 && o2.end === s0 + 200 && full.slice(o2.start, o2.end) === str)) bad.push(f);
    }
    check('AI-D: for every sample document the redacted-view selection offsets slice back to the selected text', bad.length === 0, bad.join(','));
    check('AI-D: only 127.0.0.1 requests and no console errors', b.requests.filter((u) => !u.startsWith(srv.url)).length === 0 && b.errors.length === 0, b.errors.slice(0, 3).join(' | '));
  } finally { await b.close(); }
}(async () => {
  const srv = await start({ port: 4421 });
  let failed = false;
  try {
    await mainRun(srv);
    await blockedRun(srv);
    await simplifyRun(srv);
  } catch (e) { console.error('smoke aborted: ' + e.message); failed = true; } finally { await srv.close(); }
  const bad = results.filter((r) => !r.ok);
  console.log('\n' + (results.length - bad.length) + ' passed, ' + bad.length + ' failed');
  process.exit(failed || bad.length ? 1 : 0);
})();
