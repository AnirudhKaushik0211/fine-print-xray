/* Highlight to simplify, deterministic safeguards (design 8.4 items 1 and 2). Pure.
 *   preservation: every number, date, amount, percentage, duration and placeholder of the highlight is in the output (canonical form)
 *   no new terms: no new number, capitalised word, ALL-CAPS word or quoted term in the output
 *   obligation and negation: the modal classes (PROHIBIT, OBLIGE, PERMIT) and the negation flag of the output equal those of the highlight
 * The checks are conservative on purpose: a legitimate rewrite that drops a modal is blocked. Nothing here logs or returns document text to the user. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { numbers: require('../analysis/numbers.js') } : { numbers: root.FPX.numbers };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.simplifySafeguards = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var PH_RE = /\[[A-Z_]+_\d+\]/g;
  var MONTHS = { january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4, may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
    september: 9, sept: 9, sep: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12 };
  var MON = 'january|february|march|april|may|june|july|august|september|sept|sep|october|november|december|jan|feb|mar|apr|jun|jul|aug|oct|nov|dec';
  var UNIT_WORDS = { day: 'day', days: 'day', week: 'week', weeks: 'week', month: 'month', months: 'month', year: 'year', years: 'year', hour: 'hour', hours: 'hour',
    minute: 'minute', minutes: 'minute', time: 'time', times: 'time', percent: 'percent' };
  var MAG_WORDS = { thousand: 'thousand', thousands: 'thousand', lakh: 'lakh', lakhs: 'lakh', lac: 'lakh', lacs: 'lakh', crore: 'crore', crores: 'crore', million: 'million', millions: 'million', hundred: 'hundred' };
  var UNITS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
    sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  // Function words that may start a sentence in any rewrite. data/common-words.txt (a names stoplist) is added to this list by setCommonWords.
  var FUNCTION_WORDS = ('the a an this that these those it its if you your we our he she they them their there here in on at for to of and or but nor as by with without from into onto upon under over ' +
    'after before during when where while what which who whom whose why how not no yes any all each every some such than then also only other another both either neither more most less least many much few ' +
    'is are was were be been being am do does did has have had will would shall should can could may might must unless until since because so too very just still even once per ' +
    'please note only sometimes usually always never often if').split(/\s+/);
  var common = {};
  function setCommonWords(list) {
    common = {};
    (list || []).forEach(function (w) { var s = String(w).trim().toLowerCase(); if (s) common[s] = true; });
  }
  function blank(m) { return new Array(m.length + 1).join(' '); }
  // ---------- canonical tokens ----------
  function numVal(raw) {
    var s = raw.replace(/,/g, '');
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s.replace(/^0+(?=\d)/, '');
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function validDay(d) { return d >= 1 && d <= 31; }
  // Replaces every date in t by blanks and pushes its canonical token. `orig` is t before any blanking (the same length), used for the capital-May rule.
  function takeDates(t, tokens) {
    function monthOk(name, off, src) { return name.toLowerCase() !== 'may' || src.charAt(off) === 'M'; }
    var rules = [
      { re: /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g, f: function (m) { return validDay(+m[3]) && +m[2] >= 1 && +m[2] <= 12 ? 'D:' + m[1] + '-' + m[2] + '-' + m[3] : null; } },
      { re: /(?<![\d\/.-])(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})(?!\d)/g, f: function (m) { return validDay(+m[1]) && +m[2] >= 1 && +m[2] <= 12 ? 'D:' + m[3] + '-' + pad2(+m[2]) + '-' + pad2(+m[1]) : null; } },
      { re: new RegExp('(?<![A-Za-z\\d])(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(' + MON + ')\\.?,?\\s+(\\d{4})(?!\\d)', 'gi'), mon: 2, f: function (m) { return validDay(+m[1]) ? 'D:' + m[3] + '-' + pad2(MONTHS[m[2].toLowerCase()]) + '-' + pad2(+m[1]) : null; } },
      { re: new RegExp('(?<![A-Za-z])(' + MON + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)', 'gi'), mon: 1, f: function (m) { return validDay(+m[2]) ? 'D:' + m[3] + '-' + pad2(MONTHS[m[1].toLowerCase()]) + '-' + pad2(+m[2]) : null; } },
      { re: new RegExp('(?<![A-Za-z\\d])(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(' + MON + ')(?![A-Za-z])', 'gi'), mon: 2, f: function (m) { return validDay(+m[1]) ? 'D:--' + pad2(MONTHS[m[2].toLowerCase()]) + '-' + pad2(+m[1]) : null; } },
      { re: new RegExp('(?<![A-Za-z])(' + MON + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)', 'gi'), mon: 1, f: function (m) { return validDay(+m[2]) ? 'D:--' + pad2(MONTHS[m[1].toLowerCase()]) + '-' + pad2(+m[2]) : null; } },
      { re: new RegExp('(?<![A-Za-z])(' + MON + ')\\.?,?\\s+(\\d{4})(?!\\d)', 'gi'), mon: 1, f: function (m) { return 'D:' + m[2] + '-' + pad2(MONTHS[m[1].toLowerCase()]); } }
    ];
    var src = t;
    rules.forEach(function (r) {
      var re = new RegExp(r.re.source, r.re.flags);
      var out = '';
      var last = 0;
      var m;
      while ((m = re.exec(t))) {
        if (m[0].length === 0) { re.lastIndex++; continue; }
        var tok = (!r.mon || monthOk(m[r.mon], m.index + m[0].indexOf(m[r.mon]), src)) ? r.f(m) : null;
        if (!tok) continue;
        tokens.push(tok);
        out += t.slice(last, m.index) + blank(m[0]);
        last = m.index + m[0].length;
      }
      t = out + t.slice(last);
    });
    return t;
  }
  var CURRENCY = [
    { re: /(?<![A-Za-z])(?:rs\.?|inr|rupees?)(?![A-Za-z])|\u20B9/gi, cur: 'INR' },
    { re: /\$|(?<![A-Za-z])(?:usd|dollars?)(?![A-Za-z])/gi, cur: 'USD' },
    { re: /\u20AC|(?<![A-Za-z])(?:eur|euros?)(?![A-Za-z])/gi, cur: 'EUR' },
    { re: /\u00A3|(?<![A-Za-z])gbp(?![A-Za-z])/gi, cur: 'GBP' }
  ];
  function takeCurrency(t, tokens) {
    CURRENCY.forEach(function (c) {
      var re = new RegExp(c.re.source, c.re.flags);
      t = t.replace(re, function (m) { tokens.push('C:' + c.cur); return blank(m); });
    });
    return t;
  }
  var ONE_NEXT = { day: 1, days: 1, week: 1, weeks: 1, month: 1, months: 1, year: 1, years: 1, business: 1, working: 1, calendar: 1, time: 1, times: 1, percent: 1, hundred: 1, thousand: 1, lakh: 1, lakhs: 1, crore: 1, crores: 1, million: 1, millions: 1 };
  // Items of a lower-cased string: numbers, words and percent signs, with offsets.
  function items(low) {
    var re = /\d+(?:,\d+)*(?:\.\d+)?|[a-z]+(?:'[a-z]+)?|%/g;
    var out = [];
    var m;
    while ((m = re.exec(low))) {
      var s = m[0];
      out.push({ k: s === '%' ? 'pct' : /^\d/.test(s) ? 'num' : 'word', v: s, start: m.index, end: m.index + s.length });
    }
    return out;
  }
  function isNumWord(w) { return Object.prototype.hasOwnProperty.call(UNITS, w) || w === 'hundred'; }
  function wordsValue(ws) {
    var cur = 0;
    ws.forEach(function (w) { if (w === 'and') return; if (w === 'hundred') cur = (cur || 1) * 100; else cur += UNITS[w]; });
    return cur;
  }
  function gapOk(low, a, b, re) { return re.test(low.slice(a.end, b.start)); }
  function unitAfter(low, its, i) {
    // returns { unit, last } for the unit that follows item i, or null
    var a = its[i];
    var b = its[i + 1];
    if (!b) return null;
    if (b.k === 'pct') return gapOk(low, a, b, /^[\s)]*$/) ? { unit: 'percent', last: i + 1 } : null;
    if (b.k !== 'word' || !gapOk(low, a, b, /^\)?[\s-]{0,2}$/)) return null;
    if (b.v === 'business' || b.v === 'working' || b.v === 'calendar') {
      var c = its[i + 2];
      if (c && c.k === 'word' && /^days?$/.test(c.v) && /^[\s-]+$/.test(low.slice(b.end, c.start))) return { unit: b.v === 'calendar' ? 'day' : 'business day', last: i + 2 };
      return null;
    }
    if (b.v === 'per') {
      var d = its[i + 2];
      if (d && d.k === 'word' && d.v === 'cent' && /^\s+$/.test(low.slice(b.end, d.start))) return { unit: 'percent', last: i + 2 };
      return null;
    }
    if (Object.prototype.hasOwnProperty.call(UNIT_WORDS, b.v)) return { unit: UNIT_WORDS[b.v], last: i + 1 };
    if (Object.prototype.hasOwnProperty.call(MAG_WORDS, b.v)) return { unit: MAG_WORDS[b.v], last: i + 1 };
    return null;
  }
  function takeNumbers(low, tokens) {
    var its = items(low);
    var i = 0;
    while (i < its.length) {
      var it = its[i];
      var val = null;
      var last = i;
      if (it.k === 'num') val = numVal(it.v);
      else if (it.k === 'word' && isNumWord(it.v)) {
        var j = i;
        while (j + 1 < its.length) {
          var nx = its[j + 1];
          var gap = low.slice(its[j].end, nx.start);
          if (nx.k !== 'word' || !/^[\s-]+$/.test(gap)) break;
          if (isNumWord(nx.v)) { j++; continue; }
          if (nx.v === 'and' && its[j].v === 'hundred' && its[j + 2] && its[j + 2].k === 'word' && isNumWord(its[j + 2].v) && /^[\s-]+$/.test(low.slice(nx.end, its[j + 2].start))) { j += 2; continue; }
          break;
        }
        var ws = its.slice(i, j + 1).map(function (x) { return x.v; });
        if (ws.length === 1 && ws[0] === 'one') {
          var after = its[i + 1];
          if (!(after && after.k === 'word' && Object.prototype.hasOwnProperty.call(ONE_NEXT, after.v) && /^\s+$/.test(low.slice(it.end, after.start)))) { i++; continue; }
        }
        // Words that are not a well-formed number (for example "ten one") are still counted word by word by the same value rule.
        val = String(wordsValue(ws));
        last = j;
      } else if (it.k === 'word' && Object.prototype.hasOwnProperty.call(MAG_WORDS, it.v)) { tokens.push('M:' + MAG_WORDS[it.v]); i++; continue; }
      else { i++; continue; }
      var u = unitAfter(low, its, last);
      if (u) { tokens.push('Q:' + val + ':' + u.unit); i = u.last + 1; } else { tokens.push('N:' + val); i = last + 1; }
    }
  }
  function extractTokens(text) {
    var tokens = [];
    var t = String(text).replace(/[\u2018\u2019]/g, "'");
    t = t.replace(PH_RE, function (m) { tokens.push('PH:' + m); return blank(m); });
    t = takeDates(t, tokens);
    t = takeCurrency(t, tokens);
    takeNumbers(t.toLowerCase(), tokens);
    deps.numbers.extractAll(String(text)).forEach(function (r) {
      if (r.kind === 'money' && r.value !== null) tokens.push('E:money:' + r.value);
      else if (r.kind === 'percent') tokens.push('E:percent:' + r.bps);
      else if (r.kind === 'duration') tokens.push('E:duration:' + r.value + ':' + r.unit);
      else if (r.kind === 'multiple') tokens.push('E:multiple:' + r.value + ':' + r.base);
      else if (r.kind === 'date' && r.y && r.m && r.d) tokens.push('D:' + r.y + '-' + pad2(r.m) + '-' + pad2(r.d));
    });
    var seen = {};
    return tokens.filter(function (x) { if (seen[x]) return false; seen[x] = true; return true; }).sort();
  }
  // A number that is paired with a unit is carried by its Q token; a bare N of the same value ("thirty (30) days") is not required separately.
  function requiredOf(tokens) {
    var q = {};
    tokens.forEach(function (x) { var m = /^Q:([^:]+):/.exec(x); if (m) q[m[1]] = true; });
    return tokens.filter(function (x) { var m = /^N:(.+)$/.exec(x); return !(m && q[m[1]]); });
  }
  function availableOf(tokens) {
    var s = {};
    tokens.forEach(function (x) { s[x] = true; var m = /^Q:([^:]+):/.exec(x); if (m) s['N:' + m[1]] = true; });
    return s;
  }
  // Item 1. Returns { ok, missing: [token] }.
  function checkPreservation(highlight, output) {
    var have = availableOf(extractTokens(output));
    var missing = requiredOf(extractTokens(highlight)).filter(function (x) { return !have[x]; });
    return { ok: missing.length === 0, missing: missing };
  }
  // Item 2, numbers: nothing numeric in the output that is not in the highlight. Returns { ok, extra: [token] }.
  function checkNewNumbers(highlight, output) {
    var have = availableOf(extractTokens(highlight));
    var extra = extractTokens(output).filter(function (x) { return !have[x]; });
    return { ok: extra.length === 0, extra: extra };
  }
  // ---------- capitalised, ALL-CAPS and quoted terms ----------
  var SENT_START = /(?:^\s*|[.!?]["')\]\u201D]*\s+|\n\s*|^\s*(?:[-*\u2022]|\(?[A-Za-z0-9]{1,3}[.)])\s+)$/;
  function wordsOf(text) {
    var out = [];
    (String(text).toLowerCase().match(/[a-z][a-z0-9-]*/g) || []).forEach(function (w) { out.push(w); });
    return out;
  }
  function capWordsOf(text) {
    var out = [];
    (String(text).match(/[A-Z][A-Za-z0-9-]*/g) || []).forEach(function (w) { out.push(w.toLowerCase()); });
    return out;
  }
  // allowed: { highlight, defined: [{term, definition}], glossary: [{term}], clause }. Returns { words: set, text: lower-cased reference text }.
  function allowedSet(a) {
    var words = {};
    var texts = [a.highlight || ''];
    wordsOf(a.highlight).forEach(function (w) { words[w] = true; });
    (a.defined || []).forEach(function (d) { wordsOf(d.term + ' ' + d.definition).forEach(function (w) { words[w] = true; }); texts.push(d.term, d.definition); });
    (a.glossary || []).forEach(function (g) { wordsOf(g.term).forEach(function (w) { words[w] = true; }); texts.push(g.term); });
    capWordsOf(a.clause || '').forEach(function (w) { words[w] = true; });
    texts.push(a.clause || '');
    return { words: words, text: texts.join('\n').toLowerCase().replace(/\s+/g, ' ') };
  }
  function inSet(set, w) { var l = w.toLowerCase(); return !!(set[l] || set[l.replace(/s$/, '')] || set[l + 's']); }
  // Output text with placeholders, dates and currency words removed (they are covered by the number tokens).
  function plainOf(output) {
    var t = String(output).replace(/[\u2018\u2019]/g, "'").replace(PH_RE, blank);
    t = takeDates(t, []);
    return takeCurrency(t, []);
  }
  // Returns { ok, extra: [kind] } where kind is 'capitalised', 'allcaps' or 'quoted' (never the text itself).
  function checkNewTerms(output, allowed) {
    var al = allowedSet(allowed);
    var t = plainOf(output);
    var extra = [];
    var re = /[A-Za-z][A-Za-z0-9]*/g;
    var m;
    while ((m = re.exec(t))) {
      var w = m[0];
      if (w.length < 2) continue;
      var prev = t.slice(0, m.index);
      if (/^[A-Z]{2,}$/.test(w)) { if (!inSet(al.words, w)) extra.push('allcaps'); continue; }
      if (!/^[A-Z][a-z]/.test(w)) continue;
      var initial = SENT_START.test(prev);
      if (initial && (common[w.toLowerCase()] || FUNCTION_WORDS.indexOf(w.toLowerCase()) >= 0)) continue;
      if (!inSet(al.words, w)) extra.push('capitalised');
    }
    var qre = /"([^"]{1,80})"|\u201C([^\u201D]{1,80})\u201D/g;
    while ((m = qre.exec(t))) {
      var q = (m[1] || m[2]).toLowerCase().replace(/\s+/g, ' ').trim();
      if (q && al.text.indexOf(q) < 0) extra.push('quoted');
    }
    return { ok: extra.length === 0, extra: extra };
  }
  // ---------- obligation and negation ----------
  var LEXICON = [
    ['PROHIBIT', ['may not', 'shall not', 'must not', 'will not', 'cannot', 'can not', "can't", "won't", "shan't", 'is not permitted to', 'are not permitted to', 'not allowed to',
      'is prohibited', 'are prohibited', 'prohibited from', 'must never', 'agrees not to']],
    ['OBLIGE', ['shall', 'must', 'will', 'agrees to', 'has to', 'have to', 'needs to', 'need to', 'is required to', 'are required to', 'required to', 'obliged to', 'obligated to']],
    ['PERMIT', ['may', 'can', 'is entitled to', 'are entitled to', 'is permitted to', 'are permitted to', 'allowed to', 'has the right to']]
  ];
  var PHRASES = [];
  LEXICON.forEach(function (g) {
    g[1].forEach(function (p) {
      var body = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
      PHRASES.push({ cls: g[0], phrase: p, src: '(?<![a-z\'])' + body + '(?![a-z])' });
    });
  });
  PHRASES.sort(function (a, b) { return b.phrase.length - a.phrase.length; });
  var NEGATION = /(?<![a-z'])(?:not|no|never|neither|nor|without|cannot|unless)(?![a-z'])|[a-z]n't(?![a-z])/;
  var DAY_OR_YEAR = /^\s+(?:(?:[1-9]|[12]\d|3[01])(?!\d)|\d{4}(?!\d))/;
  // Returns { classes: sorted array of PROHIBIT/OBLIGE/PERMIT, negation: boolean }.
  function modals(text) {
    var t = String(text).replace(PH_RE, blank).replace(/[\u2018\u2019]/g, "'");
    var low = t.toLowerCase();
    var neg = NEGATION.test(low);
    var found = {};
    PHRASES.forEach(function (p) {
      low = low.replace(new RegExp(p.src, 'g'), function (m, off) {
        if (p.phrase === 'may' && t.charAt(off) === 'M' && DAY_OR_YEAR.test(t.slice(off + m.length))) return blank(m);
        found[p.cls] = true;
        return blank(m);
      });
    });
    return { classes: Object.keys(found).sort(), negation: neg };
  }
  function checkObligation(highlight, output) {
    var h = modals(highlight);
    var o = modals(output);
    var ok = h.classes.join(',') === o.classes.join(',') && h.negation === o.negation;
    return { ok: ok, highlight: h, output: o };
  }
  // All three checks in the fixed order. ctx: { highlight, output, defined, glossary, clause }.
  // Returns { ok: true } or { ok: false, reason: 'number' | 'new_term' | 'obligation_negation' }.
  function check(ctx) {
    if (!checkPreservation(ctx.highlight, ctx.output).ok || !checkNewNumbers(ctx.highlight, ctx.output).ok) return { ok: false, reason: 'number' };
    if (!checkNewTerms(ctx.output, ctx).ok) return { ok: false, reason: 'new_term' };
    if (!checkObligation(ctx.highlight, ctx.output).ok) return { ok: false, reason: 'obligation_negation' };
    return { ok: true };
  }
  return { check: check, extractTokens: extractTokens, checkPreservation: checkPreservation, checkNewNumbers: checkNewNumbers, checkNewTerms: checkNewTerms, checkObligation: checkObligation,
    modals: modals, setCommonWords: setCommonWords, LEXICON: LEXICON, FUNCTION_WORDS: FUNCTION_WORDS };
});
