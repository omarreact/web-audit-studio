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
  assert.ok(csp['script-src'].includes('https://cdnjs.cloudflare.com'), 'Monaco editor CDN must be allowed');
  assert.ok(csp['worker-src'].includes('blob:'), 'Monaco workers must be allowed');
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


test('Cloudflare build publishes the complete English tool suite on the custom domain', () => {
  execFileSync(process.execPath, [join(root, 'cloudflare/site-save/build.mjs')], { cwd: root, stdio: 'pipe' });
  const pub = join(root, 'cloudflare/site-save/public');
  const pages = [
    'index.html', 'dashboard.html', 'tools.html', 'api-intelligence.html', 'studio.html',
    'website-audit.html', 'ai-analysis.html', 'website-editor.html',
    'html-converter.html', 'wordpress-converter.html', 'nextjs-converter.html',
    'website-export.html', 'siteforge/index.html'
  ];
  for (const page of pages) {
    assert.ok(require('node:fs').existsSync(join(pub, page)), page + ' missing from the production site');
  }
  for (const asset of [
    'assets/app.js', 'assets/app.css', 'assets/tool-pages.css',
    'assets/api-intelligence.js', 'assets/api-intelligence-ui.js',
    'assets/save.js', 'assets/workspace-shell.css', 'assets/workspace-shell.js', 'vendor/jszip.min.js', 'siteforge/assets/app.css', 'siteforge/assets/app.js', 'siteforge/assets/compile.js', 'siteforge/vendor/jszip.min.js'
  ]) assert.ok(require('node:fs').existsSync(join(pub, asset)), asset + ' missing from the production site');

  const index = readFileSync(join(pub, 'index.html'), 'utf8');
  const dashboard = readFileSync(join(pub, 'dashboard.html'), 'utf8');
  const workspaceShell = readFileSync(join(pub, 'assets/workspace-shell.js'), 'utf8');
  const tools = readFileSync(join(pub, 'tools.html'), 'utf8');
  const workspace = readFileSync(join(pub, 'studio.html'), 'utf8');
  const siteforge = readFileSync(join(pub, 'siteforge/index.html'), 'utf8');
  const sitemap = readFileSync(join(pub, 'sitemap.xml'), 'utf8');
  const robots = readFileSync(join(pub, 'robots.txt'), 'utf8');
  assert.match(index, /<html lang="en">/);
  assert.match(dashboard, /Workspace overview/);
  assert.match(dashboard, /11/);
  assert.match(workspaceShell, /path: 'dashboard.html'/, 'brand and sidebar should route back to the workspace dashboard');
  assert.match(workspaceShell, /was-search/, 'shared top bar should include global tool search');
  assert.ok(index.includes('assets/workspace-shell.css?v='), 'root page must load the versioned workspace shell CSS');
  assert.ok(index.includes('assets/workspace-shell.js?v='), 'root page must load the versioned workspace shell JS');
  assert.match(index, /id="form"/, 'downloader form must remain intact after shell injection');
  assert.doesNotMatch(index, /\p{Script=Bengali}/u, 'downloader UI must be English');
  assert.ok(!index.includes('omarreact.github.io/web-audit-studio'), 'tool links must remain on the custom domain');
  assert.match(tools, /href="website-audit.html"/);
  assert.match(tools, /href="nextjs-converter.html"/);
  assert.match(workspace, /href="tools.html"/);
  assert.match(index, /class="topbar"/, 'landing page should use the compact header');
  assert.match(index, /Download mode/, 'primary download modes should remain visible');
  assert.match(index, /Technical details/, 'scan details should be collapsible');
  assert.match(index, /About offline downloads/, 'download limitations should remain accessible');
  assert.doesNotMatch(index, /class="dock"/, 'decorative dock navigation should be removed');
  assert.ok(tools.includes('<h2>Inspect</h2>'));
  assert.ok(tools.includes('<h2>Edit &amp; convert</h2>'));
  assert.ok(tools.includes('href="siteforge/"'), 'SiteForge should remain in the tools hub');
  assert.ok(sitemap.includes('https://save.pincodeit.com/dashboard.html'));
  assert.ok(sitemap.includes('https://save.pincodeit.com/tools.html'));
  assert.ok(sitemap.includes('https://save.pincodeit.com/siteforge/'));
  assert.match(siteforge, /<html lang="en">/);
  assert.doesNotMatch(siteforge, /\p{Script=Bengali}/u, 'SiteForge UI must be English');
  assert.ok(robots.includes('Sitemap: https://save.pincodeit.com/sitemap.xml'));

  for (const page of pages.filter(page => page !== 'index.html')) {
    const html = readFileSync(join(pub, page), 'utf8');
    const prefix = page.startsWith('siteforge/') ? '../' : '';
    assert.ok(html.includes('href="' + prefix + 'assets/workspace-shell.css?v='), page + ' must load the shared workspace stylesheet');
    assert.ok(html.includes('src="' + prefix + 'assets/workspace-shell.js?v='), page + ' must load the shared workspace script');
  }
  assert.match(workspace, /id="scanBtn"/, 'existing scan controls must remain intact');
  assert.match(siteforge, /id="urlForm"/, 'SiteForge forms must remain intact');
});


test('workspace shell keeps sidebar navigation accessible and responsive', () => {
  const shellJs = readFileSync(join(root, 'assets/workspace-shell.js'), 'utf8');
  const shellCss = readFileSync(join(root, 'assets/workspace-shell.css'), 'utf8');
  assert.match(shellJs, /siteforge\(\?:.*index\\\.html/);
  assert.ok(shellJs.includes("shell.querySelector('.was-nav-link[data-was-path=\"' + item.path + '\"]')"), 'active navigation must query the sidebar shell');
  assert.ok(shellJs.includes("shell.querySelectorAll('.was-nav-link').forEach(function (link) { link.addEventListener('click', closeMenu); });"), 'mobile nav links must close the sidebar drawer');
  assert.ok(shellJs.includes("collapseButton.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');"), 'saved collapsed state must expose the correct expand action');
  assert.ok(shellCss.includes('body.was-sidebar-collapsed .was-sidebar-toggle { display: inline-flex; }'), 'collapsed sidebar must retain its expand control');
  assert.ok(shellCss.includes('--was-action: #1d4ed8;'), 'dark mode actions must use a higher-contrast blue');
  assert.ok(shellCss.includes('.was-topbar #helpBtn {'), 'help control must not be forced into an icon-only square');
  assert.ok(shellCss.includes('@media (max-width: 420px)'), 'compact mobile topbar rules must be present');
});


test('mobile workspace navigation preserves the full drawer and Help action', () => {
  const shellCss = readFileSync(join(root, 'assets/workspace-shell.css'), 'utf8');
  const mobileBlock = shellCss.slice(shellCss.indexOf('@media (max-width: 820px)'), shellCss.indexOf('@media (max-width: 620px)'));
  const compactBlock = shellCss.slice(shellCss.indexOf('@media (max-width: 420px)'), shellCss.indexOf('@media (prefers-reduced-motion'));
  assert.ok(mobileBlock.includes('body.was-sidebar-collapsed { --was-sidebar-width: 258px; }'), 'mobile drawer should ignore the desktop collapsed rail width');
  assert.ok(mobileBlock.includes('body.was-sidebar-collapsed .was-nav-link > span:last-child { display: inline; }'), 'mobile drawer should keep navigation labels visible');
  assert.ok(compactBlock.includes('.was-topbar #helpBtn { display: inline-flex;'), 'Help should remain accessible on small screens');
});
