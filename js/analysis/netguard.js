/* Same-origin network guard for the page and the worker (design 4). Pure: takes the global to wrap. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { errors: require('../core/errors.js') } : { errors: root.FPX.errors };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.netguard = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var FpxError = deps.errors.FpxError;
  function block() { throw new FpxError('NETWORK_BLOCKED'); }
  function checkUrl(g, input) {
    var raw = input && typeof input === 'object' && typeof input.url === 'string' ? input.url : String(input);
    var base = (g.location && (g.location.href || g.location.origin)) || '';
    var origin = g.location && g.location.origin;
    var u;
    try { u = new URL(raw, base); } catch (e) { block(); }
    if (!origin || u.origin !== origin) block();
    return u.href;
  }
  // Wraps g.fetch and g.XMLHttpRequest.prototype.open. Returns { restore }.
  function guardNetwork(g) {
    var restores = [];
    if (typeof g.fetch === 'function') {
      var origFetch = g.fetch;
      g.fetch = function (input) { checkUrl(g, input); return origFetch.apply(this, arguments); };
      restores.push(function () { g.fetch = origFetch; });
    }
    if (g.XMLHttpRequest && g.XMLHttpRequest.prototype && typeof g.XMLHttpRequest.prototype.open === 'function') {
      var proto = g.XMLHttpRequest.prototype;
      var origOpen = proto.open;
      proto.open = function (method, url) { checkUrl(g, url); return origOpen.apply(this, arguments); };
      restores.push(function () { proto.open = origOpen; });
    }
    return { restore: function () { restores.forEach(function (f) { f(); }); } };
  }
  return { guardNetwork: guardNetwork, checkUrl: checkUrl };
});
