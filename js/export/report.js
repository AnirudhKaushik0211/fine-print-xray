/* Report builders (design 12): Markdown, HTML and a short summary. Input is the RedactedDoc (R plus counts) and the
 * AnalysisResult (offsets into R) only. It never receives original text or the RedactionSet, so no code path here can emit originals.
 * Every quote is a slice of R. Each builder also returns the quote regions { exportStart, exportEnd, rStart, rEnd } for the leak check. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { grounding: require('../analysis/grounding.js'), numbers: require('../analysis/numbers.js') }
    : { grounding: root.FPX.grounding, numbers: root.FPX.numbers };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.report = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var DISCLAIMER = 'Not legal advice. Fine Print X-ray is a portfolio project that highlights clauses and does simple arithmetic. It can miss or misread wording. Read the whole document and consult a qualified professional before you sign.';
  var FOOTER = 'Generated locally by Fine Print X-ray. Not legal advice.';
  var FILE_NAMES = { markdown: 'fine-print-xray-report.md', html: 'fine-print-xray-report.html' };
  var SUMMARY_MAX = 1200;
  // The one stylesheet of the report. Its SHA-256 is written into the page CSP (scripts/build-csp.cjs). Change it only with a rebuild of the CSP.
  var REPORT_CSS = 'body{font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1b1b1b;max-width:860px;margin:24px auto;padding:0 16px}' +
    'h1{font-size:26px;margin:0 0 8px}h2{font-size:19px;margin:24px 0 8px;border-bottom:1px solid #c9c9c9;padding-bottom:4px}h3{font-size:16px;margin:16px 0 4px}' +
    '.disclaimer{border:1px solid #8a6d00;background:#fff8dc;padding:8px 12px}' +
    'table{border-collapse:collapse;width:100%}th,td{border:1px solid #c9c9c9;padding:4px 8px;text-align:left;vertical-align:top}' +
    'blockquote{margin:6px 0;padding:6px 12px;border-left:4px solid #5b5b5b;background:#f3f3f3;white-space:pre-wrap}' +
    '.badge{font-size:12px;border:1px solid #5b5b5b;padding:0 6px}.muted{color:#444}footer{margin-top:28px;font-size:13px;color:#444}';
  var HEADLINE_NONE = 'No rupee figure could be computed from this document';

  function escapeText(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function escapeHtml(s) { return escapeText(s).replace(/"/g, '&quot;'); }
  function unescapeAll(s) { return String(s).replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&'); }
  // Length of the unescaped form of an escaped prefix (used to map an export offset inside a quote back to R).
  function unescapedLength(escapedPrefix) { return unescapeAll(escapedPrefix).length; }
  function money(paise) { return deps.numbers.formatMoney(paise); }

  function fmtValue(res) {
    if (res.unit === 'paise') return money(res.value);
    if (res.unit === 'percent') return String(Math.round(res.value * 100) / 100) + '%';
    return String(res.value);
  }
  function fmtInput(inp) {
    var k = String(inp.key);
    if (typeof inp.value !== 'number') return String(inp.value);
    if (/_pct$/.test(k)) return inp.value + '%';
    if (/(months|duration|interval|multiple)/.test(k)) return String(inp.value);
    return money(inp.value);
  }
  function firstSentences(text, n, max) {
    var parts = String(text).replace(/\s+/g, ' ').trim().match(/[^.!?]+[.!?]?/g) || [];
    var out = parts.slice(0, n).join('').trim();
    if (max && out.length > max) out = out.slice(0, max - 3).replace(/\s+\S*$/, '') + '...';
    return out;
  }
  function typeLine(res) {
    var dt = res.docType || {};
    if (dt.type === 'unsure' || !dt.type) return 'Not identified (pick a type to analyse)';
    return (dt.label || dt.type) + ' (confidence ' + dt.confidence + ')';
  }
  function redactionLine(doc) {
    var tc = doc.typeCounts || {};
    var keys = Object.keys(tc).sort();
    var c = doc.counts || { details: 0, occurrences: 0 };
    if (!c.details) return 'No personal details were found to remove.';
    return c.details + ' personal details removed (' + c.occurrences + ' places): ' + keys.map(function (k) { return k + ' ' + tc[k].details; }).join(', ') + '.';
  }
  function headlineText(h) {
    if (!h || h.kind === 'none') return (h && h.message) || HEADLINE_NONE;
    var r = h.result;
    return r.title + ': ' + fmtValue(r);
  }
  function modelNote(res) {
    return res.model && res.model.used ? 'Keyword rules plus an on-device language model (all-MiniLM-L6-v2). Model matches show a numeric score.'
      : 'Keyword rules only. The model was not running, so unusual wording could be missed.';
  }
  function itemRows(res) {
    var a = res.analysis;
    var byItem = {};
    (res.findings || []).forEach(function (f) { (byItem[f.itemId] = byItem[f.itemId] || []).push(f); });
    var clauseIndex = {};
    (res.clauses || []).forEach(function (c, i) { clauseIndex[c.start + ':' + c.end] = i + 1; });
    var items = (res.checklist && res.checklist.items) || [];
    return items.map(function (it) {
      var fs = byItem[it.id] || [];
      var missing = !fs.length && it.mustState && it.kind !== 'riskOnly';
      return {
        item: it, status: fs.length ? 'Found' : (missing ? 'Missing' : 'Not found'),
        findings: fs.map(function (f) {
          var flag = (it.flags || []).filter(function (x) { return f.flags.indexOf(x.id) >= 0; });
          return { source: f.source === 'model' ? 'Model' : 'Rule', score: f.source === 'model' ? f.score : null, span: f.span,
            where: 'clause ' + (clauseIndex[f.span.start + ':' + f.span.end] || '?'), quote: deps.grounding.quoteOf(a, f.span), flags: flag.map(function (x) { return x.text; }) };
        })
      };
    });
  }
  // ---- output buffer with region recording ----
  function Out(escape) { this.s = ''; this.regions = []; this.esc = escape; }
  Out.prototype.raw = function (t) { this.s += t; return this; };
  Out.prototype.text = function (t) { this.s += this.esc(t); return this; };
  // Appends an escaped quote piece and records its region.
  Out.prototype.quotePiece = function (piece, rStart) {
    var e = this.esc(piece);
    var start = this.s.length;
    this.s += e;
    this.regions.push({ exportStart: start, exportEnd: this.s.length, rStart: rStart, rEnd: rStart + piece.length });
  };

  // Authored addendum sections (questions, deadline, true cost, vague wording, location, jurisdiction, terms). Plain lines, escaped on output.
  function addendumSections(res) { return res && res.addendum && Array.isArray(res.addendum.sections) ? res.addendum.sections : []; }
  function buildMarkdown(doc, res) {
    var o = new Out(escapeText);
    var cell = function (t) { return escapeText(t).replace(/\|/g, '\\|').replace(/\r?\n/g, ' '); };
    o.raw('# Fine Print X-ray report\n\n').raw('> ').text(DISCLAIMER).raw('\n\n');
    o.raw('**Document type:** ').text(typeLine(res)).raw('\n\n');
    o.raw('**Personal details:** ').text(redactionLine(doc)).raw('\n\n');
    var sum = res.summary || { top: [], headline: null, mostImportantMissing: null };
    o.raw('## Summary\n\n');
    sum.top.forEach(function (t, i) {
      o.raw((i + 1) + '. **').text(t.title).raw('** (').text(t.source === 'model' ? 'Model' + (t.modelScore !== null ? ' ' + t.modelScore.toFixed(2) : '') : t.source === 'rule' ? 'Rule' : 'Not found').raw('): ').text(t.text);
      if (t.flagText) o.raw(' ').text(t.flagText);
      o.raw('\n');
    });
    if (!sum.top.length) o.raw('No risks could be listed for this input.\n');
    o.raw('\n**Headline cost:** ').text(headlineText(sum.headline)).raw('\n\n');
    if (sum.mostImportantMissing) o.raw('**Most important missing clause:** ').text(sum.mostImportantMissing.title).raw(' - ').text(sum.mostImportantMissing.text).raw('\n\n');
    o.raw('## Checklist\n\n| Item | Status | Source | Where |\n|---|---|---|---|\n');
    var rows = itemRows(res);
    rows.forEach(function (r) {
      var src = r.findings.length ? r.findings.map(function (f) { return f.source; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ') : '-';
      var where = r.findings.length ? r.findings.map(function (f) { return f.where; }).join(', ') : '-';
      o.raw('| ').raw(cell(r.item.title)).raw(' | ').raw(r.status).raw(' | ').raw(src).raw(' | ').raw(cell(where)).raw(' |\n');
    });
    if (!rows.length) o.raw('| (no checklist, document type not identified) | - | - | - |\n');
    rows.filter(function (r) { return r.findings.length; }).forEach(function (r) {
      o.raw('\n### ').text(r.item.title).raw('\n\n');
      r.findings.forEach(function (f) {
        var off = f.span.start;
        f.quote.split('\n').forEach(function (line, i, arr) {
          o.raw('> ');
          if (line.length) o.quotePiece(line, off);
          o.raw('\n');
          off += line.length + 1;
        });
        o.raw('\n').raw('Source: ').raw(f.source + (f.score !== null ? ' ' + f.score.toFixed(2) : '')).raw(', ').raw(f.where).raw('.');
        f.flags.forEach(function (t) { o.raw(' Watch out: ').text(t); });
        o.raw('\n\n');
      });
    });
    o.raw('\n## Missing clauses\n\n');
    var miss = (res.missing && res.missing.items) || [];
    if (!miss.length) o.raw('None of the required clauses for this document type is missing.\n');
    miss.forEach(function (m) { o.raw('- **').text(m.title).raw('**: ').text(m.text).raw(' (').text(m.wording).raw(')\n'); });
    (res.missing && res.missing.warnings || []).forEach(function (w) { o.raw('\n').text(w).raw('\n'); });
    o.raw('\n## Cost results\n\n');
    var costs = res.costs || [];
    if (!costs.length) o.raw('No calculator applies to this document type.\n');
    costs.forEach(function (c) {
      o.raw('### ').text(c.title).raw('\n\n');
      if (c.status === 'ok') {
        o.raw('Result: **').text(fmtValue(c)).raw('**\n\nFormula: ').text(c.formula).raw('\n');
        if (c.inputs && c.inputs.length) o.raw('\nInputs:\n').raw(c.inputs.map(function (i) { return '- ' + escapeText(i.label) + ': ' + escapeText(fmtInput(i)); }).join('\n')).raw('\n');
        if (c.steps && c.steps.length) o.raw('\nNotes:\n');
        (c.steps || []).forEach(function (s) { o.raw('- ').text(s).raw('\n'); });
      } else o.raw('Cannot compute: ').text(c.reason || 'not enough information').raw('\n');
      o.raw('\n');
    });
    addendumSections(res).forEach(function (s) {
      o.raw('## ').text(s.title).raw('\n\n');
      s.lines.forEach(function (l) { o.raw('- ').text(l).raw('\n'); });
      o.raw('\n');
    });
    o.raw('## Method\n\n').text(modelNote(res)).raw('\n\n---\n').text(FOOTER).raw('\n');
    return { text: o.s, regions: o.regions };
  }

  function buildHtml(doc, res, options) {
    var o = new Out(escapeHtml);
    var forFrame = !!(options && options.forFrame);
    o.raw('<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n');
    if (!forFrame) o.raw('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">\n');
    o.raw('<title>Fine Print X-ray report</title>\n<style>').raw(REPORT_CSS).raw('</style>\n</head>\n<body>\n');
    o.raw('<h1>Fine Print X-ray report</h1>\n<p class="disclaimer">').text(DISCLAIMER).raw('</p>\n');
    o.raw('<p><strong>Document type:</strong> ').text(typeLine(res)).raw('</p>\n<p><strong>Personal details:</strong> ').text(redactionLine(doc)).raw('</p>\n');
    var sum = res.summary || { top: [], headline: null, mostImportantMissing: null };
    o.raw('<h2>Summary</h2>\n<ol>\n');
    sum.top.forEach(function (t) {
      o.raw('<li><strong>').text(t.title).raw('</strong> <span class="badge">').text(t.source === 'model' ? 'Model' + (t.modelScore !== null ? ' ' + t.modelScore.toFixed(2) : '') : t.source === 'rule' ? 'Rule' : 'Not found').raw('</span> ').text(t.text);
      if (t.flagText) o.raw(' ').text(t.flagText);
      o.raw('</li>\n');
    });
    o.raw('</ol>\n');
    if (!sum.top.length) o.raw('<p>No risks could be listed for this input.</p>\n');
    o.raw('<p><strong>Headline cost:</strong> ').text(headlineText(sum.headline)).raw('</p>\n');
    if (sum.mostImportantMissing) o.raw('<p><strong>Most important missing clause:</strong> ').text(sum.mostImportantMissing.title).raw(' - ').text(sum.mostImportantMissing.text).raw('</p>\n');
    o.raw('<h2>Checklist</h2>\n<table>\n<tr><th>Item</th><th>Status</th><th>Source</th><th>Where</th></tr>\n');
    var rows = itemRows(res);
    rows.forEach(function (r) {
      var src = r.findings.length ? r.findings.map(function (f) { return f.source; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).join(', ') : '-';
      var where = r.findings.length ? r.findings.map(function (f) { return f.where; }).join(', ') : '-';
      o.raw('<tr><td>').text(r.item.title).raw('</td><td>').raw(r.status).raw('</td><td>').raw(src).raw('</td><td>').text(where).raw('</td></tr>\n');
    });
    o.raw('</table>\n');
    rows.filter(function (r) { return r.findings.length; }).forEach(function (r) {
      o.raw('<h3>').text(r.item.title).raw('</h3>\n');
      r.findings.forEach(function (f) {
        o.raw('<blockquote>');
        o.quotePiece(f.quote, f.span.start);
        o.raw('</blockquote>\n<p class="muted">Source: ').raw(f.source + (f.score !== null ? ' ' + f.score.toFixed(2) : '')).raw(', ').raw(f.where).raw('.');
        f.flags.forEach(function (t) { o.raw(' Watch out: ').text(t); });
        o.raw('</p>\n');
      });
    });
    o.raw('<h2>Missing clauses</h2>\n');
    var miss = (res.missing && res.missing.items) || [];
    if (!miss.length) o.raw('<p>None of the required clauses for this document type is missing.</p>\n');
    else {
      o.raw('<ul>\n');
      miss.forEach(function (m) { o.raw('<li><strong>').text(m.title).raw('</strong>: ').text(m.text).raw(' (').text(m.wording).raw(')</li>\n'); });
      o.raw('</ul>\n');
    }
    (res.missing && res.missing.warnings || []).forEach(function (w) { o.raw('<p>').text(w).raw('</p>\n'); });
    o.raw('<h2>Cost results</h2>\n');
    var costs = res.costs || [];
    if (!costs.length) o.raw('<p>No calculator applies to this document type.</p>\n');
    costs.forEach(function (c) {
      o.raw('<h3>').text(c.title).raw('</h3>\n');
      if (c.status === 'ok') {
        o.raw('<p>Result: <strong>').text(fmtValue(c)).raw('</strong></p>\n<p>Formula: ').text(c.formula).raw('</p>\n');
        if (c.inputs && c.inputs.length) {
          o.raw('<ul>\n');
          c.inputs.forEach(function (i) { o.raw('<li>').text(i.label + ': ' + fmtInput(i)).raw('</li>\n'); });
          o.raw('</ul>\n');
        }
      } else o.raw('<p>Cannot compute: ').text(c.reason || 'not enough information').raw('</p>\n');
    });
    addendumSections(res).forEach(function (s) {
      o.raw('<h2>').text(s.title).raw('</h2>\n<ul>\n');
      s.lines.forEach(function (l) { o.raw('<li>').text(l).raw('</li>\n'); });
      o.raw('</ul>\n');
    });
    o.raw('<h2>Method</h2>\n<p>').text(modelNote(res)).raw('</p>\n<footer>').text(FOOTER).raw('</footer>\n</body>\n</html>\n');
    return { text: o.s, regions: o.regions };
  }

  function buildSummary(doc, res) {
    var sum = res.summary || { top: [], headline: null, mostImportantMissing: null };
    function assemble(sentences, maxLen) {
      var lines = ['Fine Print X-ray summary', 'Document type: ' + typeLine(res)];
      if (sum.top.length) {
        lines.push('Top risks:');
        sum.top.forEach(function (t, i) { lines.push((i + 1) + '. ' + t.title + ': ' + firstSentences(t.text, sentences, maxLen)); });
      }
      lines.push('Headline cost: ' + headlineText(sum.headline));
      if (sum.mostImportantMissing) lines.push('Most important missing clause: ' + sum.mostImportantMissing.title);
      lines.push('Personal details removed.');
      lines.push(DISCLAIMER);
      return lines.join('\n');
    }
    var out = assemble(2, 0);
    if (out.length > SUMMARY_MAX) out = assemble(1, 0);
    if (out.length > SUMMARY_MAX) out = assemble(1, 110);
    if (out.length > SUMMARY_MAX) out = assemble(1, 60);
    // The top three questions go in when they fit under the length cap.
    var qs = res.addendum && res.addendum.questions ? res.addendum.questions.all.slice(0, 3) : [];
    for (var n = qs.length; n > 0; n--) {
      var extra = 'Questions to ask: ' + qs.slice(0, n).map(function (q, i) { return (i + 1) + '. ' + q.text; }).join(' ');
      var withQ = out.replace('Personal details removed.', extra + '\nPersonal details removed.');
      if (withQ.length <= SUMMARY_MAX) { out = withQ; break; }
    }
    return { text: out, regions: [] };
  }

  // doc: { text, counts, typeCounts }. res: pipeline result. options: { forFrame }.
  function buildReport(doc, res, options) {
    return { markdown: buildMarkdown(doc, res), html: buildHtml(doc, res, options), summary: buildSummary(doc, res), fileNames: FILE_NAMES };
  }
  return { buildReport: buildReport, buildMarkdown: buildMarkdown, buildHtml: buildHtml, buildSummary: buildSummary, REPORT_CSS: REPORT_CSS,
    DISCLAIMER: DISCLAIMER, FOOTER: FOOTER, FILE_NAMES: FILE_NAMES, SUMMARY_MAX: SUMMARY_MAX, escapeText: escapeText, escapeHtml: escapeHtml,
    unescapedLength: unescapedLength, fmtValue: fmtValue, fmtInput: fmtInput, headlineText: headlineText, typeLine: typeLine, redactionLine: redactionLine };
});
