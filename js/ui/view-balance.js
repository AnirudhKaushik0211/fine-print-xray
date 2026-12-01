/* Balance tab (addendum 21.9): per-party counts as <meter> elements with visible numbers, a tilt line for the chosen side, drill-down to the
 * clauses, and explicit indemnity and liability-cap flags. Registers on the `balance` extension mount. Text goes in through textContent only.
 * No inline styles: <meter> needs none, which keeps the page inside its CSP. */
(function (root) {
  'use strict';
  var FPX = root.FPX = root.FPX || {};
  var LABELS = { obligations: 'Obligations', penalties: 'Penalties borne', discretions: 'Discretions held' };
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function clauseNo(res) {
    var idx = {};
    (res.clauses || []).forEach(function (c, i) { idx[c.start + ':' + c.end] = i + 1; });
    return function (span) { return idx[span.start + ':' + span.end] || '?'; };
  }
  function drill(res, ctx, title, spans) {
    var no = clauseNo(res);
    var d = el('details', 'drill');
    d.appendChild(el('summary', null, title + ' (' + spans.length + ')'));
    var ul = el('ul', 'plain');
    spans.forEach(function (s) {
      var li = el('li');
      li.appendChild(el('strong', null, 'Clause ' + no(s) + ': '));
      li.appendChild(document.createTextNode(ctx.quoteOf(s)));
      ul.appendChild(li);
    });
    d.appendChild(ul);
    return d;
  }
  function render(node, ctx) {
    var res = ctx.result;
    var b = res && res.addendum && res.addendum.balance;
    if (!b) return;
    var ui = FPX.addendumUi;
    node.appendChild(el('p', 'muted', 'Who is asked to do, pay or accept what. ' + b.note));
    if (b.status !== 'ok') { node.appendChild(el('p', 'cannot', 'Cannot compute: ' + b.reason)); return; }
    var row = el('div', 'row');
    var lab = el('label', null, 'Your side');
    lab.setAttribute('for', 'your-side');
    var sel = el('select');
    sel.id = 'your-side';
    b.roles.forEach(function (r) {
      var o = el('option', null, r.label);
      o.value = r.id;
      if (r.id === b.yourSide) o.selected = true;
      sel.appendChild(o);
    });
    sel.addEventListener('change', function () { ui.setSide(sel.value); });
    row.appendChild(lab);
    row.appendChild(sel);
    node.appendChild(row);
    var label = {};
    b.roles.forEach(function (r) { label[r.id] = r.label; });
    var tilt = el('p', 'big tilt', b.tilt.text);
    tilt.setAttribute('data-tilt', b.tilt.result);
    node.appendChild(tilt);
    node.appendChild(el('p', 'formula', 'Against you = penalties on you + discretions held by the other side (' + b.tilt.against + '). For you = penalties on the other side + discretions you hold (' + b.tilt.forYou + ').'));
    if (b.mutual) node.appendChild(el('p', 'muted', 'This looks like a mutual agreement, so the two sides are interchangeable. Read the counts with care.'));
    var max = 1;
    b.roles.forEach(function (r) { Object.keys(b.counts[r.id]).forEach(function (k) { if (b.counts[r.id][k] > max) max = b.counts[r.id][k]; }); });
    var wrap = el('div', 'balance-grid');
    b.roles.forEach(function (r) {
      var card = el('article', 'cost-card');
      card.appendChild(el('h5', null, r.label + (r.id === b.yourSide ? ' (you)' : '')));
      if (r.defined && r.defined.length) card.appendChild(el('p', 'muted', 'Named in the document as: ' + r.defined.join(', ')));
      ['obligations', 'penalties', 'discretions'].forEach(function (cat) {
        var n = b.counts[r.id][cat];
        var line = el('div', 'meter-row');
        var id = 'meter-' + r.id + '-' + cat;
        var l = el('label', null, LABELS[cat] + ': ' + n);
        l.setAttribute('for', id);
        var m = el('meter');
        m.id = id;
        m.setAttribute('min', '0');
        m.setAttribute('max', String(max));
        m.setAttribute('value', String(n));
        m.textContent = String(n);
        line.appendChild(l);
        line.appendChild(m);
        card.appendChild(line);
        if (b.spans[cat][r.id].length) card.appendChild(drill(res, ctx, LABELS[cat] + ' for ' + r.label, b.spans[cat][r.id]));
      });
      wrap.appendChild(card);
    });
    node.appendChild(wrap);
    var flags = el('section', 'addendum-section');
    flags.appendChild(el('h4', null, 'Indemnity and liability cap'));
    if (!b.indemnity.length && !b.liabilityCap.length) flags.appendChild(el('p', 'muted', 'No indemnity or liability-cap clause was found.'));
    b.indemnity.forEach(function (x) {
      var who = x.by.map(function (r) { return label[r]; }).join(' and ');
      flags.appendChild(el('p', 'flag', 'Indemnity' + (who ? ' by ' + who : '') + (x.for ? ' for ' + label[x.for] : '') + ': worth checking.'));
      flags.appendChild(el('blockquote', 'quote', ctx.quoteOf(x.span)));
    });
    b.liabilityCap.forEach(function (x) {
      var who = x.limits.map(function (r) { return label[r]; }).join(' and ');
      flags.appendChild(el('p', 'flag', 'Liability cap' + (who ? ' limiting ' + who : '') + ': worth checking.'));
      flags.appendChild(el('blockquote', 'quote', ctx.quoteOf(x.span)));
    });
    node.appendChild(flags);
    if (b.unattributed.length) node.appendChild(drill(res, ctx, 'Clauses where the acting party is not clear (not counted)', b.unattributed.map(function (u) { return u.span; })));
  }
  if (FPX.tabs && !(FPX.addendumUi && FPX.addendumUi.HIDDEN.balance)) FPX.tabs.registerExtension('balance', { label: 'Balance', render: render });
})(typeof self !== 'undefined' ? self : this);
