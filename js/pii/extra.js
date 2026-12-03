/* Heuristic personal-detail detection: NAME, ADDRESS, DOB, ID_NUMBER (design 6.1 step 2). Pure.
 * detect() returns candidate spans { type, start, end, source:'auto', reason, key } on the text given.
 * Name propagation is a separate step (propagateNames) run after overlap resolution. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { dates: require('../core/dates.js') } : { dates: root.FPX.dates };
  var api = factory(deps);
  if (isNode) {
    module.exports = api;
    try {
      var fs = require('fs');
      var path = require('path');
      api.setStopWords(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'common-words.txt'), 'utf8').split(/\r?\n/));
    } catch (e) { /* the browser app calls setStopWords with the fetched file */ }
  } else { root.FPX = root.FPX || {}; root.FPX.extra = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var DENY = ['limited', 'ltd', 'pvt', 'private', 'bank', 'insurance', 'company', 'services', 'technologies', 'corporation',
    'inc', 'llp', 'india', 'agreement', 'policy',
    // role and filler words that are never a person's name
    'tenant', 'landlord', 'lessor', 'lessee', 'licensor', 'licensee', 'borrower', 'lender', 'employer', 'employee', 'party',
    'parties', 'customer', 'vendor', 'client', 'contractor', 'consultant', 'freelancer', 'the', 'this', 'that', 'such',
    'each', 'both', 'any', 'all', 'said', 'date', 'page', 'name', 'signature', 'witness'];
  var denySet = {};
  DENY.forEach(function (w) { denySet[w] = true; });
  var stop = {};
  function setStopWords(list) {
    stop = {};
    Array.prototype.forEach.call(list || [], function (w) { w = String(w).trim().toLowerCase(); if (w) stop[w] = true; });
  }
  function inStop(w) { return stop[String(w).toLowerCase()] === true; }

  var TOK = "(?:[A-Z][a-z]+(?:['\\u2019][A-Z]?[a-z]+|-[A-Z][a-z]+)?|[A-Z]\\.)";
  var NAME_VAL = TOK + '(?:[ \\t]+' + TOK + '){0,3}';
  var HONOR = '(?:Mr|Mrs|Ms|Miss|Shri|Smt|Sri|Dr|Prof|Mx)';
  var NAME_LABELS = '(?<!(?:Company|Business|Firm|Project|Product|Brand|Trade|Entity|Bank|Plan|Scheme|File|Document|Property)[ \\t])Name|Employee Name|Tenant|Lessee|Landlord|Lessor|Licensor|Licensee|Borrower|Co-borrower|Applicant|Policyholder|Insured|Proposer|Nominee|Cardholder|Customer|Recipient|Disclosing Party|Receiving Party|Freelancer|Consultant';
  var ID_LABELS = 'Passport(?:[ \\t]+(?:No|Number)\\.?)?|Driving[ \\t]+Licen[cs]e(?:[ \\t]+(?:No|Number)\\.?)?|DL[ \\t]+No\\.?|Voter[ \\t]+ID|EPIC|Employee[ \\t]+ID|Emp[ \\t]+ID|Employee[ \\t]+Code|Customer[ \\t]+ID|CIF|Policy(?:[ \\t]+(?:No|Number)\\.?)?|Loan[ \\t]+Account(?:[ \\t]+(?:No|Number)\\.?)?|Account[ \\t]+ID|Reference[ \\t]+No\\.?|Agreement[ \\t]+No\\.?|Member[ \\t]+ID';
  var ADDR_LABELS = 'Permanent Address|Correspondence Address|Address of the (?:Premises|Property|Flat|Licensee|Licensor|Tenant|Landlord|Lessee|Lessor|Owner|Occupant|Borrower|Employee)|Premises Address|Site Address|Address|Residing at|R\\/o|Resident of|Premises situated at';
  var DOB_LABELS = 'Date of Birth|D\\.O\\.B\\.?|DOB|Born on|Born';
  var ADDR_LEAD = /^(?:(?:Permanent|Correspondence)[ \t]+)?(?:Address of the (?:Premises|Property|Flat|Licensee|Licensor|Tenant|Landlord|Lessee|Lessor|Owner|Occupant|Borrower|Employee)|Premises Address|Site Address|Address|Residing at|R\/o|Resident of|Premises situated at)[ \t]*[:\-]?[ \t]*/i;
  var PIN_RE = /(?<![\d,.])[1-9]\d{5}(?![\d,]\d)(?!\d)/g;

  function collapse(s) { return String(s).toLowerCase().replace(/\s+/g, ' ').trim(); }
  // Normalised value used to give the same value the same placeholder.
  function keyFor(type, value) {
    var v = String(value);
    if (type === 'AADHAAR' || type === 'BANK_ACCOUNT' || type === 'CARD') return type + ':' + v.replace(/\D/g, '');
    if (type === 'PHONE') {
      var d = v.replace(/\D/g, '');
      if (d.length === 12 && d.slice(0, 2) === '91') d = d.slice(2);
      else if (d.length === 11 && d.charAt(0) === '0') d = d.slice(1);
      return type + ':' + d;
    }
    if (type === 'PAN' || type === 'IFSC' || type === 'GSTIN' || type === 'EMAIL' || type === 'UPI') return type + ':' + v.replace(/\s+/g, '').toLowerCase();
    if (type === 'ID_NUMBER') return type + ':' + v.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    if (type === 'DOB') {
      var ds = deps.dates.parseDates(v);
      if (ds.length) return type + ':' + ds[0].y + '-' + ds[0].m + '-' + ds[0].d;
    }
    return type + ':' + collapse(v);
  }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function sticky(src, flags) { return new RegExp(src, 'y' + (flags || '')); }
  function lineStartOf(text, i) { var k = text.lastIndexOf('\n', i - 1); return k < 0 ? 0 : k + 1; }
  function lineEndOf(text, i) { var k = text.indexOf('\n', i); return k < 0 ? text.length : k; }

  // Finds label occurrences and the value that follows on the same line (after ":" or "-") or on the
  // next line (label line is only the label and a colon). valueSrc is matched case-sensitively.
  function labelValues(text, labelSrc, valueSrc, optionalSep) {
    var out = [];
    var re = new RegExp('(?<![A-Za-z])(?:' + labelSrc + ')', 'gi');
    var sepSame = sticky('[ \\t]*[:\\-\\u2013][ \\t]*');
    var sepOpt = sticky('[ \\t]*[:\\-#]?[ \\t]*');
    var sepNext = sticky('[ \\t]*:[ \\t]*\\r?\\n[ \\t]*');
    var val = sticky(valueSrc);
    var m;
    while ((m = re.exec(text))) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      var after = m.index + m[0].length;
      var positions = [];
      sepSame.lastIndex = after;
      if (sepSame.test(text)) positions.push(sepSame.lastIndex);
      if (optionalSep) { sepOpt.lastIndex = after; if (sepOpt.test(text)) positions.push(sepOpt.lastIndex); }
      var ls = lineStartOf(text, m.index);
      if (/^[ \t]*(?:[A-Za-z][A-Za-z-]*[ \t]+){0,3}$/.test(text.slice(ls, m.index))) {
        sepNext.lastIndex = after;
        if (sepNext.test(text)) positions.push(sepNext.lastIndex);
      }
      var vm = null;
      var pos = -1;
      for (var q = 0; q < positions.length && !vm; q++) {
        val.lastIndex = positions[q];
        vm = val.exec(text);
        if (vm && vm[0].length) pos = positions[q]; else vm = null;
      }      if (vm && vm[0].length) out.push({ start: pos, end: pos + vm[0].length, labelStart: m.index, labelEnd: after });
    }
    return out;
  }

  function nameOk(value) {
    var toks = value.split(/[ \t]+/);
    var long = false;
    for (var i = 0; i < toks.length; i++) {
      var t = toks[i].replace(/\.$/, '').toLowerCase();
      if (denySet[t]) return false;
      if (t.replace(/[^a-z]/g, '').length >= 2) long = true;
    }
    return long;
  }
  function pushName(out, text, s, e, reason) {
    var v = text.slice(s, e);
    if (!nameOk(v)) return;
    out.push({ type: 'NAME', start: s, end: e, source: 'auto', reason: reason, key: keyFor('NAME', v) });
  }

  function detectNames(text, out) {
    var m;
    var r1 = new RegExp('(?<![A-Za-z])' + HONOR + '\\b\\.?[ \\t]+(' + NAME_VAL + ')', 'g');
    while ((m = r1.exec(text))) {
      var s1 = m.index + m[0].length - m[1].length;
      pushName(out, text, s1, m.index + m[0].length, 'honorific');
    }
    labelValues(text, NAME_LABELS, NAME_VAL, false).forEach(function (v) { pushName(out, text, v.start, v.end, 'label'); });
    var r3 = new RegExp('(?<![A-Za-z])(?:S\\/o|D\\/o|W\\/o|C\\/o|son of|daughter of|wife of)[ \\t]*:?[ \\t]*(?:(?:Mr|Mrs|Ms|Shri|Smt|Sri|Late|Dr)\\.?[ \\t]+)?(' + NAME_VAL + ')', 'gi');
    var r3v = sticky(NAME_VAL);
    while ((m = r3.exec(text))) {
      // r3 is case-insensitive for the marker; re-check the value case-sensitively.
      var vs = m.index + m[0].length - m[1].length;
      r3v.lastIndex = vs;
      var vm = r3v.exec(text);
      if (vm) pushName(out, text, vs, vs + vm[0].length, 'relation');
    }
    var r4 = new RegExp('(?:\\bbetween|\\band)[ \\t\\n]+(?:' + HONOR + '\\.?[ \\t]+)?(' + NAME_VAL + ')', 'g');
    while ((m = r4.exec(text))) {
      var e4 = m.index + m[0].length;
      var s4 = e4 - m[1].length;
      var tail = text.slice(e4, e4 + 250);
      var byAnd = /by and between[ \t\n]+$/i.test(text.slice(Math.max(0, m.index - 12), m.index + m[0].length - m[1].length));
      if (/\(\s*hereinafter/i.test(tail) || byAnd) pushName(out, text, s4, e4, 'party');
    }
    var r5 = new RegExp('Signed by[ \\t]*:?[ \\t]*(' + NAME_VAL + ')', 'g');
    while ((m = r5.exec(text))) pushName(out, text, m.index + m[0].length - m[1].length, m.index + m[0].length, 'signature');
    var r6 = new RegExp('Yours (?:sincerely|faithfully|truly),?[ \\t]*\\n[ \\t]*\\n?[ \\t]*(' + NAME_VAL + ')', 'g');
    while ((m = r6.exec(text))) pushName(out, text, m.index + m[0].length - m[1].length, m.index + m[0].length, 'signature');
  }

  function detectDob(text, out) {
    var re = new RegExp('(?<![A-Za-z])(?:' + DOB_LABELS + ')(?![A-Za-z])', 'gi');
    var m;
    while ((m = re.exec(text))) {
      var from = m.index + m[0].length;
      var win = text.slice(from, from + 40);
      var ds = deps.dates.parseDates(win);
      if (ds.length) {
        var s = from + ds[0].start;
        var e = from + ds[0].end;
        out.push({ type: 'DOB', start: s, end: e, source: 'auto', reason: 'dob-label', key: keyFor('DOB', text.slice(s, e)) });
      }
    }
  }

  function detectIds(text, out) {
    var src = '[A-Za-z0-9][A-Za-z0-9\\/\\-]{4,23}';
    labelValues(text, ID_LABELS, src, true).forEach(function (v) {
      var raw = text.slice(v.start, v.end).replace(/[\/-]+$/, '');
      var alnum = raw.replace(/[^A-Za-z0-9]/g, '');
      var digits = raw.replace(/\D/g, '').length;
      if (alnum.length < 6 || alnum.length > 20 || digits < 3) return;
      out.push({ type: 'ID_NUMBER', start: v.start, end: v.start + raw.length, source: 'auto', reason: 'id-label', key: keyFor('ID_NUMBER', raw) });
    });
  }

  function pinIsPlausible(text, s, e) {
    var before = text.slice(Math.max(0, s - 30), s);
    if (/(?:Rs\.?|INR|Rupees?|\u20B9)\s*$/i.test(before)) return false;
    var after = text.slice(e, e + 12);
    if (/^\s*(?:%|per\s*cent|percent|months?|days?|years?|weeks?|\/-)/i.test(after)) return false;
    if (/(?:PIN(?:\s*code)?|Pincode)\W{0,3}$/i.test(before)) return true;
    if (/,\s*$/.test(before)) return true;
    if (/[A-Z][a-z]+\s+$/.test(before)) {
      var ls = lineStartOf(text, s);
      return text.slice(Math.max(ls, s - 80), s).indexOf(',') >= 0;
    }
    return false;
  }
  function firstPinIn(text, s, e) {
    PIN_RE.lastIndex = s;
    var m;
    while ((m = PIN_RE.exec(text)) && m.index < e) {
      if (m.index + 6 <= e && pinIsPlausible(text, m.index, m.index + 6)) return m.index + 6;
    }
    return -1;
  }
  function detectAddress(text, out, prot) {
    var m;
    var starts = labelValues(text, ADDR_LABELS, '[^\\n]+', false).map(function (v) { return v.start; });
    var fh = new RegExp('(?<![A-Za-z])(?:Flat|House)[ \\t]+No\\b', 'gi');
    while ((m = fh.exec(text))) starts.push(m.index);
    // A unit-style address with no label and no PIN code: Flat 201, Maple Court, Wakad, Pune
    var st = /(?<![A-Za-z])(?:Flat|Plot|House|Shop|Unit|Door|Room)[ \t]*(?:No\.?|Number|#)?[ \t]*[A-Z]?\d[\w\-\/]*(?:[ \t]*,[ \t]*[A-Z0-9][^,.\n;()]{2,40}){2,6}/g;
    while ((m = st.exec(text))) starts.push(m.index);
    starts.forEach(function (s) {
      var eol = lineEndOf(text, s);
      var end = Math.min(eol, s + 240);
      var dot = /\.[ \t]+[A-Z]/g;
      dot.lastIndex = s;
      var dm = dot.exec(text);
      if (dm && dm.index < end) end = dm.index;
      for (var i = 0; i < prot.length; i++) {
        if (prot[i].start > s && prot[i].start < end) { end = prot[i].start; break; }
        if (prot[i].start <= s && prot[i].end > s) { end = s; break; }
      }
      var pinEnd = firstPinIn(text, s, end);
      if (pinEnd > 0) end = pinEnd;
      while (end > s && /[\s,;:\-]/.test(text.charAt(end - 1))) end--;
      if (end - s >= 3) out.push({ type: 'ADDRESS', start: s, end: end, source: 'auto', reason: 'address-label', key: keyFor('ADDRESS', text.slice(s, end)) });
    });
    // (b) a line containing a PIN code extends to the start of its sentence or line.
    PIN_RE.lastIndex = 0;
    while ((m = PIN_RE.exec(text))) {
      var ps = m.index;
      var pe = ps + 6;
      if (!pinIsPlausible(text, ps, pe)) continue;
      var ls = lineStartOf(text, ps);
      var s = ls;
      var seg = text.slice(ls, ps);
      var sb = /[.!?][ \t]+(?=[A-Z])/g;
      var last = -1;
      var mm;
      while ((mm = sb.exec(seg))) last = mm.index + mm[0].length;
      if (last >= 0) s = ls + last;
      if (pe - s > 240) {
        s = pe - 240;
        var sp = text.indexOf(' ', s);
        if (sp >= 0 && sp < ps) s = sp + 1;
      }
      while (s < pe && /\s/.test(text.charAt(s))) s++;
      var lead = ADDR_LEAD.exec(text.slice(s, pe));
      if (lead) s += lead[0].length;
      if (pe - s >= 3) out.push({ type: 'ADDRESS', start: s, end: pe, source: 'auto', reason: 'pin-code', key: keyFor('ADDRESS', text.slice(s, pe)) });
    }
  }

  function detect(text, opts) {
    var prot = (opts && opts.protectedSpans) || [];
    var out = [];
    detectNames(text, out);
    detectAddress(text, out, prot);
    detectDob(text, out);
    detectIds(text, out);
    splitNameFromAddress(text, out);
    return out;
  }
  // A PIN-code address that runs back to the sentence start can swallow "Mr. Name, residing at ...". When a name found in the same run lies
  // wholly before the last "residing at" style marker, the address starts after the marker so the name keeps its own token.
  var ADDR_MARK = /(?:,\s*|\s)(?:residing|resident|living|domiciled|situated|located)\b[^,\n]{0,20}\bat\s+|\bR\/o\s+|\bresident of\s+/gi;
  function splitNameFromAddress(text, out) {
    out.forEach(function (a) {
      if (a.type !== 'ADDRESS' || a.reason !== 'pin-code') return;
      var seg = text.slice(a.start, a.end);
      var cut = -1;
      var m;
      ADDR_MARK.lastIndex = 0;
      while ((m = ADDR_MARK.exec(seg))) cut = m.index + m[0].length;
      if (cut < 0) return;
      var at = a.start + cut;
      var named = out.some(function (n) { return n.type === 'NAME' && n.start >= a.start && n.end <= at; });
      if (!named || a.end - at < 3) return;
      a.start = at;
      a.key = keyFor('ADDRESS', text.slice(a.start, a.end));
    });
  }

  // Other occurrences of accepted names (same key). spans: all current spans (any type) for overlap checks.
  function propagateNames(text, spans) {
    var byKey = {};
    var order = [];
    spans.forEach(function (sp) {
      if (sp.type !== 'NAME' || sp.active === false) return;
      if (!byKey[sp.key]) { byKey[sp.key] = text.slice(sp.start, sp.end); order.push(sp.key); }
    });
    var taken = spans.map(function (s) { return [s.start, s.end]; });
    var added = [];
    function free(s, e) {
      for (var i = 0; i < taken.length; i++) if (s < taken[i][1] && e > taken[i][0]) return false;
      return true;
    }
    function scan(variant, key, minLen) {
      if (variant.length < minLen) return;
      var re = new RegExp('(?<![\\p{L}\\p{N}])' + esc(variant).replace(/\s+/g, '\\s+') + '(?![\\p{L}\\p{N}])', 'giu');
      var m;
      while ((m = re.exec(text))) {
        var s = m.index;
        var e = s + m[0].length;
        if (!free(s, e)) continue;
        taken.push([s, e]);
        added.push({ type: 'NAME', start: s, end: e, source: 'auto', reason: 'propagated', key: key });
      }
    }
    var variants = [];
    order.forEach(function (key) {
      var full = byKey[key];
      variants.push({ v: full, key: key, min: 3, len: full.length });
      var toks = full.split(/\s+/);
      if (toks.length > 1) {
        toks.forEach(function (t) {
          if (/^[A-Za-z][A-Za-z'\u2019-]*$/.test(t) && t.length >= 4 && !inStop(t)) variants.push({ v: t, key: key, min: 4, len: t.length });
        });
      }
    });
    variants.sort(function (a, b) { return b.len - a.len; });
    variants.forEach(function (x) { scan(x.v, x.key, x.min); });
    return added;
  }
  return { detect: detect, propagateNames: propagateNames, keyFor: keyFor, setStopWords: setStopWords, inStop: inStop,
    HEURISTIC_TYPES: ['NAME', 'ADDRESS', 'DOB', 'ID_NUMBER'], DENY: DENY.slice() };
});