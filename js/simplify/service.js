/* Highlight to simplify, service (design 8.4). Engine-agnostic. Takes the REDACTED document, slices the highlight itself, builds the four engine
 * fields, leak-checks exactly their concatenation, calls the engine with those same four strings, and runs every output safeguard.
 * No code path here passes original text to an engine: the originals are only handed to leakcheck.check, never to the prompt or the pack.
 * Always resolves with { status, reason?, highlight?, entries?, output?, message?, raw? }:
 *   ok | blocked (leak_check, number, new_term, obligation_negation, empty, too_long, markup) | error (selection, length, timeout, engine_error) | unavailable | aborted */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode
    ? { retrieve: require('./retrieve.js'), prompt: require('./prompt.js'), safeguards: require('./safeguards.js'), leakcheck: require('../export/leakcheck.js'), registry: require('./engine.js') }
    : { retrieve: root.FPX.simplifyRetrieve, prompt: root.FPX.simplifyPrompt, safeguards: root.FPX.simplifySafeguards, leakcheck: root.FPX.leakcheck, registry: root.FPX.engineRegistry };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.simplifyService = api.create(deps); root.FPX.simplifyServiceFactory = api; }
})(typeof self !== 'undefined' ? self : this, function (defaults) {
  'use strict';
  var MIN_LEN = 15;
  var MAX_LEN = 1500;
  var MSG_LENGTH = 'Select a passage between 15 and 1,500 characters';
  var MSG_SELECTION = 'The selection could not be matched to the redacted text. Select the passage again.';
  var URL_RE = /(?:https?:\/\/|www\.)\S+/i;
  var EMAIL_RE = /[^\s@]+@[^\s@]+\.[A-Za-z]{2,}/;
  var HTML_RE = /<\/?[A-Za-z!][^>]*>/;
  var MD_RE = /(?:^|\n)\s{0,3}(?:#{1,6}\s|[*+-]\s)|\*\*|__|`|\]\(|\|\s*-{3}/;
  function hasMarkup(s) { return URL_RE.test(s) || EMAIL_RE.test(s) || HTML_RE.test(s) || MD_RE.test(s); }
  function isInt(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }
  // d: { retrieve, prompt, safeguards, leakcheck, registry }. Each call of create() is one service with its own one-request-at-a-time state.
  function create(over) {
    var d = Object.assign({}, defaults, over);
    var active = null;
    function done(token) { if (active === token) active = null; }
    function failure(status, reason, message, base) { return Object.assign({ status: status, reason: reason, message: message }, base || {}); }
    function entriesOf(pack) {
      return pack.glossary.map(function (g) { return { term: g.term, meaning: g.meaning, source: d.prompt.SOURCE_GLOSSARY }; })
        .concat(pack.defined.map(function (x) { return { term: x.term, meaning: x.definition, source: d.prompt.SOURCE_DEFINED }; }));
    }
    // doc: { text } (the redacted document). selection: { start, end, text? } offsets into doc.text; text is what the view reported.
    // opts: { gloss, originals, keptValues, city, signal, keepRaw, engine }
    function simplify(doc, selection, opts) {
      var o = opts || {};
      var R = doc && typeof doc.text === 'string' ? doc.text : null;
      if (R === null || !selection || !isInt(selection.start) || !isInt(selection.end) || selection.start < 0 || selection.end > R.length || selection.end <= selection.start) {
        return Promise.resolve(failure('error', 'selection', MSG_SELECTION));
      }
      var slice = R.slice(selection.start, selection.end);
      if (!slice || (typeof selection.text === 'string' && selection.text !== slice)) return Promise.resolve(failure('error', 'selection', MSG_SELECTION));
      var trimmed = slice.trim();
      if (trimmed.length < MIN_LEN || trimmed.length > MAX_LEN) return Promise.resolve(failure('error', 'length', MSG_LENGTH));
      var lead = slice.length - slice.replace(/^\s+/, '').length;
      var start = selection.start + lead;
      var pack = d.retrieve.retrieve(R, { start: start, end: start + trimmed.length }, o.gloss || null);
      var fields = { system: d.prompt.SYSTEM, definitions: d.prompt.formatDefinitions(pack), clause: pack.clause, highlight: pack.highlight };
      var base = { highlight: pack.highlight, entries: entriesOf(pack) };
      var leak = d.leakcheck.check({ text: [fields.system, fields.definitions, fields.clause, fields.highlight].join('\n'), regions: [], originals: o.originals || [],
        keptValues: o.keptValues || [], city: o.city || '' });
      if (!leak.ok) return Promise.resolve({ status: 'blocked', reason: 'leak_check' }); // nothing about the hit, not even the passage, is returned
      var token = { ac: new AbortController(), engine: null };
      if (active) active.ac.abort();
      active = token;
      if (o.signal) { if (o.signal.aborted) token.ac.abort(); else o.signal.addEventListener('abort', function () { token.ac.abort(); }); }
      var pick = o.engine ? Promise.resolve(o.engine) : d.registry.pick();
      return pick.then(function (engine) {
        if (token.ac.signal.aborted) { done(token); return { status: 'aborted' }; }
        if (!engine) { done(token); return Object.assign({ status: 'unavailable' }, base); }
        token.engine = engine;
        return Promise.resolve().then(function () {
          return engine.simplify({ system: fields.system, definitions: fields.definitions, clause: fields.clause, highlight: fields.highlight, signal: token.ac.signal });
        }).then(function (raw) {
          if (active !== token || token.ac.signal.aborted) return { status: 'aborted' };
          var res = judge(raw, pack, base);
          if (o.keepRaw) res.raw = typeof raw === 'string' ? raw : String(raw);
          return res;
        }, function (e) {
          if (active !== token || token.ac.signal.aborted || (e && e.code === 'aborted')) return { status: 'aborted' };
          if (e && e.code === 'timeout') return failure('error', 'timeout', null, base);
          if (e && e.code === 'unavailable') return Object.assign({ status: 'unavailable' }, base);
          return failure('error', 'engine_error', null, base);
        }).then(function (res) {
          if (active === token) { done(token); try { engine.destroy(); } catch (e) { /* already gone */ } }
          return res;
        });
      }, function () { done(token); return Object.assign({ status: 'unavailable' }, base); });
    }
    function judge(raw, pack, base) {
      var out = String(raw === null || raw === undefined ? '' : raw).trim();
      if (!out) return failure('blocked', 'empty', null, base);
      if (out.length > 3 * pack.highlight.length + 200) return failure('blocked', 'too_long', null, base);
      if (hasMarkup(out)) return failure('blocked', 'markup', null, base);
      var sg = d.safeguards.check({ highlight: pack.highlight, output: out, defined: pack.defined, glossary: pack.glossary, clause: pack.clause });
      if (!sg.ok) return failure('blocked', sg.reason, null, base);
      return Object.assign({ status: 'ok', output: out }, base);
    }
    // Aborts the running request and destroys any session (the checkbox was unticked, or the document changed).
    function cancel() {
      var t = active;
      active = null;
      if (t) { t.ac.abort(); if (t.engine) { try { t.engine.destroy(); } catch (e) { /* already gone */ } } }
    }
    function availability() { return d.registry.best().then(function (b) { return { state: b.state, detail: b.detail, label: b.engine ? b.engine.label : '' }; }); }
    function prepare(onProgress) {
      return d.registry.best().then(function (b) {
        if (!b.engine || b.state === 'unavailable') throw new Error('unavailable');
        return b.engine.prepare(onProgress);
      });
    }
    return { simplify: simplify, cancel: cancel, availability: availability, prepare: prepare, busy: function () { return !!active; } };
  }
  return { create: create, hasMarkup: hasMarkup, MIN_LEN: MIN_LEN, MAX_LEN: MAX_LEN, MSG_LENGTH: MSG_LENGTH, MSG_SELECTION: MSG_SELECTION };
});
