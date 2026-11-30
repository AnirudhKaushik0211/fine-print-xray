/* Embedding worker (design 4 and 7.5). Module worker. The network guard is installed before anything else runs.
 * Protocol: in { type:'init' } { type:'embed', id, texts }; out { type:'status', status, progress?, loadedBytes?, totalBytes?, reason? }
 * { type:'result', id, vectors } { type:'error', id, code }. Timers are owned by the main thread (embed.js). */
import '../core/errors.js';
import './netguard.js';

self.FPX.netguard.guardNetwork(self);

const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
let extractor = null;
let initStarted = false;
const files = {};
let lastPost = 0;

function post(msg, transfer) { self.postMessage(msg, transfer || []); }
function totals() {
  let loaded = 0;
  let total = 0;
  Object.keys(files).forEach((k) => { loaded += files[k].loaded; total += files[k].total; });
  return { loaded, total };
}
function onProgress(p) {
  if (!p || p.status !== 'progress' || typeof p.file !== 'string') return;
  files[p.file] = { loaded: p.loaded || 0, total: p.total || 0 };
  const now = Date.now();
  if (now - lastPost < 250) return;
  lastPost = now;
  const t = totals();
  post({ type: 'status', status: 'loading', progress: t.total ? t.loaded / t.total : 0, loadedBytes: t.loaded, totalBytes: t.total });
}

async function init() {
  if (initStarted) return;
  initStarted = true;
  if (typeof WebAssembly === 'undefined') { post({ type: 'status', status: 'unavailable', reason: 'NO_WASM' }); return; }
  let tf;
  try {
    tf = await import('../../vendor/transformers/transformers.min.js');
  } catch (e) {
    post({ type: 'status', status: 'unavailable', reason: 'IMPORT_FAILED' });
    return;
  }
  try {
    const env = tf.env;
    env.allowRemoteModels = false;
    env.allowLocalModels = true;
    env.useBrowserCache = false;
    env.localModelPath = new URL('../../vendor/models/', import.meta.url).href;
    env.backends.onnx.wasm.wasmPaths = new URL('../../vendor/ort/', import.meta.url).href;
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.proxy = false;
    post({ type: 'status', status: 'loading', progress: 0, loadedBytes: 0, totalBytes: 0 });
    extractor = await tf.pipeline('feature-extraction', MODEL_ID, { dtype: 'q8', device: 'wasm', progress_callback: onProgress });
    post({ type: 'status', status: 'ready' });
  } catch (e) {
    post({ type: 'status', status: 'unavailable', reason: 'FETCH_FAILED' });
  }
}

async function embed(id, texts) {
  try {
    if (!extractor) throw new Error('not ready');
    const out = await extractor(texts, { pooling: 'mean', normalize: true });
    const dim = out.dims[out.dims.length - 1];
    const data = out.data;
    const vectors = [];
    for (let i = 0; i < texts.length; i++) vectors.push(new Float32Array(data.slice(i * dim, (i + 1) * dim)));
    post({ type: 'result', id, vectors }, vectors.map((v) => v.buffer));
  } catch (e) {
    post({ type: 'error', id, code: 'INFERENCE_ERROR' });
  }
}

self.onmessage = (ev) => {
  const m = ev.data;
  if (!m || typeof m !== 'object') return;
  if (m.type === 'init') init();
  else if (m.type === 'embed' && Array.isArray(m.texts)) embed(m.id, m.texts);
};
