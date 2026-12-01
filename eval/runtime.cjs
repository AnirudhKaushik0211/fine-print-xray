'use strict';
// Embedder runtimes for the eval scripts: none (rules-only), browser (headless Edge over CDP on 127.0.0.1, the shipping runtime), node (fallback).
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const embedLib = require('../js/analysis/embed.js');
const MODEL_FILE = path.join(ROOT, 'vendor', 'models', 'Xenova', 'all-MiniLM-L6-v2', 'onnx', 'model_quantized.onnx');
const CHUNK = 24;
function modelSha256() { return crypto.createHash('sha256').update(fs.readFileSync(MODEL_FILE)).digest('hex'); }
// Returns { embedder (cached, status ready), runtime, info, close() }. Throws with .runtimeError set when the runtime cannot start.
async function openRuntime(runtime) {
  if (runtime === 'node') {
    const { createNodeEmbedder } = require('./embed-node.cjs');
    const inner = await createNodeEmbedder();
    return { embedder: embedLib.cachedEmbedder(inner), runtime: 'node', info: { node: process.version, label: 'node-ort, not the shipping runtime' }, close: () => inner.close() };
  }
  const { start } = require('../scripts/serve.cjs');
  const { openEdge } = require('../scripts/browser.cjs');
  const srv = await start({ port: 0 });
  let b = null;
  try {
    b = await openEdge({});
    await b.goto(srv.url + 'eval.html');
    const st = await b.evaluate('window.fpxEval.init()');
    if (!st || st.status !== 'ready') throw new Error('model did not load in the browser: ' + JSON.stringify(st));
  } catch (e) {
    if (b) await b.close().catch(() => {});
    await srv.close().catch(() => {});
    e.runtimeError = true;
    throw e;
  }
  const inner = {
    status: 'ready',
    reason: null,
    async embed(texts) {
      const out = [];
      for (let i = 0; i < texts.length; i += CHUNK) {
        const chunk = texts.slice(i, i + CHUNK);
        const vs = await b.evaluate('window.fpxEval.embed(' + JSON.stringify(chunk) + ')');
        vs.forEach((v) => out.push(Float32Array.from(v)));
      }
      return out;
    }
  };
  return {
    embedder: embedLib.cachedEmbedder(inner),
    runtime: 'browser',
    info: { browser: b.version, label: 'browser WASM (shipping runtime)' },
    close: async () => { await b.close().catch(() => {}); await srv.close().catch(() => {}); }
  };
}
module.exports = { openRuntime, modelSha256, ROOT };
