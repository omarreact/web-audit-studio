const { chromium } = require('playwright');
(async () => {
  const base = process.argv[2];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  // Contact form: empty submit shows field errors; valid submit is sent to WordPress and shows the thank-you message.
  await page.goto(base + '/contact/', { waitUntil: 'networkidle' });
  await page.click('#contact-form button[type=submit]');
  console.log('field errors after empty submit:', await page.locator('#contact-form .field-error').count());
  await page.fill('#contact-form [name=name]', 'Test Person');
  await page.fill('#contact-form [name=email]', 'test@example.com');
  const country = page.locator('#contact-form [name=country]');
  if (await country.evaluate(e => e.tagName) === 'SELECT') await country.selectOption({ index: 1 }); else await country.fill('Bangladesh');
  await page.fill('#contact-form [name=message]', 'Hello, this is a test message.');
  await page.check('#contact-form [name=consent]');
  const [resp] = await Promise.all([page.waitForResponse(r => r.url().includes('/wp-json/')), page.click('#contact-form button[type=submit]')]);
  console.log('REST:', resp.status(), await resp.text());
  await page.waitForTimeout(500);
  console.log('success visible:', await page.locator('#contact-form .form-success, .form-success').first().isVisible().catch(() => 'n/a'));
  // Sitemap filter.
  await page.goto(base + '/sitemap/', { waitUntil: 'networkidle' });
  await page.fill('[data-sm-filter]', 'crm');
  console.log('sitemap filter:', await page.locator('[data-sm-status]').innerText());
  // Mobile menu.
  const m = await browser.newPage({ viewport: { width: 390, height: 800 } });
  m.on('pageerror', e => errors.push(e.message));
  await m.goto(base + '/forex-crm/kyc/', { waitUntil: 'networkidle' });
  await m.click('#mobile-toggle');
  console.log('mobile menu open:', await m.locator('#mobile-menu').isVisible());
  console.log('errors:', errors);
  await browser.close();
})();
