const test = require('node:test'), assert = require('node:assert/strict');
const SiteDetect = require('../assets/site-detect.js');

const page = (html, meta, url) => ({ url: url || 'https://x.com/', html, meta: meta || null });
const names = list => list.map(f => f.name);

test('webflow on every page is high', () => {
  const html = '<html><head><meta name="generator" content="Webflow"></head><body data-wf-page="1"></body></html>';
  const r = SiteDetect.detect([page(html), page(html), page(html)]);
  assert.equal(r.platform.id, 'webflow');
  assert.equal(r.platform.confidence, 'high');
  assert.equal(r.platform.pages, 3);
  assert.equal(r.pages, 3);
  assert.ok(r.platform.evidence.some(e => /seen on 3 of 3 pages/.test(e)));
});

test('mixed signals', () => {
  const wp = '<link rel="stylesheet" href="/wp-content/plugins/elementor/assets/css/frontend.min.css"><script src="/wp-includes/js/jquery/jquery.min.js"></script>';
  const r = SiteDetect.detect([page(wp), page(wp + '<div id="root" data-reactroot></div>'), page(wp)]);
  assert.equal(r.platform.id, 'wordpress');
  assert.ok(names(r.libraries).includes('jQuery'));
  assert.ok(names(r.libraries).includes('Elementor'));
  assert.ok(names(r.frameworks).includes('React'));
});

test('next on vercel via headers', () => {
  const r = SiteDetect.detect([page('<script src="/_next/static/chunks/main.js"></script>', { 'x-vercel-id': 'iad1::abc', 'x-powered-by': 'Next.js' })]);
  assert.equal(r.platform.id, 'next');
  assert.ok(names(r.hosting).includes('Vercel'));
});

test('no marker', () => {
  const r = SiteDetect.detect([page('<link rel="stylesheet" href="/css/bootstrap.min.css"><p>Hi</p>', { server: 'cloudflare' })]);
  assert.equal(r.platform.id, 'static');
  assert.equal(r.platform.name, 'Static HTML / custom');
  assert.ok(names(r.libraries).includes('Bootstrap'));
  assert.ok(names(r.hosting).includes('Cloudflare'));
});

test('low share is low', () => {
  const pages = Array.from({ length: 20 }, (_, i) => page(i === 0 ? '<script src="https://cdn.shopify.com/s/x.js"></script>' : '<p>plain</p>'));
  const r = SiteDetect.detect(pages);
  assert.equal(r.platform.id, 'shopify');
  assert.equal(r.platform.confidence, 'low');
  assert.equal(r.platform.pages, 1);
});

test('empty input', () => {
  const r = SiteDetect.detect([]);
  assert.equal(r.pages, 0);
  assert.equal(r.platform.id, 'static');
  assert.deepEqual([r.alternatives, r.frameworks, r.libraries, r.analytics, r.hosting], [[], [], [], [], []]);
});

test('wordpress themes and plugins are listed', () => {
  const html = '<link href="https://x.com/wp-content/themes/astra/style.css"><script src="/wp-content/plugins/contact-form-7/x.js"></script><script src="/wp-content/plugins/woocommerce/a.js"></script>';
  const r = SiteDetect.detect([page(html), page('<link href="/wp-content/themes/astra-child/style.css">')]);
  assert.deepEqual(r.wordpress.themes, ['astra', 'astra-child']);
  assert.deepEqual(r.wordpress.plugins, ['contact-form-7', 'woocommerce']);
  assert.ok(names(r.libraries).includes('WooCommerce'));
});

test('vue, svelte, analytics and CDNs', () => {
  const html = '<div data-v-1a2b3c4d></div><span class="title svelte-xyz123"></span>' +
    '<script async src="https://www.googletagmanager.com/gtag/js?id=G-1"></script>' +
    '<script src="https://connect.facebook.net/en_US/fbevents.js"></script>' +
    '<script src="https://static.hotjar.com/c/hotjar-1.js"></script>' +
    '<script src="https://cdn.jsdelivr.net/npm/swiper/swiper-bundle.min.js"></script>';
  const r = SiteDetect.detect([page(html, { 'x-amz-cf-id': 'abc' })]);
  assert.ok(names(r.frameworks).includes('Vue') || r.platform.name === 'Vue');
  assert.ok(names(r.frameworks).includes('Svelte') || r.platform.name === 'Svelte');
  assert.ok(names(r.analytics).includes('Google Tag Manager'));
  assert.ok(names(r.analytics).includes('Meta Pixel'));
  assert.ok(names(r.analytics).includes('Hotjar'));
  assert.ok(names(r.libraries).includes('Swiper'));
  assert.ok(names(r.hosting).includes('Amazon CloudFront'));
  assert.ok(names(r.hosting).includes('jsDelivr'));
});

test('head metadata is read from the home page', () => {
  const html = '<html><head><title> Fexiva &amp; Co </title>' +
    '<meta name="description" content="Agency site">' +
    '<link rel="canonical" href="/home">' +
    '<meta property="og:title" content="Fexiva OG"><meta property="og:image" content="/og.png"><meta property="og:type" content="website">' +
    '<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="Fexiva TW">' +
    '<link rel="shortcut icon" href="favicon.ico"></head><body></body></html>';
  const m = SiteDetect.headMeta(html, 'https://fexiva.io/');
  assert.equal(m.title, 'Fexiva & Co');
  assert.equal(m.description, 'Agency site');
  assert.equal(m.canonical, 'https://fexiva.io/home');
  assert.deepEqual(m.og, { title: 'Fexiva OG', description: '', image: 'https://fexiva.io/og.png', type: 'website', url: '' });
  assert.deepEqual(m.twitter, { card: 'summary_large_image', title: 'Fexiva TW', description: '', image: '' });
  assert.equal(m.favicon, 'https://fexiva.io/favicon.ico');
  assert.equal(SiteDetect.headMeta('<p>no head</p>', 'https://a.com/').favicon, 'https://a.com/favicon.ico');
});

test('asset weights by kind', () => {
  const w = SiteDetect.weights([
    { path: 'index.html', data: '<p>héllo</p>' },
    { path: 'about.html', data: new Uint8Array(10) },
    { path: 'css/a.css', data: 'body{}' },
    { path: 'js/a.js', data: new Uint8Array(100) },
    { path: 'images/a.png', data: new Uint8Array(1000) },
    { path: 'fonts/a.woff2', data: new Uint8Array(50) },
    { path: 'media/a.mp4', data: new Uint8Array(5000) },
    { path: 'data/x.json', data: '{}' },
    { path: 'EXPORT_REPORT.json', data: '{}' }
  ]);
  assert.deepEqual(w, { html: 23, css: 6, js: 100, images: 1000, fonts: 50, media: 5000, other: 4, total: 6183 });
});

test('jquery with a hashed file name', () => {
  const html = '<script src="https://d3e54v103j8qbb.cloudfront.net/js/jquery-3.5.1.min.dc5e7f18c8.js?site=6aa7" type="text/javascript"></script>';
  assert.ok(names(SiteDetect.detect([page(html)]).libraries).includes('jQuery'));
  assert.ok(!names(SiteDetect.detect([page('<p>jquery is great</p>')]).libraries).includes('jQuery'));
});
