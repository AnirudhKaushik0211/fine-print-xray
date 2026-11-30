'use strict';
// Static file server (design 18). Node built-ins only. GET and HEAD only, confined to the project root, loopback bind only.
// Usage: node scripts/serve.cjs [--port 4401] [--root <dir>] [--host 127.0.0.1|localhost]
// Env: PORT, HOST. A host value is validated only; the bind is always 127.0.0.1.
const http = require('http');
const fs = require('fs');
const path = require('path');
const DEFAULT_PORT = 4401;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
};
function validatePort(v) {
  const s = String(v);
  if (!/^\d{1,5}$/.test(s)) return null;
  const n = Number(s);
  return n >= 1024 && n <= 65535 ? n : null;
}
function validateHost(h) { return h === undefined || h === null || h === '' || h === '127.0.0.1' || h === 'localhost'; } // host-validate
function send(res, code, text, head) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(head ? undefined : text);
}
// Maps a request URL to a file inside root, or returns { code } for 403.
function resolvePath(root, url) {
  let pathname;
  try { pathname = decodeURIComponent(new URL(url, 'http://127.0.0.1').pathname); } catch (e) { return { code: 403 }; }
  if (pathname.indexOf('\0') >= 0) return { code: 403 };
  if (pathname.split(/[\\/]+/).some((s) => s === '..')) return { code: 403 };
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  const file = path.resolve(root, '.' + pathname);
  const rel = path.relative(root, file);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return { code: 403 };
  return { file };
}
function createServer(root) {
  root = path.resolve(root);
  return http.createServer((req, res) => {
    const head = req.method === 'HEAD';
    if (req.method !== 'GET' && !head) { res.setHeader('Allow', 'GET, HEAD'); send(res, 405, 'Method not allowed', false); return; }
    const r = resolvePath(root, req.url || '/');
    if (r.code) { send(res, r.code, 'Forbidden', head); return; }
    fs.stat(r.file, (err, st) => {
      if (err || !st.isFile()) { send(res, 404, 'Not found', head); return; }
      const type = MIME[path.extname(r.file).toLowerCase()] || 'application/octet-stream';
      const etag = '"' + st.size + '-' + Math.floor(st.mtimeMs) + '"';
      const headers = { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: etag, 'Last-Modified': st.mtime.toUTCString(), 'X-Content-Type-Options': 'nosniff' };
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
      headers['Content-Length'] = st.size;
      res.writeHead(200, headers);
      if (head) { res.end(); return; }
      fs.createReadStream(r.file).on('error', () => res.destroy()).pipe(res);
    });
  });
}
// start({ port, root, host }) -> Promise<{ server, port, url, close() }>. port 0 is allowed here only for callers that want a free port.
function start(opts) {
  const o = opts || {};
  const raw = o.port === undefined ? (process.env.PORT || DEFAULT_PORT) : o.port;
  const port = raw === 0 ? 0 : validatePort(raw);
  if (port === null) { const e = new Error('Invalid port: use 1024..65535'); e.code = 'BAD_PORT'; return Promise.reject(e); }
  if (!validateHost(o.host !== undefined ? o.host : process.env.HOST)) { const e = new Error('Invalid host: only 127.0.0.1 or localhost'); e.code = 'BAD_HOST'; return Promise.reject(e); }
  const root = path.resolve(o.root || path.join(__dirname, '..'));
  const server = createServer(root);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      const p = server.address().port;
      resolve({ server, port: p, url: 'http://127.0.0.1:' + p + '/', close: () => new Promise((r) => { server.close(() => r()); server.closeAllConnections && server.closeAllConnections(); }) });
    });
  });
}
function main() {
  const argv = process.argv.slice(2);
  const arg = (name) => { const i = argv.indexOf(name); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined; };
  const portArg = arg('--port');
  const hostArg = arg('--host'); // host-validate
  const hostVal = hostArg !== undefined ? hostArg : process.env.HOST;
  const portVal = portArg !== undefined ? portArg : (process.env.PORT || DEFAULT_PORT);
  if (validatePort(portVal) === null) { console.error('Invalid port: use 1024..65535.'); process.exit(2); }
  if (!validateHost(hostVal)) { console.error('Invalid host: only 127.0.0.1 or localhost is accepted.'); process.exit(2); }
  start({ port: Number(portVal), root: arg('--root') }).then((s) => { console.log('Serving on ' + s.url); }, (e) => { console.error('Server error: ' + e.message); process.exit(1); });
}
if (require.main === module) main();
module.exports = { start, createServer, resolvePath, validatePort, validateHost, MIME, DEFAULT_PORT };
