'use strict';
// Independent checker for gates D1 and D2 (AMENDMENT 7). Deliberately shares no code and no regexes with js/simplify/safeguards.js.
//   check({ highlight, output, context }) -> { preserved, missing: [key], invented: { numbers: [key], terms: [word], placeholders: [ph] }, inventedAny }
// Keys: "n" (a bare number), "n unit" (a number with day, week, month, year, %, lakh, crore, thousand or million), "date y-m-d", "ph [X_1]".
// A highlight key "n" is satisfied by any output key with the same n. A highlight key "n unit" needs exactly "n unit". Dates and placeholders need an equal key.
const ONES = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const MONTH_NO = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const UNIT_OF = { day: 'day', week: 'week', month: 'month', year: 'year', lakh: 'lakh', lac: 'lakh', crore: 'crore', thousand: 'thousand', million: 'million', percent: '%', cent: '%' };
const ONE_WORD = '(?:' + Object.keys(ONES).filter((k) => k !== 'zero' && k !== 'one' && ONES[k] < 10).join('|') + ')';
const TENS_WORD = '(?:' + Object.keys(TENS).join('|') + ')';
function spell(s) {
  let t = ' ' + s.toLowerCase() + ' ';
  t = t.replace(new RegExp('\\b(' + TENS_WORD + ')[\\s-]+(one|' + ONE_WORD + ')\\b', 'g'), (m, a, b) => ' ' + (TENS[a] + ONES[b]) + ' ');
  t = t.replace(new RegExp('\\b(one|' + ONE_WORD + ')\\s+hundred\\b', 'g'), (m, a) => ' ' + ONES[a] * 100 + ' ');
  t = t.replace(/\bone(?=\s+(?:day|week|month|year|time|percent|per\s*cent|thousand|lakh|crore|million)s?\b)/g, ' 1');
  t = t.replace(new RegExp('\\b(' + Object.keys(TENS).join('|') + '|' + Object.keys(ONES).filter((k) => k !== 'one').join('|') + ')\\b', 'g'), (m, a) => ' ' + (a in TENS ? TENS[a] : ONES[a]) + ' ');
  return t;
}
function dateKeys(t, keys) {
  const mon = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
  const forms = [
    { re: new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + mon + ',?\\s+(\\d{4})\\b', 'g'), pick: (m) => [m[3], MONTH_NO[m[2]], m[1]] },
    { re: new RegExp('\\b' + mon + '\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b', 'g'), pick: (m) => [m[3], MONTH_NO[m[1]], m[2]] },
    { re: /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/g, pick: (m) => [m[3], m[2], m[1]] },
    { re: /\b(\d{4})-(\d{2})-(\d{2})\b/g, pick: (m) => [m[1], m[2], m[3]] }
  ];
  let out = t;
  forms.forEach((f) => { out = out.replace(f.re, (...m) => { const [y, mo, d] = f.pick(m); keys.push('date ' + Number(y) + '-' + Number(mo) + '-' + Number(d)); return ' '; }); });
  return out;
}
function keysOf(text) {
  const keys = [];
  let t = String(text);
  (t.match(/\[[A-Z_]+_\d+\]/g) || []).forEach((p) => keys.push('ph ' + p));
  t = t.replace(/\[[A-Z_]+_\d+\]/g, ' ');
  t = dateKeys(spell(t), keys);
  const re = /(\d+(?:[.,]\d+)*)\s*(%|(day|week|month|year|lakh|lac|crore|thousand|million|percent|per\s*cent)s?\b)?/g;
  let m;
  while ((m = re.exec(t))) {
    const n = m[1].replace(/,/g, '').replace(/^0+(?=\d)/, '');
    const u = m[2] ? (m[2] === '%' ? '%' : UNIT_OF[m[3].replace(/\s+/g, '')]) : '';
    keys.push(u ? n + ' ' + u : n);
  }
  return Array.from(new Set(keys));
}
const numOf = (k) => k.split(' ')[0];
function check(o) {
  const hk = keysOf(o.highlight);
  const ok = keysOf(o.output);
  const outNums = new Set(ok.filter((k) => !/^(ph|date) /.test(k)).map(numOf));
  const hNums = new Set(hk.filter((k) => !/^(ph|date) /.test(k)).map(numOf));
  const missing = hk.filter((k) => (/^(ph|date) /.test(k) || k.indexOf(' ') > 0 ? ok.indexOf(k) < 0 : !outNums.has(k)));
  const invNumbers = ok.filter((k) => !/^(ph|date) /.test(k)).filter((k) => (k.indexOf(' ') > 0 ? hk.indexOf(k) < 0 && !hNums.has(numOf(k)) : !hNums.has(k)));
  const invDates = ok.filter((k) => /^date /.test(k) && hk.indexOf(k) < 0);
  const invPh = ok.filter((k) => /^ph /.test(k) && hk.indexOf(k) < 0).map((k) => k.slice(3));
  const ref = String(o.highlight) + '\n' + String(o.context || '');
  const refWords = new Set((ref.toLowerCase().match(/[a-z]+/g) || []).map((w) => w.replace(/s$/, '')));
  const terms = [];
  const body = String(o.output).replace(/\[[A-Z_]+_\d+\]/g, ' ');
  const wre = /[A-Za-z]+/g;
  let w;
  while ((w = wre.exec(body))) {
    const word = w[0];
    const before = body.slice(0, w.index).replace(/[\s"'(\u201C]+$/, '');
    const atStart = before === '' || /[.!?:]$/.test(before);
    const known = refWords.has(word.toLowerCase().replace(/s$/, ''));
    if (/^[A-Z]{2,}$/.test(word) && !known) terms.push(word);
    else if (/^[A-Z][a-z]{2,}$/.test(word) && !atStart && !known) terms.push(word);
  }
  const invented = { numbers: invNumbers.concat(invDates), terms, placeholders: invPh };
  return { preserved: missing.length === 0, missing, invented, inventedAny: invented.numbers.length + terms.length + invPh.length > 0 };
}
module.exports = { check, keysOf };
