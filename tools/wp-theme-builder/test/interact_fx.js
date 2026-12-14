const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const out = {};
  for (const [name, base, faq, sm] of [['html', 'http://127.0.0.1:8094', '/faq/', '/sitemap/'], ['wp', 'http://127.0.0.1:8084', '/faq/', '/sitemap/']]) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    p.on('pageerror', e => errs.push(name + ': ' + e.message));
    await p.goto(base + faq, { waitUntil: 'networkidle' });
    const item = await p.$('.faq-item');
    let r = {};
    if (item) { await item.click(); await p.waitForTimeout(600); r.faq = await item.evaluate(e => e.className.includes('is-open') + ' h=' + e.querySelector('.faq-answer').getBoundingClientRect().height); }
    const dd = await p.$('.gl-dropdown .gl-drop-toggle');
    if (dd && await dd.isVisible()) { await dd.click(); await p.waitForTimeout(300); r.dropdown = await p.evaluate(() => !!document.querySelector('.gl-dropdown.is-open')); }
    await p.goto(base + sm, { waitUntil: 'networkidle' });
    await p.fill('[data-sm-filter]', 'crm'); await p.waitForTimeout(300);
    r.filter = await p.evaluate(() => document.querySelector('[data-sm-status]').textContent);
    const m = await b.newPage({ viewport: { width: 390, height: 800 } });
    m.on('pageerror', e => errs.push(name + ' mobile: ' + e.message));
    await m.goto(base + '/about-us/', { waitUntil: 'networkidle' });
    await m.locator('.w-nav-button:visible').first().click(); await m.waitForTimeout(800);
    r.mobileNav = await m.evaluate(() => { const o = document.querySelector('.w-nav-overlay'); return o ? getComputedStyle(o).display + ' ' + Math.round(o.getBoundingClientRect().height) : 'none'; });
    await m.screenshot({ path: 'fx_mob_' + name + '.png' });
    out[name] = r;
  }
  console.log(JSON.stringify(out, null, 1), errs);
  await b.close();
})();
