/* FpxError: the one error type thrown by libraries; only ui/app.js catches and displays it. */
(function (root, factory) {
  'use strict';
  var isNode = typeof module === 'object' && module && module.exports;
  var api = factory();
  if (isNode) module.exports = api;
  else { root.FPX = root.FPX || {}; root.FPX.errors = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var MESSAGES = {
    EMPTY: 'There is no text to analyse.',
    TOO_LONG: 'The document is longer than 200,000 characters; paste the relevant section.',
    UNSUPPORTED_TYPE: 'Only .txt, .pdf and .docx files are supported.',
    FILE_TOO_LARGE: 'The file is too large (limit 15 MB).',
    CORRUPT_FILE: 'The file could not be read; it may be damaged.',
    TOO_MANY_PAGES: 'This PDF has more than 150 pages; split it or paste the relevant section.',
    PDF_PASSWORD: 'This PDF is password protected.',
    NO_TEXT_LAYER: 'This PDF looks scanned; OCR is out of scope. Paste the text instead.',
    PDF_UNAVAILABLE: 'The PDF reader is not available.',
    REDACTION_FAILED: 'Could not check for personal details; analysis and export are disabled.',
    BAD_SELECTION: 'That selection cannot be redacted.',
    ALREADY_REDACTED: 'That text is already redacted.',
    NETWORK_BLOCKED: 'A network request to another origin was blocked.'
  };
  var NOT_RECOVERABLE = { REDACTION_FAILED: true, NETWORK_BLOCKED: true };
  function FpxError(code, message, recoverable) {
    if (!(this instanceof FpxError)) return new FpxError(code, message, recoverable);
    this.name = 'FpxError';
    this.code = String(code);
    this.message = message || MESSAGES[this.code] || this.code;
    this.recoverable = recoverable === undefined ? !NOT_RECOVERABLE[this.code] : !!recoverable;
    if (Error.captureStackTrace) Error.captureStackTrace(this, FpxError);
  }
  FpxError.prototype = Object.create(Error.prototype);
  FpxError.prototype.constructor = FpxError;
  return { FpxError: FpxError, MESSAGES: MESSAGES };
});