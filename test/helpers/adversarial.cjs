'use strict';
// Shared builders for adversarial and ingestion tests: zips, docx packages, fake pdf.js, fake File objects.
const zlib = require('node:zlib');

function crc32(buf) { return zlib.crc32 ? zlib.crc32(buf) >>> 0 : 0; }

// entries: [{ name, data: Buffer|string, method: 0|8 (default 8) }]
function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data, 'utf8');
    const method = e.method === 0 ? 0 : 8;
    const comp = method === 8 ? zlib.deflateRawSync(raw) : raw;
    const crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(e.lieSize === undefined ? raw.length : e.lieSize, 22);
    lh.writeUInt16LE(name.length, 26);
    const local = Buffer.concat([lh, name, comp]);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(method, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(e.lieSize === undefined ? raw.length : e.lieSize, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(offset, 42);
    centrals.push(Buffer.concat([ch, name]));
    locals.push(local);
    offset += local.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
function docXml(body, prefix) {
  return (prefix || '') + '<w:document ' + NS + '><w:body>' + body + '</w:body></w:document>';
}
function para(text, halfPoints) {
  const rpr = halfPoints ? '<w:rPr><w:sz w:val="' + halfPoints + '"/></w:rPr>' : '';
  return '<w:p><w:r>' + rpr + '<w:t xml:space="preserve">' + text + '</w:t></w:r></w:p>';
}
function makeDocx(body, extraEntries, prefix) {
  return buildZip([{ name: 'word/document.xml', data: docXml(body, prefix) }].concat(extraEntries || []));
}

function fakeFile(name, bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  return { name, size: b.length, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
}
function bigFakeFile(name, size) { return { name, size, arrayBuffer: async () => { throw new Error('must not be read'); } }; }

// pages: array of arrays of { str, x, y, size, width }
function fakePdfjs(opts) {
  const o = opts || {};
  const calls = { getPage: 0 };
  return {
    calls,
    getDocument() {
      return {
        promise: o.openError ? Promise.reject(o.openError) : Promise.resolve({
          numPages: o.numPages || (o.pages || []).length,
          async getPage(n) {
            calls.getPage++;
            const items = (o.pages || [])[n - 1] || [];
            return { async getTextContent() { return { items: items.map((i) => ({ str: i.str, width: i.width === undefined ? i.str.length * 5 : i.width, height: i.size || 10, transform: [i.size || 10, 0, 0, i.size || 10, i.x, i.y] })) }; } };
          }
        })
      };
    }
  };
}
const PDF_BYTES = Buffer.from('%PDF-1.4\n%fake\n');

// Planted structured identifiers (all synthetic) and non-PII look-alikes.
const PLANTED = {
  lowerPan: 'PAN: abcpe1234f',
  lowerIfsc: 'IFSC sbin0001234',
  unknownUpi: 'pay to rajesh@zzbank',
  phone: 'Call 9876543210 for details',
  email: 'write to asha.rao@example.org'
};

// Regex safety set (design 7.2): every checklist and js/ regex must finish on each of these quickly.
const ADVERSARIAL = [
  'a'.repeat(20000), ' '.repeat(20000), '1,'.repeat(10000), 'Rs '.repeat(6667), '. '.repeat(10000), '0'.repeat(20000), '(a'.repeat(10000),
  'Rs 1,00,000 per month. 5% (a) the Tenant: Mr. A B, 560001 '.repeat(3450)
];
module.exports = { ADVERSARIAL, buildZip, makeDocx, docXml, para, fakeFile, bigFakeFile, fakePdfjs, PDF_BYTES, PLANTED, NS };