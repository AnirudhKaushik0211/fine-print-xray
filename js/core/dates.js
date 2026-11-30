/* Day-first date parsing, integer calendar arithmetic and display (design 9). Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.dates = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTH_RE = '(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)';
  var NUMERIC = new RegExp('(?<![\\d/.\\-])(\\d{1,2})([/.\\-])(\\d{1,2})\\2(\\d{4})(?![\\d])', 'g');
  var DAY_FIRST = new RegExp('(?<![\\d])(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:day\\s+of\\s+)?(' + MONTH_RE + ')\\.?,?\\s+(\\d{4})(?!\\d)', 'gi');
  var MONTH_FIRST = new RegExp('(?<![A-Za-z])(' + MONTH_RE + ')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})(?!\\d)', 'gi');

  function monthIndex(name) {
    var k = name.slice(0, 3).toLowerCase();
    for (var i = 0; i < 12; i++) if (MON3[i].toLowerCase() === k) return i + 1;
    return 0;
  }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function daysInMonth(y, m) {
    return [31, isLeap(y) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  }
  function isValid(y, m, d) {
    return Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(d) &&
      y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
  }
  // Days since 1970-01-01 (proleptic Gregorian), integers only.
  function toDays(y, m, d) {
    y -= m <= 2 ? 1 : 0;
    var era = Math.floor(y / 400);
    var yoe = y - era * 400;
    var doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    var doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    return era * 146097 + doe - 719468;
  }
  function fromDays(z) {
    z += 719468;
    var era = Math.floor(z / 146097);
    var doe = z - era * 146097;
    var yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
    var y = yoe + era * 400;
    var doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
    var mp = Math.floor((5 * doy + 2) / 153);
    var d = doy - Math.floor((153 * mp + 2) / 5) + 1;
    var m = mp < 10 ? mp + 3 : mp - 9;
    return { y: y + (m <= 2 ? 1 : 0), m: m, d: d };
  }
  function addDays(date, n) { return fromDays(toDays(date.y, date.m, date.d) + n); }
  // Adds calendar months; the day is clamped to the end of the target month.
  function addMonths(date, n) {
    var total = date.y * 12 + (date.m - 1) + n;
    var y = Math.floor(total / 12);
    var m = total - y * 12 + 1;
    return { y: y, m: m, d: Math.min(date.d, daysInMonth(y, m)) };
  }
  function diffDays(a, b) { return toDays(b.y, b.m, b.d) - toDays(a.y, a.m, a.d); }
  function format(date) { return date.d + ' ' + MON3[date.m - 1] + ' ' + date.y; }

  // Finds dates in text. Two-digit years are not matched. Invalid calendar dates are dropped.
  function parseDates(text) {
    var found = [];
    var m;
    NUMERIC.lastIndex = 0;
    while ((m = NUMERIC.exec(text))) {
      var d = +m[1], mo = +m[3], y = +m[4];
      if (isValid(y, mo, d)) found.push({ kind: 'date', y: y, m: mo, d: d, start: m.index, end: m.index + m[0].length });
    }
    DAY_FIRST.lastIndex = 0;
    while ((m = DAY_FIRST.exec(text))) {
      var d2 = +m[1], mo2 = monthIndex(m[2]), y2 = +m[3];
      if (mo2 && isValid(y2, mo2, d2)) found.push({ kind: 'date', y: y2, m: mo2, d: d2, start: m.index, end: m.index + m[0].length });
    }
    MONTH_FIRST.lastIndex = 0;
    while ((m = MONTH_FIRST.exec(text))) {
      var mo3 = monthIndex(m[1]), d3 = +m[2], y3 = +m[3];
      if (mo3 && isValid(y3, mo3, d3)) found.push({ kind: 'date', y: y3, m: mo3, d: d3, start: m.index, end: m.index + m[0].length });
    }
    found.sort(function (a, b) { return a.start - b.start || (b.end - b.start) - (a.end - a.start); });
    var out = [];
    var last = -1;
    for (var i = 0; i < found.length; i++) {
      if (found[i].start >= last) { out.push(found[i]); last = found[i].end; }
    }
    return out;
  }
  return {
    parseDates: parseDates, isValid: isValid, daysInMonth: daysInMonth, toDays: toDays, fromDays: fromDays,
    addDays: addDays, addMonths: addMonths, diffDays: diffDays, format: format, MON3: MON3
  };
});