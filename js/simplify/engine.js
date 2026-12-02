/* Highlight to simplify, engine registry (design 8.1). Pure. An engine is
 *   { id, label, availability(): Promise<{ state: 'available'|'downloadable'|'downloading'|'unavailable', detail }>,
 *     prepare(onProgress): Promise<void>, simplify({ system, definitions, clause, highlight, signal }): Promise<string>, destroy() }
 * A second engine later means one new file and one register call; service.js does not change. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.engineRegistry = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var STATES = ['available', 'downloadable', 'downloading', 'unavailable'];
  function create() {
    var engines = [];
    function register(e) {
      if (!e || typeof e.id !== 'string' || typeof e.availability !== 'function' || typeof e.simplify !== 'function' || typeof e.destroy !== 'function') throw new Error('ENGINE_INVALID');
      engines = engines.filter(function (x) { return x.id !== e.id; });
      engines.push(e);
    }
    function list() { return engines.slice(); }
    function safeState(e) {
      return Promise.resolve().then(function () { return e.availability(); }).then(function (a) {
        return { state: a && STATES.indexOf(a.state) >= 0 ? a.state : 'unavailable', detail: a && typeof a.detail === 'string' ? a.detail : '' };
      }, function () { return { state: 'unavailable', detail: 'availability check failed' }; });
    }
    // The first engine whose state is 'available', or null.
    function pick() {
      return engines.reduce(function (p, e) {
        return p.then(function (found) { return found || safeState(e).then(function (a) { return a.state === 'available' ? e : null; }); });
      }, Promise.resolve(null));
    }
    // The state of the first engine that is available, else the best state seen (downloadable, downloading, unavailable), with the engine.
    function best() {
      var rank = { available: 3, downloadable: 2, downloading: 1, unavailable: 0 };
      return Promise.all(engines.map(function (e) { return safeState(e).then(function (a) { return { engine: e, state: a.state, detail: a.detail }; }); })).then(function (all) {
        var top = null;
        all.forEach(function (x) { if (!top || rank[x.state] > rank[top.state]) top = x; });
        return top || { engine: null, state: 'unavailable', detail: 'no engine registered' };
      });
    }
    return { register: register, list: list, pick: pick, best: best, create: create };
  }
  var shared = create();
  shared.create = create;
  return shared;
});
