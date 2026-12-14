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

test('built page ships the glass theme, UI motion script and exact Next.js engine, all versioned', () => {
  execFileSync(process.execPath, [join(root, 'cloudflare/site-save/build.mjs')], { cwd: root, stdio: 'pipe' });
  const pub = join(root, 'cloudflare/site-save/public');
  const html = readFileSync(join(pub, 'index.html'), 'utf8');
  for (const file of ['assets/save-glass.css', 'assets/save-ui.js', 'assets/exact-next.js']) {
    assert.ok(require('node:fs').existsSync(join(pub, file)), file + ' missing from public/');
    assert.match(html, new RegExp(file.replace(/[./]/g, '\\$&') + '\\?v=[0-9a-f]{10}'), file + ' is not referenced with a version');
  }
  assert.ok(!/assets\/save\.css/.test(html), 'index.html must not load the old stylesheet');
  assert.match(html, /value="exact"/);
  assert.match(html, /id="report"/, 'scan report section is still on the page');
});

// Cloudflare's dashboard build runs `npm run build` then `npx wrangler deploy` from the repo root, so the
// root needs its own Worker config. It must say the same thing as cloudflare/site-save/wrangler.jsonc.
function jsonc(text) {
  let s = '', inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1];
    if (inStr) { s += c; if (c === '\\') s += text[++i]; else if (c === '"') inStr = false; continue; }
    if (c === '"') { inStr = true; s += c; continue; }
    if (c === '/' && n === '/') { while (i < text.length && text[i] !== '\n') i++; s += '\n'; continue; }
    s += c;
  }
  return JSON.parse(s.replace(/,(\s*[}\]])/g, '$1'));
}

test('root wrangler.jsonc deploys the same Worker as cloudflare/site-save', () => {
  const rootCfg = jsonc(readFileSync(join(root, 'wrangler.jsonc'), 'utf8'));
  const siteCfg = jsonc(readFileSync(join(root, 'cloudflare/site-save/wrangler.jsonc'), 'utf8'));
  for (const key of ['name', 'compatibility_date', 'workers_dev', 'preview_urls', 'routes', 'ratelimits', 'vars', 'observability']) {
    assert.deepEqual(rootCfg[key], siteCfg[key], key + ' differs between the two configs');
  }
  assert.equal(rootCfg.main, 'cloudflare/site-save/src/worker.js');
  assert.equal(rootCfg.assets.directory, './cloudflare/site-save/public');
  assert.equal(rootCfg.assets.not_found_handling, siteCfg.assets.not_found_handling);
});

test('root npm run build also builds the Worker page, and the site-save folder has its own build script', () => {
  const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.match(rootPkg.scripts.build, /build:site-save/);
  assert.equal(rootPkg.scripts['build:site-save'], 'node cloudflare/site-save/build.mjs');
  const sitePkg = JSON.parse(readFileSync(join(root, 'cloudflare/site-save/package.json'), 'utf8'));
  assert.equal(sitePkg.scripts.build, 'node build.mjs');
});
