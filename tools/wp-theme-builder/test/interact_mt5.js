const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const W = 'http://127.0.0.1:8083';
  const errs = [];
  const p = await b.newPage({ viewport: { width: 390, height: 800 } });
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(W + '/about-us/', { waitUntil: 'networkidle' });
  const btn = await p.$('header button[aria-controls="mobile-nav-sidebar"]');
  console.log('menu button', !!btn);
  if (btn) { await btn.click(); await p.waitForTimeout(800); console.log('sidebar', await p.evaluate(() => { const a = document.getElementById('mobile-nav-sidebar'); return a.className.includes('invisible') ? 'hidden' : 'open'; })); }
  const q = await b.newPage({ viewport: { width: 1440, height: 900 } });
  q.on('pageerror', e => errs.push(e.message));
  await q.goto(W + '/sitemap/', { waitUntil: 'networkidle' });
  await q.fill('[data-sm-filter]', 'crm'); await q.waitForTimeout(300);
  console.log('filter', await q.evaluate(() => document.querySelector('[data-sm-status]').textContent));
  const r = await q.goto(W + '/no-such-page/', { waitUntil: 'networkidle' });
  console.log('404', r.status(), await q.evaluate(() => document.querySelector('h1').textContent.trim()), await q.title());
  await q.screenshot({ path: 'mt5_404.png' });
  await q.goto(W + '/forex-crm/', { waitUntil: 'networkidle' });
  console.log('current', await q.evaluate(() => [...document.querySelectorAll('header [data-current], header [aria-current]')].map(e => e.tagName + ':' + e.textContent.trim().slice(0, 20)).join(' | ')));
  console.log('errors', errs);
  await b.close();
})();
