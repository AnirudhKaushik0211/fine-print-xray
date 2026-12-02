'use strict';
// Developer-run once, needs network, never at runtime (design 4). Copies pinned runtime files and the model into vendor/,
// discovers the onnxruntime-web file names by a 404 loop in headless Edge, and writes vendor/MANIFEST.json with SHA-256 values.
// Usage: node scripts/fetch-assets.cjs [--skip-browser] [--skip-model]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const VENDOR = path.join(ROOT, 'vendor');
const NM = path.join(ROOT, 'node_modules');
const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
const MODEL_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'onnx/model_quantized.onnx'];
const MAX_FILE = 95 * 1024 * 1024;
const args = process.argv.slice(2);
function sha256(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function copy(src, dst) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(src, dst); }
function pkgVersion(name) { return JSON.parse(fs.readFileSync(path.join(NM, name, 'package.json'), 'utf8')).version; }
async function download(url, dst) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error('download failed ' + res.status + ' ' + url);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, Buffer.from(await res.arrayBuffer()));
}
async function modelRevision() {
  const res = await fetch('https://huggingface.co/api/models/' + MODEL_ID);
  if (!res.ok) throw new Error('model api ' + res.status);
  return (await res.json()).sha;
}
const ORT_MIT = "onnxruntime-web (vendored as vendor/ort/) is distributed under the MIT License.\n\nMIT License\n\nCopyright (c) Microsoft Corporation\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the \"Software\"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n";
function copyStatic() {
  copy(path.join(NM, '@huggingface', 'transformers', 'dist', 'transformers.min.js'), path.join(VENDOR, 'transformers', 'transformers.min.js'));
  copy(path.join(NM, '@huggingface', 'transformers', 'LICENSE'), path.join(VENDOR, 'transformers', 'LICENSE'));
  const ortLic = path.join(NM, 'onnxruntime-web', 'LICENSE');
  if (fs.existsSync(ortLic)) copy(ortLic, path.join(VENDOR, 'ort', 'LICENSE'));
  else {
    fs.mkdirSync(path.join(VENDOR, 'ort'), { recursive: true });
    fs.writeFileSync(path.join(VENDOR, 'ort', 'LICENSE'), ORT_MIT); // the npm package ships no licence file; this is the MIT text of the onnxruntime repository
  }
  copy(path.join(NM, 'pdfjs-dist', 'legacy', 'build', 'pdf.min.js'), path.join(VENDOR, 'pdfjs', 'pdf.min.js'));
  copy(path.join(NM, 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.min.js'), path.join(VENDOR, 'pdfjs', 'pdf.worker.min.js'));
  copy(path.join(NM, 'pdfjs-dist', 'LICENSE'), path.join(VENDOR, 'pdfjs', 'LICENSE'));
}
async function fetchModel() {
  const rev = await modelRevision();
  for (const f of MODEL_FILES) {
    const dst = path.join(VENDOR, 'models', MODEL_ID, f);
    try { await download('https://huggingface.co/' + MODEL_ID + '/resolve/' + rev + '/' + f, dst); } catch (e) {
      if (f === 'special_tokens_map.json') continue; // optional
      throw e;
    }
  }
  fs.writeFileSync(path.join(VENDOR, 'models', MODEL_ID, 'LICENSE.txt'),
    'all-MiniLM-L6-v2 (sentence-transformers) is licensed under Apache-2.0. The ONNX conversion is ' + MODEL_ID + ' at revision ' + rev + '.\n\n' +
    fs.readFileSync(path.join(NM, '@huggingface', 'transformers', 'LICENSE'), 'utf8'));
  return rev;
}
// Candidate sources for onnxruntime-web files: the installed onnxruntime-web package first, then the transformers dist folder.
function findOrtSource(name) {
  const dirs = [path.join(NM, 'onnxruntime-web', 'dist'), path.join(NM, '@huggingface', 'transformers', 'dist')];
  for (const d of dirs) { const p = path.join(d, name); if (fs.existsSync(p)) return p; }
  return null;
}
async function discoverOrt() {
  const { start } = require('./serve.cjs');
  const { openEdge } = require('./browser.cjs');
  fs.mkdirSync(path.join(VENDOR, 'ort'), { recursive: true });
  const srv = await start({ port: 4411 });
  const copied = [];
  try {
    for (let round = 1; round <= 6; round++) {
      const b = await openEdge({});
      let missing = [];
      let ready = false;
      try {
        await b.goto(srv.url + 'eval.html');
        const t0 = Date.now();
        while (Date.now() - t0 < 120000) {
          const st = await b.evaluate('window.fpxEval ? window.fpxEval.status() : null');
          if (st && (st.status === 'ready' || st.status === 'unavailable')) { ready = st.status === 'ready'; break; }
          if (!st) await b.evaluate('window.fpxEval && window.fpxEval.init && window.fpxEval.init(), 0');
          else if (st.status === 'idle') await b.evaluate('window.fpxEval.init(), 0');
          await b.sleep(500);
        }
        missing = b.responses.filter((r) => r.status === 404 && /\/vendor\/ort\//.test(r.url)).map((r) => decodeURIComponent(new URL(r.url).pathname.split('/').pop()));
      } finally { await b.close(); }
      missing = Array.from(new Set(missing));
      console.log('round ' + round + ': ready=' + ready + ' missing=' + JSON.stringify(missing));
      if (!missing.length) return { ready, copied };
      for (const name of missing) {
        const src = findOrtSource(name);
        if (!src) throw new Error('cannot find ' + name + ' in installed packages');
        copy(src, path.join(VENDOR, 'ort', name));
        copied.push(name);
      }
    }
    throw new Error('ort discovery did not converge');
  } finally { await srv.close(); }
}
function licenceFor(rel) {
  if (rel.startsWith('transformers/')) return { name: 'Transformers.js', licence: 'Apache-2.0', version: pkgVersion('@huggingface/transformers') };
  if (rel.startsWith('ort/')) return { name: 'onnxruntime-web', licence: 'MIT', version: pkgVersion('onnxruntime-web') };
  if (rel.startsWith('pdfjs/')) return { name: 'pdf.js', licence: 'Apache-2.0', version: pkgVersion('pdfjs-dist') };
  return { name: 'all-MiniLM-L6-v2 (ONNX, ' + MODEL_ID + ')', licence: 'Apache-2.0', version: null };
}
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}
function writeManifest(extra) {
  const files = {};
  let total = 0;
  for (const f of walk(VENDOR).sort()) {
    const rel = path.relative(VENDOR, f).split(path.sep).join('/');
    if (rel === 'MANIFEST.json') continue;
    const size = fs.statSync(f).size;
    if (size > MAX_FILE) throw new Error(rel + ' is larger than 95 MB (GitHub limit is 100 MB)');
    total += size;
    files[rel] = Object.assign({ size, sha256: sha256(f) }, licenceFor(rel));
  }
  const manifest = { generatedBy: 'scripts/fetch-assets.cjs', totalBytes: total, model: Object.assign({ id: MODEL_ID }, extra || {}), files };
  fs.writeFileSync(path.join(VENDOR, 'MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}
async function main() {
  fs.mkdirSync(VENDOR, { recursive: true });
  copyStatic();
  let rev = null;
  if (!args.includes('--skip-model')) rev = await fetchModel();
  const prev = fs.existsSync(path.join(VENDOR, 'MANIFEST.json')) ? JSON.parse(fs.readFileSync(path.join(VENDOR, 'MANIFEST.json'), 'utf8')).model : {};
  writeManifest({ revision: rev || prev.revision || null });
  if (!args.includes('--skip-browser')) { const r = await discoverOrt(); console.log('ort files copied: ' + JSON.stringify(r.copied) + ' model ready: ' + r.ready); }
  const m = writeManifest({ revision: rev || prev.revision || null });
  console.log('vendor files: ' + Object.keys(m.files).length + ', total ' + m.totalBytes + ' bytes');
}
main().catch((e) => { console.error(e.message); process.exit(1); });
