/* Redaction layer, in memory only (design 6). detectAll is the ONLY detector in the product: nothing else
 * calls IndiaPIIGuard.detect. Any exception inside detection fails closed (REDACTION_FAILED). */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode
    ? { guard: require('./vendor/guard.js'), extra: require('./extra.js'), protect: require('./protect.js'),
      errors: require('../core/errors.js') }
    : { guard: root.IndiaPIIGuard, extra: root.FPX.extra, protect: root.FPX.protect, errors: root.FPX.errors };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.redaction = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var FpxError = deps.errors.FpxError;
  // Per-type minimum guard confidence (GATES.md section 4; frozen, not tunable).
  var GUARD_MIN = { AADHAAR: 0.50, PHONE: 0.50, EMAIL: 0.50, CARD: 0.50, GSTIN: 0.50, PAN: 0.35, IFSC: 0.35, UPI: 0.35, BANK_ACCOUNT: 0.35 };
  var GUARD_TYPES = Object.keys(GUARD_MIN);
  var HEURISTIC_RANK = { DOB: 0, ID_NUMBER: 1, ADDRESS: 2, NAME: 3 };
  var ALL_TYPES = GUARD_TYPES.concat(['NAME', 'ADDRESS', 'DOB', 'ID_NUMBER']);
  var MAX_MANUAL = 300;

  function rank(c) { return c.source === 'guard' ? -1 : HEURISTIC_RANK[c.type]; }
  function resolveOverlaps(cands) {
    var order = cands.slice().sort(function (a, b) {
      return (b.end - b.start) - (a.end - a.start) || rank(a) - rank(b) || a.start - b.start;
    });
    var kept = [];
    order.forEach(function (c) {
      for (var i = 0; i < kept.length; i++) if (c.start < kept[i].end && c.end > kept[i].start) return;
      kept.push(c);
    });
    return kept.sort(function (a, b) { return a.start - b.start; });
  }

  // Steps 1 to 4 of design 6.1 inside one try/catch. Returns spans { type, start, end, source:'auto', reason, key }.
  function detectAll(text, options) {
    var useProtect = !options || options.protectSpans !== false;
    try {
      if (typeof text !== 'string') throw new TypeError('text must be a string');
      var found = deps.guard.detect(text, { threshold: 'lenient' }).findings;
      var guardSpans = [];
      found.forEach(function (f) {
        if (f.confidence < GUARD_MIN[f.entity]) return;
        guardSpans.push({ type: f.entity, start: f.start, end: f.end, source: 'guard', reason: 'guard:' + f.reasons.join(','),
          confidence: f.confidence, key: deps.extra.keyFor(f.entity, text.slice(f.start, f.end)) });
      });
      var prot = useProtect ? deps.protect.findProtected(text) : [];
      var heur = deps.extra.detect(text, { protectedSpans: prot });
      if (useProtect) {
        guardSpans = guardSpans.filter(function (c) { return !deps.protect.vetoed(c, prot); });
        var split = [];
        heur.forEach(function (c) { split = split.concat(deps.protect.trimAndSplit(text, c, prot)); });
        heur = split;
      }
      var kept = resolveOverlaps(guardSpans.concat(heur));
      var extraNames = deps.extra.propagateNames(text, kept);
      kept = kept.concat(extraNames).sort(function (a, b) { return a.start - b.start; });
      return kept.map(function (c) {
        var o = { type: c.type, start: c.start, end: c.end, source: 'auto', reason: c.reason, key: c.key };
        if (c.confidence !== undefined) o.confidence = c.confidence;
        return o;
      });
    } catch (e) {
      throw new FpxError('REDACTION_FAILED');
    }
  }

  function seedMap(seedKeys) {
    var m = new Map();
    if (!seedKeys) return m;
    if (seedKeys instanceof Map) { seedKeys.forEach(function (v, k) { m.set(k, v); }); return m; }
    if (Array.isArray(seedKeys)) { seedKeys.forEach(function (p) { m.set(p[0], p[1]); }); return m; }
    Object.keys(seedKeys).forEach(function (k) { m.set(k, seedKeys[k]); });
    return m;
  }
  // Placeholders are recomputed from the active spans each time the set changes.
  function recompute(set) {
    var counters = {};
    var k2p = new Map();
    var seed = set.seed;
    seed.forEach(function (ph) {
      var m = /^\[([A-Z_]+)_(\d+)\]$/.exec(ph);
      if (m) counters[m[1]] = Math.max(counters[m[1]] || 0, +m[2]);
    });
    var active = set.spans.filter(function (s) { return s.active; }).sort(function (a, b) { return a.start - b.start; });
    var typeKeys = {};
    var typeOcc = {};
    active.forEach(function (s) {
      if (!k2p.has(s.key)) {
        if (seed.has(s.key)) k2p.set(s.key, seed.get(s.key));
        else { counters[s.type] = (counters[s.type] || 0) + 1; k2p.set(s.key, '[' + s.type + '_' + counters[s.type] + ']'); }
        (typeKeys[s.type] = typeKeys[s.type] || {})[s.key] = true;
      }
      typeOcc[s.type] = (typeOcc[s.type] || 0) + 1;
      s.placeholder = k2p.get(s.key);
    });
    set.spans.forEach(function (s) { if (!s.active) delete s.placeholder; });
    set.counters = counters;
    set.keyToPlaceholder = k2p;
    return set;
  }
  function newSpan(set, c, source) {
    set.nextId += 1;
    return { id: 's' + set.nextId, type: c.type, start: c.start, end: c.end, source: source || c.source || 'auto', active: true, key: c.key };
  }
  function buildRedactionSet(text, options) {
    var set = { original: text, spans: [], counters: {}, keyToPlaceholder: new Map(), seed: seedMap(options && options.seedKeys),
      nextId: 0, redactionFailed: false };
    try {
      detectAll(text, { protectSpans: true }).forEach(function (c) { set.spans.push(newSpan(set, c, 'auto')); });
    } catch (e) {
      set.redactionFailed = true;
      set.spans = [];
    }
    return recompute(set);
  }

  function counts(set) {
    var keys = new Set();
    var typeCounts = {};
    var occ = 0;
    var typeKeys = {};
    set.spans.forEach(function (s) {
      if (!s.active) return;
      occ++;
      keys.add(s.key);
      typeCounts[s.type] = typeCounts[s.type] || { details: 0, occurrences: 0 };
      typeCounts[s.type].occurrences++;
      typeKeys[s.type] = typeKeys[s.type] || new Set();
      typeKeys[s.type].add(s.key);
    });
    Object.keys(typeCounts).forEach(function (t) { typeCounts[t].details = typeKeys[t].size; });
    return { counts: { details: keys.size, occurrences: occ }, typeCounts: typeCounts };
  }
  function applyRedactions(set) {
    var active = set.spans.filter(function (s) { return s.active; }).sort(function (a, b) { return a.start - b.start; });
    var T = set.original;
    var segs = [];
    var parts = [];
    var rPos = 0;
    var tPos = 0;
    active.forEach(function (s) {
      if (s.start > tPos) {
        segs.push({ rStart: rPos, rEnd: rPos + (s.start - tPos), tStart: tPos, tEnd: s.start, kind: 'literal' });
        parts.push(T.slice(tPos, s.start));
        rPos += s.start - tPos;
      }
      var ph = s.placeholder;
      segs.push({ rStart: rPos, rEnd: rPos + ph.length, tStart: s.start, tEnd: s.end, kind: 'placeholder', spanId: s.id });
      parts.push(ph);
      rPos += ph.length;
      tPos = s.end;
    });
    if (tPos < T.length) {
      segs.push({ rStart: rPos, rEnd: rPos + (T.length - tPos), tStart: tPos, tEnd: T.length, kind: 'literal' });
      parts.push(T.slice(tPos));
    }
    var c = counts(set);
    return { text: parts.join(''), segments: segs, counts: c.counts, typeCounts: c.typeCounts };
  }

  function findSegment(doc, r) {
    for (var i = 0; i < doc.segments.length; i++) {
      if (r >= doc.segments[i].rStart && r < doc.segments[i].rEnd) return doc.segments[i];
    }
    return null;
  }
  function mapRange(doc, rStart, rEnd) {
    if (!Number.isInteger(rStart) || !Number.isInteger(rEnd) || rStart < 0 || rEnd <= rStart || rEnd > doc.text.length) {
      throw new FpxError('BAD_SELECTION');
    }
    var a = findSegment(doc, rStart);
    var b = findSegment(doc, rEnd - 1);
    if (!a || !b) throw new FpxError('BAD_SELECTION');
    var t0 = a.kind === 'literal' ? a.tStart + (rStart - a.rStart) : a.tStart;
    var t1 = b.kind === 'literal' ? b.tStart + (rEnd - b.rStart) : b.tEnd;
    return { range: [t0, t1], a: a, b: b };
  }
  // Selection in R to a range in T. Edges inside a placeholder expand to the placeholder's original range.
  function selectionToT(doc, rStart, rEnd) {
    var m = mapRange(doc, rStart, rEnd);
    if (m.a === m.b && m.a.kind === 'placeholder') throw new FpxError('ALREADY_REDACTED');
    return m.range;
  }
  function toOriginal(doc, rStart, rEnd) { return mapRange(doc, rStart, rEnd).range; }

  function addManual(set, tStart, tEnd, type, propagate) {
    var T = set.original;
    if (ALL_TYPES.indexOf(type) < 0) throw new FpxError('BAD_SELECTION', 'Unknown detail type.');
    if (!Number.isInteger(tStart) || !Number.isInteger(tEnd) || tStart < 0 || tEnd > T.length || tStart >= tEnd) throw new FpxError('BAD_SELECTION');
    while (tStart < tEnd && /\s/.test(T.charAt(tStart))) tStart++;
    while (tEnd > tStart && /\s/.test(T.charAt(tEnd - 1))) tEnd--;
    if (tEnd <= tStart) throw new FpxError('BAD_SELECTION', 'Select some text first.');
    if (tEnd - tStart > MAX_MANUAL) throw new FpxError('BAD_SELECTION', 'Select at most ' + MAX_MANUAL + ' characters.');
    var picked = T.slice(tStart, tEnd);
    var s = tStart;
    var e = tEnd;
    set.spans = set.spans.filter(function (x) {
      if (x.start < tEnd && x.end > tStart) { s = Math.min(s, x.start); e = Math.max(e, x.end); return false; }
      return true;
    });
    var created = newSpan(set, { type: type, start: s, end: e, key: deps.extra.keyFor(type, T.slice(s, e)) }, 'manual');
    set.spans.push(created);
    if (propagate !== false && picked.length >= 3) {
      var re = new RegExp('(?<![\\p{L}\\p{N}])' + picked.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '(?![\\p{L}\\p{N}])', 'giu');
      var m;
      while ((m = re.exec(T))) {
        var ms = m.index;
        var me = ms + m[0].length;
        var clash = set.spans.some(function (x) { return ms < x.end && me > x.start; });
        if (!clash) set.spans.push(newSpan(set, { type: type, start: ms, end: me, key: deps.extra.keyFor(type, m[0]) }, 'manual'));
      }
    }
    set.spans.sort(function (a, b) { return a.start - b.start; });
    recompute(set);
    return created;
  }
  function setActive(set, spanId, active, all) {
    var target = set.spans.filter(function (s) { return s.id === spanId; })[0];
    if (!target) throw new FpxError('BAD_SELECTION');
    set.spans.forEach(function (s) { if (s === target || (all && s.key === target.key)) s.active = active; });
    return recompute(set);
  }
  function restore(set, spanId, opts) { return setActive(set, spanId, false, !!(opts && opts.all)); }
  function undoRestore(set, spanId, opts) { return setActive(set, spanId, true, !!(opts && opts.all)); }
  function removeSpan(set, spanId) {
    var t = set.spans.filter(function (s) { return s.id === spanId; })[0];
    if (!t || t.source !== 'manual') throw new FpxError('BAD_SELECTION');
    set.spans = set.spans.filter(function (s) { return s !== t; });
    return recompute(set);
  }
  function coverage(set) {
    var n = 0;
    set.spans.forEach(function (s) { if (s.active) n += s.end - s.start; });
    return set.original.length ? n / set.original.length : 0;
  }
  return { GUARD_MIN: GUARD_MIN, ALL_TYPES: ALL_TYPES, detectAll: detectAll, buildRedactionSet: buildRedactionSet,
    applyRedactions: applyRedactions, addManual: addManual, restore: restore, undoRestore: undoRestore, removeSpan: removeSpan,
    coverage: coverage, selectionToT: selectionToT, toOriginal: toOriginal, recompute: recompute };
});