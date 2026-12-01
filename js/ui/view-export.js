/* Export view (design 12 and 13): format selector, exact-string preview, leak check gating Download, Copy and Print.
 * The original values reach this module only through api.getOriginals(), per call, and are not kept. */
(function (root) {
  'use strict';
  var FPX = root.FPX = root.FPX || {};
  var FORMATS = {
    markdown: { name: 'markdown', mime: 'text/markdown;charset=utf-8', file: 'fine-print-xray-report.md' },
    html: { name: 'html', mime: 'text/html;charset=utf-8', file: 'fine-print-xray-report.html' },
    summary: { name: 'summary', mime: 'text/plain;charset=utf-8', file: 'fine-print-xray-summary.txt' }
  };
  var PRINT_FALLBACK = 'Download the HTML report and print it from your browser.';
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  // nodes: { format, preview, status, hits, download, copy, print, render, msg, frame }
  // api: { getDoc(), getResult(), getOriginals() -> { originals, keptValues }, redactThis(rStart, rEnd) }
  function create(nodes, api) {
    var built = null;
    var checks = {};
    function build() {
      var doc = api.getDoc();
      var res = api.getResult();
      if (!doc || !res) { built = null; return null; }
      built = FPX.report.buildReport(doc, res, { forFrame: false });
      return built;
    }
    function runCheck(name) {
      var o = api.getOriginals();
      var r = FPX.leakcheck.check({ text: built[name].text, regions: built[name].regions, originals: o.originals, keptValues: o.keptValues, city: o.city });
      checks[name] = r;
      return r;
    }
    function setDisabled(on) { ['download', 'copy', 'render'].forEach(function (k) { nodes[k].disabled = on; }); }
    function refresh() {
      clear(nodes.hits);
      nodes.msg.textContent = '';
      if (!build()) {
        nodes.preview.textContent = '';
        nodes.status.textContent = 'Analyse a document to build a report.';
        setDisabled(true);
        nodes.print.disabled = true;
        return;
      }
      var fmt = nodes.format.value;
      if (!FORMATS[fmt]) fmt = 'markdown';
      var chk;
      var htmlChk;
      try { chk = runCheck(fmt); htmlChk = fmt === 'html' ? chk : runCheck('html'); } catch (e) {
        nodes.preview.textContent = '';
        nodes.status.textContent = 'Export blocked: the personal-details check could not run.';
        setDisabled(true);
        nodes.print.disabled = true;
        return;
      }
      nodes.preview.textContent = built[fmt].text;
      if (chk.ok) {
        nodes.status.textContent = 'Leak check passed: no personal details found in this export.' + (chk.keptByUser ? ' ' + chk.keptByUser + ' detections were left unredacted by you.' : '');
        nodes.status.setAttribute('data-ok', 'true');
      } else {
        nodes.status.textContent = 'Export blocked: ' + chk.hits.length + ' possible personal details remain';
        nodes.status.setAttribute('data-ok', 'false');
        chk.hits.forEach(function (h) {
          var li = el('li', 'hit');
          var text = h.authored ? 'In report text, not your document (line ' + h.line + '). Please report this as a bug.'
            : 'Line ' + h.line + ', ' + h.type + (h.placeholderId ? ' (' + h.placeholderId + ')' : '') + ': ' + h.context;
          li.appendChild(el('span', null, text));
          if (h.step === 2 && typeof h.rStart === 'number') {
            var b = el('button', null, 'Redact this too');
            b.type = 'button';
            b.addEventListener('click', function () { api.redactThis(h.rStart, h.rEnd, h.type); });
            li.appendChild(document.createTextNode(' '));
            li.appendChild(b);
          }
          nodes.hits.appendChild(li);
        });
      }
      setDisabled(!chk.ok);
      nodes.print.disabled = !htmlChk.ok;
      nodes.render.disabled = !htmlChk.ok;
    }
    function selected() { var f = nodes.format.value; return FORMATS[f] ? f : 'markdown'; }
    function download() {
      var f = selected();
      if (!built || !checks[f] || !checks[f].ok) return;
      var blob = new Blob([built[f].text], { type: FORMATS[f].mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = FORMATS[f].file;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      nodes.msg.textContent = 'Downloaded ' + FORMATS[f].file + '.';
    }
    function copy() {
      var f = selected();
      if (!built || !checks[f] || !checks[f].ok) return;
      var fallback = function () {
        var r = document.createRange();
        r.selectNodeContents(nodes.preview);
        var s = root.getSelection();
        s.removeAllRanges();
        s.addRange(r);
        nodes.msg.textContent = 'Press Ctrl+C to copy.';
      };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(built[f].text).then(function () { nodes.msg.textContent = 'Copied.'; }, fallback);
      else fallback();
    }
    function frameHtml() {
      var doc = api.getDoc();
      var res = api.getResult();
      return FPX.report.buildHtml(doc, res, { forFrame: true }).text;
    }
    function print() {
      if (!built || !checks.html || !checks.html.ok) return;
      var frame = document.createElement('iframe');
      frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
      frame.setAttribute('title', 'Print frame');
      frame.className = 'print-frame';
      var removed = false;
      var remove = function () { if (!removed) { removed = true; if (frame.parentNode) frame.parentNode.removeChild(frame); } };
      frame.addEventListener('load', function () {
        try {
          var w = frame.contentWindow;
          w.addEventListener('afterprint', remove);
          w.print();
          nodes.msg.textContent = '';
        } catch (e) { nodes.msg.textContent = PRINT_FALLBACK; remove(); }
      });
      frame.srcdoc = frameHtml();
      document.body.appendChild(frame);
      setTimeout(remove, 60000);
    }
    function renderPreview() {
      if (!built || !checks.html || !checks.html.ok) return;
      nodes.frame.setAttribute('sandbox', 'allow-same-origin allow-modals');
      nodes.frame.srcdoc = frameHtml();
      nodes.frame.hidden = false;
    }
    nodes.format.addEventListener('change', refresh);
    nodes.download.addEventListener('click', download);
    nodes.copy.addEventListener('click', copy);
    nodes.print.addEventListener('click', print);
    nodes.render.addEventListener('click', renderPreview);
    return { refresh: refresh, reset: function () { built = null; checks = {}; clear(nodes.hits); nodes.preview.textContent = ''; nodes.frame.hidden = true; nodes.frame.removeAttribute('srcdoc'); nodes.status.textContent = ''; setDisabled(true); nodes.print.disabled = true; } };
  }
  FPX.viewExport = { create: create, FORMATS: FORMATS, PRINT_FALLBACK: PRINT_FALLBACK };
})(typeof self !== 'undefined' ? self : this);