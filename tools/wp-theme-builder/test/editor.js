// node editor.js <base> <page path> : open the page in the block editor and report block counts, invalid blocks, errors.
const { chromium } = require('playwright');
(async () => {
  const [base, pagePath, shot] = process.argv.slice(2);
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/gravatar|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text().slice(0, 200)); });
  await page.goto(base + '/wp-login.php');
  await page.fill('#user_login', 'admin'); await page.fill('#user_pass', 'admin'); await page.click('#wp-submit');
  await page.waitForLoadState('networkidle');
  await page.goto(base + pagePath);
  const id = await page.evaluate(() => document.body.className.match(/page-id-(\d+)/)[1]);
  await page.goto(base + '/wp-admin/post.php?post=' + id + '&action=edit', { waitUntil: 'networkidle', timeout: 120000 });
  await page.waitForFunction(() => window.wp && wp.data && wp.data.select('core/block-editor').getBlocks().length > 0, null, { timeout: 120000 });
  // Close the welcome guide if it shows.
  await page.keyboard.press('Escape');
  const info = await page.evaluate(() => {
    const all = wp.data.select('core/block-editor').getClientIdsWithDescendants();
    const blocks = all.map(id => wp.data.select('core/block-editor').getBlock(id));
    return {
      top: wp.data.select('core/block-editor').getBlocks().length,
      total: all.length,
      invalid: blocks.filter(b => b && b.isValid === false).length,
      names: [...new Set(blocks.map(b => b && b.name))],
    };
  });
  console.log(JSON.stringify(info));
  if (shot) {
    await page.waitForTimeout(3000);
    await page.screenshot({ path: shot });
  }
  console.log('errors:', JSON.stringify(errors));
  await browser.close();
})();
