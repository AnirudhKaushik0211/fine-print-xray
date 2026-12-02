/* Document view (design 13): renders R (or, on request, the original) with textContent only.
 * Redacted view: placeholders are wrapped in span.ph, finding spans in mark.finding. Pure DOM, no state beyond its arguments. */
(function (root) {
  'use strict';
  var FPX = root.FPX = root.FPX || {};
  var SEV = { high: 3, medium: 2, low: 1 };
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  // Picks non-overlapping finding intervals, highest severity first. Returns { marks: [{start,end,finding}], markFor: { findingId: markFindingId } }.
  function flatten(findings, checklist) {
    var sev = {};
    ((checklist && checklist.items) || []).forEach(function (it) { sev[it.id] = SEV[it.severity] || 1; });
    var sorted = findings.slice().sort(function (a, b) { return (sev[b.itemId] || 1) - (sev[a.itemId] || 1) || a.span.start - b.span.start; });
    var taken = [];
    var markFor = {};
    sorted.forEach(function (f) {
      var over = taken.filter(function (t) { return f.span.start < t.end && f.span.end > t.start; })[0];
      if (over) { markFor[f.id] = over.finding.id; return; }
      taken.push({ start: f.span.start, end: f.span.end, finding: f });
      markFor[f.id] = f.id;
    });
    taken.sort(function (a, b) { return a.start - b.start; });
    return { marks: taken, markFor: markFor };
  }
  // opts: { doc: RedactedDoc, findings, checklist, showOriginal, original (string, only when showOriginal) }
  function render(el, opts) {
    clear(el);
    if (opts.showOriginal) {
      el.setAttribute('data-view', 'original');
      el.textContent = opts.original;
      return { markFor: {} };
    }
    el.setAttribute('data-view', 'redacted');
    var doc = opts.doc;
    var text = doc.text;
    var fl = flatten(opts.findings || [], opts.checklist);
    var phs = doc.segments.filter(function (s) { return s.kind === 'placeholder'; });
    var cuts = { 0: true };
    cuts[text.length] = true;
    phs.forEach(function (s) { cuts[s.rStart] = true; cuts[s.rEnd] = true; });
    fl.marks.forEach(function (m) { cuts[m.start] = true; cuts[m.end] = true; });
    var pts = Object.keys(cuts).map(Number).sort(function (a, b) { return a - b; });
    var markEl = null;
    var markEnd = -1;
    var mi = 0;
    var pi = 0;
    for (var i = 0; i + 1 < pts.length; i++) {
      var a = pts[i];
      var b = pts[i + 1];
      if (b <= a) continue;
      while (mi < fl.marks.length && fl.marks[mi].end <= a) mi++;
      var m = mi < fl.marks.length && fl.marks[mi].start <= a ? fl.marks[mi] : null;
      while (pi < phs.length && phs[pi].rEnd <= a) pi++;
      var ph = pi < phs.length && phs[pi].rStart <= a ? phs[pi] : null;
      var node;
      if (ph) {
        node = document.createElement('span');
        node.className = 'ph';
        node.setAttribute('data-span-id', ph.spanId);
      } else node = document.createTextNode('');
      node.textContent = text.slice(a, b);
      if (m) {
        if (!markEl || markEnd <= a) {
          markEl = document.createElement('mark');
          var itm = (opts.checklist && opts.checklist.items.filter(function (x) { return x.id === m.finding.itemId; })[0]) || { severity: 'low' };
          markEl.className = 'finding sev-' + itm.severity;
          markEl.id = 'finding-' + m.finding.id;
          markEl.tabIndex = -1;
          markEl.setAttribute('data-source', m.finding.source);
          el.appendChild(markEl);
          markEnd = m.end;
        }
        markEl.appendChild(node);
      } else { markEl = null; el.appendChild(node); }
    }
    return { markFor: fl.markFor };
  }
  // Offsets of the current selection inside el, counting text length of every text node. Returns null when there is none inside el.
  function selectionOffsets(el) {
    var sel = root.getSelection ? root.getSelection() : null;
    if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
    var r = sel.getRangeAt(0);
    if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null;
    function offsetOf(container, off) {
      var total = 0;
      var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
      var n;
      while ((n = walker.nextNode())) {
        if (n === container) return total + off;
        total += n.nodeValue.length;
      }
      // container is an element: count text before its child at index off
      var pre = document.createRange();
      pre.setStart(el, 0);
      pre.setEnd(container, off);
      return pre.toString().length;
    }
    var s = offsetOf(r.startContainer, r.startOffset);
    var e = offsetOf(r.endContainer, r.endOffset);
    return e > s ? { start: s, end: e } : null;
  }
  // Scrolls the text node holding offset start (same text-length walk as selectionOffsets) to the middle of the view and highlights it briefly.
  // Returns true when a position was found. The rendered output is not changed: only a class (or a Range highlight) is added and removed.
  var HIT_MS = 2000;
  function scrollToOffset(el, start) {
    var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    var total = 0;
    var n;
    var last = null;
    while ((n = walker.nextNode())) {
      var len = n.nodeValue.length;
      if (len > 0) last = n;
      if (len > 0 && start < total + len) { return reveal(el, n, Math.max(0, start - total)); }
      total += len;
    }
    return last ? reveal(el, last, last.nodeValue.length - 1) : false;
  }
  function reveal(el, node, off) {
    var parent = node.parentNode;
    if (parent && parent !== el && parent.scrollIntoView) {
      parent.scrollIntoView({ block: 'center' });
      parent.classList.add('ask-hit');
      setTimeout(function () { parent.classList.remove('ask-hit'); }, HIT_MS);
      return true;
    }
    if (typeof document.createRange !== 'function') return true;
    var range = document.createRange();
    range.setStart(node, off);
    range.setEnd(node, Math.min(node.nodeValue.length, off + 1));
    var rect = range.getBoundingClientRect ? range.getBoundingClientRect() : null;
    if (rect && root.scrollBy) root.scrollBy(0, rect.top - (root.innerHeight || 0) / 2);
    if (root.CSS && root.CSS.highlights && typeof root.Highlight === 'function') {
      root.CSS.highlights.set('ask-hit', new root.Highlight(range));
      setTimeout(function () { root.CSS.highlights.delete('ask-hit'); }, HIT_MS);
    }
    return true;
  }
  FPX.viewDoc = { render: render, flatten: flatten, selectionOffsets: selectionOffsets, scrollToOffset: scrollToOffset, clear: clear };
})(typeof self !== 'undefined' ? self : this);
