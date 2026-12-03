/* Compare two versions (addendum 21.10). Aligns the clauses of version A and version B (exact pass, then word-shingle similarity blended with
 * embedding cosine when a model is ready, lexical only otherwise), lists added, removed, changed and moved clauses, and labels a change
 * favourable, unfavourable or neutral for the chosen side ONLY where a checklist rule decides it. Otherwise: "changed - review".
 * Pure given an optional embedder. Works on the redacted texts and the pipeline results of both versions. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { roles: require('./roles.js'), balance: require('./balance.js'), embed: require('./embed.js'), numbers: require('./numbers.js') }
    : { roles: root.FPX.roles, balance: root.FPX.balance, embed: root.FPX.embed, numbers: root.FPX.numbers };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.compare = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var REVIEW = 'changed - review';
  // Clauses with fewer words than this use word bigrams instead of trigrams (design says 6; 10 tuned on the dev pairs so a changed number in a short clause still aligns).
  var SHORT_WORDS = 10;
  var DEFAULTS = { blended: 0.45, lexical: 0.35, maxClauses: 600, maxDiffTokens: 400 };
  function validate(d) {
    if (!d || d.schemaVersion !== 1 || !d.types || !d.align) throw new Error('COMPARE_INVALID: schema');
    Object.keys(d.types).forEach(function (t) {
      var x = d.types[t];
      Object.keys(x.numbers || {}).forEach(function (k) { if (x.numbers[k] !== 'lower' && x.numbers[k] !== 'higher') throw new Error('COMPARE_INVALID: direction ' + t + '.' + k); });
      if (!x.riskOnly || !x.mustState || !x.labels) throw new Error('COMPARE_INVALID: maps ' + t);
    });
    return d;
  }
  // ---------- text helpers ----------
  function normalise(s) {
    var t = String(s).toLowerCase().replace(/^\s*(?:\d+(?:\.\d+)*[.)]|\([a-z0-9]{1,4}\)|[a-z][.)])\s+/, '');
    return t.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  }
  // n: shingle size. Two clauses are always compared with the same size (see pairSize).
  function shingleSet(norm, n) {
    var w = norm ? norm.split(' ') : [];
    if (!n) n = w.length < SHORT_WORDS ? 2 : 3;
    var set = new Set();
    if (w.length < n) { if (w.length) set.add(w.join(' ')); return set; }
    for (var i = 0; i + n <= w.length; i++) set.add(w.slice(i, i + n).join(' '));
    return set;
  }
  function jaccard(a, b) {
    if (!a.size || !b.size) return 0;
    var inter = 0;
    a.forEach(function (x) { if (b.has(x)) inter++; });
    return inter / (a.size + b.size - inter);
  }
  function lis(seq) {
    // Longest increasing subsequence of seq (values distinct). Returns the set of indices kept.
    var tails = [];
    var prev = new Array(seq.length);
    var tailIdx = [];
    seq.forEach(function (v, i) {
      var lo = 0, hi = tails.length;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (tails[mid] < v) lo = mid + 1; else hi = mid; }
      tails[lo] = v;
      tailIdx[lo] = i;
      prev[i] = lo > 0 ? tailIdx[lo - 1] : -1;
    });
    var keep = new Set();
    var k = tailIdx.length ? tailIdx[tailIdx.length - 1] : -1;
    while (k >= 0) { keep.add(k); k = prev[k]; }
    return keep;
  }
  // Word diff by LCS. Returns [{ op: 'same'|'del'|'ins', text }] or null when a side exceeds the cap.
  function wordDiff(a, b, cap) {
    var x = a.split(/\s+/).filter(Boolean);
    var y = b.split(/\s+/).filter(Boolean);
    if (x.length > cap || y.length > cap) return null;
    var n = x.length, m = y.length;
    var dp = [];
    for (var i = 0; i <= n; i++) dp.push(new Array(m + 1).fill(0));
    for (i = n - 1; i >= 0; i--) for (var j = m - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    var out = [];
    function push(op, w) { var l = out[out.length - 1]; if (l && l.op === op) l.text += ' ' + w; else out.push({ op: op, text: w }); }
    i = 0; j = 0;
    while (i < n && j < m) {
      if (x[i] === y[j]) { push('same', x[i]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { push('del', x[i]); i++; }
      else { push('ins', y[j]); j++; }
    }
    while (i < n) push('del', x[i++]);
    while (j < m) push('ins', y[j++]);
    return out;
  }
  // ---------- alignment ----------
  // A, B: { text, clauses }. opts: { vecsA, vecsB (arrays parallel to clauses, or null), t: { blended, lexical }, max }.
  function align(A, B, opts) {
    var o = opts || {};
    var t = Object.assign({}, DEFAULTS, o.t || {});
    var max = o.max || t.maxClauses;
    var ca = A.clauses.slice(0, max);
    var cb = B.clauses.slice(0, max);
    var warnings = [];
    if (A.clauses.length > max || B.clauses.length > max) warnings.push('Only the first ' + max + ' clauses of each version were compared.');
    var raw = function (d, c) { return d.text.slice(c.start, c.end); };
    var na = ca.map(function (c) { return normalise(raw(A, c)); });
    var nb = cb.map(function (c) { return normalise(raw(B, c)); });
    var usedA = new Array(ca.length).fill(false);
    var usedB = new Array(cb.length).fill(false);
    var pairs = [];
    var byNorm = new Map();
    nb.forEach(function (k, j) { if (!k) return; if (!byNorm.has(k)) byNorm.set(k, []); byNorm.get(k).push(j); });
    na.forEach(function (k, i) {
      var list = k ? byNorm.get(k) : null;
      if (!list) return;
      var pick = -1;
      for (var q = 0; q < list.length; q++) if (!usedB[list[q]]) { pick = list[q]; break; }
      if (pick < 0) return;
      usedA[i] = true; usedB[pick] = true;
      pairs.push({ ai: i, bi: pick, exact: true, score: 1 });
    });
    var useModel = !!(o.vecsA && o.vecsB);
    var T = useModel ? t.blended : t.lexical;
    var wa = na.map(function (x) { return x ? x.split(' ').length : 0; });
    var wb = nb.map(function (x) { return x ? x.split(' ').length : 0; });
    var s2a = na.map(function (x) { return shingleSet(x, 2); }), s2b = nb.map(function (x) { return shingleSet(x, 2); });
    var s3a = na.map(function (x) { return shingleSet(x, 3); }), s3b = nb.map(function (x) { return shingleSet(x, 3); });
    var cands = [];
    for (var i = 0; i < ca.length; i++) {
      if (usedA[i] || !na[i]) continue;
      for (var j = 0; j < cb.length; j++) {
        if (usedB[j] || !nb[j]) continue;
        var short = Math.min(wa[i], wb[j]) < SHORT_WORDS;
        var lex = short ? jaccard(s2a[i], s2b[j]) : jaccard(s3a[i], s3b[j]);
        var emb = useModel && o.vecsA[i] && o.vecsB[j] ? Math.max(0, deps.embed.dot(o.vecsA[i], o.vecsB[j])) : null;
        var score = useModel && emb !== null ? 0.5 * lex + 0.5 * emb : lex;
        if (score >= T) cands.push({ ai: i, bi: j, score: score });
      }
    }
    cands.sort(function (p, q) { return q.score - p.score || Math.abs(p.ai - p.bi) - Math.abs(q.ai - q.bi) || p.ai - q.ai; });
    cands.forEach(function (c) {
      if (usedA[c.ai] || usedB[c.bi]) return;
      usedA[c.ai] = true; usedB[c.bi] = true;
      pairs.push({ ai: c.ai, bi: c.bi, exact: false, score: c.score });
    });
    pairs.sort(function (p, q) { return p.ai - q.ai; });
    var keep = lis(pairs.map(function (p) { return p.bi; }));
    pairs.forEach(function (p, k) { p.moved = !keep.has(k); });
    return {
      mode: useModel ? 'rules+model' : 'rules-only', threshold: T, pairs: pairs, warnings: warnings, ca: ca, cb: cb,
      removed: ca.map(function (c, i) { return i; }).filter(function (i) { return !usedA[i] && na[i]; }),
      added: cb.map(function (c, j) { return j; }).filter(function (j) { return !usedB[j] && nb[j]; })
    };
  }
  // ---------- labels ----------
  function inside(f, c) { return f.span.start >= c.start && f.span.end <= c.end; }
  function clauseFacts(res, c) {
    var items = {};
    var numbers = {};
    (res.findings || []).forEach(function (f) {
      if (!inside(f, c)) return;
      items[f.itemId] = true;
      (f.numbers || []).forEach(function (n) { if (!numbers[n.key]) numbers[n.key] = n; });
    });
    return { items: items, numbers: numbers };
  }
  function docHas(res, itemId) { return (res.findings || []).some(function (f) { return f.itemId === itemId; }); }
  function numVal(n) { return n.months !== undefined && n.months !== null ? n.months : n.value; }
  function numUnit(n) { return n.kind === 'duration' ? (n.months !== undefined && n.months !== null ? 'months' : n.unit) : (n.kind || n.unit); }
  function fmtNum(n) {
    if (n.kind === 'money') return deps.numbers.formatMoney(n.value);
    if (n.kind === 'percent') return n.value + '%';
    if (n.kind === 'duration') { var v = numVal(n); var u = numUnit(n); return v + ' ' + (v === 1 ? u.replace(/s$/, '') : u); }
    if (n.kind === 'multiple') return n.value + ' months of rent';
    return String(n.value);
  }
  function itemTitle(res, id) {
    var it = ((res.checklist && res.checklist.items) || []).filter(function (x) { return x.id === id; })[0];
    return it ? it.title : id;
  }
  function out(label, reason, rule) { return { label: label, reason: reason, rule: rule }; }
  // ctx: { side, roleIds: [first, second], rules (compare.json type entry), A, B (pipeline results), detA, detB }
  function labelChange(ch, ctx) {
    if (ch.kind === 'cosmetic') return out('neutral', 'Only spacing, capital letters, punctuation or numbering changed.', 'cosmetic');
    if (ch.kind === 'moved') return out('neutral', 'The clause moved to another place with the same wording.', 'moved');
    var rules = ctx.rules || { numbers: {}, riskOnly: {}, mustState: {}, labels: {} };
    var side = ctx.side;
    var firstIsYou = ctx.roleIds[0] === side;
    var fa = ch.ai !== undefined ? clauseFacts(ctx.A, ctx.ca[ch.ai]) : { items: {}, numbers: {} };
    var fb = ch.bi !== undefined ? clauseFacts(ctx.B, ctx.cb[ch.bi]) : { items: {}, numbers: {} };
    // Rule 2: a number with a stated better direction changed.
    if (ch.kind === 'changed') {
      var decisions = [];
      Object.keys(rules.numbers || {}).forEach(function (key) {
        var a = fa.numbers[key];
        var b = fb.numbers[key];
        if (!a || !b || numVal(a) === null || numVal(b) === null || numUnit(a) !== numUnit(b) || numVal(a) === numVal(b)) return;
        var better = rules.numbers[key];
        if (!firstIsYou) better = better === 'lower' ? 'higher' : 'lower';
        var went = numVal(b) < numVal(a) ? 'lower' : 'higher';
        decisions.push({ good: went === better, text: (rules.labels[key] || key) + ' ' + fmtNum(a) + ' -> ' + fmtNum(b) });
      });
      if (decisions.length && decisions.every(function (d) { return d.good === decisions[0].good; })) {
        return out(decisions[0].good ? 'favourable' : 'unfavourable', decisions.map(function (d) { return d.text; }).join('; '), 'number');
      }
    }
    // Rules 3 and 4: an item present on one side only. The other version must not state it anywhere else.
    var itemIds = Object.keys(fa.items).concat(Object.keys(fb.items)).filter(function (x, i, a) { return a.indexOf(x) === i; });
    var d3 = [];
    itemIds.forEach(function (id) {
      var inA = !!fa.items[id];
      var inB = !!fb.items[id];
      if (inA === inB) return;
      var elsewhere = inB ? docHas(ctx.A, id) : docHas(ctx.B, id);
      if (elsewhere) return;
      var title = itemTitle(inA ? ctx.A : ctx.B, id);
      if (rules.riskOnly[id] === side) d3.push({ good: inA, text: inB ? 'New: ' + title + '.' : 'Removed: ' + title + '.', rule: 'riskOnly' });
      else if (rules.mustState[id] === side) d3.push({ good: inB, text: inB ? 'New: ' + title + '.' : 'Removed: ' + title + '.', rule: 'mustState' });
    });
    if (d3.length && d3.every(function (d) { return d.good === d3[0].good; })) return out(d3[0].good ? 'favourable' : 'unfavourable', d3.map(function (d) { return d.text; }).join(' '), d3[0].rule);
    // Rule 5: a discretion or penalty that tilts the balance appears or goes away.
    if (ctx.detA && ctx.detB) {
      var sa = ch.ai !== undefined ? deps.balance.signals(ctx.A.text, ctx.ca[ch.ai], ctx.detA, side) : { against: false, forYou: false };
      var sb = ch.bi !== undefined ? deps.balance.signals(ctx.B.text, ctx.cb[ch.bi], ctx.detB, side) : { against: false, forYou: false };
      var gainAgainst = sb.against && !sa.against;
      var lostAgainst = sa.against && !sb.against;
      var gainFor = sb.forYou && !sa.forYou;
      var lostFor = sa.forYou && !sb.forYou;
      var bad = gainAgainst || lostFor;
      var good = lostAgainst || gainFor;
      if (bad !== good) {
        var what = gainAgainst ? 'A penalty on you or a discretion for the other side was added.' : lostFor ? 'A penalty on the other side or a discretion for you was removed.'
          : lostAgainst ? 'A penalty on you or a discretion for the other side was removed.' : 'A penalty on the other side or a discretion for you was added.';
        return out(good ? 'favourable' : 'unfavourable', what, 'balance');
      }
    }
    return out(REVIEW, 'No checklist rule can tell whether this helps you. Read both versions.', 'none');
  }
  // B7: a change involves numbers when the figures (rates, fees, amounts, durations, dates) of the two versions differ. Spacing, commas, ordinal endings
  // (2 nd / 2nd), currency marks and list markers such as "7." are not figures, so a re-typeset clause is not a number change.
  function figuresOf(t) { return (t.replace(/(\d),(?=\d{2,3}(?!\d))/g, '$1').match(/\d+(?:\.\d+)?/g) || []); }
  function stripMark(t) { return t.replace(/^\s*\(?\d{1,3}[.)]\s+/, ''); }
  function sameFigures(x, y) { return figuresOf(x).sort().join(' ') === figuresOf(y).sort().join(' '); }
  // Returns { numeric, swap, pairs: ["3.35% -> 3.75%"] } for one change. swap: a figure was replaced by another figure.
  function numberInfo(ch, ta, tb) {
    var pairs = [];
    if (ch.kind === 'added' || ch.kind === 'removed') return { numeric: figuresOf(stripMark(ch.kind === 'added' ? tb : ta)).length > 0, swap: false, pairs: pairs };
    if (ch.kind !== 'changed') return { numeric: false, swap: false, pairs: pairs };
    var numeric = !sameFigures(stripMark(ta), stripMark(tb));
    var swap = false;
    if (numeric && ch.wordDiff) {
      var d = ch.wordDiff;
      for (var i = 0; i < d.length; i++) {
        if (d[i].op === 'same') continue;
        var nx = d[i + 1];
        if (d[i].op === 'del' && nx && nx.op === 'ins') {
          if (!sameFigures(d[i].text, nx.text)) { pairs.push(d[i].text + ' -> ' + nx.text); if (figuresOf(d[i].text).length && figuresOf(nx.text).length) swap = true; }
          i++;
        } else if (figuresOf(d[i].text).length) pairs.push(d[i].op === 'del' ? d[i].text + ' -> (removed)' : '(added) -> ' + d[i].text);
      }
    }
    return { numeric: numeric, swap: swap, pairs: pairs.slice(0, 3) };
  }
  function sameText(a, b) { return a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim(); }
  // Builds the change list from an alignment. A, B pipeline results; side: role id; data: compare.json.
  function buildChanges(al, A, B, side, data, rolesData) {
    var type = A.docType && A.docType.type;
    var rules = data && data.types ? data.types[type] : null;
    var detA = rolesData ? deps.roles.detect(A, rolesData) : null;
    var detB = rolesData ? deps.roles.detect(B, rolesData) : null;
    var roleIds = detA ? detA.roles.map(function (r) { return r.id; }) : [];
    var ctx = { side: side, roleIds: roleIds, rules: rules, A: A, B: B, ca: al.ca, cb: al.cb, detA: detA, detB: detB };
    var cfg = Object.assign({}, DEFAULTS, data && data.align || {});
    var changes = [];
    var unchanged = 0;
    var nA = Math.max(1, al.ca.length), nB = Math.max(1, al.cb.length);
    al.pairs.forEach(function (p) {
      var ta = A.text.slice(al.ca[p.ai].start, al.ca[p.ai].end);
      var tb = B.text.slice(al.cb[p.bi].start, al.cb[p.bi].end);
      var ch = { ai: p.ai, bi: p.bi, aSpan: { start: al.ca[p.ai].start, end: al.ca[p.ai].end }, bSpan: { start: al.cb[p.bi].start, end: al.cb[p.bi].end }, pos: p.ai / nA };
      if (p.exact) {
        var same = sameText(ta, tb);
        if (p.moved) ch.kind = 'moved';
        else if (same) { unchanged++; return; }
        else ch.kind = 'cosmetic';
      } else {
        ch.kind = 'changed';
        ch.moved = !!p.moved;
        ch.wordDiff = wordDiff(ta, tb, cfg.maxDiffTokens);
      }
      changes.push(ch);
    });
    al.removed.forEach(function (i) { changes.push({ kind: 'removed', ai: i, aSpan: { start: al.ca[i].start, end: al.ca[i].end }, pos: i / nA }); });
    al.added.forEach(function (j) { changes.push({ kind: 'added', bi: j, bSpan: { start: al.cb[j].start, end: al.cb[j].end }, pos: j / nB }); });
    changes.sort(function (p, q) { return p.pos - q.pos; });
    changes.forEach(function (ch, k) {
      var l = labelChange(ch, ctx);
      ch.id = 'chg-' + (k + 1);
      ch.label = l.label; ch.reason = l.reason; ch.rule = l.rule;
      ch.decided = l.label !== REVIEW;
      var ni = numberInfo(ch, ch.aSpan ? A.text.slice(ch.aSpan.start, ch.aSpan.end) : '', ch.bSpan ? B.text.slice(ch.bSpan.start, ch.bSpan.end) : '');
      ch.numeric = ni.numeric;
      ch.numberRank = !ni.numeric ? 3 : ch.decided ? 0 : ni.swap ? 1 : 2;
      if (ni.pairs.length) ch.numberChanges = ni.pairs;
      delete ch.pos;
    });
    // B7: changes involving numbers come first, in this order: decided by a rule, a figure replaced by another figure (3.35% -> 3.75%), any other
    // change with a figure; then the rest. Document order inside each group. Every change stays in the list; ids keep the document order.
    changes = changes.map(function (ch, i) { return { ch: ch, i: i }; }).sort(function (p, q) { return p.ch.numberRank - q.ch.numberRank || p.i - q.i; })
      .map(function (x) { return x.ch; });
    changes.forEach(function (ch) { delete ch.numberRank; });
    return { changes: changes, unchanged: unchanged, roleIds: roleIds, roleLabels: detA ? detA.roles.map(function (r) { return { id: r.id, label: r.label }; }) : [] };
  }
  function embedAll(embedder, texts) {
    if (!embedder || embedder.status !== 'ready') return Promise.resolve(null);
    return embedder.embed(texts).then(function (v) { return v; }, function () { return null; });
  }
  // Refuses when the two versions are not the same kind of document (finding 13).
  function typeCheck(A, B) {
    var a = A && A.docType && A.docType.type;
    var b = B && B.docType && B.docType.type;
    if (!a || a === 'unsure' || A.needsTypePick) return { ok: false, aType: a || null, bType: b || null, reason: 'The type of version A is not known. Pick it first.' };
    if (!b || b === 'unsure' || B.needsTypePick || a !== b) return { ok: false, aType: a, bType: b || null, reason: 'These look like different kinds of document.' };
    return { ok: true, aType: a, bType: b };
  }
  // opts: { A, B (pipeline results), side, data (compare.json), roles (roles.json), embedder }. Returns a Promise of the comparison.
  function run(opts) {
    var A = opts.A, B = opts.B;
    var tc = typeCheck(A, B);
    if (!tc.ok) return Promise.resolve({ status: 'refused', reason: tc.reason, aType: tc.aType, bType: tc.bType });
    var cfg = Object.assign({}, DEFAULTS, opts.data && opts.data.align || {});
    var ca = A.clauses.slice(0, cfg.maxClauses);
    var cb = B.clauses.slice(0, cfg.maxClauses);
    var ta = ca.map(function (c) { return A.text.slice(c.start, c.end); });
    var tb = cb.map(function (c) { return B.text.slice(c.start, c.end); });
    return Promise.all([embedAll(opts.embedder, ta), embedAll(opts.embedder, tb)]).then(function (v) {
      var ok = v[0] && v[1] && v[0].length === ta.length && v[1].length === tb.length;
      var al = align(A, B, { vecsA: ok ? v[0] : null, vecsB: ok ? v[1] : null, t: { blended: cfg.blended, lexical: cfg.lexical }, max: cfg.maxClauses });
      return summarise(al, A, B, opts);
    });
  }
  // Synchronous variant for rules-only runs and tests.
  function runSync(opts) {
    var tc = typeCheck(opts.A, opts.B);
    if (!tc.ok) return { status: 'refused', reason: tc.reason, aType: tc.aType, bType: tc.bType };
    var cfg = Object.assign({}, DEFAULTS, opts.data && opts.data.align || {});
    var al = align(opts.A, opts.B, { vecsA: opts.vecsA || null, vecsB: opts.vecsB || null, t: { blended: cfg.blended, lexical: cfg.lexical }, max: cfg.maxClauses });
    return summarise(al, opts.A, opts.B, opts);
  }
  function summarise(al, A, B, opts) {
    var side = opts.side;
    var built = buildChanges(al, A, B, side, opts.data, opts.roles);
    if (built.roleIds.indexOf(side) < 0) side = built.roleIds[0] || side;
    if (side !== opts.side) built = buildChanges(al, A, B, side, opts.data, opts.roles);
    var counts = { favourable: 0, unfavourable: 0, neutral: 0, review: 0, added: 0, removed: 0, changed: 0, moved: 0, cosmetic: 0, numeric: 0, unchanged: built.unchanged };
    built.changes.forEach(function (c) {
      counts[c.label === REVIEW ? 'review' : c.label]++;
      counts[c.kind]++;
      if (c.numeric) counts.numeric++;
    });
    var label = (built.roleLabels.filter(function (r) { return r.id === side; })[0] || {}).label || side;
    return {
      status: 'ok', mode: al.mode, side: side, sideLabel: label, roles: built.roleLabels, changes: built.changes, counts: counts, warnings: al.warnings,
      top: built.changes.filter(function (c) { return c.label === 'unfavourable'; }).slice(0, 3), docType: A.docType.type
    };
  }
  // Export lines with both quotes. Quotes come from the redacted texts, cut at a word boundary after max characters.
  function exportLines(cmp, A, B, max) {
    if (!cmp || cmp.status !== 'ok') return [];
    var cap = max || 240;
    function q(d, s) { var t = d.text.slice(s.start, s.end).replace(/\s+/g, ' ').trim(); return t.length > cap ? t.slice(0, cap).replace(/\s+\S*$/, '') + ' ...' : t; }
    var c = cmp.counts;
    var lines = ['Compared for: ' + cmp.sideLabel + '. Favourable ' + c.favourable + ', unfavourable ' + c.unfavourable + ', neutral ' + c.neutral + ', changed - review ' + c.review + '. Both versions are quoted from the redacted text.'];
    cmp.changes.forEach(function (ch, i) {
      var head = (i + 1) + '. ' + ch.kind + ' (' + ch.label + '): ' + ch.reason;
      lines.push(head);
      if (ch.aSpan) lines.push('   Version A: "' + q(A, ch.aSpan) + '"');
      if (ch.bSpan) lines.push('   Version B: "' + q(B, ch.bSpan) + '"');
    });
    return lines;
  }
  return { validate: validate, normalise: normalise, jaccard: jaccard, shingleSet: shingleSet, lis: lis, wordDiff: wordDiff, align: align, labelChange: labelChange,
    buildChanges: buildChanges, typeCheck: typeCheck, run: run, runSync: runSync, exportLines: exportLines, REVIEW: REVIEW, DEFAULTS: DEFAULTS };
});
