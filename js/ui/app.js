/* Fine Print X-ray: page controller (design 13). The only place that catches FpxError and shows messages.
 * Memory only: original text, redaction set, redacted doc and results live in this closure and are dropped by Start over and pagehide.
 * State machine: idle -> ingesting -> redacting -> redacted_view -> analysed_rules -> analysed_model | analysed_rules_only. */
(function (root) {
  'use strict';
  var FPX = root.FPX;
  var TYPES = ['rental', 'employment', 'loan', 'card_emi', 'insurance', 'nda', 'tos', 'vendor'];
  // Samples beyond the one per type (data/samples/<id>.txt). rental_renewal states a start date, a term and a notice window, so the
  // renewal deadline and the .ics reminder can be shown on a bundled sample.
  var EXTRA_SAMPLES = [{ id: 'rental_renewal', type: 'rental', label: 'Rental with a renewal date' }];
  var REASON_TEXT = {
    NO_WASM: 'this browser has no WebAssembly',
    FILE_PROTOCOL: 'the page was opened from a file, so the model cannot load; serve it over http',
    IMPORT_FAILED: 'the model runtime could not be loaded',
    FETCH_FAILED: 'the model files could not be loaded',
    LOAD_TIMEOUT: 'loading the model took too long',
    INFERENCE_ERROR: 'the model failed while running'
  };
  // Wording that depends on state, kept pure so it can be tested without a page.
  var appText = {
    typePickLabel: function (needsTypePick) { return needsTypePick ? 'Document type not identified. Pick one:' : 'Document type: pick a different one if this is wrong.'; },
    groupButtonLabel: function (g) { return g.active ? 'Keep ' + g.ph + ' visible' : 'Hide ' + g.type + ' again'; }
  };
  var $ = function (id) { return document.getElementById(id); };
  var data = { checklists: {}, doctypes: null, params: null, disabled: {} };
  var state = null;
  var cachedSel = null;
  var deeper = null;
  // Trained clause classifier (data/clf-weights.json). status: idle | loading | ready | none (valid file with zero heads) | failed.
  var clf = { status: 'idle', weights: null, promise: null };

  function freshState() {
    return { phase: 'idle', original: null, set: null, doc: null, result: null, stage1: null, runId: 0, user: {}, showOriginal: false,
      typeOverride: null, undo: [], markFor: {}, layout: null, view: null };
  }
  function warn(code) { if (typeof console !== 'undefined' && console.warn) console.warn('[fpx]', code); }
  function setPhase(p) { state.phase = p; document.body.setAttribute('data-state', p); }
  function show(node, on) { node.hidden = !on; }
  function text(id, t) { $(id).textContent = t; }
  function fetchJson(path) { return fetch(path).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  function fetchText(path) { return fetch(path).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }); }

  // ---------- data ----------
  function loadData() {
    var jobs = [fetchJson('data/doctypes.json'), fetchJson('data/model-params.json'), fetchText('data/common-words.txt')];
    TYPES.forEach(function (t) { jobs.push(fetchJson('data/checklists/' + t + '.json').then(function (j) { return { t: t, j: j }; }, function () { return { t: t, j: null }; })); });
    return Promise.all(jobs).then(function (r) {
      data.doctypes = r[0];
      data.params = r[1];
      FPX.extra.setStopWords(r[2].split(/\r?\n/));
      FPX.simplifySafeguards.setCommonWords(r[2].split(/\r?\n/));
      r.slice(3).forEach(function (x) {
        if (!x.j) { data.disabled[x.t] = 'file missing'; return; }
        try { data.checklists[x.t] = FPX.checklist.validate(x.j, {}); } catch (e) { data.disabled[x.t] = e.message; warn('CHECKLIST_INVALID ' + x.t); }
      });
      TYPES.forEach(function (t) {
        if (!data.doctypes[t]) return;
        var o = document.createElement('option');
        o.value = t;
        o.textContent = data.doctypes[t].label + (data.disabled[t] ? ' (unavailable)' : '');
        o.disabled = !!data.disabled[t];
        $('sample-select').appendChild(o.cloneNode(true));
        $('type-select').appendChild(o);
      });
      EXTRA_SAMPLES.forEach(function (s) {
        if (!data.doctypes[s.type]) return;
        var o = document.createElement('option');
        o.value = s.id;
        o.textContent = s.label + (data.disabled[s.type] ? ' (unavailable)' : '');
        o.disabled = !!data.disabled[s.type];
        $('sample-select').appendChild(o);
      });
    });
  }

  // ---------- model ----------
  // The model is opt-in (Deeper scan, off by default): nothing is created or downloaded until the box is ticked.
  function makeDeeper() {
    return FPX.deeper.create({
      create: function () { return FPX.embed.createWorkerEmbedder({ workerUrl: 'js/analysis/embed-worker.js', protocol: location.protocol, onChange: onModelChange }); },
      wrap: FPX.embed.cachedEmbedder
    });
  }
  function chipText() {
    var rawEmbedder = deeper.raw();
    if (!deeper.enabled) return 'Model: off (rules only)';
    if (!rawEmbedder || rawEmbedder.status === 'idle') return 'Model: starting';
    if (rawEmbedder.status === 'loading') return 'Model: downloading ' + Math.round((rawEmbedder.progress || 0) * 100) + '% (rules results already shown)';
    if (rawEmbedder.status === 'ready') return clf.status === 'failed' ? 'Model: ready (classifier unavailable, using standard Deeper scan)' : 'Model: ready';
    return 'Model: unavailable (' + (rawEmbedder.reason || 'unknown') + ')';
  }
  function updateModelUi() {
    var rawEmbedder = deeper.raw();
    var st = !deeper.enabled ? 'off' : rawEmbedder ? rawEmbedder.status : 'idle';
    var chip = $('model-status');
    chip.textContent = chipText();
    chip.setAttribute('data-status', st);
    chip.setAttribute('data-reason', deeper.enabled && rawEmbedder && rawEmbedder.reason ? rawEmbedder.reason : '');
    var banner = $('rules-only-banner');
    var unavailable = st === 'unavailable' && state && state.doc;
    show(banner, !!unavailable);
    if (unavailable) banner.textContent = 'Rules only: the model is unavailable (' + (REASON_TEXT[rawEmbedder.reason] || rawEmbedder.reason) + '). Findings come from keyword rules, so unusual wording can be missed.';
    show($('model-retry'), st === 'unavailable' && location.protocol !== 'file:');
  }
  // Loads and validates the classifier once. Never rejects: a failure leaves weights null (standard Deeper scan) and logs a code only.
  function loadClassifier() {
    if (clf.promise) return clf.promise;
    clf.status = 'loading';
    clf.promise = Promise.all([fetchText('data/clf-weights.json'), data.params && data.params.modelSha256 ? Promise.resolve(data.params.modelSha256) : Promise.reject(new Error('no model hash'))]).then(function (r) {
      var w;
      try {
        if (r[0].length >= 100000) throw new Error('too large');
        w = FPX.classify.validate(JSON.parse(r[0]), r[1]);
      } catch (e) { warn('CLF_INVALID'); clf.status = 'failed'; return null; }
      if (!FPX.classify.headCount(w)) { clf.status = 'none'; return null; }
      clf.status = 'ready';
      clf.weights = w;
      return w;
    }, function () { warn('CLF_LOAD'); clf.status = 'failed'; return null; }).then(function (w) { updateModelUi(); return w; });
    return clf.promise;
  }
  function onModelChange() {
    if (!deeper) return;
    updateModelUi();
    var rawEmbedder = deeper.raw();
    if (!deeper.enabled || !state || !state.doc || !rawEmbedder) return;
    if (rawEmbedder.status === 'ready' && state.stage1 && state.result && state.result.stage === 1 && !state.result.needsTypePick) {
      var myRun = state.runId;
      var s1 = state.stage1;
      loadClassifier().then(function (w) {
        return FPX.pipeline.runStage2(s1, Object.assign({}, s1._base.opts, { classifier: w }));
      }).then(function (out) {
        if (!state || myRun !== state.runId) return;
        state.result = out;
        renderResults();
        updatePhase();
      }, function () { warn('INFERENCE_ERROR'); });
    } else if (rawEmbedder.status === 'unavailable') updatePhase();
  }
  function updatePhase() {
    if (!state || !state.result) return;
    var modelDone = state.result.model && state.result.model.used;
    if (modelDone) setPhase('analysed_model');
    else if (deeper.enabled && deeper.raw() && deeper.raw().status === 'unavailable') setPhase('analysed_rules_only');
    else setPhase('analysed_rules');
  }

  // ---------- input ----------
  function showInputError(e) {
    var p = $('input-error');
    p.textContent = e && e.message ? e.message : 'That input could not be used.';
    show(p, true);
  }
  function clearInputError() { show($('input-error'), false); }
  function begin(ing) {
    clearInputError();
    setPhase('redacting');
    var set = FPX.redaction.buildRedactionSet(ing.text);
    if (set.redactionFailed) {
      showInputError(new FPX.errors.FpxError('REDACTION_FAILED'));
      setPhase('idle');
      return;
    }
    var keepUser = state.user;
    state = freshState();
    state.user = keepUser;
    state.original = ing.text;
    state.layout = ing.layout || null;
    state.set = set;
    state.doc = FPX.redaction.applyRedactions(set);
    $('paste-box').value = '';
    show($('input-area'), false);
    show($('loaded-bar'), true);
    show($('redaction-area'), true);
    show($('doc-view'), true);
    show($('simplify-box'), true);
    text('loaded-text', 'Document loaded (' + ing.text.length.toLocaleString('en-US') + ' characters)');
    renderRedaction();
    renderDoc();
    setPhase('redacted_view');
    var note = $('analysis-note');
    note.textContent = 'Analysing...';
    show(note, true);
    // Input warnings (very short, not English, unread parts) stay on screen after the analysis note is hidden.
    var notice = $('input-notice');
    notice.textContent = ing.warnings && ing.warnings.length ? ing.warnings.join(' ') : '';
    show(notice, !!notice.textContent);
    updateModelUi();
    setTimeout(analyse, 0);
  }
  function loadText(str) {
    var prev = state.phase;
    setPhase('ingesting');
    var ing;
    try { ing = FPX.ingest.ingestText(str); } catch (e) { setPhase(prev); handleError(e); return; }
    begin(ing);
  }
  function handleError(e) {
    if (e && e.name === 'FpxError') showInputError(e);
    else { warn('UNEXPECTED'); showInputError({ message: 'Something went wrong while reading that input.' }); }
  }
  function loadFile(file) {
    if (!file) return;
    var prev = state.phase;
    setPhase('ingesting');
    FPX.ingest.ingestFile(file, { pdfjsLib: root.pdfjsLib }).then(begin, function (e) { setPhase(prev); handleError(e); });
  }
  function loadSample(id) {
    if (!id) return;
    fetchText('data/samples/' + id + '.txt').then(loadText, function () { showInputError({ message: 'The sample could not be loaded.' }); });
  }
  function startOver() {
    var keepUser = state ? state.user : {};
    if (state) state.runId++;
    state = freshState();
    state.user = keepUser;
    deeper.clear();
    cachedSel = null;
    if (FPX.compareUi) FPX.compareUi.reset();
    $('paste-box').value = '';
    $('show-original').checked = false;
    show($('input-area'), true);
    show($('loaded-bar'), false);
    show($('redaction-area'), false);
    show($('doc-view'), false);
    show($('simplify-box'), false);
    FPX.simplifyUi.reset();
    FPX.viewDoc.clear($('doc-view'));
    $('doc-view').setAttribute('data-view', 'redacted');
    ['aha', 'results', 'type-picker', 'suggestion', 'analysis-note', 'input-notice'].forEach(function (id) { show($(id), false); });
    $('input-notice').textContent = '';
    FPX.viewResults.clear($('aha'));
    FPX.viewResults.clear($('findings-list'));
    FPX.viewResults.clear($('missing-list'));
    FPX.viewResults.clear($('cost-results'));
    FPX.viewResults.clear($('redaction-list'));
    exportView.reset();
    $('sample-select').value = '';
    setPhase('idle');
    updateModelUi();
  }

  // ---------- redaction ----------
  function quoteOf(span) {
    if (state.showOriginal) {
      var r = FPX.redaction.toOriginal(state.doc, span.start, span.end);
      return state.original.slice(r[0], r[1]);
    }
    return state.result && state.result.analysis ? FPX.grounding.quoteOf(state.result.analysis, span) : state.doc.text.slice(span.start, span.end);
  }
  // Always the redacted quote, whatever Show original says (Ask uses it so originals stay in the document pane only).
  function quoteRedacted(span) {
    return state.result && state.result.analysis ? FPX.grounding.quoteOf(state.result.analysis, span) : state.doc.text.slice(span.start, span.end);
  }
  function renderRedaction() {
    var d = state.doc;
    var banner = $('redaction-banner');
    var tc = d.typeCounts || {};
    var parts = Object.keys(tc).sort().map(function (k) { return k + ' ' + tc[k].details; });
    banner.setAttribute('data-details', String(d.counts.details));
    banner.setAttribute('data-occurrences', String(d.counts.occurrences));
    banner.textContent = d.counts.details
      ? 'Personal details hidden before analysis: ' + d.counts.details + ' (' + d.counts.occurrences + ' places). ' + parts.join(', ') + '. This is what the analysis sees.'
      : 'No personal details were found to hide. Check the text yourself; use Fix redaction to hide anything.';
    $('undo-redaction').disabled = state.undo.length === 0;
    var list = $('redaction-list');
    FPX.viewResults.clear(list);
    var groups = {};
    var order = [];
    state.set.spans.forEach(function (s) {
      var g = groups[s.key];
      if (!g) { g = groups[s.key] = { type: s.type, active: s.active, ph: s.placeholder, n: 0, id: s.id }; order.push(s.key); }
      g.n++;
    });
    order.forEach(function (k) {
      var g = groups[k];
      var li = document.createElement('li');
      li.textContent = (g.active ? g.ph : g.type + ' (kept visible by you)') + ' x' + g.n + ' ';
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = g.active ? 'Keep visible' : 'Hide again';
      b.setAttribute('aria-label', appText.groupButtonLabel(g));
      b.addEventListener('click', function () { changeSet(function () { if (g.active) FPX.redaction.restore(state.set, g.id, { all: true }); else FPX.redaction.undoRestore(state.set, g.id, { all: true }); }); });
      li.appendChild(b);
      list.appendChild(li);
    });
  }
  function snapshot() { return JSON.stringify(state.set.spans); }
  function changeSet(fn) {
    var before = snapshot();
    try { fn(); } catch (e) { var m = $('manual-msg'); m.textContent = e && e.message ? e.message : 'That change was not possible.'; show(m, true); return false; }
    show($('manual-msg'), false);
    state.undo.push(before);
    state.doc = FPX.redaction.applyRedactions(state.set);
    state.result = null;
    state.stage1 = null;
    renderRedaction();
    renderDoc();
    analyse();
    return true;
  }
  function undo() {
    if (!state.undo.length) return;
    state.set.spans = JSON.parse(state.undo.pop());
    FPX.redaction.recompute(state.set);
    state.doc = FPX.redaction.applyRedactions(state.set);
    state.result = null;
    state.stage1 = null;
    renderRedaction();
    renderDoc();
    analyse();
  }
  function manualRedact() {
    var m = $('manual-msg');
    if (state.showOriginal) { m.textContent = 'Turn off Show original first, then select the text in the redacted view.'; show(m, true); return; }
    var sel = FPX.viewDoc.selectionOffsets($('doc-view')) || cachedSel;
    if (!sel) { m.textContent = 'Select some text in the document first.'; show(m, true); return; }
    changeSet(function () {
      var t = FPX.redaction.selectionToT(state.doc, sel.start, sel.end);
      FPX.redaction.addManual(state.set, t[0], t[1], $('manual-type').value);
    });
  }
  function redactThis(rStart, rEnd, type) {
    var ty = FPX.redaction.ALL_TYPES.indexOf(type) >= 0 ? type : 'NAME';
    changeSet(function () {
      var t = FPX.redaction.selectionToT(state.doc, rStart, rEnd);
      FPX.redaction.addManual(state.set, t[0], t[1], ty);
    });
  }
  function getOriginals() {
    var originals = [];
    var kept = [];
    state.set.spans.forEach(function (s) {
      var v = state.original.slice(s.start, s.end);
      if (s.active) originals.push({ value: v, type: s.type, placeholder: s.placeholder });
      else kept.push(v);
    });
    var b = FPX.compareUi ? FPX.compareUi.getOriginals() : { originals: [], keptValues: [] };
    return { originals: originals.concat(b.originals), keptValues: kept.concat(b.keptValues), city: FPX.addendumUi ? FPX.addendumUi.getCity() : '' };
  }

  // ---------- render ----------
  function renderDoc() {
    var res = state.result;
    var out = FPX.viewDoc.render($('doc-view'), { doc: state.doc, findings: res && !state.showOriginal ? res.findings : [], checklist: res ? res.checklist : null,
      showOriginal: state.showOriginal, original: state.original });
    state.markFor = out.markFor;
    FPX.simplifyUi.setShowOriginal(state.showOriginal);
    FPX.simplifyUi.docChanged(state.doc.text);
  }
  // Result plus the addendum data (jargon marks, locations, deadline, questions ...), recomputed per result and per city; never touches the original text.
  function viewOf(result) {
    if (!result || !FPX.addendumUi) return result;
    return FPX.addendumUi.attach(result, { layout: state.layout, today: todayParts(), toOriginal: function (a, b) { return FPX.redaction.toOriginal(state.doc, a, b); } });
  }
  function todayParts() { var d = new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() }; }
  function checkText(t) {
    var o = getOriginals();
    return FPX.leakcheck.check({ text: t, regions: [], originals: o.originals, keptValues: o.keptValues, city: FPX.addendumUi ? FPX.addendumUi.getCity() : '' }).ok;
  }
  function findingHooks() {
    var v = state.view;
    return { quoteOf: quoteOf, decorateQuote: function (n, span, shown) { if (FPX.addendumUi) FPX.addendumUi.decorateQuote(n, span, shown, v); },
      locationText: function (f) { return FPX.addendumUi ? FPX.addendumUi.locationText(f, v) : null; } };
  }
  // Ask tab helpers: where a clause sits (same locator as the findings) and a jump into the redacted document view.
  function locateSpan(span) {
    var r = state.view || state.result;
    if (!r || !FPX.location) return null;
    var loc = FPX.location.makeLocator(r.text, { layout: state.layout, toOriginal: function (a, b) { return FPX.redaction.toOriginal(state.doc, a, b); } }).locate(span);
    return FPX.location.describe(loc) + (loc.buried ? ' (buried)' : '');
  }
  function scrollToStart(start) {
    if (state.showOriginal) { state.showOriginal = false; $('show-original').checked = false; renderDoc(); renderResults(); }
    FPX.viewDoc.scrollToOffset($('doc-view'), start);
  }
  function ctxFor() {
    var r = state.view || state.result;
    return { redactedDoc: state.doc, result: r, docType: r && r.docType, showOriginal: state.showOriginal, quoteOf: quoteOf, quoteRedacted: quoteRedacted, checkText: checkText,
      hasModel: !!(r && r.model && r.model.used),
      locate: locateSpan, scrollTo: scrollToStart,
      ask: deeper.enabled && deeper.raw() ? { clauseEmbedder: deeper.embedder(), queryEmbedder: deeper.raw() } : null,
      compare: state.set ? { data: data, embedder: deeper.embedder(), seedKeys: state.set.keyToPlaceholder } : null };
  }
  function renderResults() {
    if (!state.result) return;
    var res = viewOf(state.result);
    state.view = res;
    show($('analysis-note'), false);
    renderDoc();
    FPX.viewResults.renderAha($('aha'), res);
    show($('results'), true);
    $('results').setAttribute('data-stage', String(res.stage));
    $('results').setAttribute('data-evidence', res.evidence);
    $('results').setAttribute('data-doctype', res.docType ? res.docType.type : '');
    FPX.viewResults.renderFindings($('findings-list'), res, findingHooks());
    FPX.viewResults.renderMissing($('missing-list'), res, { quoteOf: quoteOf });
    FPX.viewResults.renderCosts($('cost-results'), res);
    var insurance = res.docType && res.docType.type === 'insurance';
    show($('claim-label'), !!insurance);
    show($('scenario-claim'), !!insurance);
    var pick = res.needsTypePick || (res.docType && res.docType.confidence === 'low');
    show($('type-picker'), !!pick);
    if (pick) $('type-picker-label').textContent = appText.typePickLabel(!!res.needsTypePick);
    if (pick && res.docType && res.docType.type && res.docType.type !== 'unsure') $('type-select').value = res.docType.type;
    var sg = $('suggestion');
    FPX.viewResults.clear(sg);
    if (res.suggestion) {
      sg.appendChild(document.createTextNode('The model suggests this may be: ' + res.suggestion.label + '. '));
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = 'Use that type';
      b.addEventListener('click', function () { state.typeOverride = res.suggestion.type; analyse(); });
      sg.appendChild(b);
      show(sg, true);
    } else show(sg, false);
    FPX.tabs.renderExtensions(ctxFor());
    exportView.refresh();
    updateModelUi();
  }
  function analyse() {
    if (!state || !state.doc) return;
    var my = ++state.runId;
    var note = $('analysis-note');
    if (!state.result) { note.textContent = note.textContent || 'Analysing...'; show(note, true); }
    var opts = { redactedDoc: state.doc.text, checklists: data.checklists, doctypes: data.doctypes, params: data.params, user: state.user, embedder: deeper.embedder(), classifier: deeper.enabled ? clf.weights : null,
      runId: my, docTypeOverride: state.typeOverride || undefined,
      onStage: function (r) {
        if (!state || my !== state.runId) return;
        state.result = r;
        if (r.stage === 1) state.stage1 = r;
        renderResults();
        updatePhase();
      } };
    var raw = deeper.raw();
    var wait = deeper.enabled && raw && raw.status === 'ready' && (clf.status === 'idle' || clf.status === 'loading');
    // With the model already ready, the classifier is fetched before the run so stage 2 sees it; otherwise the run starts at once as before.
    (wait ? loadClassifier().then(function (w) { opts.classifier = w; return FPX.pipeline.run(opts); }) : FPX.pipeline.run(opts)).then(function (final) {
      if (!state || my !== state.runId) return;
      state.result = final;
      if (final.stage === 1) state.stage1 = final;
      renderResults();
      updatePhase();
    }, function () { warn('ANALYSIS_FAILED'); text('analysis-note', 'The analysis failed. The redacted text is still shown above.'); show($('analysis-note'), true); });
  }

  // Deeper scan switch: on lazy-loads the model and re-runs in rules+model mode; off re-runs the plain rules-only path.
  function setDeeper(on) {
    if (on) deeper.enable(); else deeper.disable();
    updateModelUi();
    if (!state || !state.doc) return;
    state.stage1 = null;
    analyse();
  }

  // ---------- links ----------
  function flash(node) {
    node.classList.add('flash');
    setTimeout(function () { node.classList.remove('flash'); }, 1500);
  }
  function followLink(target) {
    if (target === 'costs') { FPX.tabs.selectById('tab-costs'); var c = $('cost-results'); c.scrollIntoView({ block: 'start' }); return; }
    var m = /^(finding|missing):(.+)$/.exec(target);
    if (!m) return;
    if (m[1] === 'finding') {
      if (state.showOriginal) { state.showOriginal = false; $('show-original').checked = false; renderDoc(); renderResults(); }
      var id = state.markFor[m[2]] || m[2];
      var node = document.getElementById('finding-' + id);
      if (node) { node.scrollIntoView({ block: 'center' }); node.focus({ preventScroll: true }); flash(node); }
    } else {
      FPX.tabs.selectById('tab-checklist');
      var n2 = document.getElementById('missing-' + m[2]);
      if (n2) { n2.scrollIntoView({ block: 'center' }); n2.focus({ preventScroll: true }); flash(n2); }
    }
  }

  // ---------- export ----------
  var exportView = null;
  function initExport() {
    exportView = FPX.viewExport.create({ format: $('export-format'), preview: $('export-preview'), status: $('leak-status'), hits: $('leak-hits'),
      download: $('export-download'), copy: $('export-copy'), print: $('export-print'), render: $('export-render'), msg: $('export-msg'), frame: $('render-frame') },
    { getDoc: function () { return state && state.doc; }, getResult: function () { return state && state.result && !state.result.needsTypePick ? viewOf(state.result) : null; },
      getOriginals: getOriginals, redactThis: redactThis });
  }

  // ---------- simplify ----------
  // Highlight to simplify (js/ui/view-simplify.js): the selection is read from the redacted view only; the service gets the redacted document.
  function initSimplify() {
    FPX.simplifyUi.init({ els: { box: $('simplify-box'), checkbox: $('simplify-on'), panel: $('simplify-panel') }, service: FPX.simplifyService,
      getDoc: function () { return state && state.doc; },
      getSelection: function () {
        if (!state || !state.doc || state.showOriginal || $('doc-view').getAttribute('data-view') !== 'redacted') return null;
        var s = FPX.viewDoc.selectionOffsets($('doc-view'));
        return s ? { start: s.start, end: s.end, text: String(root.getSelection()) } : null;
      },
      getOptions: function () {
        var o = getOriginals();
        var a = FPX.addendumUi ? FPX.addendumUi.getData() : null;
        return { gloss: a && a.glossary ? a.glossary : null, originals: o.originals, keptValues: o.keptValues, city: o.city };
      } });
  }
  // ---------- wiring ----------
  function init() {
    FPX.netguard.guardNetwork(root);
    deeper = makeDeeper();
    $('deeper-scan').checked = false;
    state = freshState();
    setPhase('idle');
    if (root.pdfjsLib && root.pdfjsLib.GlobalWorkerOptions) root.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
    FPX.tabs.init($('tablist'));
    initExport();
    initSimplify();
    if (FPX.addendumUi) FPX.addendumUi.setRerender(function () { if (state && state.result) renderResults(); });
    $('paste-box').addEventListener('paste', function () { setTimeout(function () { var v = $('paste-box').value; if (v.trim()) loadText(v); }, 0); });
    $('redact-btn').addEventListener('click', function () { var v = $('paste-box').value; if (!v.trim()) { showInputError(new FPX.errors.FpxError('EMPTY')); return; } loadText(v); });
    $('file-input').addEventListener('change', function (e) { var f = e.target.files && e.target.files[0]; e.target.value = ''; loadFile(f); });
    var dz = $('drop-zone');
    dz.addEventListener('dragover', function (e) { e.preventDefault(); });
    dz.addEventListener('drop', function (e) { e.preventDefault(); var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; loadFile(f); });
    dz.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('file-input').click(); } });
    dz.addEventListener('click', function () { $('file-input').click(); });
    $('sample-select').addEventListener('change', function (e) { loadSample(e.target.value); });
    $('start-over').addEventListener('click', startOver);
    $('undo-redaction').addEventListener('click', undo);
    $('manual-redact').addEventListener('click', manualRedact);
    $('show-original').addEventListener('change', function (e) {
      if (!state || !state.doc) return;
      state.showOriginal = e.target.checked;
      renderDoc();
      if (state.result) { FPX.viewResults.renderFindings($('findings-list'), state.view || state.result, findingHooks()); FPX.viewResults.renderMissing($('missing-list'), state.result, { quoteOf: quoteOf }); FPX.tabs.renderExtensions(ctxFor()); }
    });
    $('type-select').addEventListener('change', function (e) { if (e.target.value) { state.typeOverride = e.target.value; analyse(); } });
    $('model-retry').addEventListener('click', function () { if (deeper.enabled && deeper.raw()) deeper.raw().retry(); });
    $('deeper-scan').addEventListener('change', function (e) { setDeeper(e.target.checked); });
    document.addEventListener('selectionchange', function () { var s = state && state.doc ? FPX.viewDoc.selectionOffsets($('doc-view')) : null; if (s) cachedSel = s; });
    document.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-target]') : null;
      if (b) followLink(b.getAttribute('data-target'));
    });
    function scenario() {
      var month = Number($('scenario-month').value);
      var inp = { month: month };
      if (!$('scenario-claim').hidden) inp.claim = Number($('scenario-claim').value);
      var v = FPX.cost.validateUser(inp, state.user);
      var msg = $('scenario-msg');
      var errs = Object.keys(v.errors).map(function (k) { return v.errors[k]; });
      msg.textContent = errs.join(' ');
      show(msg, errs.length > 0);
      state.user = v.values;
      if (!errs.length) analyse();
    }
    $('scenario-month').addEventListener('change', scenario);
    $('scenario-claim').addEventListener('change', scenario);
    root.addEventListener('pagehide', function () { if (state) { state.original = null; state.set = null; state.doc = null; state.result = null; state.stage1 = null; } });
    if (FPX.addendumUi) FPX.addendumUi.loadData(fetchJson).then(function () { if (state && state.result) renderResults(); });
    loadData().then(function () { document.body.setAttribute('data-ready', 'true'); }, function () { showInputError({ message: 'The checklists could not be loaded. Serve this folder over http.' }); });
    updateModelUi();
  }
  // Read-only accessor for the browser smoke test: a number (heads loaded) or null. No document data.
  root.FPX.appText = appText;
  root.FPX.app = { state: function () { return { classifierHeads: clf.weights ? FPX.classify.headCount(clf.weights) : null }; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof self !== 'undefined' ? self : this);
