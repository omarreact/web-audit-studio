/* SiteDetect: names what a scanned website is built with (platform, frameworks, libraries, analytics,
 * hosting/CDN), reads the home page's head metadata and sums the saved files by kind.
 * Pure string work, so it runs in the page, the extension and Node tests alike. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SiteDetect = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // id, name, family, weight, signal, test (run against lower-cased page text plus "header: value" lines)
  const PLATFORMS = [
    ['webflow', 'Webflow', 'site-builder', 8, 'Webflow generator or data-wf markup', /name=["']generator["'][^>]*webflow|webflow\.js|data-wf-site|data-wf-page|website-files\.com/],
    ['shopify', 'Shopify', 'cms', 8, 'Shopify CDN or theme markup', /cdn\.shopify\.com|myshopify\.com|shopify\.theme|shopify-section|x-shopid/],
    ['wordpress', 'WordPress', 'cms', 8, 'WordPress generator, wp-content, or wp-includes', /name=["']generator["'][^>]*wordpress|wp-content\/|wp-includes\/|\/wp-json\//],
    ['squarespace', 'Squarespace', 'site-builder', 8, 'Squarespace static host or generator', /squarespace\.com|squarespace-cdn|name=["']generator["'][^>]*squarespace/],
    ['wix', 'Wix', 'site-builder', 8, 'Wix static assets or Thunderbolt markup', /wixstatic\.com|wix\.com\/_partials|data-mesh-id|x-wix-request-id/],
    ['framer', 'Framer', 'site-builder', 8, 'Framer runtime or assets', /framerusercontent\.com|data-framer-|name=["']generator["'][^>]*framer/],
    ['ghost', 'Ghost', 'cms', 7, 'Ghost generator or theme assets', /name=["']generator["'][^>]*ghost|content\/themes\/|\/ghost\/api/],
    ['drupal', 'Drupal', 'cms', 7, 'Drupal generator or settings', /name=["']generator["'][^>]*drupal|drupal-settings-json|sites\/default\/files/],
    ['joomla', 'Joomla', 'cms', 7, 'Joomla generator or system scripts', /name=["']generator["'][^>]*joomla|\/media\/system\/js\//],
    ['hubspot', 'HubSpot', 'cms', 7, 'HubSpot scripts or generator', /js\.hs-scripts\.com|hs-script-loader|name=["']generator["'][^>]*hubspot/],
    ['weebly', 'Weebly', 'site-builder', 7, 'Weebly markup', /weebly\.com|wsite-/],
    ['carrd', 'Carrd', 'site-builder', 7, 'Carrd markup', /carrd\.co|data-carrd/],
    ['tilda', 'Tilda', 'site-builder', 7, 'Tilda CDN or records', /tildacdn\.com|t-records/],
    ['bubble', 'Bubble', 'app-framework', 7, 'Bubble app runtime', /bubble\.io|bubble-element/],
    ['next', 'Next.js', 'app-framework', 7, 'Next.js data or /_next assets', /__next_data__|\/_next\/static|x-powered-by:\s*next\.js/],
    ['nuxt', 'Nuxt', 'app-framework', 7, 'Nuxt payload or /_nuxt assets', /__nuxt__|id=["']__nuxt["']|\/_nuxt\//],
    ['gatsby', 'Gatsby', 'app-framework', 7, 'Gatsby page runtime', /___gatsby|gatsby-focus-wrapper|\/page-data\//],
    ['astro', 'Astro', 'app-framework', 7, 'Astro islands or generator', /astro-island|name=["']generator["'][^>]*astro/],
    ['sveltekit', 'SvelteKit', 'app-framework', 7, 'SvelteKit data attributes', /data-sveltekit-|__sveltekit/],
    ['remix', 'Remix', 'app-framework', 6, 'Remix context or generator', /__remixcontext|name=["']generator["'][^>]*remix/],
    ['angular', 'Angular', 'app-framework', 6, 'Angular version attribute', /ng-version=/],
    ['vue', 'Vue', 'app-framework', 4, 'Vue scoped-style attributes or runtime', /data-v-[0-9a-f]{8}|__vue_app__|vue(?:\.runtime)?(?:\.global)?(?:\.prod)?(?:\.min)?\.js/],
    ['svelte', 'Svelte', 'app-framework', 4, 'Svelte scoped class names', /class="[^"]*\bsvelte-[a-z0-9]{5,}/],
    ['react', 'React', 'app-framework', 3, 'React root markup', /data-reactroot|id=["']root["'][^>]*react/]
  ];
  const LIBRARIES = [
    ['jQuery', /jquery(?:[.-][\d.]+)?(?:\.min)?\.js|jquery-migrate/],
    ['Bootstrap', /bootstrap(?:\.bundle)?(?:\.min)?\.(?:css|js)/],
    ['Tailwind CSS', /tailwindcss|tailwind(?:\.min)?\.css/],
    ['GSAP', /gsap(?:\.min)?\.js|scrolltrigger(?:\.min)?\.js|\/libs\/gsap\//],
    ['Swiper', /swiper(?:-bundle)?(?:\.min)?\.(?:js|css)/],
    ['Lottie', /lottie(?:\.min)?\.js|lottie-player|lottie-web|bodymovin/],
    ['Alpine.js', /alpinejs|\bx-data=/],
    ['Font Awesome', /font-?awesome|kit\.fontawesome\.com|\bfa-(?:solid|brands|regular)\b/],
    ['Google Fonts', /fonts\.googleapis\.com|fonts\.gstatic\.com/],
    ['Elementor', /elementor/],
    ['WooCommerce', /woocommerce/]
  ];
  const ANALYTICS = [
    ['Google Tag Manager', /googletagmanager\.com/],
    ['Google Analytics', /google-analytics\.com|\bgtag\(|ga\(\s*['"]create/],
    ['Meta Pixel', /connect\.facebook\.net\/[^"'\s]*fbevents\.js|\bfbq\(/],
    ['Hotjar', /static\.hotjar\.com|hotjar-\d/],
    ['Microsoft Clarity', /clarity\.ms/],
    ['Matomo', /matomo\.(?:js|php)|piwik\.js|_paq\.push/],
    ['Plausible', /plausible\.io\/js/]
  ];
  const HOSTING = [
    ['Cloudflare', /^server: cloudflare|^cf-ray:|^cf-cache-status:/m],
    ['Amazon CloudFront', /^x-amz-cf-id:|\.cloudfront\.net/m],
    ['Fastly', /^x-fastly-request-id:|^x-served-by: cache-/m],
    ['Akamai', /^x-akamai|^server: akamai/m],
    ['Vercel', /^x-vercel-|^server: vercel/m],
    ['Netlify', /^x-nf-request-id:|^server: netlify/m],
    ['nginx', /^server: nginx/m],
    ['Apache', /^server: apache/m],
    ['LiteSpeed', /^server: litespeed|^x-litespeed/m],
    ['jsDelivr', /cdn\.jsdelivr\.net/],
    ['unpkg', /unpkg\.com/],
    ['cdnjs', /cdnjs\.cloudflare\.com/]
  ];
  const MAX_TEXT = 400000;

  function sourceHtml(p) {
    if (typeof p.html === 'string') return p.html;
    const el = p.doc && p.doc.documentElement;
    return el ? el.outerHTML : '';
  }
  function pageText(p) {
    let text = sourceHtml(p).slice(0, MAX_TEXT).toLowerCase();
    const meta = p.meta && typeof p.meta === 'object' ? p.meta : {};
    for (const k of Object.keys(meta)) if (typeof meta[k] === 'string') text += '\n' + k.toLowerCase() + ': ' + meta[k].toLowerCase();
    return text;
  }
  function confidence(share) { return share >= 0.5 ? 'high' : share >= 0.1 ? 'medium' : 'low'; }
  function slug(name) { return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }
  function byPages(a, b) { return b.pages - a.pages || a.name.localeCompare(b.name); }
  function finding(id, name, family, count, total, signal) {
    const evidence = (signal ? [signal] : []).concat('seen on ' + count + ' of ' + total + ' pages');
    return { id, name, family, confidence: confidence(count / total), pages: count, evidence };
  }
  function countMatches(texts, re) { let n = 0; for (const t of texts) if (re.test(t)) n++; return n; }

  function detect(pages) {
    const list = Array.isArray(pages) ? pages : [];
    const total = list.length;
    const texts = list.map(pageText);
    const empty = { platform: null, alternatives: [], frameworks: [], libraries: [], analytics: [], hosting: [], wordpress: { themes: [], plugins: [] }, pages: total };
    const matched = [];
    if (total) {
      for (const [id, name, family, weight, signal, re] of PLATFORMS) {
        const n = countMatches(texts, re);
        if (n) matched.push({ f: finding(id, name, family, n, total, signal), score: weight * n / total, weight });
      }
    }
    matched.sort((a, b) => b.score - a.score || b.weight - a.weight || a.f.name.localeCompare(b.f.name));
    const top = matched[0];
    empty.platform = top ? top.f : { id: 'static', name: 'Static HTML / custom', family: 'static', confidence: 'medium', pages: total,
      evidence: ['No site builder, CMS or framework marker found'] };
    const rest = matched.slice(1).map(m => m.f);
    empty.alternatives = rest.filter(f => f.family !== 'app-framework').sort(byPages);
    empty.frameworks = rest.filter(f => f.family === 'app-framework').sort(byPages);
    const simple = (rules, family) => total ? rules.map(([name, re]) => [name, countMatches(texts, re)]).filter(([, n]) => n)
      .map(([name, n]) => finding(slug(name), name, family, n, total)).sort(byPages) : [];
    empty.libraries = simple(LIBRARIES, 'library');
    empty.analytics = simple(ANALYTICS, 'analytics');
    empty.hosting = simple(HOSTING, 'hosting');
    const collect = re => [...new Set(texts.flatMap(t => [...t.matchAll(re)].map(m => m[1])))].sort();
    empty.wordpress = { themes: collect(/wp-content\/themes\/([a-z0-9._-]+)\//g), plugins: collect(/wp-content\/plugins\/([a-z0-9._-]+)\//g) };
    return empty;
  }

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  function decode(s) {
    return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n ? String.fromCodePoint(n) : m; }
      return Object.prototype.hasOwnProperty.call(ENTITIES, e.toLowerCase()) ? ENTITIES[e.toLowerCase()] : m;
    }).replace(/\s+/g, ' ').trim();
  }
  function attrs(tag) {
    const out = {};
    for (const m of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) out[m[1].toLowerCase()] = decode(m[2] ?? m[3] ?? m[4] ?? '');
    return out;
  }
  function absolute(raw, base) { if (!raw) return ''; try { return new URL(raw, base).href; } catch (e) { return ''; } }

  function headMeta(source, baseUrl) {
    const html = typeof source === 'string' ? source : (source && source.documentElement ? source.documentElement.outerHTML : '');
    const end = html.search(/<\/head\s*>/i);
    const head = (end >= 0 ? html.slice(0, end) : html).slice(0, 300000);
    const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head);
    const metas = {};
    for (const m of head.matchAll(/<meta\b[^>]*>/gi)) {
      const a = attrs(m[0]), k = (a.name || a.property || '').toLowerCase();
      if (k && !(k in metas)) metas[k] = a.content || '';
    }
    let canonical = '', icon = '';
    for (const m of head.matchAll(/<link\b[^>]*>/gi)) {
      const a = attrs(m[0]), rel = (a.rel || '').toLowerCase().split(/\s+/);
      if (!canonical && rel.includes('canonical')) canonical = absolute(a.href, baseUrl);
      if (!icon && rel.includes('icon')) icon = absolute(a.href, baseUrl);
    }
    const get = k => metas[k] || '';
    return {
      title: title ? decode(title[1]) : '', description: get('description'), canonical,
      og: { title: get('og:title'), description: get('og:description'), image: absolute(get('og:image'), baseUrl), type: get('og:type'), url: absolute(get('og:url'), baseUrl) },
      twitter: { card: get('twitter:card'), title: get('twitter:title'), description: get('twitter:description'), image: absolute(get('twitter:image'), baseUrl) },
      favicon: icon || absolute('/favicon.ico', baseUrl)
    };
  }

  function weights(files) {
    const out = { html: 0, css: 0, js: 0, images: 0, fonts: 0, media: 0, other: 0, total: 0 };
    const enc = typeof TextEncoder === 'function' ? new TextEncoder() : null;
    for (const f of files || []) {
      const d = f.data;
      const size = typeof d === 'string' ? (enc ? enc.encode(d).length : d.length) : d && typeof d.byteLength === 'number' ? d.byteLength : 0;
      const p = String(f.path || '');
      const kind = /^[^/]+\.html?$/i.test(p) ? 'html' : /^css\//.test(p) ? 'css' : /^js\//.test(p) ? 'js' : /^images\//.test(p) ? 'images'
        : /^fonts\//.test(p) ? 'fonts' : /^media\//.test(p) ? 'media' : 'other';
      out[kind] += size;
      out.total += size;
    }
    return out;
  }

  return { detect, headMeta, weights, _rules: { PLATFORMS, LIBRARIES, ANALYTICS, HOSTING } };
});
