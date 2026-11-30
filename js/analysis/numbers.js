/* Number extraction: Indian money, percent, duration, multiples of rent, dates (design 9). Pure.
 * Every ref has start and end offsets relative to the string given. Nothing here throws. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { dates: require('../core/dates.js') } : { dates: root.FPX.dates };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.numbers = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var AMT = '(?:\\d{1,3}(?:,\\d{3})+|\\d{1,2}(?:,\\d{2})*,\\d{3}|\\d+)(?:\\.\\d{1,2})?(?![\\d])';
  var MONEY_RE = new RegExp(
    '(?<![A-Za-z])(?:Rs\\.?|INR|Rupees?|\\u20B9)\\s*(' + AMT + ')(?:\\s*(lakhs?|lacs?|crores?|cr|thousand|k)(?![A-Za-z]))?(\\s*\\/-)?' +
    '|(' + AMT + ')(?:\\s*(lakhs?|lacs?|crores?|cr|thousand)(?![A-Za-z]))?\\s*(?:\\/-|rupees(?![A-Za-z]))', 'gi');
  var WORDS_ONLY_RE = /(?<![A-Za-z])Rupees\s+[A-Za-z][A-Za-z\s-]{2,120}?\s+only(?![A-Za-z])/gi;
  var PERCENT_RE = /(\d+(?:\.\d+)?)\s*(?:%|per\s*cent(?![A-Za-z])|percent(?![A-Za-z]))/gi;
  var NUM_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
    twelve: 12, fifteen: 15, eighteen: 18, 'twenty-four': 24, 'twenty four': 24, thirty: 30, sixty: 60, ninety: 90 };
  var WORD_ALT = 'twenty-four|twenty four|eleven|twelve|fifteen|eighteen|thirty|sixty|ninety|one|two|three|four|five|six|seven|eight|nine|ten';
  var DURATION_RE = new RegExp('(?<![A-Za-z\\d.])(\\d+(?:\\.\\d+)?|' + WORD_ALT + ')[\\s-]{0,2}(?:\\(\\s*\\d+\\s*\\)\\s*)?(days?|weeks?|months?|years?)(?![A-Za-z])', 'gi');
  var MULTIPLE_RE = new RegExp('(?<![A-Za-z\\d.])(\\d+(?:\\.\\d+)?|' + WORD_ALT + ')\\s*months?[\'\\u2019]?\\s*(?:of\\s+)?(?:the\\s+)?(?:monthly\\s+)?(rent|salary|CTC|premium)(?![A-Za-z])', 'gi');
  var SCALE = { lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7, cr: 1e7, thousand: 1e3, k: 1e3 };

  function earliest(str, patterns) {
    var best = null;
    for (var i = 0; i < patterns.length; i++) {
      var m = patterns[i].re.exec(str);
      if (m && (best === null || m.index < best.index)) best = { index: m.index, value: patterns[i].value };
    }
    return best ? best.value : null;
  }
  var MONEY_BASIS = [
    { re: /per\s+month|p\.\s?m\.|monthly|\/\s*month/i, value: 'monthly' },
    { re: /per\s+annum|p\.\s?a\.|annually|per\s+year|\/\s*year/i, value: 'annual' }
  ];
  var PCT_BASIS = [
    { re: /p\.\s?a\.?|per\s+annum|annually|yearly|per\s+year/i, value: 'annual' },
    { re: /p\.\s?m\.?|per\s+month|monthly/i, value: 'monthly' },
    { re: /per\s+day|daily/i, value: 'daily' }
  ];
  function wordOrNumber(tok) {
    var t = tok.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(NUM_WORDS, t)) return NUM_WORDS[t];
    return parseFloat(t);
  }

  function extractMoney(text) {
    var refs = [];
    var m;
    MONEY_RE.lastIndex = 0;
    while ((m = MONEY_RE.exec(text))) {
      var prefixed = m[1] !== undefined;
      var amt = prefixed ? m[1] : m[4];
      var scaleWord = (prefixed ? m[2] : m[5]);
      var slash = prefixed ? !!m[3] : /\/-\s*$/.test(m[0]);
      var start = m.index;
      var end = m.index + m[0].length;
      if (scaleWord && scaleWord.toLowerCase() === 'cr' && !prefixed && !slash) scaleWord = undefined;
      var scale = scaleWord ? SCALE[scaleWord.toLowerCase()] : 1;
      var rupees = parseFloat(amt.replace(/,/g, '')) * scale;
      if (!isFinite(rupees) || rupees > 1e11) continue;
      var basis = earliest(text.slice(end, end + 25), MONEY_BASIS) || 'any';
      refs.push({ kind: 'money', value: Math.round(rupees * 100), unit: 'paise', basis: basis, start: start, end: end });
    }
    WORDS_ONLY_RE.lastIndex = 0;
    while ((m = WORDS_ONLY_RE.exec(text))) {
      var s = m.index;
      var e = m.index + m[0].length;
      var covered = false;
      for (var i = 0; i < refs.length; i++) {
        var r = refs[i];
        if (r.value === null) continue;
        if ((r.start < e && r.end > s) || (r.end <= s && s - r.end <= 6)) { covered = true; break; }
      }
      if (covered || /\d/.test(m[0])) continue;
      refs.push({ kind: 'money', value: null, reason: 'WORDS_ONLY', basis: 'any', start: s, end: e });
    }
    refs.sort(function (a, b) { return a.start - b.start; });
    return refs;
  }

  function extractPercent(text) {
    var refs = [];
    var m;
    PERCENT_RE.lastIndex = 0;
    while ((m = PERCENT_RE.exec(text))) {
      var start = m.index;
      var end = m.index + m[0].length;
      var value = parseFloat(m[1]);
      var basis = earliest(text.slice(end, end + 25), PCT_BASIS) || 'unspecified';
      var around = text.slice(Math.max(0, start - 25), start) + ' ' + text.slice(end, end + 25);
      var method = 'unspecified';
      var fi = around.search(/\bflat\b/i);
      var ri = around.search(/reducing\s+balance|reducing\s+rate|diminishing\s+balance/i);
      if (fi >= 0 && (ri < 0 || fi < ri)) method = 'flat';
      else if (ri >= 0) method = 'reducing';
      refs.push({ kind: 'percent', value: value, bps: Math.round(value * 100), basis: basis, method: method, start: start, end: end });
    }
    return refs;
  }

  function extractDuration(text) {
    var refs = [];
    var m;
    DURATION_RE.lastIndex = 0;
    while ((m = DURATION_RE.exec(text))) {
      var n = wordOrNumber(m[1]);
      if (!isFinite(n)) continue;
      var unit = m[2].toLowerCase();
      if (unit.charAt(unit.length - 1) === 's') unit = unit.slice(0, -1);
      var months = null;
      if (unit === 'month') months = n;
      else if (unit === 'year') months = n * 12;
      refs.push({ kind: 'duration', value: n, unit: unit + 's', months: months, start: m.index, end: m.index + m[0].length });
    }
    return refs;
  }

  function extractMultiple(text) {
    var refs = [];
    var m;
    MULTIPLE_RE.lastIndex = 0;
    while ((m = MULTIPLE_RE.exec(text))) {
      var n = wordOrNumber(m[1]);
      if (!isFinite(n)) continue;
      refs.push({ kind: 'multiple', value: n, base: m[2].toLowerCase() === 'ctc' ? 'CTC' : m[2].toLowerCase(), start: m.index, end: m.index + m[0].length });
    }
    return refs;
  }

  // All refs in text, ordered by start. A duration inside a "N months rent" multiple is dropped.
  function extractAll(text) {
    var multiples = extractMultiple(text);
    var durations = extractDuration(text).filter(function (d) {
      return !multiples.some(function (x) { return d.start >= x.start && d.end <= x.end; });
    });
    var all = [].concat(extractMoney(text), extractPercent(text), durations, multiples, deps.dates.parseDates(text));
    all.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    return all;
  }

  // pick(refs, { kind, start, end, near:[s,e], pick:'first'|'last'|'max'|'min'|'sum', ambiguityCheck })
  // Returns a ref (possibly with ambiguous:true) or null. Never throws.
  function pick(refs, opts) {
    var o = opts || {};
    var how = o.pick || 'first';
    var cands = (refs || []).filter(function (r) {
      if (r.kind !== o.kind) return false;
      if (typeof o.start === 'number' && r.start < o.start) return false;
      if (typeof o.end === 'number' && r.end > o.end) return false;
      if (o.near && (r.start < o.near[0] || r.end > o.near[1])) return false;
      return true;
    }).sort(function (a, b) { return a.start - b.start; });
    if (!cands.length) return null;
    var check = o.ambiguityCheck === undefined ? o.kind === 'money' : !!o.ambiguityCheck;
    var valued = cands.filter(function (r) { return r.value !== null && r.value !== undefined; });
    if (how === 'first') {
      var first = cands[0];
      var out = Object.assign({}, first);
      if (check && cands.length > 1) {
        var differ = cands.some(function (c) { return c.value !== first.value; });
        if (differ) out.ambiguous = true;
      }
      return out;
    }
    if (how === 'last') return Object.assign({}, cands[cands.length - 1]);
    if (!valued.length) return Object.assign({}, cands[0]);
    if (how === 'max' || how === 'min') {
      var best = valued[0];
      for (var i = 1; i < valued.length; i++) {
        if (how === 'max' ? valued[i].value > best.value : valued[i].value < best.value) best = valued[i];
      }
      return Object.assign({}, best);
    }
    if (how === 'sum') {
      var sum = 0;
      for (var j = 0; j < valued.length; j++) sum += valued[j].value;
      var base = Object.assign({}, valued[0]);
      base.value = sum;
      base.sum = true;
      base.start = valued[0].start;
      base.end = valued[valued.length - 1].end;
      return base;
    }
    return null;
  }

  function formatMoney(paise) {
    if (paise === null || paise === undefined) return null;
    var rupees = Math.floor(paise / 100);
    var frac = paise % 100;
    var s = String(rupees);
    if (s.length > 3) {
      var head = s.slice(0, -3);
      var tail = s.slice(-3);
      head = head.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
      s = head + ',' + tail;
    }
    return 'Rs ' + s + (frac ? '.' + ('0' + frac).slice(-2) : '');
  }
  return { extractMoney: extractMoney, extractPercent: extractPercent, extractDuration: extractDuration,
    extractMultiple: extractMultiple, extractAll: extractAll, pick: pick, formatMoney: formatMoney };
});