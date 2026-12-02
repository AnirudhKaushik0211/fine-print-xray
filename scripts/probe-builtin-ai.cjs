'use strict';
// Built-in browser AI availability probe (design section 8.5). Committed in P1a, run once, output committed in P1.
//   node scripts/probe-builtin-ai.cjs [--allow-low-disk] [--out <file>]   run the probe (refuses to overwrite an existing output file)
//   node scripts/probe-builtin-ai.cjs --cleanup                           delete the two dedicated profile directories (only those)
// For Chrome and Edge it starts a browser this script owns, with a dedicated profile under %LOCALAPPDATA%\fpx-probe-profile-<browser>
// (kept after the run so a downloaded on-device model survives until the D run or its NOT RUN record), loads eval/simplify/probe.html from a
// local 127.0.0.1 server and records what the page sees. Two configs per browser: 1 default flags, 2 the browser's own AI feature flags enabled
// (names read from <scheme>://flags when the page can be read, else a recorded fallback list).
// No model download is started when free disk is under 22 GB unless --allow-low-disk is given (never by an automated step).
// Nothing is freed or uninstalled. No other model is substituted. Only browsers started here are closed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('./serve.cjs');
const { openEdge, resolveExe } = require('./browser.cjs');
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUT = path.join(ROOT, 'docs', 'eval', 'BUILTIN-AI-PROBE.json');
const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const PROFILE = { chrome: path.join(LOCAL, 'fpx-probe-profile-chrome'), edge: path.join(LOCAL, 'fpx-probe-profile-edge') };
const CHROME = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'];
const MIN_FREE_GB = 22;
const ABORT_FREE_GB = 10;
const DOWNLOAD_CAP_MS = 20 * 60 * 1000;
const OMIT = ['--disable-background-networking', '--disable-extensions', '--disable-sync'];
const FLAG_WORDS = /prompt|rewrit|summariz|writ(er|ing)|on-device|ondevice|gemini|phi|optimization.?guide|ai model|proofread/i;
const FALLBACK_FLAGS = {
  chrome: [['prompt-api-for-gemini-nano', 1], ['rewriter-api-for-gemini-nano', 1], ['summarization-api-for-gemini-nano', 1], ['optimization-guide-on-device-model', 2]],
  edge: [['edge-llm-prompt-api-for-phi-mini', 1], ['edge-llm-rewriter-api-for-phi-mini', 1], ['edge-llm-on-device-model-performance-param', 1]]
};
const argv = process.argv.slice(2);
const flag = (n) => argv.indexOf(n) >= 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gb = (n) => Math.round((n / 1073741824) * 100) / 100;
function freeGb() { try { const s = fs.statfsSync(LOCAL); return gb(Number(s.bavail) * Number(s.bsize)); } catch (e) { return null; } }
function chromeExe() { for (const p of CHROME) { try { if (fs.statSync(p).isFile()) return p; } catch (e) { /* next */ } } return null; }
// Walks shadow roots and returns every element with class "experiment" (id, name, option texts, selected index).
const FLAGS_JS = '(function(){ var out = []; function walk(n){ if(!n) return; if(n.nodeType===1){ if(n.classList && n.classList.contains("experiment")){ var nm = n.querySelector(".experiment-name"); var sel = n.querySelector("select"); out.push({ id: n.id || "", name: nm ? nm.textContent.trim().slice(0,120) : "", options: sel ? Array.prototype.map.call(sel.options, function(o){ return o.textContent.trim().slice(0,80); }) : [], selected: sel ? sel.selectedIndex : -1 }); } if(n.shadowRoot) walk(n.shadowRoot); } var c = n.childNodes || []; for(var i=0;i<c.length;i++) walk(c[i]); } walk(document); return JSON.stringify(out); })()';
const TEXT_JS = '(function(){ var parts = []; function walk(n){ if(!n) return; if(n.nodeType===3){ var t = n.textContent.trim(); if(t) parts.push(t); } if(n.nodeType===1){ if(n.tagName==="SCRIPT"||n.tagName==="STYLE") return; if(n.shadowRoot) walk(n.shadowRoot); } var c = n.childNodes || []; for(var i=0;i<c.length;i++) walk(c[i]); } walk(document.body || document); return parts.join("\\n").slice(0, 6000); })()';
async function readInternal(b, scheme, page, js) {
  await b.goto(scheme + '://' + page);
  await sleep(2500);
  return b.evaluate(js);
}
function pickOption(f) {
  const bypass = f.options.findIndex((o) => /bypass/i.test(o));
  if (bypass >= 0) return bypass;
  const en = f.options.findIndex((o) => /^enabled/i.test(o));
  return en >= 0 ? en : 1;
}
function writeLabs(profile, entries) {
  const f = path.join(profile, 'Local State');
  let j = {};
  try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { j = {}; }
  j.browser = j.browser || {};
  j.browser.enabled_labs_experiments = entries.map((e) => e[0] + '@' + e[1]);
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(f, JSON.stringify(j));
  return j.browser.enabled_labs_experiments;
}
async function pageProbe(b, url, wantSampling) {
  await b.goto(url + 'eval/simplify/probe.html');
  const det = JSON.parse(await b.evaluate('window.fpxProbe.detect().then(function(r){ return JSON.stringify(r); })'));
  const states = [];
  Object.keys(det.availability).forEach((api) => { const a = det.availability[api]; (a.tries || []).forEach((t) => { if (t.state) states.push({ api, state: t.state }); }); });
  det.states = states;
  det.anyAvailable = states.some((s) => s.state === 'available');
  det.anyDownloadable = states.some((s) => s.state === 'downloadable' || s.state === 'downloading');
  if (wantSampling && det.availability.LanguageModel && det.availability.LanguageModel.present && det.anyAvailable) {
    det.sampling = JSON.parse(await b.evaluate('window.fpxProbe.sampling().then(function(r){ return JSON.stringify(r); })'));
  }
  return det;
}
async function tryDownload(b, det, allowLow) {
  const free = freeGb();
  if (!det.anyDownloadable) return { attempted: false, reason: 'no API reported downloadable' };
  if (free === null || (free < MIN_FREE_GB && !allowLow)) return { attempted: false, reason: 'download skipped: free ' + free + ' GB < ' + MIN_FREE_GB + ' GB' };
  const api = det.states.some((s) => s.api === 'LanguageModel' && /^download/.test(s.state)) ? 'LanguageModel' : 'Rewriter';
  const t0 = Date.now();
  let done = null;
  const p = b.send('Runtime.evaluate', { expression: 'window.fpxProbe.create(' + JSON.stringify(api) + ').then(function(r){ return JSON.stringify(r); })', awaitPromise: true, returnByValue: true, userGesture: true }, DOWNLOAD_CAP_MS + 60000).then((r) => { done = r; });
  let aborted = null;
  while (!done) {
    await sleep(10000);
    const f = freeGb();
    if (f !== null && f < ABORT_FREE_GB) { aborted = 'free disk fell below ' + ABORT_FREE_GB + ' GB (' + f + ' GB)'; await b.evaluate('window.fpxProbe.abort()'); break; }
    if (Date.now() - t0 > DOWNLOAD_CAP_MS) { aborted = '20 minute cap'; await b.evaluate('window.fpxProbe.abort()'); break; }
  }
  await Promise.race([p, sleep(30000)]);
  let result = null;
  try { result = done && done.result && done.result.value ? JSON.parse(done.result.value) : null; } catch (e) { result = null; }
  return { attempted: true, api, aborted, result, freeAfterGb: freeGb() };
}
async function runBrowser(name, exe, srvUrl, allowLow) {
  const rec = { browser: name, exe, profile: PROFILE[name], configs: [], errors: [] };
  const scheme = name === 'edge' ? 'edge' : 'chrome';
  let flagList = null;
  // Config 1: default flags.
  let b = null;
  try {
    b = await openEdge({ exe, userDataDir: PROFILE[name], omitArgs: OMIT });
    rec.version = b.version;
    const c1 = { id: 'default-flags', flags: [] };
    try { c1.page = await pageProbe(b, srvUrl, true); } catch (e) { c1.error = String(e.message || e); }
    try { c1.onDeviceInternals = await readInternal(b, scheme, 'on-device-internals', TEXT_JS); } catch (e) { c1.internalsError = String(e.message || e); }
    try {
      const all = JSON.parse(await readInternal(b, scheme, 'flags', FLAGS_JS));
      rec.flagsPageExperiments = all.length;
      flagList = all.filter((f) => FLAG_WORDS.test(f.id + ' ' + f.name));
    } catch (e) { rec.flagsReadError = String(e.message || e); }
    if (c1.page) c1.download = await tryDownload(b, c1.page, allowLow).catch((e) => ({ attempted: false, reason: 'error: ' + String(e.message || e) }));
    rec.configs.push(c1);
  } catch (e) { rec.errors.push('config 1: ' + String(e.message || e)); } finally { if (b) await b.close().catch(() => {}); }
  // Config 2: the browser's own AI feature flags enabled (internal names from the flags page, else the fallback list), performance bypass where offered.
  let chosen;
  let source;
  if (flagList && flagList.length) { chosen = flagList.map((f) => [f.id, pickOption(f)]); source = 'flags page'; rec.flagCandidates = flagList; } else { chosen = FALLBACK_FLAGS[name]; source = 'fallback list (flags page unreadable or no match)'; }
  let applied = [];
  try { applied = writeLabs(PROFILE[name], chosen); } catch (e) { rec.errors.push('writing flags: ' + String(e.message || e)); }
  b = null;
  try {
    b = await openEdge({ exe, userDataDir: PROFILE[name], omitArgs: OMIT });
    const c2 = { id: 'ai-flags-enabled', flags: applied, flagsSource: source };
    try { c2.page = await pageProbe(b, srvUrl, true); } catch (e) { c2.error = String(e.message || e); }
    try { c2.onDeviceInternals = await readInternal(b, scheme, 'on-device-internals', TEXT_JS); } catch (e) { c2.internalsError = String(e.message || e); }
    if (c2.page) c2.download = await tryDownload(b, c2.page, allowLow).catch((e) => ({ attempted: false, reason: 'error: ' + String(e.message || e) }));
    rec.configs.push(c2);
  } catch (e) { rec.errors.push('config 2: ' + String(e.message || e)); } finally { if (b) await b.close().catch(() => {}); }
  return rec;
}
function verdict(browsers) {
  const avail = [];
  browsers.forEach((br) => br.configs.forEach((c) => { if (c.page && c.page.anyAvailable) avail.push(br.browser + ' / ' + c.id); }));
  if (avail.length) return { decision: 'RUN', availableIn: avail, reason: 'at least one browser config reports an available built-in model' };
  const lines = [];
  browsers.forEach((br) => br.configs.forEach((c) => { lines.push(br.browser + ' / ' + c.id + ': ' + (c.page ? (c.page.states.map((s) => s.api + '=' + s.state).join(', ') || 'no API present') : 'probe error')); }));
  return { decision: 'NOT RUN', availableIn: [], reason: 'no browser config reports an available built-in model: ' + lines.join('; ') };
}
async function main() {
  if (flag('--cleanup')) {
    Object.keys(PROFILE).forEach((k) => { const p = PROFILE[k]; if (path.basename(p) === 'fpx-probe-profile-' + k && path.dirname(p) === LOCAL) { fs.rmSync(p, { recursive: true, force: true }); console.log('removed ' + p); } });
    return;
  }
  const outIdx = argv.indexOf('--out');
  const out = outIdx >= 0 ? path.resolve(argv[outIdx + 1]) : DEFAULT_OUT;
  if (fs.existsSync(out)) throw new Error('refusing to overwrite ' + out + ' (the probe runs once)');
  const edgeExe = resolveExe(null);
  const chrome = chromeExe();
  const freeStart = freeGb();
  const srv = await start({ port: 0 });
  const browsers = [];
  try {
    if (chrome) browsers.push(await runBrowser('chrome', chrome, srv.url, flag('--allow-low-disk')));
    if (edgeExe) browsers.push(await runBrowser('edge', edgeExe, srv.url, flag('--allow-low-disk')));
  } finally { await srv.close().catch(() => {}); }
  const res = {
    schemaVersion: 1,
    ranAt: new Date().toISOString(),
    machine: { platform: process.platform + ' ' + os.release(), ramGb: gb(os.totalmem()), freeDiskGbAtStart: freeStart, freeDiskGbAtEnd: freeGb(), minFreeGbForDownload: MIN_FREE_GB, allowLowDisk: flag('--allow-low-disk') },
    browsers,
    samplingOptions: 'untested',
    verdict: null
  };
  browsers.forEach((br) => br.configs.forEach((c) => { if (c.page && c.page.sampling) res.samplingOptions = { browser: br.browser, config: c.id, result: c.page.sampling }; }));
  res.verdict = verdict(browsers);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(res, null, 2) + '\n');
  console.log('probe written to ' + path.relative(ROOT, out) + ': ' + res.verdict.decision);
}
main().catch((e) => { console.error(String(e && e.message || e)); process.exit(1); });
