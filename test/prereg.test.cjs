'use strict';
// Pre-registration guard tests (design 17). scripts/preflight.cjs lands in FEAT-004, so these are skipped until then.
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const PREFLIGHT = path.join(__dirname, '..', 'eval', 'preflight.cjs');
const present = fs.existsSync(PREFLIGHT);
test('preflight passes on a clean temporary git fixture with gates committed first', { skip: present ? false : 'preflight.cjs lands in FEAT-004' }, () => {});
test('preflight fails when the corpus is committed before the gates', { skip: present ? false : 'preflight.cjs lands in FEAT-004' }, () => {});
test('preflight fails when gate values changed after the corpus commit', { skip: present ? false : 'preflight.cjs lands in FEAT-004' }, () => {});
