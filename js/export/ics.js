/* Client-side .ics (RFC 5545) for the cancel-by reminder (addendum 21.5). No network, no calendar API. The event holds authored text,
 * the label of the document type and dates only; no document text. Pure apart from the optional clock and uuid it is given. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { dates: require('../core/dates.js') } : { dates: root.FPX.dates };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.ics = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var D = deps.dates;
  var FILE_NAME = 'fine-print-xray-deadline.ics';
  var MIME = 'text/calendar;charset=utf-8';
  function pad(n, w) { var s = String(n); while (s.length < (w || 2)) s = '0' + s; return s; }
  function dateValue(d) { return pad(d.y, 4) + pad(d.m) + pad(d.d); }
  function stamp(now) {
    return pad(now.getUTCFullYear(), 4) + pad(now.getUTCMonth() + 1) + pad(now.getUTCDate()) + 'T' + pad(now.getUTCHours()) + pad(now.getUTCMinutes()) + pad(now.getUTCSeconds()) + 'Z';
  }
  function escapeText(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');
  }
  function octets(ch) {
    var c = ch.codePointAt(0);
    return c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  // Folds a content line at 75 octets; continuation lines begin with one space (counted in their 75).
  function fold(line) {
    var out = [];
    var cur = '';
    var n = 0;
    var limit = 75;
    Array.from(line).forEach(function (ch) {
      var o = octets(ch);
      if (n + o > limit) { out.push(cur); cur = ' '; n = 1; limit = 75; }
      cur += ch;
      n += o;
    });
    out.push(cur);
    return out.join('\r\n');
  }
  // opts: { cancelBy: {y,m,d}, typeLabel, formula, autoRenew, renewsForMonths, now: Date, uid: string }
  function build(opts) {
    var cb = opts.cancelBy;
    if (!cb || !D.isValid(cb.y, cb.m, cb.d)) throw new Error('ICS_NO_DATE');
    var next = D.addDays(cb, 1);
    var label = opts.typeLabel ? String(opts.typeLabel) : 'Agreement';
    var desc = 'Last day to give notice before this agreement renews or ends. ' + (opts.formula ? 'Working: ' + opts.formula + '. ' : '') +
      'Created by Fine Print X-ray on this device. Check the document yourself. Not legal advice.';
    var lines = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fine Print X-ray//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
      'UID:' + opts.uid + '@fine-print-xray.invalid',
      'DTSTAMP:' + stamp(opts.now),
      'DTSTART;VALUE=DATE:' + dateValue(cb),
      'DTEND;VALUE=DATE:' + dateValue(next),
      'SUMMARY:' + escapeText('Notice deadline: ' + label + ' renewal'),
      'DESCRIPTION:' + escapeText(desc),
      'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + escapeText('Notice deadline in 7 days'), 'TRIGGER:-P7D', 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR'
    ];
    return lines.map(fold).join('\r\n') + '\r\n';
  }
  function newUid() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b);
    return Array.prototype.map.call(b, function (x) { return pad(x.toString(16)); }).join('');
  }
  // Text for the leak check: the random UID and the timestamp carry no personal data and are left out.
  function checkable(ics) {
    return ics.replace(/\r\n /g, '').split('\r\n').filter(function (l) { return !/^(UID|DTSTAMP):/.test(l); }).join('\n');
  }
  return { build: build, fold: fold, escapeText: escapeText, newUid: newUid, checkable: checkable, FILE_NAME: FILE_NAME, MIME: MIME };
});
