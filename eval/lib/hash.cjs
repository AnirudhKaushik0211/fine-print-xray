'use strict';
// SHA-256 helpers. Text files are hashed with CRLF folded to LF, so a hash recorded on one checkout still matches after git
// (core.autocrlf) rewrites line endings in another. Binary data is hashed as is.
const fs = require('fs');
const crypto = require('crypto');
function sha256Bytes(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }
function sha256Text(s) { return sha256Bytes(Buffer.from(String(s).replace(/\r\n/g, '\n'), 'utf8')); }
function sha256File(file) { return sha256Text(fs.readFileSync(file, 'utf8')); }
module.exports = { sha256Bytes, sha256Text, sha256File };