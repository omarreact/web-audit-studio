// node compare.js <html base> <wp base> <routes file> <out dir> [width]
// For each route: load the HTML site page and the WordPress page, compare their DOM (tags, attributes, text) and
// take full-page screenshots for a pixel comparison (done in compare_px.py).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const [htmlBase, wpBase, routesFile, outDir, widthArg] = process.argv.slice(2);
const width = Number(widthArg || 1440);
const routes = JSON.parse(fs.readFileSync(routesFile, 'utf8'));
fs.mkdirSync(outDir, { recursive: true });

// Serialize the visible page: every element under <body> except WordPress's own (admin bar, wp-site-blocks wrapper
// is flattened) as "tag attr=value ..." lines plus text. URLs are reduced to their path inside the site.
function snapshot(base) {
  const norm = v => {
    try {
      const u = new URL(v, location.href);
      if (u.origin !== location.origin) return v;
      let p = u.pathname.replace(/index\.html$/, '');
      p = p.replace(/^\/wp-content\/themes\/[^/]+\//, '/');
      p = p.replace(/^\/assets\/site\//, '/');
      p = p.replace(/^\/assets\/(css|js|images|fonts|data)\//, '/$1/');
      p = p.replace(/^\/pages\/([^/]+)\.html$/, '/$1/');
      return p + u.search.replace(/\?ver=[^&]*$/, '') + u.hash;
    } catch (e) { return v; }
  };
  const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'NOSCRIPT']);
  const lines = [];
  const walk = (el, depth) => {
    if (SKIP.has(el.tagName) || el.id === 'wpadminbar' || el.id === 'scroll-progress') return;
    const flatten = el.classList && (el.classList.contains('wp-site-blocks'));
    if (!flatten) {
      const attrs = [...el.attributes].filter(a => !['data-bound'].includes(a.name))
        .map(a => {
          let v = a.value;
          if (['href', 'src', 'action', 'poster'].includes(a.name)) v = norm(v);
          if (a.name === 'srcset') v = v.split(',').map(s => s.trim().split(/\s+/).map((x, i) => i ? x : norm(x)).join(' ')).join(', ');
          if (a.name === 'class') v = v.split(/\s+/).filter(c => c && !/^(wp-|is-layout|has-global|entry-content|logged-in|admin-bar|page-template|page |page-id|customize-support|no-customize|home$|page$|blog$)/.test(c) && c !== 'page' && c !== 'home').join(' ');
          return a.name + '=' + v;
        }).filter(a => a !== 'class=').sort();
      lines.push(' '.repeat(depth) + el.tagName.toLowerCase() + ' ' + attrs.join(' '));
    }
    for (const n of el.childNodes) {
      if (n.nodeType === 3) { const t = n.textContent.replace(/\s+/g, ' ').trim(); if (t) lines.push(' '.repeat(depth + 1) + '"' + t + '"'); }
      else if (n.nodeType === 1) walk(n, flatten ? depth : depth + 1);
    }
  };
  walk(document.body, 0);
  return lines.join('\n');
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
  const report = [];
  for (const entry of routes) {
    // A route is the same on both sites, or [HTML site path, WordPress path].
    const [hroute, route] = Array.isArray(entry) ? entry : [entry, entry];
    const res = {};
    for (const [name, base] of [['html', htmlBase], ['wp', wpBase]]) {
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
      const resp = await page.goto(base + (name === 'html' ? hroute : route), { waitUntil: 'networkidle', timeout: 90000 });
      await page.evaluate(() => document.fonts && document.fonts.ready);
      await page.waitForTimeout(400);
      const snap = await page.evaluate(snapshot);
      const file = path.join(outDir, (route.replace(/\//g, '_') || '_') + '.' + name);
      fs.writeFileSync(file + '.txt', snap);
      await page.screenshot({ path: file + '.png', fullPage: true });
      res[name] = { status: resp.status(), errors, title: await page.title() };
      await page.close();
    }
    report.push({ route, ...res });
    console.log(route, res.html.status, res.wp.status, JSON.stringify(res.html.title) === JSON.stringify(res.wp.title) ? 'title=' : 'TITLE ' + res.html.title + ' | ' + res.wp.title,
      res.html.errors.length || res.wp.errors.length ? 'errors html=' + JSON.stringify(res.html.errors) + ' wp=' + JSON.stringify(res.wp.errors) : '');
  }
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 1));
  await browser.close();
})();
