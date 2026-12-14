// Same interactions on the Next.js export (8096) and the WordPress theme (8086); compare resulting markup + screenshots.
const { chromium } = require('playwright');
const norm = s => s.replace(/http:\/\/127\.0\.0\.1:8086\//g, '/').replace(/\/wp-content\/themes\/[^/"]+\/assets\//g, '/').replace(/="\/assets\//g, '="/')
  .replace(/ class="wp-block-group /g, ' class="').replace(/<!--.*?-->/g, '');
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const res = {};
  for (const [name, base] of [['html', 'http://127.0.0.1:8096'], ['wp', 'http://127.0.0.1:8086']]) {
    const r = res[name] = {};
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.route(/images\.(unsplash|pexels)\.com/, rt => rt.abort());
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(name + ': ' + e.message));
    const H = sel => p.evaluate(s => { const e = document.querySelector(s); return e ? e.outerHTML : null; }, sel);
    await p.goto(base + '/solutions/mt5-white-label/', { waitUntil: 'networkidle' });
    await p.waitForTimeout(800);
    await p.click('.bs-menu-trigger'); await p.waitForTimeout(400);
    r.subOpen = norm(await H('header.bs-site-header'));
    await p.screenshot({ path: `fi_${name}_menu.png` });
    await p.mouse.click(700, 600); await p.waitForTimeout(300);
    r.subClosedOutside = norm(await H('.bs-nav-dropdown'));
    await p.click('.bs-menu-trigger'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    r.subEsc = norm(await H('.bs-nav-dropdown'));
    await p.evaluate(() => window.scrollTo(0, 1200)); await p.waitForTimeout(400);
    r.top = await H('.bs-scroll-top');
    await p.click('.bs-scroll-top'); await p.waitForTimeout(1500);
    r.topAfter = [await p.evaluate(() => window.scrollY), await H('.bs-scroll-top')];
    // Feedback dialog
    await p.click('.bs-review-trigger'); await p.waitForTimeout(400);
    r.dialog = norm(await p.evaluate(() => document.querySelector('.bs-review-backdrop').outerHTML));
    r.dialogFocus = await p.evaluate(() => document.activeElement.className + ' ' + document.body.style.overflow + ' ' + document.querySelector('.bs-review-trigger').getAttribute('aria-expanded'));
    await p.screenshot({ path: `fi_${name}_dialog.png` });
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
    r.dialogClosed = await p.evaluate(() => !!document.querySelector('.bs-review-backdrop') + ' ' + document.activeElement.className + ' ' + document.body.style.overflow);
    // Home: slider + audience carousel
    await p.goto(base + '/', { waitUntil: 'networkidle' });
    await p.waitForTimeout(500);
    await p.click('.bs-slide-dots button:nth-child(3)'); await p.mouse.move(5, 890); await p.waitForTimeout(300);
    r.slide3 = norm(await p.evaluate(() => [...document.querySelectorAll('.bs-slide')].map(s => s.className + '|' + s.getAttribute('aria-hidden') + '|' + s.hasAttribute('inert')).join(' ; ') + ' dots ' + document.querySelector('.bs-slide-dots').outerHTML));
    await p.waitForTimeout(6300);
    r.slideAuto = await p.evaluate(() => [...document.querySelectorAll('.bs-slide')].findIndex(s => s.classList.contains('is-active')));
    const sec = p.locator('.bs-audience-carousel-section');
    await sec.scrollIntoViewIfNeeded();
    await p.mouse.move(5, 5);
    r.audInit = await p.evaluate(() => document.querySelector('.bs-audience-track').getAttribute('style'));
    await p.click('.bs-audience-arrow[aria-label="Next audience"]'); await p.waitForTimeout(800);
    r.audNext = await p.evaluate(() => document.querySelector('.bs-audience-track').getAttribute('style') + ' ' + document.querySelector('.bs-audience-pagination').innerHTML);
    for (let i = 0; i < 3; i++) { await p.click('.bs-audience-arrow[aria-label="Next audience"]'); await p.waitForTimeout(800); }
    r.audWrap = await p.evaluate(() => document.querySelector('.bs-audience-track').getAttribute('style') + ' ' + document.querySelector('.bs-audience-pagination').innerHTML);
    await p.click('.bs-audience-arrow[aria-label="Previous audience"]'); await p.waitForTimeout(900);
    r.audPrev = await p.evaluate(() => document.querySelector('.bs-audience-track').getAttribute('style') + ' ' + document.querySelector('.bs-audience-pagination').innerHTML);
    await sec.screenshot({ path: `fi_${name}_aud.png` });
    // Sitemap
    await p.goto(base + '/sitemap/', { waitUntil: 'networkidle' });
    await p.fill('.bs-sm-filter input', 'crm'); await p.waitForTimeout(300);
    r.filter = norm(await H('.bs-sitemap'));
    await p.fill('.bs-sm-filter input', 'zzzz'); await p.waitForTimeout(300);
    r.filterEmpty = norm(await H('.bs-sitemap'));
    await p.fill('.bs-sm-filter input', ''); await p.waitForTimeout(300);
    r.filterClear = norm(await H('.bs-sitemap'));
    // Mobile menu
    const m = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
    m.on('pageerror', e => errs.push(name + ' m: ' + e.message));
    await m.goto(base + '/about-us/', { waitUntil: 'networkidle' });
    await m.click('.bs-mobile-menu-toggle'); await m.waitForTimeout(400);
    await m.click('.bs-menu-trigger'); await m.waitForTimeout(400);
    r.mobile = norm(await m.evaluate(() => document.querySelector('header.bs-site-header').outerHTML));
    await m.screenshot({ path: `fi_${name}_mobile.png` });
    await m.keyboard.press('Escape'); await m.waitForTimeout(300);
    r.mobileEsc = norm(await m.evaluate(() => document.querySelector('header.bs-site-header').outerHTML));
  }
  for (const k of Object.keys(res.html)) {
    const a = JSON.stringify(res.html[k]), w = JSON.stringify(res.wp[k]);
    if (a === w) console.log('SAME', k, a.length > 120 ? '' : a);
    else {
      let i = 0; while (a[i] === w[i]) i++;
      console.log('DIFF', k, '\n  html:', a.slice(Math.max(0, i - 150), i + 250), '\n  wp:  ', w.slice(Math.max(0, i - 150), i + 250));
    }
  }
  console.log(errs);
  await b.close();
})();
