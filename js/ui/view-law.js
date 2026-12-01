/* Law notes tab (addendum 21.11): Indian-law pointers with citation, source quote, source link and date checked. Registers on the `law-notes`
 * extension mount. Text goes in through textContent only. The link opens only when the user clicks it; nothing is fetched by this page. */
(function (root) {
  'use strict';
  var FPX = root.FPX = root.FPX || {};
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  function render(node, ctx) {
    var a = ctx.result && ctx.result.addendum;
    var law = a && a.law;
    node.appendChild(el('p', 'muted', 'Pointers to Indian law that a term may conflict with. They come from a short curated list with a source for each entry. They are not legal advice and not a finding that any term is invalid.'));
    if (!law || law.status !== 'ok') { node.appendChild(el('p', null, 'No term in this document matched an entry in the list.')); return; }
    law.notes.forEach(function (n) {
      var card = el('article', 'finding-card');
      var h = el('p', null);
      h.appendChild(el('strong', null, n.title));
      h.appendChild(el('span', 'badge badge-rule', 'Rule'));
      card.appendChild(h);
      card.appendChild(el('p', null, n.text));
      if (n.span) card.appendChild(el('blockquote', 'quote', ctx.quoteOf(n.span)));
      else card.appendChild(el('p', 'muted', 'The document does not state something this rule expects, so there is no quote.'));
      card.appendChild(el('p', 'muted', 'Source: ' + FPX.law.citation(n) + '. Checked ' + n.checkedOn + '.'));
      card.appendChild(el('blockquote', 'quote', n.excerpt));
      var link = el('a', null, 'Open the source');
      link.href = n.sourceUrl;
      link.rel = 'noopener noreferrer';
      link.target = '_blank';
      card.appendChild(link);
      card.appendChild(el('p', 'muted', 'Question to ask: ' + n.question));
      node.appendChild(card);
    });
  }
  if (FPX.tabs && !(FPX.addendumUi && FPX.addendumUi.HIDDEN.law)) FPX.tabs.registerExtension('law-notes', { label: 'Law notes', render: render });
})(typeof self !== 'undefined' ? self : this);
