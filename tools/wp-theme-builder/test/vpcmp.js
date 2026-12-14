// node vpcmp.js <url A> <url B> <prefix>: viewport screenshots of both pages at the same scroll positions (after the
// page settles at each), to compare without full-page screenshot artifacts (fixed headers, viewport-height resizes).
const { chromium } = require('playwright');
(async () => {
  const [a, bu, prefix] = process.argv.slice(2);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  for (const [name, u] of [['a', a], ['b', bu]]) {
    const p = await ctx.newPage();
    await p.goto(u, { waitUntil: 'networkidle' });
    await p.waitForTimeout(800);
    const H = await p.evaluate(() => document.documentElement.scrollHeight);
    let i = 0;
    for (let y = 0; y < H; y += 800) {
      await p.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), y);
      await p.waitForTimeout(1300);
      await p.screenshot({ path: `${prefix}${name}${String(i++).padStart(2, '0')}.png` });
    }
    console.log(name, H, i);
    await p.close();
  }
  await b.close();
})();
