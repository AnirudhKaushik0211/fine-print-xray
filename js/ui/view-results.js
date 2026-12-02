/* Results rendering (design 13): aha summary, checklist findings, missing list, cost cards. All document text goes in through textContent. */
(function (root) {
  'use strict';
  var FPX = root.FPX = root.FPX || {};
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function badge(source, score) {
    return el('span', 'badge ' + (source === 'model' ? 'badge-model' : 'badge-rule'), source === 'model' ? 'Model' + (typeof score === 'number' ? ' ' + score.toFixed(2) : '') : 'Rule');
  }
  function linkButton(label, target) {
    var b = el('button', 'link', label);
    b.type = 'button';
    b.setAttribute('data-target', target);
    return b;
  }
  function renderAha(node, result) {
    clear(node);
    node.hidden = false;
    var R = FPX.report;
    node.appendChild(el('h3', null, 'The aha: what to look at first'));
    node.appendChild(el('p', 'muted', 'Document type: ' + R.typeLine(result)));
    var sum = result.summary;
    if (result.needsTypePick || !sum) { node.appendChild(el('p', null, 'Pick the document type to see the summary.')); return; }
    var ol = el('ol', 'top3');
    sum.top.forEach(function (t) {
      var li = el('li', 'risk');
      var head = el('div', 'risk-head');
      head.appendChild(el('strong', null, t.title));
      head.appendChild(t.source ? badge(t.source, t.modelScore) : el('span', 'badge badge-miss', 'Not found'));
      li.appendChild(head);
      li.appendChild(el('p', null, t.text));
      if (t.flagText) li.appendChild(el('p', 'flag', t.flagText));
      li.appendChild(linkButton(t.kind === 'found' ? 'Show in document' : 'Show in checklist', t.kind === 'found' ? 'finding:' + t.findingId : 'missing:' + t.itemId));
      ol.appendChild(li);
    });
    if (!sum.top.length) node.appendChild(el('p', null, 'No risks could be listed for this input.'));
    node.appendChild(ol);
    if (result.addendum && result.addendum.buriedLine) node.appendChild(el('p', 'flag buried', result.addendum.buriedLine));
    var hl = el('div', 'headline');
    hl.appendChild(el('strong', null, 'Headline cost: '));
    hl.appendChild(document.createTextNode(R.headlineText(sum.headline)));
    hl.appendChild(document.createTextNode(' '));
    hl.appendChild(linkButton('See the working', 'costs'));
    node.appendChild(hl);
    if (sum.mostImportantMissing) {
      var mm = el('div', 'headline');
      mm.appendChild(el('strong', null, 'Most important missing clause: '));
      mm.appendChild(document.createTextNode(sum.mostImportantMissing.title + '. ' + sum.mostImportantMissing.text + ' '));
      mm.appendChild(linkButton('Show in checklist', 'missing:' + sum.mostImportantMissing.itemId));
      node.appendChild(mm);
    }
  }
  // ctx: { quoteOf(span) -> string }
  function renderFindings(node, result, ctx) {
    clear(node);
    var byItem = {};
    (result.findings || []).forEach(function (f) { (byItem[f.itemId] = byItem[f.itemId] || []).push(f); });
    var clauseNo = {};
    (result.clauses || []).forEach(function (c, i) { clauseNo[c.start + ':' + c.end] = i + 1; });
    var any = false;
    ((result.checklist && result.checklist.items) || []).forEach(function (it) {
      var fs = byItem[it.id];
      if (!fs || !fs.length) return;
      any = true;
      var art = el('article', 'item');
      art.id = 'item-' + it.id;
      var h = el('h4', null, it.title);
      h.appendChild(el('span', 'badge sev-' + it.severity, it.severity));
      art.appendChild(h);
      fs.forEach(function (f) {
        var box = el('div', 'finding-card');
        var meta = el('p', 'muted');
        meta.appendChild(badge(f.source, f.score));
        meta.appendChild(document.createTextNode(' ' + f.confidence + ' confidence, clause ' + (clauseNo[f.span.start + ':' + f.span.end] || '?') + ' '));
        meta.appendChild(linkButton('Show in document', 'finding:' + f.id));
        box.appendChild(meta);
        var q = el('blockquote', 'quote', ctx.quoteOf(f.span));
        q.setAttribute('data-finding-id', f.id);
        if (ctx.decorateQuote) ctx.decorateQuote(q, f.span, q.textContent);
        box.appendChild(q);
        var where = ctx.locationText ? ctx.locationText(f) : null;
        if (where) box.appendChild(el('p', 'muted location', 'Where it is: ' + where));
        (it.flags || []).filter(function (x) { return f.flags.indexOf(x.id) >= 0; }).forEach(function (x) { box.appendChild(el('p', 'flag', 'Watch out: ' + x.text)); });
        art.appendChild(box);
      });
      node.appendChild(art);
    });
    if (!any) node.appendChild(el('p', 'muted', result.needsTypePick ? 'Pick a document type to see findings.' : 'No clauses from the checklist were found.'));
  }
  function renderMissing(ul, result, ctx) {
    clear(ul);
    var items = ((result.missing && result.missing.items) || []).concat((result.missing && result.missing.unclear) || []);
    items.forEach(function (m) {
      var li = el('li', 'missing-item');
      li.id = 'missing-' + m.itemId;
      li.tabIndex = -1;
      var h = el('strong', null, m.title);
      li.appendChild(h);
      li.appendChild(el('span', 'badge sev-' + m.severity, m.severity));
      li.appendChild(el('p', null, m.text));
      li.appendChild(el('p', 'muted', m.wording));
      li.appendChild(el('p', 'muted', 'Why it matters: ' + m.whyMatters));
      if (m.closestPassage) {
        li.appendChild(el('p', 'muted', m.closestPassage.family ? 'Passage that may cover this:' : 'Closest text, below the match threshold:'));
        li.appendChild(el('blockquote', 'quote muted', ctx.quoteOf(m.closestPassage.span)));
      }
      ul.appendChild(li);
    });
    if (!items.length && !result.needsTypePick) ul.appendChild(el('li', 'muted', 'None of the required clauses for this type is missing.'));
    ((result.missing && result.missing.warnings) || []).forEach(function (w) { ul.appendChild(el('li', 'warn', w)); });
  }
  function renderCosts(node, result) {
    clear(node);
    var R = FPX.report;
    var costs = result.costs || [];
    if (!costs.length) node.appendChild(el('p', 'muted', 'No calculator applies to this document type.'));
    costs.forEach(function (c) {
      var card = el('article', 'cost-card');
      card.id = 'cost-' + c.id.replace(/[^a-z0-9]+/gi, '-');
      card.appendChild(el('h4', null, c.title));
      if (c.status === 'ok') {
        card.appendChild(el('p', 'big', R.fmtValue(c)));
        card.appendChild(el('p', 'formula', 'Formula: ' + c.formula));
        if (c.inputs && c.inputs.length) {
          var ul = el('ul', 'plain');
          c.inputs.forEach(function (i) { ul.appendChild(el('li', null, i.label + ': ' + R.fmtInput(i))); });
          card.appendChild(ul);
        }
        (c.steps || []).forEach(function (s) { card.appendChild(el('p', 'muted', s)); });
      } else card.appendChild(el('p', 'cannot', 'Cannot compute: ' + (c.reason || 'not enough information')));
      node.appendChild(card);
    });
  }
  FPX.viewResults = { renderAha: renderAha, renderFindings: renderFindings, renderMissing: renderMissing, renderCosts: renderCosts, el: el, clear: clear };
})(typeof self !== 'undefined' ? self : this);