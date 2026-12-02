/* Deeper scan switch: the in-browser model is opt-in and OFF by default.
 * Nothing is created, downloaded or initialised until enable() is called. While off, embedder() returns null, which is the same
 * rules-only path the evaluation runners use (pipeline.run with embedder null). Pure given the injected factory. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.deeper = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // opts: { create(): rawEmbedder (not yet initialised), wrap(raw): cached embedder (optional) }
  function create(opts) {
    var o = opts || {};
    var on = false;
    var raw = null;
    var cached = null;
    function ensure() {
      if (raw) return;
      raw = o.create();
      cached = typeof o.wrap === 'function' ? o.wrap(raw) : raw;
    }
    return {
      get enabled() { return on; },
      get loaded() { return !!raw; },
      raw: function () { return raw; },
      // The embedder the analysis may use: null while the switch is off.
      embedder: function () { return on ? cached : null; },
      enable: function () {
        on = true;
        ensure();
        if (raw.status === 'unavailable' && typeof raw.retry === 'function') return raw.retry();
        return raw.init();
      },
      disable: function () { on = false; },
      clear: function () { if (cached && typeof cached.clear === 'function') cached.clear(); }
    };
  }
  return { create: create };
});
