/* Embedder interface helpers (design 7.5): vector maths, an in-memory cache keyed by FNV-1a, status and reasons. Pure.
 * Embedder { status: 'idle'|'loading'|'ready'|'unavailable', reason?, embed(texts) -> Promise<Float32Array[]> } */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { text: require('../core/text.js') } : { text: root.FPX.text };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.embed = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var REASONS = ['NO_WASM', 'FILE_PROTOCOL', 'IMPORT_FAILED', 'FETCH_FAILED', 'LOAD_TIMEOUT', 'INFERENCE_ERROR'];
  function dot(a, b) {
    var s = 0;
    var n = Math.min(a.length, b.length);
    for (var i = 0; i < n; i++) s += a[i] * b[i];
    return s;
  }
  function normalise(v) {
    var s = 0;
    for (var i = 0; i < v.length; i++) s += v[i] * v[i];
    var n = Math.sqrt(s);
    var out = new Float32Array(v.length);
    if (n > 0) for (var j = 0; j < v.length; j++) out[j] = v[j] / n;
    return out;
  }
  function cosine(a, b) {
    var na = Math.sqrt(dot(a, a));
    var nb = Math.sqrt(dot(b, b));
    return na && nb ? dot(a, b) / (na * nb) : 0;
  }
  function meanVector(vs) {
    if (!vs.length) return null;
    var out = new Float32Array(vs[0].length);
    for (var i = 0; i < vs.length; i++) for (var j = 0; j < out.length; j++) out[j] += vs[i][j];
    for (var k = 0; k < out.length; k++) out[k] /= vs.length;
    return normalise(out);
  }
  function key(t) { return deps.text.fnv1a(t) + ':' + t.length; }
  // Wraps an Embedder with a cache so identical texts are embedded once per document. Texts already requested by a call that has not
  // finished share that call's result, so concurrent callers (stage 2 of A, version B, compare) do not queue the same batches twice.
  function cachedEmbedder(inner) {
    var cache = new Map();
    var inflight = new Map();
    var gen = 0;
    return {
      get status() { return inner.status; },
      get reason() { return inner.reason; },
      cacheSize: function () { return cache.size; },
      clear: function () { cache.clear(); inflight.clear(); gen++; },
      embed: function (texts) {
        var missing = [];
        var need = new Map();   // key -> Promise of the vector, for texts not in the cache
        texts.forEach(function (t) {
          var k = key(t);
          if (need.has(k)) return;
          if (cache.has(k)) need.set(k, cache.get(k));
          else if (inflight.has(k)) need.set(k, inflight.get(k)); else { missing.push(t); need.set(k, null); }
        });
        if (missing.length) {
          var myGen = gen;
          var batch = inner.embed(missing);
          missing.forEach(function (t, i) {
            var k = key(t);
            var one = batch.then(function (vecs) { if (gen === myGen) cache.set(k, vecs[i]); return vecs[i]; });
            var done = function () { if (gen === myGen && inflight.get(k) === one) inflight.delete(k); };
            one.then(done, done);
            inflight.set(k, one);
            need.set(k, one);
          });
        }
        var keys = Array.from(need.keys());
        return Promise.all(keys.map(function (k) { return need.get(k); })).then(function (vs) {
          var got = new Map();
          keys.forEach(function (k, i) { got.set(k, vs[i]); });
          return texts.map(function (t) { return got.get(key(t)); });
        });
      }
    };
  }
  function unavailableEmbedder(reason) {
    return { status: 'unavailable', reason: reason, embed: function () { return Promise.reject(new Error(reason)); } };
  }
  // ---- worker client (design 7.5). deps injected so it can be tested with a fake Worker and fake timers. ----
  // opts: { workerUrl, WorkerCtor, protocol, hasWasm, onChange(embedder), timers: { setTimeout, clearTimeout, now } }
  var BATCH = 16;
  var NO_PROGRESS_MS = 90000;
  var TOTAL_MS = 300000;
  var BATCH_MS = 20000;
  function createWorkerEmbedder(opts) {
    var o = opts || {};
    var T = o.timers || { setTimeout: function (f, ms) { return setTimeout(f, ms); }, clearTimeout: function (h) { clearTimeout(h); } };
    var st = { status: 'idle', reason: null, progress: 0, loadedBytes: 0, totalBytes: 0 };
    var worker = null;
    var nextId = 1;
    var pending = new Map();
    var initWaiters = [];
    var noProgressTimer = null;
    var totalTimer = null;
    var lastBytes = -1;
    var timeouts = 0;
    function notify() { if (typeof o.onChange === 'function') o.onChange(self); }
    function clearInitTimers() {
      if (noProgressTimer !== null) { T.clearTimeout(noProgressTimer); noProgressTimer = null; }
      if (totalTimer !== null) { T.clearTimeout(totalTimer); totalTimer = null; }
    }
    function settle() { var w = initWaiters; initWaiters = []; w.forEach(function (f) { f(self); }); }
    function kill() {
      if (worker) { try { worker.terminate(); } catch (e) { /* gone */ } worker = null; }
      pending.forEach(function (p) { T.clearTimeout(p.timer); p.reject(new Error(st.reason || 'UNAVAILABLE')); });
      pending.clear();
    }
    function fail(reason) {
      if (st.status === 'unavailable') return;
      clearInitTimers();
      st.status = 'unavailable';
      st.reason = reason;
      if (typeof console !== 'undefined' && console.warn) console.warn('[fpx]', 'EMBEDDER_UNAVAILABLE', reason);
      kill();
      notify();
      settle();
    }
    function armNoProgress() {
      if (noProgressTimer !== null) T.clearTimeout(noProgressTimer);
      noProgressTimer = T.setTimeout(function () { fail('LOAD_TIMEOUT'); }, NO_PROGRESS_MS);
    }
    function onMessage(ev) {
      var m = ev && ev.data;
      if (!m || typeof m !== 'object') return;
      if (m.type === 'status') {
        if (m.status === 'loading') {
          st.progress = typeof m.progress === 'number' ? m.progress : st.progress;
          st.loadedBytes = m.loadedBytes || 0;
          st.totalBytes = m.totalBytes || 0;
          if (st.loadedBytes !== lastBytes) { lastBytes = st.loadedBytes; armNoProgress(); }
          notify();
        } else if (m.status === 'ready') {
          clearInitTimers();
          st.status = 'ready';
          st.reason = null;
          st.progress = 1;
          notify();
          settle();
        } else if (m.status === 'unavailable') fail(REASONS.indexOf(m.reason) >= 0 ? m.reason : 'IMPORT_FAILED');
      } else if (m.type === 'result' || m.type === 'error') {
        var p = pending.get(m.id);
        if (!p) return;
        pending.delete(m.id);
        T.clearTimeout(p.timer);
        if (m.type === 'result') { timeouts = 0; p.resolve(m.vectors); } else p.reject(new Error(m.code || 'INFERENCE_ERROR'));
      }
    }
    var self = {
      get status() { return st.status; },
      get reason() { return st.reason; },
      get progress() { return st.progress; },
      get loadedBytes() { return st.loadedBytes; },
      get totalBytes() { return st.totalBytes; },
      // Starts loading once (idle) or again after unavailable (the retry button). Resolves when ready or unavailable.
      init: function () {
        if (st.status === 'ready' || st.status === 'unavailable' && !self._retry) return Promise.resolve(self);
        if (st.status === 'loading') return new Promise(function (r) { initWaiters.push(r); });
        self._retry = false;
        st.reason = null;
        st.progress = 0;
        lastBytes = -1;
        timeouts = 0;
        if (o.protocol === 'file:') { st.status = 'loading'; fail('FILE_PROTOCOL'); return Promise.resolve(self); }
        if (o.hasWasm === false || (o.hasWasm === undefined && typeof WebAssembly === 'undefined')) { st.status = 'loading'; fail('NO_WASM'); return Promise.resolve(self); }
        st.status = 'loading';
        notify();
        var p = new Promise(function (r) { initWaiters.push(r); });
        try {
          var W = o.WorkerCtor || (typeof Worker !== 'undefined' ? Worker : null);
          if (!W) throw new Error('no Worker');
          worker = new W(o.workerUrl, { type: 'module' });
          worker.onmessage = onMessage;
          worker.onerror = function () { fail(st.status === 'ready' ? 'INFERENCE_ERROR' : 'IMPORT_FAILED'); };
          worker.postMessage({ type: 'init' });
          armNoProgress();
          totalTimer = T.setTimeout(function () { fail('LOAD_TIMEOUT'); }, TOTAL_MS);
        } catch (e) { fail('IMPORT_FAILED'); }
        return p;
      },
      retry: function () { if (st.status === 'unavailable') { self._retry = true; kill(); st.status = 'idle'; return self.init(); } return self.init(); },
      _embedBatch: function (texts) {
        return new Promise(function (resolve, reject) {
          var id = nextId++;
          var timer = T.setTimeout(function () {
            pending.delete(id);
            timeouts++;
            if (timeouts >= 2) fail('INFERENCE_ERROR');
            reject(new Error('BATCH_TIMEOUT'));
          }, BATCH_MS);
          pending.set(id, { resolve: resolve, reject: reject, timer: timer });
          worker.postMessage({ type: 'embed', id: id, texts: texts });
        });
      },
      embed: function (texts) {
        if (st.status !== 'ready' || !worker) return Promise.reject(new Error(st.reason || 'NOT_READY'));
        var out = [];
        var i = 0;
        function next() {
          if (i >= texts.length) return Promise.resolve(out);
          var chunk = texts.slice(i, i + BATCH);
          i += BATCH;
          return self._embedBatch(chunk).then(function (vs) { vs.forEach(function (v) { out.push(v instanceof Float32Array ? v : new Float32Array(v)); }); return next(); });
        }
        return next();
      },
      terminate: function () { clearInitTimers(); kill(); st.status = 'idle'; notify(); }
    };
    return self;
  }
  return { dot: dot, cosine: cosine, normalise: normalise, meanVector: meanVector, cachedEmbedder: cachedEmbedder,
    unavailableEmbedder: unavailableEmbedder, createWorkerEmbedder: createWorkerEmbedder, REASONS: REASONS, BATCH: BATCH };
});