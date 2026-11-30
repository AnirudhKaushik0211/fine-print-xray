/* Minimal ZIP reader: central directory parse and bounded inflate (zip-bomb guard). */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var deps = isNode ? { errors: require('../core/errors.js') } : { errors: root.FPX.errors };
  var api = factory(deps);
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.zip = api; }
})(typeof self !== 'undefined' ? self : this, function (deps) {
  'use strict';
  var FpxError = deps.errors.FpxError;
  var MAX_UNCOMPRESSED = 20 * 1024 * 1024;
  function corrupt() { return new FpxError('CORRUPT_FILE'); }
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

  // Returns [{ name, method, flags, compSize, size, offset }]. Throws CORRUPT_FILE on malformed input.
  function listEntries(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 22) throw corrupt();
    var eocd = -1;
    for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
      if (u32(bytes, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw corrupt();
    var count = u16(bytes, eocd + 10);
    var cdSize = u32(bytes, eocd + 12);
    var cdOff = u32(bytes, eocd + 16);
    if (count === 0xFFFF || cdOff === 0xFFFFFFFF || cdOff + cdSize > bytes.length) throw corrupt();
    var entries = [];
    var p = cdOff;
    for (var n = 0; n < count; n++) {
      if (p + 46 > bytes.length || u32(bytes, p) !== 0x02014b50) throw corrupt();
      var nameLen = u16(bytes, p + 28);
      var extraLen = u16(bytes, p + 30);
      var commentLen = u16(bytes, p + 32);
      if (p + 46 + nameLen > bytes.length) throw corrupt();
      entries.push({
        name: new TextDecoder('utf-8').decode(bytes.subarray(p + 46, p + 46 + nameLen)),
        flags: u16(bytes, p + 8), method: u16(bytes, p + 10),
        compSize: u32(bytes, p + 20), size: u32(bytes, p + 24), offset: u32(bytes, p + 42)
      });
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  // Inflates one entry, counting bytes and aborting past maxBytes.
  async function readEntry(bytes, entry, maxBytes) {
    var cap = maxBytes || MAX_UNCOMPRESSED;
    if (entry.flags & 1) throw corrupt();
    if (entry.method !== 0 && entry.method !== 8) throw corrupt();
    if (entry.size > cap) throw new FpxError('FILE_TOO_LARGE', 'The document expands to more than 20 MB.');
    var o = entry.offset;
    if (o + 30 > bytes.length || u32(bytes, o) !== 0x04034b50) throw corrupt();
    var start = o + 30 + u16(bytes, o + 26) + u16(bytes, o + 28);
    var end = start + entry.compSize;
    if (end > bytes.length) throw corrupt();
    var data = bytes.subarray(start, end);
    if (entry.method === 0) {
      if (data.length > cap) throw new FpxError('FILE_TOO_LARGE', 'The document expands to more than 20 MB.');
      return data;
    }
    if (typeof DecompressionStream === 'undefined') throw corrupt();
    var ds = new DecompressionStream('deflate-raw');
    var writer = ds.writable.getWriter();
    var reader = ds.readable.getReader();
    var chunks = [];
    var total = 0;
    var failed = null;
    var pump = (async function () {
      try {
        for (;;) {
          var r = await reader.read();
          if (r.done) break;
          total += r.value.length;
          if (total > cap) { failed = new FpxError('FILE_TOO_LARGE', 'The document expands to more than 20 MB.'); await reader.cancel(); break; }
          chunks.push(r.value);
        }
      } catch (e) { failed = failed || corrupt(); }
    })();
    try { await writer.write(data); await writer.close(); } catch (e) { failed = failed || corrupt(); }
    await pump;
    if (failed) throw failed;
    var out = new Uint8Array(total);
    var pos = 0;
    chunks.forEach(function (c) { out.set(c, pos); pos += c.length; });
    return out;
  }
  return { listEntries: listEntries, readEntry: readEntry, MAX_UNCOMPRESSED: MAX_UNCOMPRESSED };
});