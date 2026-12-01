# Extension points for the results view

The results view is built so later features add UI without restructuring `index.html`, `app.js` or the core views.
Addendum Tier 1 (js/ui/addendum.js) registers `costs-deadlines` (true cost, renewal deadline with .ics, distant-forum check with the local Your city input), `vague-wording` (vague wording, IP and confidentiality overreach, terms explained) and `questions`. Addendum Tier 3 part A registers alance (js/ui/view-balance.js: meters, Your side, indemnity and liability-cap flags) and compare (js/ui/view-compare.js: version B input, changes, both redacted panes). Addendum Tier 3 part B registers law-notes (js/ui/view-law.js: Indian-law notes with citation, source quote, source link and date checked; data in data/law/india-redflags.json, logic in js/analysis/law.js). The other mounts stay empty and invisible until something registers. A Tier 1 feature is hidden only if its unit tests fail at validation; the list is `HIDDEN` in js/ui/addendum.js (empty in this build; a hidden `law` key removes the notes from the tab and the export).

## Mount points

`index.html` holds one empty element per name, marked `data-ext="<name>"`.

| Name | Where it appears |
|---|---|
| `costs-deadlines` | section inside the Costs tab, below the calculators |
| `balance` | its own tab, "Balance" |
| `vague-wording` | its own tab, "Vague wording" |
| `questions` | its own tab, "Questions" |
| `law-notes` | its own tab, "Law notes" |
| `compare` | its own tab, "Changes" |

A tab button for a mount stays hidden until a renderer is registered for it.

## Registration

Load a script after `js/ui/tabs.js` and before `js/ui/app.js` (add one `<script src>` line to `index.html`), then:

    FPX.tabs.registerExtension('questions', {
      label: 'Questions',
      render: function (el, ctx) { /* fill el */ }
    });

`app.js` calls `FPX.tabs.renderExtensions(ctx)` after every analysis stage, after "Show original" is toggled, and when the
redaction changes. The mount is emptied before each call.

`ctx` is:

- `redactedDoc`: `{ text, segments, counts, typeCounts }`, the redacted text R and counts. No original text.
- `result`: the pipeline result (findings, missing, costs, summary, docType, checklist, model).
- `docType`, `hasModel`, `showOriginal`.
- `compare`: services for the Changes tab (`data`, `embedder`, `seedKeys`), null before a document is loaded.
- `quoteOf(span)`: the quote for a span, redacted unless the user switched on "Show original".

## Rules for renderers

- Insert document-derived text only with `textContent` or `createTextNode`. The static test rejects `innerHTML`.
- Use findings and numbers from `result`; do not build quotes yourself. Quotes come from `quoteOf`.
- Add export content by extending `js/export/report.js` (it receives only the redacted doc and the result), never by reading the original.
- A renderer that throws is logged by name and its mount stays empty.