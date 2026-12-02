'use strict';
// Availability probe page logic (design section 8.5). Asks the browser which built-in AI APIs exist and what they report.
// No application code, no document text, no engine output. Driven by scripts/probe-builtin-ai.cjs over CDP.
(function () {
  var ctl = null;
  var LM_OPTS = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
  var RW_OPTS = { expectedInputLanguages: ['en'], expectedContextLanguages: ['en'], outputLanguage: 'en' };
  function typeOf(name) { try { return typeof window[name]; } catch (e) { return 'error'; } }
  function errText(e) { return String((e && e.name) || 'Error') + ': ' + String((e && e.message) || e).slice(0, 200); }
  async function avail(name, optsList) {
    var api = window[name];
    if (typeof api === 'undefined' || !api || typeof api.availability !== 'function') return { present: false };
    var tries = [];
    for (var i = 0; i < optsList.length; i++) {
      try { tries.push({ withOptions: optsList[i] !== undefined, state: await api.availability(optsList[i]) }); } catch (e) { tries.push({ withOptions: optsList[i] !== undefined, error: errText(e) }); }
    }
    return { present: true, tries: tries };
  }
  async function detect() {
    var out = { secureContext: window.isSecureContext, userAgent: navigator.userAgent, types: {}, availability: {} };
    ['LanguageModel', 'Rewriter', 'Summarizer', 'Writer', 'Translator'].forEach(function (n) { out.types[n] = typeOf(n); });
    out.availability.LanguageModel = await avail('LanguageModel', [LM_OPTS, undefined]);
    out.availability.Rewriter = await avail('Rewriter', [RW_OPTS, undefined]);
    out.availability.Summarizer = await avail('Summarizer', [undefined]);
    return out;
  }
  // Must run inside a user activation (the driver sends the call with userGesture). Starts the browser's own model download.
  async function create(name) {
    var api = window[name];
    var out = { api: name, started: Date.now(), progress: [] };
    if (typeof api === 'undefined' || !api || typeof api.create !== 'function') { out.error = 'api missing'; return out; }
    ctl = new AbortController();
    var o = name === 'LanguageModel' ? Object.assign({}, LM_OPTS) : Object.assign({}, RW_OPTS);
    o.signal = ctl.signal;
    o.monitor = function (m) { m.addEventListener('downloadprogress', function (e) { out.progress.push(Math.round(e.loaded * 1000) / 1000); window.__fpxProbeProgress = e.loaded; }); };
    try {
      var s = await api.create(o);
      out.created = true;
      if (s && typeof s.destroy === 'function') s.destroy();
    } catch (e) { out.created = false; out.error = errText(e); }
    out.elapsedMs = Date.now() - out.started;
    return out;
  }
  function abort() { if (ctl) ctl.abort(); return true; }
  // Only when LanguageModel is available: do temperature and topK get accepted by create() on a web page?
  async function sampling() {
    var out = { params: null, accepted: null };
    if (typeof window.LanguageModel === 'undefined' || typeof window.LanguageModel.params !== 'function') { out.accepted = 'untested'; return out; }
    try { out.params = await window.LanguageModel.params(); } catch (e) { out.paramsError = errText(e); }
    try {
      var o = Object.assign({ temperature: 0.2, topK: out.params && out.params.defaultTopK ? out.params.defaultTopK : 3 }, LM_OPTS);
      var s = await window.LanguageModel.create(o);
      out.accepted = true;
      if (s && typeof s.destroy === 'function') s.destroy();
    } catch (e) { out.accepted = false; out.error = errText(e); }
    return out;
  }
  window.fpxProbe = { detect: detect, create: create, abort: abort, sampling: sampling };
})();
