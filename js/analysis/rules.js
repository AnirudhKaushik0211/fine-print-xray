/* Rules stage (design 7.4): checklist regexes per clause. Produces candidates, never findings. Pure. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.rules = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var CAP_PER_ITEM = 3;
  var cache = new Map();
  function compile(pattern, flags) {
    var k = (flags || '') + '/' + pattern;
    var re = cache.get(k);
    if (!re) { re = new RegExp(pattern, flags || ''); cache.set(k, re); }
    return re;
  }
  // Applies one rule to a clause string. Returns { start, end } (offsets inside the clause) or null.
  function matchRule(rule, clauseText) {
    var m = compile(rule.pattern, rule.flags).exec(clauseText);
    if (!m) return null;
    var i;
    var req = rule.requires || [];
    for (i = 0; i < req.length; i++) if (!compile(req[i], rule.flags).test(clauseText)) return null;
    var exc = rule.excludes || [];
    for (i = 0; i < exc.length; i++) if (compile(exc[i], rule.flags).test(clauseText)) return null;
    return { start: m.index, end: m.index + m[0].length };
  }
  function mergeFacts(into, set) {
    Object.keys(set || {}).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(into, k)) into[k] = set[k];
      else if (into[k] !== set[k]) into[k] = 'conflict';
    });
  }
  // Returns Candidate[]: { itemId, clauseId, source:'rule', ruleId, score, matchSpan:{start,end} (offsets in R), facts }
  function run(text, clauses, checklist) {
    var out = [];
    checklist.items.forEach(function (item) {
      var found = [];
      if (!item.rules || !item.rules.length) return;
      clauses.forEach(function (c) {
        var ctext = text.slice(c.start, c.end);
        var best = null;
        var facts = {};
        item.rules.forEach(function (rule) {
          var hit = matchRule(rule, ctext);
          if (!hit) return;
          mergeFacts(facts, rule.set);
          if (!best || rule.confidence > best.score) {
            best = { itemId: item.id, clauseId: c.id, source: 'rule', ruleId: rule.id, score: rule.confidence,
              matchSpan: { start: c.start + hit.start, end: c.start + hit.end } };
          }
        });
        if (best) { best.facts = facts; found.push(best); }
      });
      found.sort(function (a, b) { return b.score - a.score || a.clauseId - b.clauseId; });
      found.slice(0, CAP_PER_ITEM).forEach(function (c) { out.push(c); });
    });
    return out;
  }
  // ---- keyword families (field-test fix B1/B2) ----
  // Before an item is reported as "not found", the whole text is searched for the item's keyword family. A strong pattern gives a low-confidence
  // rule candidate on the clause that holds it (so the clause is shown with its quote). A weak pattern only marks the item "possibly present,
  // check" with the passage. Patterns use bounded windows and no unbounded repetition.
  var RATE_BASIS = '(?:p\\.\\s?m\\b|p\\.\\s?a\\b|per\\s+(?:month|annum|year)|monthly|annually)';
  var PCT = '\\d+(?:\\.\\d+)?\\s*%';
  var FAMILY_SCORE = 0.78;
  var FAMILY = {
    penal_interest: {
      strong: [
        { re: '\\b(?:overdue|delayed|default|penal|late[- ]payment)\\s+(?:finance\\s+)?(?:interest|charges?)\\b[\\s\\S]{0,140}?' + PCT + '\\s*' + RATE_BASIS },
        { re: PCT + '\\s*' + RATE_BASIS + '[\\s\\S]{0,60}?\\b(?:on|of|for)\\s+(?:the\\s+)?(?:overdue|unpaid|delayed|defaulted)\\b' },
        { re: '\\b(?:revised|higher|increased|enhanced|additional|penal)\\s+(?:interest\\s+)?rate\\b[\\s\\S]{0,60}?' + PCT + '[\\s\\S]{0,120}?\\b(?:not\\s+paid|unpaid|overdue|default\\w*|late)\\b' }
      ],
      weak: [{ re: '\\b(?:overdue|default|penal|delayed)\\b[\\s\\S]{0,80}?\\b(?:interest|finance\\s+charges?)\\b' }]
    },
    late_fee: {
      strong: [
        { re: '\\b(?:late|delay\\w*|overdue)\\s+(?:payment\\s+|instal?lment\\s+)?(?:fees?|charges?|penalt(?:y|ies))\\b' },
        { re: '\\b(?:interest|charges?|fees?)\\b[\\s\\S]{0,40}?\\b(?:on|for)\\s+(?:the\\s+)?(?:late|delayed|overdue)\\s+(?:payments?|instal?lments?|rent|dues?)\\b' }
      ],
      weak: []
    },
    early_exit_cost: { strong: [{ re: '\\bterminat\\w*\\b[\\s\\S]{0,80}?\\bwithin\\b[\\s\\S]{0,40}?\\block[- ]?in\\b[\\s\\S]{0,140}?\\b(?:pay|payable|compensat\\w*|penalt\\w*|forfeit\\w*)\\b[\\s\\S]{0,80}?\\bmonths?[\'\\u2019]?\\s+(?:of\\s+)?rent\\b', facts: { penaltyKind: 'multiple' } }], weak: [] },
    unilateral_changes: {
      strong: [],
      weak: [
        { re: '\\b(?:amend\\w*|modif\\w*|vari(?:ed|ation|ations)|chang\\w*)\\b[\\s\\S]{0,90}?\\bin\\s+writing\\b' },
        { re: '\\bin\\s+writing\\b[\\s\\S]{0,60}?\\b(?:amend\\w*|modif\\w*)\\b' },
        { re: '\\bmutual\\s+(?:written\\s+)?(?:agreement|consent)\\b[\\s\\S]{0,60}?\\b(?:amend\\w*|modif\\w*|chang\\w*)' }
      ]
    }
  };
  FAMILY.penalties_forfeiture = { strong: FAMILY.early_exit_cost.strong, weak: [] };
  var famCache = {};
  function famRe(def) {
    var k = def.re;
    if (!famCache[k]) famCache[k] = new RegExp(def.re, 'gi');
    famCache[k].lastIndex = 0;
    return famCache[k];
  }
  function clauseAt(clauses, pos) {
    for (var i = 0; i < clauses.length; i++) if (pos >= clauses[i].start && pos < clauses[i].end) return clauses[i];
    return null;
  }
  // have: { itemId: true } for items that already have a rule candidate. Returns { candidates: Candidate[], checks: { itemId: { start, end } } }.
  function runFamily(text, clauses, checklist, have) {
    var candidates = [];
    var checks = {};
    (checklist.items || []).forEach(function (item) {
      var fam = FAMILY[item.id];
      if (!fam || (have && have[item.id])) return;
      var seen = {};
      var count = 0;
      fam.strong.forEach(function (def, di) {
        var re = famRe(def);
        var m;
        while (count < CAP_PER_ITEM && (m = re.exec(text))) {
          var cl = clauseAt(clauses, m.index + m[0].length - 1);
          if (m[0].length === 0) re.lastIndex++;
          if (!cl || seen[cl.id]) continue;
          seen[cl.id] = true;
          count++;
          candidates.push({ itemId: item.id, clauseId: cl.id, source: 'rule', ruleId: item.id + '.family' + (di + 1), score: FAMILY_SCORE,
            matchSpan: { start: Math.max(cl.start, m.index), end: Math.min(cl.end, m.index + m[0].length) }, facts: Object.assign({}, def.facts || {}) });
        }
      });
      if (count) return;
      for (var wi = 0; wi < fam.weak.length && !checks[item.id]; wi++) {
        var wre = famRe(fam.weak[wi]);
        var wm = wre.exec(text);
        var wc = wm ? clauseAt(clauses, wm.index + wm[0].length - 1) : null;
        if (wc) checks[item.id] = { start: wc.start, end: wc.end };
      }
    });
    return { candidates: candidates, checks: checks };
  }
  return { run: run, runFamily: runFamily, matchRule: matchRule, CAP_PER_ITEM: CAP_PER_ITEM, FAMILY_SCORE: FAMILY_SCORE };
});
