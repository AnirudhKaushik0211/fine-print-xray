/* Headless runner hooks (design 17): exposes the worker embedder to scripts through window.fpxEval. No UI. */
(function () {
  'use strict';
  FPX.netguard.guardNetwork(window);
  var embedder = FPX.embed.createWorkerEmbedder({ workerUrl: 'js/analysis/embed-worker.js', protocol: location.protocol });
  window.fpxEval = {
    init: function () { return embedder.init().then(function () { return { status: embedder.status, reason: embedder.reason }; }); },
    status: function () { return { status: embedder.status, reason: embedder.reason, progress: embedder.progress }; },
    embed: function (texts) {
      return embedder.embed(texts).then(function (vs) { return vs.map(function (v) { return Array.prototype.slice.call(v); }); });
    }
  };
})();