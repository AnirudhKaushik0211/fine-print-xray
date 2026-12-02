'use strict';
// Worker thread for train.cjs: fits one (head, lambda, fold) job on shared memory and returns the rounded weights.
const { parentPort, workerData } = require('worker_threads');
const T = require('./training.cjs');
const { d, n } = workerData;
const X = new Float32Array(workerData.X);
const docOf = new Int32Array(workerData.docOf);
const docFold = new Int32Array(workerData.docFold);
const ys = {};
Object.keys(workerData.y).forEach((k) => { ys[k] = new Uint8Array(workerData.y[k]); });
parentPort.on('message', (job) => {
  const rows = [];
  for (let r = 0; r < n; r++) if (job.excludeFold < 0 || docFold[docOf[r]] !== job.excludeFold) rows.push(r);
  const out = T.fitLogistic(X, d, ys[job.key], Int32Array.from(rows), job.lambda, workerData.cfg);
  parentPort.postMessage({ id: job.id, w: out.w, b: out.b });
});
