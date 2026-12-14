// node setup.js <base url> <setup page slug>: log in, run the theme's page importer, print the result.
const { chromium } = require('playwright');
(async () => {
  const [base, page_slug] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/wp-login.php');
  await page.fill('#user_login', 'admin');
  await page.fill('#user_pass', 'admin');
  await page.click('#wp-submit');
  await page.waitForLoadState('networkidle');
  await page.goto(base + '/wp-admin/themes.php?page=' + page_slug);
  console.log('setup screen:', await page.locator('.wrap h1').innerText(), '|', await page.locator('.wrap strong').first().innerText());
  await page.click('#fgl-setup-form button[type=submit]');
  await page.waitForFunction(() => !document.getElementById('fgl-setup-links').hidden || /wrong/.test(document.getElementById('fgl-setup-message').textContent), null, { timeout: 300000 });
  console.log('result:', await page.locator('#fgl-setup-message').innerText());
  await page.reload();
  console.log('after:', await page.locator('.wrap strong').first().innerText());
  console.log('errors:', errors);
  await browser.close();
})();
