/* Checklist loader and closed-schema validator (design 7.2). Pure. Throws FpxError('CHECKLIST_INVALID'). */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { errors: require('../core/errors.js'), numbers: require('./numbers.js'), dates: require('../core/dates.js') }
    : { errors: root.FPX.errors, numbers: root.FPX.numbers, dates: root.FPX.dates };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.checklist = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var FpxError = deps.errors.FpxError;
  var FACTS = {
    penaltyKind: ['fixed', 'multiple', 'balance'], forfeitDeposit: [true], inLieuOfNotice: [true], emiInAdvance: [true],
    rateMethod: ['flat', 'reducing'], autoRenew: [true], exclusiveForum: [true], teaser: [true], tenureAdjusts: [true]
  };
  var SEVERITIES = ['high', 'medium', 'low'];
  var NUM_KINDS = ['money', 'percent', 'duration', 'multiple', 'count', 'date'];
  var PICKS = ['first', 'max', 'min', 'sum', 'last'];
  var OPS = ['>=', '>', '<=', '<', '=='];
  var ITEM_FIELDS = ['id', 'title', 'severity', 'mustState', 'missingRank', 'kind', 'rules', 'exemplars', 'numbers', 'flags', 'text',
    'question', 'burdenOn', 'benefits', '$ref', 'overrides'];
  var RULE_FIELDS = ['id', 'pattern', 'flags', 'confidence', 'requires', 'excludes', 'set'];
  var NUM_FIELDS = ['key', 'kind', 'unit', 'basis', 'pick', 'required', 'near', 'ambiguityCheck', 'better'];
  var FLAG_FIELDS = ['id', 'when', 'pattern', 'text'];
  var TOP_FIELDS = ['schemaVersion', 'docType', 'label', 'items'];
  var TEXT_FIELDS = ['found', 'missing', 'whyMatters'];
  var ID_RE = /^[a-z][a-z0-9_]*$/;
  var BUDGET_MS = 20;
  var ATTEMPTS = 8;
  var HARD_MS = 400;
  // Calculator input keys per document type (design 7.2 mapping table). Every key must be declared by an item of that type.
  var CALC_KEYS = {
    rental: ['rent_monthly', 'lock_in_months', 'notice_months', 'exit_penalty_amount', 'exit_penalty_multiple', 'deposit_amount',
      'deposit_multiple', 'escalation_pct', 'escalation_interval_months'],
    employment: ['notice_duration', 'ctc_annual', 'joining_bonus_amount', 'joining_bonus_clawback_months', 'relocation_amount',
      'relocation_clawback_months'],
    loan: ['principal', 'tenure_months', 'emi_amount', 'stated_rate_pct', 'processing_fee_amount', 'processing_fee_pct', 'fee_gst_pct',
      'insurance_premium_amount', 'prepayment_pct'],
    card_emi: ['principal', 'tenure_months', 'emi_amount', 'stated_rate_pct', 'processing_fee_amount', 'processing_fee_pct', 'fee_gst_pct',
      'insurance_premium_amount', 'prepayment_pct'],
    insurance: ['copay_pct'],
    nda: ['renewal_fee_amount', 'renewal_period_months'],
    tos: ['renewal_fee_amount', 'renewal_period_months'],
    vendor: []
  };
  function bad(where, msg) { throw new FpxError('CHECKLIST_INVALID', where + ': ' + msg, false); }
  function closed(obj, allowed, where) {
    Object.keys(obj).forEach(function (k) { if (allowed.indexOf(k) < 0) bad(where, 'unknown field "' + k + '"'); });
  }
  function isObj(x) { return x !== null && typeof x === 'object' && !Array.isArray(x); }
  function now() { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }
  // Rejects unbounded dot repetition outside character classes.
  function hasUnboundedDot(p) {
    var inClass = false;
    for (var i = 0; i < p.length; i++) {
      var c = p.charAt(i);
      if (c === '\\') { i++; continue; }
      if (inClass) { if (c === ']') inClass = false; continue; }
      if (c === '[') { inClass = true; continue; }
      if (c === '.' && (p.charAt(i + 1) === '*' || p.charAt(i + 1) === '+')) return true;
    }
    return false;
  }
  // Compiles a pattern and checks it against the adversarial set (each string cut to 600 chars, 20 ms in total).
  function checkRegex(pattern, flags, where, adversarial) {
    if (typeof pattern !== 'string' || !pattern.length || pattern.length > 300) bad(where, 'pattern must be a string of 1..300 chars');
    if (flags !== undefined && (typeof flags !== 'string' || !/^(i|u|iu|ui)?$/.test(flags))) bad(where, 'flags must be a subset of i, u');
    if (hasUnboundedDot(pattern)) bad(where, 'unbounded .* or .+ is not allowed');
    var re;
    try { re = new RegExp(pattern, flags || ''); } catch (e) { bad(where, 'pattern does not compile'); }
    if (adversarial && adversarial.length) {
      // Wall-clock time is noisy when the machine is busy, so the pattern is timed up to ATTEMPTS times and fails only if every attempt
      // is over budget. A pattern that backtracks badly is slow on every attempt; a busy machine is not.
      var fastest = Infinity;
      for (var attempt = 0; attempt < ATTEMPTS && fastest > BUDGET_MS; attempt++) {
        var t0 = now();
        for (var i = 0; i < adversarial.length; i++) re.test(adversarial[i].slice(0, 600));
        var took = now() - t0;
        fastest = Math.min(fastest, took);
        if (took > HARD_MS) break; // clearly catastrophic: no retry
      }
      if (fastest > BUDGET_MS) bad(where, 'pattern is too slow on the adversarial set');
    }
    return re;
  }
  // ---- templates: {key} and {key? optional text with {key}} ----
  function parseTemplate(str, where) {
    var pos = 0;
    function parseSeq(untilBrace) {
      var nodes = [];
      var buf = '';
      while (pos < str.length) {
        var c = str.charAt(pos);
        if (c === '}') {
          if (!untilBrace) bad(where, 'unbalanced } in template');
          break;
        }
        if (c === '{') {
          if (buf) { nodes.push({ t: 'text', v: buf }); buf = ''; }
          pos++;
          var m = /^[a-z][a-z0-9_]*/.exec(str.slice(pos));
          if (!m) bad(where, 'bad placeholder in template');
          var key = m[0];
          pos += key.length;
          if (str.charAt(pos) === '?') {
            pos++;
            var body = parseSeq(true);
            if (str.charAt(pos) !== '}') bad(where, 'unterminated optional segment');
            pos++;
            nodes.push({ t: 'opt', key: key, body: body });
          } else {
            if (str.charAt(pos) !== '}') bad(where, 'unterminated placeholder');
            pos++;
            nodes.push({ t: 'key', key: key });
          }
          continue;
        }
        buf += c;
        pos++;
      }
      if (buf) nodes.push({ t: 'text', v: buf });
      return nodes;
    }
    var nodes = parseSeq(false);
    if (pos < str.length) bad(where, 'unbalanced } in template');
    return nodes;
  }
  function templateKeys(nodes, out) {
    nodes.forEach(function (n) {
      if (n.t === 'key') out.push(n.key);
      else if (n.t === 'opt') { out.push(n.key); templateKeys(n.body, out); }
    });
    return out;
  }
  function formatValue(ref) {
    if (!ref || ref.value === null || ref.value === undefined) return null;
    if (ref.kind === 'money') return deps.numbers.formatMoney(Math.round(ref.value / 100) * 100);
    if (ref.kind === 'percent') return String(ref.value) + '%';
    if (ref.kind === 'duration') {
      var u = ref.unit || 'months';
      if (ref.value === 1) u = u.replace(/s$/, '');
      return String(ref.value) + ' ' + u;
    }
    if (ref.kind === 'multiple') return String(ref.value) + ' months of ' + (ref.base || 'rent');
    if (ref.kind === 'date') return deps.dates.format({ y: ref.y, m: ref.m, d: ref.d });
    return String(ref.value);
  }
  // values: { key: NumberRef-like }. A key with no value drops its optional segment; a bare placeholder renders "(not stated)".
  function renderNodes(nodes, values) {
    return nodes.map(function (n) {
      if (n.t === 'text') return n.v;
      if (n.t === 'key') { var f = formatValue(values[n.key]); return f === null ? '(not stated)' : f; }
      return formatValue(values[n.key]) === null ? '' : renderNodes(n.body, values);
    }).join('');
  }
  function renderTemplate(tpl, values) { return renderNodes(parseTemplate(String(tpl), 'template'), values || {}); }
  // ---- validation ----
  function validateRule(r, where, adversarial) {
    if (!isObj(r)) bad(where, 'rule must be an object');
    closed(r, RULE_FIELDS, where);
    if (typeof r.id !== 'string' || !r.id) bad(where, 'rule id required');
    checkRegex(r.pattern, r.flags, where + '.' + r.id, adversarial);
    if (typeof r.confidence !== 'number' || r.confidence < 0.5 || r.confidence > 1) bad(where + '.' + r.id, 'confidence must be 0.5..1');
    ['requires', 'excludes'].forEach(function (k) {
      if (r[k] === undefined) return;
      if (!Array.isArray(r[k])) bad(where + '.' + r.id, k + ' must be an array');
      r[k].forEach(function (p) { checkRegex(p, r.flags, where + '.' + r.id + '.' + k, adversarial); });
    });
    if (r.set !== undefined) {
      if (!isObj(r.set)) bad(where + '.' + r.id, 'set must be an object');
      Object.keys(r.set).forEach(function (name) {
        if (!Object.prototype.hasOwnProperty.call(FACTS, name)) bad(where + '.' + r.id, 'unknown fact "' + name + '"');
        if (FACTS[name].indexOf(r.set[name]) < 0) bad(where + '.' + r.id, 'bad value for fact "' + name + '"');
      });
    }
  }
  function validateItem(it, type, adversarial, seenKeys) {
    var where = type + '.' + (it && it.id);
    if (!isObj(it)) bad(type, 'item must be an object');
    closed(it, ITEM_FIELDS, where);
    if (typeof it.id !== 'string' || !ID_RE.test(it.id)) bad(where, 'bad item id');
    if (typeof it.title !== 'string' || it.title.length < 1 || it.title.length > 60) bad(where, 'title must be 1..60 chars');
    if (SEVERITIES.indexOf(it.severity) < 0) bad(where, 'bad severity');
    if (typeof it.mustState !== 'boolean') bad(where, 'mustState must be boolean');
    if (!Number.isInteger(it.missingRank)) bad(where, 'missingRank must be an integer');
    var kind = it.kind === undefined ? 'clause' : it.kind;
    if (kind !== 'clause' && kind !== 'riskOnly') bad(where, 'bad kind');
    if (kind === 'riskOnly' && it.mustState) bad(where, 'riskOnly items cannot be mustState');
    var rules = it.rules === undefined ? [] : it.rules;
    if (!Array.isArray(rules) || rules.length > 8) bad(where, 'rules must be an array of at most 8');
    var ruleIds = {};
    rules.forEach(function (r) {
      validateRule(r, where, adversarial);
      if (ruleIds[r.id]) bad(where, 'duplicate rule id ' + r.id);
      ruleIds[r.id] = true;
    });
    if (!Array.isArray(it.exemplars) || it.exemplars.length < 4 || it.exemplars.length > 8) bad(where, 'exemplars must be 4..8');
    var seenEx = {};
    it.exemplars.forEach(function (e) {
      if (typeof e !== 'string' || e.length < 20 || e.length > 200) bad(where, 'exemplar must be 20..200 chars');
      if (seenEx[e.toLowerCase()]) bad(where, 'duplicate exemplar');
      seenEx[e.toLowerCase()] = true;
    });
    var keys = {};
    (it.numbers || []).forEach(function (n) {
      var w = where + '.numbers';
      if (!isObj(n)) bad(w, 'number spec must be an object');
      closed(n, NUM_FIELDS, w);
      if (typeof n.key !== 'string' || !ID_RE.test(n.key)) bad(w, 'bad key');
      if (seenKeys[n.key]) bad(w, 'duplicate number key ' + n.key);
      seenKeys[n.key] = it.id;
      keys[n.key] = true;
      if (NUM_KINDS.indexOf(n.kind) < 0) bad(w + '.' + n.key, 'bad kind');
      if (n.pick !== undefined && PICKS.indexOf(n.pick) < 0) bad(w + '.' + n.key, 'bad pick');
      if (n.basis !== undefined && ['annual', 'monthly', 'any'].indexOf(n.basis) < 0) bad(w + '.' + n.key, 'bad basis');
      if (n.unit !== undefined && ['months', 'days', 'years', 'weeks'].indexOf(n.unit) < 0) bad(w + '.' + n.key, 'bad unit');
      if (n.near !== undefined) checkRegex(n.near, 'i', w + '.' + n.key + '.near', adversarial);
    });
    var flagIds = {};
    var flags = it.flags === undefined ? [] : it.flags;
    if (!Array.isArray(flags)) bad(where, 'flags must be an array');
    flags.forEach(function (f) {
      var w = where + '.flags';
      if (!isObj(f)) bad(w, 'flag must be an object');
      closed(f, FLAG_FIELDS, w);
      if (typeof f.id !== 'string' || !f.id || flagIds[f.id]) bad(w, 'flag id missing or duplicate');
      flagIds[f.id] = true;
      if (typeof f.text !== 'string' || !f.text) bad(w + '.' + f.id, 'flag text required');
      if ((f.when === undefined) === (f.pattern === undefined)) bad(w + '.' + f.id, 'exactly one of when, pattern');
      if (f.when !== undefined) {
        if (!isObj(f.when) || !keys[f.when.key] || OPS.indexOf(f.when.op) < 0 || typeof f.when.value !== 'number') bad(w + '.' + f.id, 'bad when');
      } else checkRegex(f.pattern, 'i', w + '.' + f.id, adversarial);
    });
    if (!isObj(it.text)) bad(where, 'text required');
    closed(it.text, TEXT_FIELDS, where + '.text');
    TEXT_FIELDS.forEach(function (k) {
      if (typeof it.text[k] !== 'string' || !it.text[k]) bad(where + '.text', k + ' required');
      templateKeys(parseTemplate(it.text[k], where + '.text.' + k), []).forEach(function (key) {
        if (!keys[key]) bad(where + '.text.' + k, 'unknown template key ' + key);
      });
    });
    if ((it.mustState || flags.length) && (typeof it.question !== 'string' || !it.question)) bad(where, 'question required');
    if (it.question !== undefined && typeof it.question !== 'string') bad(where, 'question must be a string');
  }
  // Returns a validated deep copy with $ref entries resolved against opts.packs ({ 'packs/x': { items: [...] } }).
  function validate(input, opts) {
    var o = opts || {};
    if (!isObj(input)) bad('checklist', 'must be an object');
    closed(input, TOP_FIELDS, 'checklist');
    if (input.schemaVersion !== 1) bad('checklist', 'schemaVersion must be 1');
    if (typeof input.docType !== 'string' || !ID_RE.test(input.docType)) bad('checklist', 'bad docType');
    if (typeof input.label !== 'string' || !input.label) bad(input.docType, 'label required');
    if (!Array.isArray(input.items) || !input.items.length) bad(input.docType, 'items required');
    var copy = JSON.parse(JSON.stringify(input));
    var ids = {};
    var seenKeys = {};
    copy.items = copy.items.map(function (it) {
      if (isObj(it) && it.$ref !== undefined) {
        var m = /^(packs\/[a-z0-9-]+)#([a-z][a-z0-9_]*)$/.exec(String(it.$ref));
        var pack = m && o.packs && o.packs[m[1]];
        var found = pack && pack.items.filter(function (x) { return x.id === m[2]; })[0];
        if (!found) bad(input.docType, 'unresolved $ref ' + it.$ref);
        var cp = JSON.parse(JSON.stringify(found));
        if (it.overrides && it.overrides.missingRank !== undefined) cp.missingRank = it.overrides.missingRank;
        it = cp;
      }
      validateItem(it, input.docType, o.adversarial, seenKeys);
      if (ids[it.id]) bad(input.docType, 'duplicate item id ' + it.id);
      ids[it.id] = true;
      return it;
    });
    (CALC_KEYS[input.docType] || []).forEach(function (k) {
      if (!seenKeys[k]) bad(input.docType, 'calculator key "' + k + '" is not declared by any item');
    });
    return copy;
  }
  function loadAll(map, opts) {
    var out = {};
    Object.keys(map).forEach(function (t) { out[t] = validate(map[t], opts); });
    return out;
  }
  function itemById(checklist, id) {
    for (var i = 0; i < checklist.items.length; i++) if (checklist.items[i].id === id) return checklist.items[i];
    return null;
  }
  return { validate: validate, loadAll: loadAll, itemById: itemById, renderTemplate: renderTemplate, parseTemplate: parseTemplate,
    templateKeys: templateKeys, formatValue: formatValue, checkRegex: checkRegex, FACTS: FACTS, CALC_KEYS: CALC_KEYS };
});
