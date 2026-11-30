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
  // Wraps an Embedder with a cache so identical texts are embedded once per document.
  function cachedEmbedder(inner) {
    var cache = new Map();
    return {
      get status() { return inner.status; },
      get reason() { return inner.reason; },
      cacheSize: function () { return cache.size; },
      clear: function () { cache.clear(); },
      embed: function (texts) {
        var missing = [];
        var seen = {};
        texts.forEach(function (t) {
          var k = key(t);
          if (!cache.has(k) && !seen[k]) { seen[k] = true; missing.push(t); }
        });
        var p = missing.length ? inner.embed(missing) : Promise.resolve([]);
        return p.then(function (vecs) {
          missing.forEach(function (t, i) { cache.set(key(t), vecs[i]); });
          return texts.map(function (t) { return cache.get(key(t)); });
        });
      }
    };
  }
  function unavailableEmbedder(reason) {
    return { status: 'unavailable', reason: reason, embed: function () { return Promise.reject(new Error(reason)); } };
  }
  return { dot: dot, cosine: cosine, normalise: normalise, meanVector: meanVector, cachedEmbedder: cachedEmbedder,
    unavailableEmbedder: unavailableEmbedder, REASONS: REASONS };
});
