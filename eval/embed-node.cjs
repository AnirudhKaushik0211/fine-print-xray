'use strict';
// Node embedder (design 16.3): @huggingface/transformers in node, vendored model directory from disk, CPU, same pooling and normalisation.
// Fallback runtime only; the pre-registered runtime for gated model numbers is the browser.
const path = require('path');
const { pathToFileURL } = require('url');
const ROOT = path.resolve(__dirname, '..');
const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
const BATCH = 16;
async function createNodeEmbedder() {
  const tf = await import(pathToFileURL(path.join(ROOT, 'node_modules', '@huggingface', 'transformers', 'dist', 'transformers.node.mjs')).href)
    .catch(() => import('@huggingface/transformers'));
  tf.env.allowRemoteModels = false;
  tf.env.allowLocalModels = true;
  tf.env.localModelPath = path.join(ROOT, 'vendor', 'models') + path.sep;
  const extractor = await tf.pipeline('feature-extraction', MODEL_ID, { dtype: 'q8', device: 'cpu' });
  return {
    status: 'ready',
    reason: null,
    async embed(texts) {
      const out = [];
      for (let i = 0; i < texts.length; i += BATCH) {
        const chunk = texts.slice(i, i + BATCH);
        const t = await extractor(chunk, { pooling: 'mean', normalize: true });
        const dim = t.dims[t.dims.length - 1];
        for (let j = 0; j < chunk.length; j++) out.push(new Float32Array(t.data.slice(j * dim, (j + 1) * dim)));
      }
      return out;
    },
    async close() { try { await extractor.dispose(); } catch (e) { /* ignore */ } }
  };
}
module.exports = { createNodeEmbedder, MODEL_ID };
