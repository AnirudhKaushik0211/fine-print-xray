/* Distant-jurisdiction flag (addendum 21.8). Finds exclusive-jurisdiction and arbitration-seat clauses and compares the places they name with
 * the city the user typed. The city stays in this call's arguments: it is never stored, logged or written into any export text. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.jurisdiction = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // Also: "governed by the laws of India and the courts of Delhi", and "disputes shall be settled by arbitration"
  // (field-test fix B2: a card agreement with both of these was reported as having no forum clause).
  var TRIGGER_RE = /governed\s+by\s+the\s+laws?\s+of\s+[^.]{0,40}\band\s+(?:the\s+)?courts?\s+(?:of|at|in)\b|\bshall\s+be\s+(?:settled|resolved|referred)[^.]{0,30}\bby\s+arbitration\b|seat\s+of\s+arbitration|venue\s+of\s+arbitration|exclusive\s+jurisdiction|jurisdiction\s+of\s+(?:the\s+)?(?:\w+\s+)?courts?|subject\s+to\s+the\s+jurisdiction|courts?\s+(?:at|in|of)\s+[^.]{0,40}\b(?:alone|only)\b|arbitration[^.]{0,60}\b(?:seated\s+(?:at|in)|held\s+(?:at|in)|conducted\s+(?:at|in))\b/i;
  // An arbitrator picked "at the instance and discretion of" one party, or "solely by" it, is chosen by one side.
  var ONE_SIDED_RE = /\barbitrat\w*\b[\s\S]{0,300}?\b(?:appoint\w*|nominat\w*)\b[^.]{0,80}?\b(?:at\s+the\s+(?:sole\s+)?(?:instance|discretion|option|choice)(?:\s+and\s+(?:sole\s+)?(?:instance|discretion|option))?\s+of|solely\s+by|exclusively\s+by)\b/i;
  var ONE_SIDED_TEXT = ' The arbitrator is chosen by one side only.';
  var ONE_SIDED_EXPORT = ' The clause lets one side choose the arbitrator.';
  var PLACEHOLDER_RE = /\[(?:ADDRESS|NAME)_\d+\]/;
  var CITY_RE = /^[\p{L}][\p{L} .'\-]*$/u;
  var CITY_MIN = 2;
  var CITY_MAX = 60;
  function norm(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function validate(p) {
    if (!p || p.schemaVersion !== 1 || !Array.isArray(p.places)) throw new Error('PLACES_INVALID: schema');
    var ids = {};
    var surfaces = {};
    p.places.forEach(function (x) {
      if (!x || typeof x.id !== 'string' || ids[x.id] || !Array.isArray(x.names) || !x.names.length || (x.kind !== 'city' && x.kind !== 'country')) throw new Error('PLACES_INVALID: ' + (x && x.id));
      ids[x.id] = true;
      x.names.forEach(function (n) {
        var k = norm(n);
        if (surfaces[k] && surfaces[k] !== x.id) throw new Error('PLACES_INVALID: shared name ' + n);
        surfaces[k] = x.id;
      });
    });
    return p;
  }
  function compile(p) {
    validate(p);
    var byId = {};
    var bySurface = {};
    var list = [];
    p.places.forEach(function (x) {
      byId[x.id] = x;
      x.names.forEach(function (n) { bySurface[norm(n)] = x.id; list.push(n); });
    });
    list.sort(function (a, b) { return b.length - a.length; });
    return { byId: byId, bySurface: bySurface, source: '(?<![A-Za-z])(' + list.map(escapeRe).join('|') + ')(?![A-Za-z])' };
  }
  // City input check (design 15): trimmed, 2 to 60 characters, letters, spaces, dot, apostrophe and hyphen only.
  function validateCity(input) {
    var v = String(input === undefined || input === null ? '' : input).replace(/\s+/g, ' ').trim();
    if (!v) return { ok: true, value: '' };
    if (v.length < CITY_MIN || v.length > CITY_MAX || !CITY_RE.test(v)) return { ok: false, error: 'Enter a city name using letters only (2 to 60 characters).' };
    return { ok: true, value: v };
  }
  function placesIn(compiled, text, start, end) {
    var re = new RegExp(compiled.source, 'gi');
    var seg = text.slice(start, end);
    var out = [];
    var m;
    while ((m = re.exec(seg))) {
      var id = compiled.bySurface[norm(m[0])];
      if (id) out.push({ id: id, name: compiled.byId[id].names[0], span: { start: start + m.index, end: start + m.index + m[0].length } });
    }
    return out;
  }
  function uniqueNames(list) {
    var seen = {};
    return list.filter(function (p) { if (seen[p.id]) return false; seen[p.id] = true; return true; }).map(function (p) { return p.name; });
  }
  // res: { text, clauses, findings }. city: validated string or ''. Returns { status: 'none' | 'ok', items: [...] }.
  function analyse(res, places, city) {
    var text = res.text;
    var triggers = {};
    (res.clauses || []).forEach(function (cl) { if (TRIGGER_RE.test(text.slice(cl.start, cl.end))) triggers[cl.start + ':' + cl.end] = cl; });
    (res.findings || []).forEach(function (f) { if (f.itemId === 'arbitration_jurisdiction') triggers[f.span.start + ':' + f.span.end] = { start: f.span.start, end: f.span.end }; });
    var clauses = Object.keys(triggers).map(function (k) { return triggers[k]; }).sort(function (a, b) { return a.start - b.start; });
    if (!clauses.length) return { status: 'none', items: [] };
    var cityNorm = city ? norm(city) : '';
    var cityId = cityNorm ? places.bySurface[cityNorm] || null : null;
    var cityPlace = cityId ? places.byId[cityId] : null;
    var items = clauses.map(function (cl) {
      var one = ONE_SIDED_RE.test(text.slice(cl.start, cl.end));
      var named = placesIn(places, text, cl.start, cl.end);
      var base = { span: { start: cl.start, end: cl.end }, places: named.map(function (p) { return { id: p.id, span: p.span }; }) };
      if (one) base.oneSidedArbitrator = true;
      if (!named.length) {
        if (PLACEHOLDER_RE.test(text.slice(cl.start, cl.end))) return Object.assign(base, { state: 'cannot_check', distant: null, text: 'Cannot check: the place may be inside redacted text.' + (one ? ONE_SIDED_TEXT : ''), exportText: 'Cannot check the forum: the place may be inside redacted text.' + (one ? ONE_SIDED_EXPORT : '') });
        return Object.assign(base, { state: 'cannot_check', distant: null, text: 'Cannot check: no city or country is named.' + (one ? ONE_SIDED_TEXT : ''), exportText: 'Cannot check the forum: no city or country is named.' + (one ? ONE_SIDED_EXPORT : '') });
      }
      var names = uniqueNames(named).join(', ');
      if (!cityNorm) return Object.assign(base, { state: 'no_city', distant: null, text: 'This clause names ' + names + '. Enter your city to compare it.' + (one ? ONE_SIDED_TEXT : ''), exportText: 'The forum clause names ' + names + '. No city was entered to compare it with.' + (one ? ONE_SIDED_EXPORT : '') });
      var distant;
      var note = null;
      var other;
      if (cityPlace) {
        other = named.filter(function (p) {
          if (p.id === cityPlace.id) return false;
          var pl = places.byId[p.id];
          if (pl.kind === 'country' && pl.india && cityPlace.india) return false;
          return true;
        });
      } else {
        other = named.filter(function (p) { return !places.byId[p.id].names.some(function (n) { return norm(n) === cityNorm; }); });
        note = 'Could not recognise your city; compared by spelling.';
      }
      distant = other.length > 0;
      var t = distant ? 'Disputes would be heard in ' + uniqueNames(other).join(', ') + ', which differs from the city you entered.' : 'The place named matches the city you entered.';
      // The export text never names the entered city or any place that could contain it.
      var xt = distant ? 'The forum clause names a place that differs from the city you entered.' : 'The forum clause names the place you entered.';
      return Object.assign(base, { state: distant ? 'distant' : 'same', distant: distant, text: (note ? t + ' ' + note : t) + (one ? ONE_SIDED_TEXT : ''), exportText: xt + (one ? ONE_SIDED_EXPORT : ''), cityRecognised: !!cityPlace });
    });
    return { status: 'ok', items: items };
  }
  return { compile: compile, validate: validate, validateCity: validateCity, analyse: analyse, TRIGGER_RE: TRIGGER_RE };
});
