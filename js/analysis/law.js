/* Indian-law notes (addendum 21.11). A short curated list of well-established Indian-law points, each with an exact citation, a quote from the
 * source, the source URL and the date it was checked. A note reads "may conflict with X - check with a lawyer"; it is never a legal conclusion.
 * Deterministic: item findings, missing items and bounded regex patterns over the redacted clauses. No network. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.law = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var HOSTS = ['www.indiacode.nic.in', 'indiacode.nic.in', 'www.rbi.org.in', 'rbidocs.rbi.org.in', 'legislative.gov.in', 'www.legislative.gov.in', 'egazette.gov.in', 'mohua.gov.in'];
  var REQUIRED = ['id', 'title', 'appliesTo', 'trigger', 'instrument', 'provision', 'issuer', 'issuedOn', 'sourceUrl', 'checkedOn', 'excerpt', 'note', 'caveat', 'question'];
  var TYPES = ['rental', 'employment', 'loan', 'card_emi', 'insurance', 'nda', 'tos', 'vendor'];
  var CONCLUSIVE = /\b(is|are) (illegal|unlawful|void|invalid)\b|\bviolates?\b|\bbreaks? the law\b|\bunlawful\b|\billegal\b/i;
  var ISO = /^\d{4}-\d{2}-\d{2}$/;
  var SUFFIX = ' - check with a lawyer.';
  function str(x) { return typeof x === 'string' && x.trim().length > 0; }
  function hostOf(url) { var m = /^https:\/\/([^\/?#]+)(?:[\/?#]|$)/.exec(url || ''); return m ? m[1].toLowerCase() : null; }
  function validDate(s, today) {
    if (!ISO.test(s || '')) return false;
    var p = s.split('-').map(Number);
    var d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    if (d.getUTCFullYear() !== p[0] || d.getUTCMonth() !== p[1] - 1 || d.getUTCDate() !== p[2]) return false;
    return !today || s <= today;
  }
  // Problems of one entry as plain strings ([] when the entry is fine). opts: { itemIds: Set-like object of known item ids, today: 'YYYY-MM-DD' }.
  function problems(e, opts) {
    var o = opts || {};
    var out = [];
    var id = e && e.id ? e.id : '(no id)';
    function bad(msg) { out.push(id + ': ' + msg); }
    if (!e || typeof e !== 'object') return [id + ': not an object'];
    REQUIRED.forEach(function (k) { if (e[k] === undefined || e[k] === null || e[k] === '') bad('missing ' + k); });
    if (!str(e.sourceUrl)) bad('no source URL');
    else {
      var h = hostOf(e.sourceUrl);
      if (!h || HOSTS.indexOf(h) < 0) bad('source URL is not https on an allowed host');
    }
    if (e.archiveUrl !== undefined) {
      if (!/^https?:\/\/web\.archive\.org\//.test(e.archiveUrl) || e.archiveUrl.indexOf(String(e.sourceUrl).replace(/^https?:\/\//, '')) < 0) bad('archive URL must be on web.archive.org and contain the source URL');
    }
    if (!str(e.checkedOn)) bad('no date checked');
    else if (!validDate(e.checkedOn, o.today)) bad('date checked is not a valid past ISO date');
    if (!str(e.instrument) || !str(e.provision)) bad('no exact citation (instrument and provision)');
    if (!Array.isArray(e.appliesTo) || !e.appliesTo.length || e.appliesTo.some(function (t) { return TYPES.indexOf(t) < 0; })) bad('appliesTo must list known document types');
    if (str(e.excerpt) && (e.excerpt.length < 20 || e.excerpt.length > 300)) bad('excerpt must be 20 to 300 characters');
    if (str(e.note)) {
      if (!/\bmay conflict with\b/.test(e.note)) bad('note must say "may conflict with"');
      if (CONCLUSIVE.test(e.note)) bad('note reads as a legal conclusion');
    }
    if (str(e.caveat) && !/check with a lawyer/i.test(e.caveat)) bad('caveat must say "Check with a lawyer"');
    var t = e.trigger;
    if (!t || typeof t !== 'object') bad('no trigger');
    else {
      if (!(t.itemsFound || t.itemsMissing || t.patterns)) bad('trigger has no source');
      ['itemsFound', 'itemsMissing', 'patterns', 'excludePatterns'].forEach(function (k) {
        if (t[k] !== undefined && (!Array.isArray(t[k]) || !t[k].every(str))) bad('trigger.' + k + ' must be a list of strings');
      });
      (t.patterns || []).concat(t.excludePatterns || []).forEach(function (p) { try { new RegExp(p, 'i'); } catch (err) { bad('trigger pattern does not compile'); } });
      if (o.itemIds) (t.itemsFound || []).concat(t.itemsMissing || []).forEach(function (i) { if (!o.itemIds[i]) bad('trigger names an unknown item id: ' + i); });
    }
    return out;
  }
  // Throws on the first invalid entry. Returns compiled data: { entries: [{ entry, patterns, exclude }], byId }.
  function validate(d, opts) {
    if (!d || !Array.isArray(d.entries) || !d.entries.length) throw new Error('law list has no entries');
    var seen = {};
    var all = [];
    d.entries.forEach(function (e) {
      if (e && seen[e.id]) all.push((e.id) + ': duplicate id');
      if (e) seen[e.id] = true;
      problems(e, opts).forEach(function (p) { all.push(p); });
    });
    if (all.length) throw new Error('law list invalid: ' + all.join('; '));
    var byId = {};
    var entries = d.entries.map(function (e) {
      var c = { entry: e, patterns: ((e.trigger.patterns) || []).map(function (p) { return new RegExp(p, 'i'); }), exclude: ((e.trigger.excludePatterns) || []).map(function (p) { return new RegExp(p, 'i'); }) };
      byId[e.id] = c;
      return c;
    });
    return { entries: entries, byId: byId };
  }
  function clauseOf(res, span) {
    var cl = res.clauses || [];
    for (var i = 0; i < cl.length; i++) if (span.start >= cl[i].start && span.end <= cl[i].end) return cl[i];
    return null;
  }
  function excluded(c, text) { return c.exclude.some(function (re) { return re.test(text); }); }
  function carries(f, req) {
    if (!req) return true;
    var nk = req.numberKeys || [];
    if ((f.numbers || []).some(function (n) { return nk.indexOf(n.key) >= 0; })) return true;
    var facts = req.facts || {};
    return Object.keys(facts).some(function (k) { return f.facts && Object.prototype.hasOwnProperty.call(f.facts, k) && f.facts[k] === facts[k]; });
  }
  // Fires each entry at most once: the first source in document order is linked. res: pipeline result. data: validate() output.
  function analyse(res, data) {
    var out = { status: 'none', notes: [] };
    if (!res || res.needsTypePick || !res.docType || !res.text || !data) return out;
    var type = res.docType.type;
    var findings = (res.findings || []).slice().sort(function (a, b) { return a.span.start - b.span.start; });
    var missing = (res.missing && res.missing.items) || [];
    data.entries.forEach(function (c) {
      var e = c.entry;
      if (e.appliesTo.indexOf(type) < 0) return;
      var t = e.trigger;
      var hit = null;
      if (t.itemsFound) {
        for (var i = 0; i < findings.length && !hit; i++) {
          var f = findings[i];
          if (t.itemsFound.indexOf(f.itemId) < 0) continue;
          var cl = clauseOf(res, f.span);
          var ctext = cl ? res.text.slice(cl.start, cl.end) : res.text.slice(f.span.start, f.span.end);
          if (excluded(c, ctext)) continue;
          if (!carries(f, t.requireAnyOf)) continue;
          hit = { source: 'found', itemId: f.itemId, findingId: f.id, span: { start: f.span.start, end: f.span.end } };
        }
      }
      if (!hit && t.itemsMissing) {
        for (var j = 0; j < missing.length && !hit; j++) {
          if (t.itemsMissing.indexOf(missing[j].itemId) >= 0) hit = { source: 'missing', itemId: missing[j].itemId, findingId: null, span: null };
        }
      }
      if (!hit && c.patterns.length) {
        var cls = res.clauses || [];
        for (var k = 0; k < cls.length && !hit; k++) {
          var txt = res.text.slice(cls[k].start, cls[k].end);
          if (excluded(c, txt)) continue;
          if (c.patterns.some(function (re) { return re.test(txt); })) hit = { source: 'pattern', itemId: null, findingId: null, span: { start: cls[k].start, end: cls[k].end } };
        }
      }
      if (!hit) return;
      out.notes.push({ id: e.id, title: e.title, instrument: e.instrument, provision: e.provision, issuer: e.issuer, issuedOn: e.issuedOn,
        sourceUrl: e.sourceUrl, archiveUrl: e.archiveUrl || null, checkedOn: e.checkedOn, excerpt: e.excerpt, text: e.note + SUFFIX, question: e.question,
        source: hit.source, itemId: hit.itemId, findingId: hit.findingId, span: hit.span });
    });
    if (out.notes.length) out.status = 'ok';
    return out;
  }
  function citation(n) { return n.instrument + ', ' + n.provision + ' (' + n.issuer + ', ' + n.issuedOn + ')'; }
  // Authored export lines: wording, citation, source link and date checked. Never document text.
  function exportLines(a) {
    if (!a || a.status !== 'ok') return [];
    var lines = [];
    a.notes.forEach(function (n) {
      lines.push(n.title + ': ' + n.text);
      lines.push('   Source: ' + citation(n) + '. ' + n.sourceUrl + ' (checked ' + n.checkedOn + ').');
    });
    lines.push('These are pointers to read, not legal advice or a finding that any term is invalid.');
    return lines;
  }
  return { validate: validate, problems: problems, analyse: analyse, exportLines: exportLines, citation: citation, HOSTS: HOSTS, SUFFIX: SUFFIX };
});
