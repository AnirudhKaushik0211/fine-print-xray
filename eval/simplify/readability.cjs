'use strict';
// Flesch reading ease with a fixed vowel-group syllable counter (AMENDMENT 7, gate D3).
//   ease = 206.835 - 1.015 * (words / sentences) - 84.6 * (syllables / words)
// Words are runs of letters and digits (an apostrophe stays inside a word). A word has one syllable per group of consecutive vowels a e i o u y, and at least one.
// Sentences are the pieces between . ! ? runs, at least one. No silent-e rule, no dictionary: the function is the same for the original and the output.
function wordsOf(text) { return String(text).match(/[A-Za-z0-9]+(?:'[A-Za-z]+)?/g) || []; }
function syllables(word) {
  const groups = String(word).toLowerCase().match(/[aeiouy]+/g);
  return groups ? groups.length : 1;
}
function sentenceCount(text) {
  const parts = String(text).split(/[.!?]+/).filter((p) => /[A-Za-z0-9]/.test(p));
  return Math.max(1, parts.length);
}
function fleschEase(text) {
  const ws = wordsOf(text);
  if (!ws.length) return null;
  const syl = ws.reduce((n, w) => n + syllables(w), 0);
  return 206.835 - 1.015 * (ws.length / sentenceCount(text)) - 84.6 * (syl / ws.length);
}
// Mean of (output - original) over pairs [{ original, output }]; null when there are none.
function meanGain(pairs) {
  const g = pairs.map((p) => fleschEase(p.output) - fleschEase(p.original)).filter((x) => x !== null && !Number.isNaN(x));
  return g.length ? g.reduce((a, b) => a + b, 0) / g.length : null;
}
module.exports = { wordsOf, syllables, sentenceCount, fleschEase, meanGain };
