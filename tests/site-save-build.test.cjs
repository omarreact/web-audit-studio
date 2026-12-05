'use strict';
// Builds cloudflare/site-save/public/ and checks the static headers it writes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const root = join(__dirname, '..');

function pageCsp() {
  execFileSync(process.execPath, [join(root, 'cloudflare/site-save/build.mjs')], { cwd: root, stdio: 'pipe' });
  const headers = readFileSync(join(root, 'cloudflare/site-save/public/_headers'), 'utf8');
  const line = headers.split('\n').find(l => /^\s+Content-Security-Policy:/.test(l));
  assert.ok(line, 'no Content-Security-Policy line in _headers');
  const directives = {};
  for (const part of line.replace(/^\s+Content-Security-Policy:\s*/, '').split(';')) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) directives[name] = sources;
  }
  return directives;
}

test('page CSP lets the Cloudflare Web Analytics beacon load and report', () => {
  const csp = pageCsp();
  assert.ok(csp['script-src'].includes('https://static.cloudflareinsights.com'), 'script-src: ' + csp['script-src'].join(' '));
  assert.ok(csp['connect-src'].includes('https://cloudflareinsights.com'), 'connect-src: ' + csp['connect-src'].join(' '));
  assert.ok(csp['script-src'].includes('https://challenges.cloudflare.com'), 'Turnstile must stay allowed');
  assert.ok(!csp['script-src'].includes("'unsafe-inline'"), 'no inline scripts');
  assert.deepEqual(csp['frame-ancestors'], ["'none'"]);
});
