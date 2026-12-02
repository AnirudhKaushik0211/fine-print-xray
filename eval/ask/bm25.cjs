'use strict';
// BM25 baseline for the Ask eval (docs/eval/AI-FEATURES-PROTOCOL.md section 7.3). Eval tooling only, never shipped.
// k1 = 1.2, b = 0.75, lowercase alphanumeric tokens, the fixed stop list in eval/ask/stoplist.json, no stemming.
// IDF comes from the clauses of the one document: idf(t) = ln(1 + (N - n + 0.5) / (n + 0.5)) with N clauses and n clauses holding t
// (the non-negative form, so a term in most clauses scores near zero instead of below it). Each distinct query term counts once.
// Document length is the token count after stop words are removed; avgdl is the mean over the document's clauses.
const fs = require('fs');
const path = require('path');
const K1 = 1.2;
const B = 0.75;
const STOP = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'stoplist.json'), 'utf8')).stopwords);
function tokenize(s) {
  return (String(s).toLowerCase().match(/[a-z0-9]+/g) || []).filter((t) => !STOP.has(t));
}
// clauseTexts: array of strings. Returns { score(queryText) -> number[] } over those clauses, in order.
function index(clauseTexts) {
  const docs = clauseTexts.map((t) => tokenize(t));
  const N = docs.length;
  const df = new Map();
  const tfs = docs.map((toks) => {
    const tf = new Map();
    toks.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1));
    tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1));
    return tf;
  });
  const avgdl = N ? docs.reduce((s, d) => s + d.length, 0) / N : 0;
  const idf = (t) => { const n = df.get(t) || 0; return Math.log(1 + (N - n + 0.5) / (n + 0.5)); };
  return {
    N, avgdl, idf,
    score(queryText) {
      const q = Array.from(new Set(tokenize(queryText)));
      return docs.map((d, i) => {
        let s = 0;
        q.forEach((t) => {
          const f = tfs[i].get(t) || 0;
          if (!f) return;
          s += idf(t) * (f * (K1 + 1)) / (f + K1 * (1 - B + B * (avgdl ? d.length / avgdl : 0)));
        });
        return s;
      });
    }
  };
}
// Indexes of the k best clauses, best first; equal scores keep the earlier clause first (same tie rule as FPX.ask.rank).
function topK(scores, k) {
  return scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, k).map((x) => x.i);
}
module.exports = { tokenize, index, topK, K1, B };
