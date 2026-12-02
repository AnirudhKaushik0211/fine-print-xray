/* Highlight to simplify, the browser built-in AI engine (design 8.1). The only file, with service.js, that names the browser AI globals.
 * It uses LanguageModel when the page has it, else Rewriter, on the main thread, with one session per click, a 30 s limit and destroy() after use.
 * Every string handed to either API is made of the four fields (system, definitions, clause, highlight) and the fixed constants of prompt.js.
 * No sampling options are passed (the probe has not shown that create accepts them on a web page), so the browser default sampling is used. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { prompt: require('./prompt.js') } : { prompt: root.FPX.simplifyPrompt };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else {
    root.FPX = root.FPX || {};
    root.FPX.simplifyBuiltin = api;
    if (root.FPX.engineRegistry) root.FPX.engineRegistry.register(api.make(root));
  }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var TIMEOUT_MS = 30000;
  var LM_IO = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };
  var RW_OPTS = { tone: 'as-is', format: 'plain-text', length: 'as-is', expectedInputLanguages: ['en'], expectedContextLanguages: ['en'], outputLanguage: 'en' };
  function fail(code, msg) { var e = new Error(msg || code); e.code = code; return e; }
  function norm(s) {
    if (s === 'available' || s === 'readily') return 'available';
    if (s === 'downloadable' || s === 'after-download') return 'downloadable';
    if (s === 'downloading') return 'downloading';
    return 'unavailable';
  }
  function pickApi(g) {
    if (typeof g.LanguageModel !== 'undefined' && g.LanguageModel) return 'lm';
    if (typeof g.Rewriter !== 'undefined' && g.Rewriter) return 'rw';
    return null;
  }
  // g: the global object (window). opts: { sampling: boolean } passes temperature 0.2 and the default topK, only when the probe showed they are accepted.
  function make(g, opts) {
    var o = opts || {};
    var live = [];
    var setT = g.setTimeout ? g.setTimeout.bind(g) : setTimeout;
    var clearT = g.clearTimeout ? g.clearTimeout.bind(g) : clearTimeout;
    function monitorFor(onProgress) {
      if (typeof onProgress !== 'function') return {};
      return { monitor: function (m) { m.addEventListener('downloadprogress', function (e) { onProgress(typeof e.loaded === 'number' ? e.loaded : 0); }); } };
    }
    function availability() {
      var api = pickApi(g);
      if (!api) return Promise.resolve({ state: 'unavailable', detail: 'this browser has no built-in AI' });
      var p;
      try { p = api === 'lm' ? g.LanguageModel.availability(LM_IO) : g.Rewriter.availability(RW_OPTS); } catch (e) { return Promise.resolve({ state: 'unavailable', detail: 'availability check failed' }); }
      return Promise.resolve(p).then(function (s) { return { state: norm(s), detail: api === 'lm' ? 'LanguageModel' : 'Rewriter' }; },
        function () { return { state: 'unavailable', detail: 'availability check failed' }; });
    }
    function release(s) {
      var i = live.indexOf(s);
      if (i >= 0) live.splice(i, 1);
      if (s && typeof s.destroy === 'function') { try { s.destroy(); } catch (e) { /* already gone */ } }
    }
    function destroy() { live.slice().forEach(release); }
    function prepare(onProgress) {
      var api = pickApi(g);
      if (!api) return Promise.reject(fail('unavailable'));
      var create = api === 'lm' ? g.LanguageModel.create(Object.assign({}, LM_IO, monitorFor(onProgress))) : g.Rewriter.create(Object.assign({}, RW_OPTS, monitorFor(onProgress)));
      return Promise.resolve(create).then(function (s) { if (s && typeof s.destroy === 'function') s.destroy(); }, function () { throw fail('prepare_failed'); });
    }
    function viaLanguageModel(f, signal, mine) {
      var base = Object.assign({ initialPrompts: [{ role: 'system', content: f.system }], signal: signal }, LM_IO);
      var withSampling = o.sampling && typeof g.LanguageModel.params === 'function'
        ? Promise.resolve(g.LanguageModel.params()).then(function (p) { return Object.assign(base, { temperature: 0.2, topK: p && p.defaultTopK }); })
        : Promise.resolve(base);
      return withSampling.then(function (cfg) { return g.LanguageModel.create(cfg); }).then(function (session) {
        mine.s = session;
        live.push(session);
        if (signal.aborted) { release(session); throw fail('aborted'); }
        return session.prompt(deps.prompt.build({ definitions: f.definitions, clause: f.clause, highlight: f.highlight }), { signal: signal });
      });
    }
    function viaRewriter(f, signal, mine) {
      var cfg = Object.assign({}, RW_OPTS, { sharedContext: deps.prompt.rewriterShared({ system: f.system, definitions: f.definitions, clause: f.clause }), signal: signal });
      return Promise.resolve(g.Rewriter.create(cfg)).then(function (rw) {
        mine.s = rw;
        live.push(rw);
        if (signal.aborted) { release(rw); throw fail('aborted'); }
        return rw.rewrite(f.highlight, { context: deps.prompt.REWRITER_CONTEXT, signal: signal });
      });
    }
    function simplify(f) {
      var api = pickApi(g);
      if (!api) return Promise.reject(fail('unavailable'));
      var ac = new AbortController();
      var timedOut = false;
      var mine = { s: null };
      var timer = setT(function () { timedOut = true; ac.abort(); }, TIMEOUT_MS);
      var onAbort = function () { ac.abort(); };
      if (f.signal) { if (f.signal.aborted) ac.abort(); else f.signal.addEventListener('abort', onAbort); }
      var stop = new Promise(function (resolve, reject) {
        var fire = function () { reject(fail(timedOut ? 'timeout' : 'aborted')); };
        if (ac.signal.aborted) fire(); else ac.signal.addEventListener('abort', fire);
      });
      function cleanup() {
        clearT(timer);
        if (f.signal) f.signal.removeEventListener('abort', onAbort);
        if (mine.s) release(mine.s);
      }
      var work = (api === 'lm' ? viaLanguageModel(f, ac.signal, mine) : viaRewriter(f, ac.signal, mine)).then(function (out) {
        return typeof out === 'string' ? out : String(out === null || out === undefined ? '' : out);
      }, function (e) { throw e && e.code ? e : fail('engine_error'); });
      return Promise.race([work, stop]).then(function (out) { cleanup(); return out; }, function (e) { cleanup(); throw e; });
    }
    return { id: 'builtin', label: 'Browser built-in AI', availability: availability, prepare: prepare, simplify: simplify, destroy: destroy };
  }
  return { make: make, TIMEOUT_MS: TIMEOUT_MS };
});
