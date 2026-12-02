'use strict';
// cachedEmbedder: concurrent callers share a pending request (Compare tab regression: A's model stage, version B and the comparison
// asked the worker for the same texts at once, which doubled the queue right after the model became ready).
const test = require('node:test');
const assert = require('node:assert');
const { cachedEmbedder } = require('../js/analysis/embed.js');

function fakeInner() {
  const calls = [];
  const inner = {
    status: 'ready',
    embed(texts) {
      const call = { texts: texts.slice() };
      calls.push(call);
      return new Promise((resolve, reject) => { call.resolve = () => resolve(texts.map((t) => new Float32Array([t.length]))); call.reject = reject; });
    }
  };
  return { inner, calls };
}

test('concurrent calls with overlapping texts send each text to the worker once', async () => {
  const { inner, calls } = fakeInner();
  const c = cachedEmbedder(inner);
  const p1 = c.embed(['alpha', 'beta']);
  const p2 = c.embed(['beta', 'gamma', 'alpha']);
  assert.deepStrictEqual(calls.map((x) => x.texts), [['alpha', 'beta'], ['gamma']]);
  calls.forEach((x) => x.resolve());
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.deepStrictEqual(r1.map((v) => v[0]), [5, 4]);
  assert.deepStrictEqual(r2.map((v) => v[0]), [4, 5, 5]);
  assert.strictEqual(c.cacheSize(), 3);
  await c.embed(['gamma', 'alpha']);
  assert.strictEqual(calls.length, 2, 'cached texts are not sent again');
});

test('a call waiting on another call gets its vectors even when it resolves first', async () => {
  const { inner, calls } = fakeInner();
  const c = cachedEmbedder(inner);
  const p1 = c.embed(['one']);
  const p2 = c.embed(['one', 'two']);
  calls[1].resolve();
  let done2 = false;
  p2.then(() => { done2 = true; });
  await new Promise((r) => setTimeout(r, 0));
  assert.strictEqual(done2, false, 'still waits for the shared text');
  calls[0].resolve();
  assert.deepStrictEqual((await p2).map((v) => v[0]), [3, 3]);
  assert.deepStrictEqual((await p1).map((v) => v[0]), [3]);
});

test('a failed request is not cached, so a later call asks again', async () => {
  const { inner, calls } = fakeInner();
  const c = cachedEmbedder(inner);
  const p1 = c.embed(['x']);
  const p2 = c.embed(['x']);
  calls[0].reject(new Error('BATCH_TIMEOUT'));
  await assert.rejects(p1);
  await assert.rejects(p2);
  const p3 = c.embed(['x']);
  assert.strictEqual(calls.length, 2);
  calls[1].resolve();
  assert.strictEqual((await p3)[0][0], 1);
});

test('clear() during a pending request: the old answer still reaches its caller but is not cached for the next document', async () => {
  const { inner, calls } = fakeInner();
  const c = cachedEmbedder(inner);
  const p1 = c.embed(['doc']);
  c.clear();
  const p2 = c.embed(['doc']);
  assert.strictEqual(calls.length, 2, 'after clear the text is requested again');
  calls[0].resolve();
  assert.strictEqual((await p1)[0][0], 3);
  assert.strictEqual(c.cacheSize(), 0);
  calls[1].resolve();
  await p2;
  assert.strictEqual(c.cacheSize(), 1);
});
