/* Addendum Tier 1 UI (extension points of docs/extension-points.md). Registers renderers for costs-deadlines, vague-wording and questions,
 * supplies the quote and location hooks used by the checklist, and holds the optional "Your city" value in this closure only.
 * Document text goes in through textContent or text nodes. Nothing here touches the network, storage or the original text. */
(function (root) {
  'use strict';
  var FPX = root.FPX = root.FPX || {};
  // Tier hide rule (design 24): a feature is listed here only if its unit tests fail at validation. Empty means every feature is shown.
  var HIDDEN = {};
  var data = { glossary: null, vague: null, roles: null, places: null, overreach: null, compare: null, law: null };
  var city = '';
  var side = '';
  var rerender = null;
  var cache = { res: null, city: null, side: null, cmp: null, out: null };
  var tipSeq = 0;
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function warn(code, name) { if (typeof console !== 'undefined' && console.warn) console.warn('[fpx]', code, name); }
  // fetchJson(path) -> Promise. A file that fails to load or validate turns off only the feature that needs it.
  function loadData(fetchJson) {
    function one(key, path, build) {
      return fetchJson(path).then(function (j) { try { data[key] = build(j); } catch (e) { data[key] = null; warn('ADDENDUM_DATA_INVALID', key); } },
        function () { data[key] = null; warn('ADDENDUM_DATA_MISSING', key); });
    }
    return Promise.all([
      one('glossary', 'data/glossary.json', function (j) { return FPX.glossary.compile(j); }),
      one('vague', 'data/vague.json', function (j) { return FPX.vague.validate(j); }),
      one('roles', 'data/roles.json', function (j) { return FPX.roles.validate(j); }),
      one('compare', 'data/compare.json', function (j) { return FPX.compare.validate(j); }),
      one('places', 'data/places.json', function (j) { return FPX.jurisdiction.compile(j); }),
      one('overreach', 'data/overreach.json', function (j) { return FPX.overreach.validate(j); }),
      one('law', 'data/law/india-redflags.json', function (j) { return FPX.law.validate(j); })
    ]);
  }
  function getCity() { return city; }
  function setCity(v) {
    var r = FPX.jurisdiction.validateCity(v);
    if (!r.ok) return r;
    city = r.value;
    if (rerender) rerender();
    return r;
  }
  function getSide() { return side; }
  function setSide(v) { side = typeof v === 'string' ? v : ''; if (rerender) rerender(); }
  function getData() { return data; }
  function setRerender(fn) { rerender = fn; }
  // env: { layout, toOriginal, today }. Returns a copy of the result with an `addendum` object; cached per result and city.
  function attach(result, env) {
    if (!result) return result;
    var cmpVersion = FPX.compareUi ? FPX.compareUi.version() : 0;
    if (cache.res === result && cache.city === city && cache.side === side && cache.cmp === cmpVersion && cache.out) return cache.out;
    var e = Object.assign({}, env || {}, { city: city, yourSide: side, hidden: HIDDEN });
    var a;
    try { a = FPX.addendum.compute(result, data, e); } catch (err) { warn('ADDENDUM_FAILED', 'compute'); a = null; }
    if (a && FPX.compareUi && !HIDDEN.compare) {
      var lines = FPX.compareUi.exportLines();
      if (lines.length) a.sections = (a.sections || []).concat([{ title: 'Changes between versions', lines: lines }]);
    }
    var out = a ? Object.assign({}, result, { addendum: a }) : result;
    cache = { res: result, city: city, side: side, cmp: cmpVersion, out: out };
    return out;
  }
  // ---------- jargon tooltips ----------
  function termWidget(termId, shown, meaning) {
    var id = 'tip-' + termId + '-' + (++tipSeq);
    var wrap = el('span', 'term-wrap');
    var b = el('button', 'term', shown);
    b.type = 'button';
    b.setAttribute('aria-describedby', id);
    var tip = el('span', 'tip', meaning);
    tip.id = id;
    tip.setAttribute('role', 'tooltip');
    wrap.appendChild(b);
    wrap.appendChild(tip);
    wrap.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') tip.setAttribute('data-dismissed', 'true'); });
    ['mouseenter', 'focusin'].forEach(function (n) { wrap.addEventListener(n, function () { tip.removeAttribute('data-dismissed'); }); });
    return wrap;
  }
  // Rebuilds a quote element so glossary terms inside it become tooltip buttons. Only when the shown text is the redacted slice of R.
  function decorateQuote(node, span, shownText, view) {
    var a = view && view.addendum;
    if (!a || !a.marks || HIDDEN.glossary || !data.glossary) return;
    if (view.text.slice(span.start, span.end) !== shownText) return;
    var marks = FPX.glossary.marksIn(a.marks, span.start, span.end);
    if (!marks.length) return;
    while (node.firstChild) node.removeChild(node.firstChild);
    var pos = span.start;
    marks.forEach(function (m) {
      if (m.start > pos) node.appendChild(document.createTextNode(view.text.slice(pos, m.start)));
      var t = data.glossary.byId[m.termId];
      node.appendChild(termWidget(m.termId, view.text.slice(m.start, m.end), t.meaning));
      pos = m.end;
    });
    if (pos < span.end) node.appendChild(document.createTextNode(view.text.slice(pos, span.end)));
  }
  function locationText(f, view) {
    var a = view && view.addendum;
    var loc = a && !HIDDEN.location ? a.locations[f.id] : null;
    return loc ? FPX.location.describe(loc) + (loc.buried ? ' (buried)' : '') : null;
  }
  // ---------- renderers ----------
  function section(title, intro) {
    var s = el('section', 'addendum-section');
    s.appendChild(el('h4', null, title));
    if (intro) s.appendChild(el('p', 'muted', intro));
    return s;
  }
  function download(name, mime, text) {
    var blob = new Blob([text], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function renderCard(c) {
    var card = el('article', 'cost-card');
    card.appendChild(el('h5', null, c.title));
    if (c.status === 'ok') {
      card.appendChild(el('p', 'big', c.headline));
      card.appendChild(el('p', 'formula', 'Formula: ' + c.formula));
      if (c.inputs.length) {
        var ul = el('ul', 'plain');
        c.inputs.forEach(function (i) { ul.appendChild(el('li', null, i.label + ': ' + i.text)); });
        card.appendChild(ul);
      }
      c.steps.forEach(function (s) { card.appendChild(el('p', 'muted', s)); });
    } else card.appendChild(el('p', 'cannot', 'Cannot compute: ' + c.reason));
    return card;
  }
  function renderCosts(node, ctx) {
    var view = ctx.result;
    var a = view && view.addendum;
    if (!a) return;
    if (!HIDDEN.truecost && a.trueCost && (a.trueCost.cards.length || a.trueCost.extras.length)) {
      var s1 = section('Headline vs true cost', 'The stated figure beside the figure worked out from the document. Formulas are shown.');
      a.trueCost.cards.forEach(function (c) { s1.appendChild(renderCard(c)); });
      if (a.trueCost.extras.length) {
        var ul = el('ul', 'plain extras');
        a.trueCost.extras.forEach(function (x) { ul.appendChild(el('li', x.found ? '' : 'muted', x.label + ': ' + (x.found ? 'found. ' : '') + x.text)); });
        s1.appendChild(ul);
      }
      node.appendChild(s1);
    }
    if (!HIDDEN.deadline && a.deadline) {
      var d = a.deadline;
      var s2 = section('Renewal and notice deadline');
      if (d.status === 'ok') {
        s2.appendChild(el('p', 'big', d.message));
        s2.appendChild(el('p', 'formula', 'Formula: ' + d.formula));
        var msg = el('p', 'muted');
        msg.setAttribute('role', 'status');
        var btn = el('button', null, 'Add to calendar (.ics)');
        btn.type = 'button';
        btn.addEventListener('click', function () {
          var ics;
          try { ics = FPX.ics.build({ cancelBy: d.cancelBy, typeLabel: d.typeLabel, formula: d.formula, now: new Date(), uid: FPX.ics.newUid() }); } catch (e) { msg.textContent = 'The reminder could not be created.'; return; }
          if (ctx.checkText && !ctx.checkText(FPX.ics.checkable(ics))) { msg.textContent = 'Blocked: the reminder file failed the personal-details check.'; return; }
          download(FPX.ics.FILE_NAME, FPX.ics.MIME, ics);
          msg.textContent = 'Downloaded ' + FPX.ics.FILE_NAME + '. It is created on this device.';
        });
        s2.appendChild(btn);
        s2.appendChild(msg);
      } else if (d.status === 'cannot_compute') {
        s2.appendChild(el('p', 'cannot', d.message));
      } else s2.appendChild(el('p', 'muted', d.message));
      node.appendChild(s2);
    }
    if (!HIDDEN.jurisdiction && data.places) {
      var s3 = section('Distant forum check', 'Optional. Your city stays in this tab and is not saved, sent or written into any export.');
      var row = el('div', 'row');
      var lab = el('label', null, 'Your city');
      lab.setAttribute('for', 'user-city');
      var inp = el('input');
      inp.id = 'user-city';
      inp.type = 'text';
      inp.maxLength = 60;
      inp.autocomplete = 'off';
      inp.value = city;
      var err = el('p', 'error', '');
      err.setAttribute('role', 'alert');
      err.hidden = true;
      inp.addEventListener('change', function () {
        var r = FPX.jurisdiction.validateCity(inp.value);
        if (!r.ok) { err.textContent = r.error; err.hidden = false; return; }
        err.hidden = true;
        setCity(r.value);
      });
      row.appendChild(lab);
      row.appendChild(inp);
      s3.appendChild(row);
      s3.appendChild(err);
      var j = a.jurisdiction;
      if (!j || j.status === 'none') s3.appendChild(el('p', 'muted', 'No exclusive-jurisdiction or arbitration-seat clause was found.'));
      else j.items.forEach(function (x) {
        var p = el('p', x.distant ? 'flag' : 'muted', x.text);
        s3.appendChild(p);
        s3.appendChild(el('blockquote', 'quote', ctx.quoteOf(x.span)));
      });
      node.appendChild(s3);
    }
  }
  function renderWording(node, ctx) {
    var a = ctx.result && ctx.result.addendum;
    if (!a) return;
    var s1 = section('Vague wording', 'Phrases with no fixed meaning. Ask for a number, a list or a notice period.');
    if (HIDDEN.vague || !a.vague.length) s1.appendChild(el('p', 'muted', 'No vague-wording markers were found.'));
    else a.vague.forEach(function (v) {
      var card = el('article', 'finding-card');
      var h = el('p', null);
      h.appendChild(el('strong', null, v.label));
      h.appendChild(el('span', 'badge', v.kind.replace('_', ' ')));
      h.appendChild(el('span', 'badge badge-rule', 'Rule'));
      card.appendChild(h);
      card.appendChild(el('p', null, v.note + ' ' + v.text));
      card.appendChild(el('blockquote', 'quote', ctx.quoteOf(v.span)));
      s1.appendChild(card);
    });
    node.appendChild(s1);
    if (!HIDDEN.overreach && a.overreach.length) {
      var s2 = section('IP and confidentiality overreach', 'Wording that may claim more than the job or project needs.');
      a.overreach.forEach(function (o) {
        var card = el('article', 'finding-card');
        var h = el('p', null);
        h.appendChild(el('strong', null, o.label));
        h.appendChild(el('span', 'badge sev-' + o.severity, o.severity));
        h.appendChild(el('span', 'badge badge-rule', 'Rule, ' + o.confidence + ' confidence'));
        card.appendChild(h);
        card.appendChild(el('p', null, o.note));
        card.appendChild(el('blockquote', 'quote', ctx.quoteOf(o.span)));
        s2.appendChild(card);
      });
      node.appendChild(s2);
    }
    if (!HIDDEN.glossary && data.glossary) {
      var s3 = section('Terms explained', 'Plain meanings for legal terms found in this document. Not legal advice.');
      if (!a.terms.length) s3.appendChild(el('p', 'muted', 'No terms from the glossary were found.'));
      var ul = el('ul', 'plain');
      a.terms.forEach(function (t) {
        var li = el('li');
        li.appendChild(termWidget(t.termId, t.term, t.meaning));
        li.appendChild(document.createTextNode(': ' + t.meaning));
        ul.appendChild(li);
      });
      s3.appendChild(ul);
      node.appendChild(s3);
    }
  }
  function renderQuestions(node, ctx) {
    var a = ctx.result && ctx.result.addendum;
    if (!a || !a.questions || HIDDEN.questions) return;
    var q = a.questions;
    var intro = el('p', 'muted', 'Polite, ready-to-send wording, one question per sentence. Built from what is missing, flagged or vague in this document.');
    node.appendChild(intro);
    if (!q.all.length) { node.appendChild(el('p', null, 'No questions were generated for this document.')); return; }
    var ol = el('ol', 'questions');
    var showAll = false;
    function fill() {
      while (ol.firstChild) ol.removeChild(ol.firstChild);
      (showAll ? q.all : q.screen).forEach(function (x) { var li = el('li', null, x.text); li.id = x.id; ol.appendChild(li); });
    }
    fill();
    node.appendChild(ol);
    var row = el('div', 'row');
    if (q.all.length > q.screen.length) {
      var more = el('button', null, 'Show all ' + q.all.length);
      more.type = 'button';
      more.addEventListener('click', function () { showAll = !showAll; more.textContent = showAll ? 'Show first ' + q.screen.length : 'Show all ' + q.all.length; fill(); });
      row.appendChild(more);
    }
    var msg = el('p', 'muted');
    msg.setAttribute('role', 'status');
    var copy = el('button', null, 'Copy all questions');
    copy.type = 'button';
    copy.addEventListener('click', function () {
      var t = FPX.questions.toPlainText(q.all);
      if (ctx.checkText && !ctx.checkText(t)) { msg.textContent = 'Blocked: the questions failed the personal-details check.'; return; }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { msg.textContent = 'Copied.'; }, function () { msg.textContent = 'Copy was not allowed by the browser.'; });
      else msg.textContent = 'Copy is not available in this browser.';
    });
    row.appendChild(copy);
    node.appendChild(row);
    node.appendChild(msg);
  }
  function registerAll() {
    FPX.tabs.registerExtension('costs-deadlines', { render: renderCosts });
    FPX.tabs.registerExtension('vague-wording', { label: 'Wording and terms', render: renderWording });
    FPX.tabs.registerExtension('questions', { label: 'Questions to ask', render: renderQuestions });
  }
  FPX.addendumUi = { loadData: loadData, attach: attach, getCity: getCity, setCity: setCity, getSide: getSide, setSide: setSide, getData: getData, setRerender: setRerender, decorateQuote: decorateQuote,
    locationText: locationText, registerAll: registerAll, HIDDEN: HIDDEN, termWidget: termWidget };
  registerAll();
})(typeof self !== 'undefined' ? self : this);
