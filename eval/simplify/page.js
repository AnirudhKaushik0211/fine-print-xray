/* Page script of eval-simplify.html (headless D runner). It only forwards the four engine fields to the registered built-in engine and returns plain JSON strings.
 * All checks, retrieval and the leak check run in Node (eval/simplify/run.cjs through js/simplify/service.js); this page never sees the redaction record. */
(function (root) {
  'use strict';
  var FPX = root.FPX;
  function json(o) { return JSON.stringify(o); }
  root.fpxSimplify = {
    availability: function () { return FPX.engineRegistry.best().then(function (b) { return json({ state: b.state, detail: b.detail }); }); },
    prepare: function () {
      return FPX.engineRegistry.best().then(function (b) { if (!b.engine) throw new Error('unavailable'); return b.engine.prepare(); }).then(function () { return json({ ok: true }); }, function (e) { return json({ ok: false, code: (e && e.code) || 'prepare_failed' }); });
    },
    simplify: function (f) {
      return FPX.engineRegistry.pick().then(function (e) {
        if (!e) throw Object.assign(new Error('unavailable'), { code: 'unavailable' });
        return e.simplify({ system: f.system, definitions: f.definitions, clause: f.clause, highlight: f.highlight });
      }).then(function (out) { return json({ ok: true, out: out }); }, function (e) { return json({ ok: false, code: (e && e.code) || 'engine_error' }); });
    }
  };
})(typeof self !== 'undefined' ? self : this);
