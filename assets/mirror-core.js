/* SiteMirror: whole-site offline capture engine shared by the web app, the Chrome extension and tests.
 *
 * It downloads every same-site page and every resource those pages need (from any origin: CDNs, fonts,
 * Lottie JSON, video), rewrites references to a flat local layout and adds a small runtime shim so
 * resources requested by JavaScript at runtime still resolve offline, including from file://.
 *
 *   index.html, about.html, blog-post.html   pages (flat, so every page reaches assets the same way)
 *   css/ js/ images/ fonts/ media/ data/ files/
 *   js/offline-map.js, js/offline-shim.js, js/offline-data/*.js
 *   EXPORT_REPORT.json, README-OFFLINE.txt
 *
 * Needs a DOM (DOMParser): run it in a page, side panel or offscreen document. Captured scripts are
 * never executed by the engine.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SiteMirror = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const VERSION = '2.0.1';
  const ASSET_EXT = /\.(?:css|m?js|json|png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|woff2?|ttf|otf|eot|mp4|webm|ogv|mov|m4v|mp3|wav|ogg|oga|m4a|aac|flac|pdf|txt|xml|webmanifest|lottie|riv|glb|gltf|bin|wasm|zip|csv|vtt|map)$/i;
  const SKIP_SCHEME = /^(?:data:|blob:|javascript:|mailto:|tel:|sms:|about:|#|\{\{)/i;
  const FOLDERS = { css: 'css', js: 'js', image: 'images', font: 'fonts', media: 'media', data: 'data', file: 'files' };
  const EXT_BY_TYPE = {
    'text/css': '.css', 'text/javascript': '.js', 'application/javascript': '.js', 'application/json': '.json',
    'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif',
    'image/svg+xml': '.svg', 'image/x-icon': '.ico', 'image/vnd.microsoft.icon': '.ico', 'font/woff2': '.woff2',
    'font/woff': '.woff', 'font/ttf': '.ttf', 'font/otf': '.otf', 'application/font-woff': '.woff',
    'video/mp4': '.mp4', 'video/webm': '.webm', 'audio/mpeg': '.mp3', 'application/pdf': '.pdf',
    'application/manifest+json': '.webmanifest', 'text/plain': '.txt', 'application/xml': '.xml', 'text/xml': '.xml'
  };
  const DEFAULTS = {
    maxPages: 500, maxDepth: 25, maxBytes: 500 * 1024 * 1024, maxAssetBytes: 100 * 1024 * 1024,
    concurrency: 6, includeSubdomains: false, includeQueryPages: true, respectRobots: false,
    allSrcsetCandidates: true, downloadLinkedFiles: true, embedBudget: 30 * 1024 * 1024,
    embedMaxFile: 10 * 1024 * 1024, singlePage: false, shimSource: ''
  };

  // ---------- small utilities ----------
  function fnv(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  function abortError() { const e = new Error('Download cancelled'); e.name = 'AbortError'; return e; }
  function isAbort(e) { return e && e.name === 'AbortError'; }
  function key(raw, base) {
    try {
      const u = new URL(String(raw).trim(), base);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
      if (u.username || u.password) return null;
      u.hash = '';
      return u.href;
    } catch (e) { return null; }
  }
  function cleanRaw(raw) {
    if (raw == null) return null;
    const v = String(raw).trim().replace(/^['"]|['"]$/g, '');
    if (!v || SKIP_SCHEME.test(v)) return null;
    return v;
  }
  function relPath(fromFile, toFile) {
    const from = fromFile.split('/').slice(0, -1), to = toFile.split('/');
    let i = 0;
    while (i < from.length && i < to.length - 1 && from[i] === to[i]) i++;
    return '../'.repeat(from.length - i) + to.slice(i).join('/');
  }
  function mediaType(type) { return String(type || '').split(';')[0].trim().toLowerCase(); }
  function extOf(url) {
    try { const m = new URL(url).pathname.match(/\.([a-z0-9]{1,6})$/i); return m ? '.' + m[1].toLowerCase() : ''; } catch (e) { return ''; }
  }
  function kindOf(url, type) {
    const t = mediaType(type), ext = extOf(url);
    if (t === 'text/css' || ext === '.css' || /fonts\.googleapis\.com\/css/.test(url)) return 'css';
    if (/javascript|ecmascript/.test(t) || ext === '.js' || ext === '.mjs') return 'js';
    if (t.startsWith('font/') || /font-|opentype|truetype/.test(t) || /^\.(woff2?|ttf|otf|eot)$/.test(ext)) return 'font';
    if (t.startsWith('image/') || /^\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?)$/.test(ext)) return 'image';
    if (t.startsWith('video/') || t.startsWith('audio/') || /^\.(mp4|webm|ogv|mov|m4v|mp3|wav|ogg|oga|m4a|aac|flac|vtt)$/.test(ext)) return 'media';
    if (/json|xml|text\/plain|csv/.test(t) || /^\.(json|xml|txt|lottie|riv|glb|gltf|bin|wasm|csv|webmanifest|map)$/.test(ext)) return 'data';
    return 'file';
  }
  function decodeText(bytes, type) {
    const m = /charset=([\w-]+)/i.exec(type || '');
    let label = m ? m[1] : '';
    if (!label) {
      const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
      const meta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head);
      if (meta) label = meta[1];
    }
    try { return new TextDecoder(label || 'utf-8').decode(bytes); } catch (e) { return new TextDecoder('utf-8').decode(bytes); }
  }
  function utf8(bytes) { return new TextDecoder('utf-8').decode(bytes); }
  function toBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function isUtf8Text(bytes) { try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); return true; } catch (e) { return false; } }
  function jsString(s) { return JSON.stringify(s).replace(/<\/(script)/gi, '<\\/$1').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'); }

  // srcset: "a.jpg 500w, b.jpg 800w" (URLs may contain commas only when percent-encoded in practice)
  function parseSrcset(value) {
    return String(value || '').split(/,(?=\s*\S)/).map(part => {
      const bits = part.trim().split(/\s+/);
      return { url: bits[0], descriptor: bits.slice(1).join(' ') };
    }).filter(x => x.url);
  }
  function mapSrcset(value, fn) {
    return parseSrcset(value).map(c => { const r = fn(c.url); return (r || c.url) + (c.descriptor ? ' ' + c.descriptor : ''); }).join(', ');
  }
  // url("a(1).png") may contain parentheses inside quotes; unquoted url() may not.
  const CSS_URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s][^()\s]*))\s*\)|@import\s+(['"])([^'"]+)\4/gi;
  function cssRefs(css) {
    const out = [];
    let m;
    CSS_URL.lastIndex = 0;
    while ((m = CSS_URL.exec(css))) out.push(m[1] != null ? m[1] : m[2] != null ? m[2] : m[3] != null ? m[3] : m[5]);
    return out;
  }
  function mapCss(css, fn) {
    return css.replace(CSS_URL, (full, dq, sq, bare, q2, imp) => {
      if (imp != null) { const r = fn(imp); return r ? '@import ' + q2 + r + q2 : full; }
      const u = dq != null ? dq : sq != null ? sq : bare;
      const r = fn(u);
      return r ? 'url("' + r.replace(/"/g, '%22') + '")' : full;
    });
  }
  const ABS_URL_IN_TEXT = /(?:https?:)?\/\/(?:(?:[a-z0-9-]+\.)+[a-z]{2,}|\d{1,3}(?:\.\d{1,3}){3}|localhost)(?::\d+)?\/[^\s"'`<>()\\]*?\.(?:css|m?js|json|png|jpe?g|gif|webp|avif|svg|woff2?|ttf|otf|eot|mp4|webm|mp3|lottie|riv|glb|gltf|wasm)(?:\?[^\s"'`<>()\\]*)?(?=["'`\s)\\,]|$)/gi;
  function absUrlsInText(text) {
    const out = new Set();
    let m;
    ABS_URL_IN_TEXT.lastIndex = 0;
    while ((m = ABS_URL_IN_TEXT.exec(text)) && out.size < 2000) out.add(m[0]); // '//host/x' resolves against the base protocol
    return [...out];
  }
  // Root-relative asset paths inside script text ("/_next/static/chunks/a.js", also JSON-escaped in
  // framework payloads) and Next.js chunk lists ("static/chunks/a.js", relative to /_next/).
  const ROOT_REL_IN_TEXT = /["'`]((?:\/[\w.~%@+-]+)+\.(?:css|m?js|json|png|jpe?g|gif|webp|avif|svg|woff2?|ttf|otf|mp4|webm|lottie|riv|wasm))(?:\?[^"'`\s\\<>]*)?\\?["'`]/gi;
  const NEXT_CHUNK_IN_TEXT = /["'`](static\/(?:chunks|css|media)\/[\w.~%@+/-]+\.(?:css|m?js|woff2?|png|jpe?g|svg|webp|avif))\\?["'`]/gi;
  function rootRelUrlsInText(text) {
    const out = new Set();
    let m;
    ROOT_REL_IN_TEXT.lastIndex = 0;
    while ((m = ROOT_REL_IN_TEXT.exec(text)) && out.size < 3000) if (m[1].slice(0, 2) !== '//') out.add(m[1]);
    if (text.indexOf('static/') >= 0) {
      NEXT_CHUNK_IN_TEXT.lastIndex = 0;
      while ((m = NEXT_CHUNK_IN_TEXT.exec(text)) && out.size < 3000) out.add('/_next/' + m[1]);
    }
    return [...out];
  }
  // Mirrors webfont.js (Google provider): https://fonts.googleapis.com/css?family=A:400,700|B
  function webFontUrls(text) {
    const urls = [];
    const re = /WebFont\.load\(\s*\{[\s\S]*?google\s*:\s*\{[\s\S]*?families\s*:\s*\[([\s\S]*?)\]/g;
    let m;
    while ((m = re.exec(text))) {
      const families = [];
      m[1].replace(/(['"])((?:(?!\1).)+)\1/g, (_, q, f) => { families.push(f.replace(/ /g, '+')); return ''; });
      if (!families.length) continue;
      urls.push('https://fonts.googleapis.com/css?family=' + families.join('%7C'));
      urls.push('https://fonts.googleapis.com/css?family=' + families.join('|'));
    }
    return urls;
  }
  function robotsRules(text) {
    const groups = [];
    let current = null, lastWasAgent = false;
    for (const line of String(text || '').split(/\r?\n/)) {
      const m = /^\s*([a-z-]+)\s*:\s*(.*?)\s*(?:#.*)?$/i.exec(line);
      if (!m) continue;
      const field = m[1].toLowerCase(), value = m[2];
      if (field === 'user-agent') {
        if (!lastWasAgent || !current) { current = { agents: [], rules: [] }; groups.push(current); }
        current.agents.push(value.toLowerCase()); lastWasAgent = true;
      } else {
        lastWasAgent = false;
        if (current && (field === 'allow' || field === 'disallow')) current.rules.push({ allow: field === 'allow', path: value });
      }
    }
    const group = groups.find(g => g.agents.includes('*'));
    const rules = group ? group.rules.filter(r => r.path) : [];
    return function allowed(path) {
      let best = null;
      for (const r of rules) {
        const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
        if (re.test(path) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
      }
      return !best || best.allow;
    };
  }

  // ---------- DOM reference walker (shared by discovery and rewriting) ----------
  const LINK_RELS = /(?:^|\s)(?:stylesheet|icon|shortcut|apple-touch-icon(?:-precomposed)?|mask-icon|manifest|preload|modulepreload|image_src|fluid-icon)(?:\s|$)/i;
  const META_IMAGE = /^(?:og:image(?::url|:secure_url)?|twitter:image(?::src)?|msapplication-TileImage|thumbnail)$/i;
  const ATTR_SPECS = [
    ['script[src]', 'src', 'url'], ['img[src]', 'src', 'url'], ['img[srcset]', 'srcset', 'srcset'],
    ['source[src]', 'src', 'url'], ['source[srcset]', 'srcset', 'srcset'], ['video[src]', 'src', 'url'],
    ['video[poster]', 'poster', 'url'], ['audio[src]', 'src', 'url'], ['track[src]', 'src', 'url'],
    ['embed[src]', 'src', 'url'], ['object[data]', 'data', 'url'], ['input[src]', 'src', 'url'],
    ['image[href]', 'href', 'url'], ['use[href]', 'href', 'svgref'], ['feImage[href]', 'href', 'url'],
    ['[data-src]', 'data-src', 'url'], ['[data-srcset]', 'data-srcset', 'srcset'], ['[data-lazy-src]', 'data-lazy-src', 'url'],
    ['[data-bg]', 'data-bg', 'url'], ['[data-background]', 'data-background', 'url'], ['[data-background-image]', 'data-background-image', 'url'],
    ['[data-poster-url]', 'data-poster-url', 'url'], ['[data-video-urls]', 'data-video-urls', 'csv'],
    ['[data-image]', 'data-image', 'url'], ['[data-original]', 'data-original', 'url'], ['[data-lottie]', 'data-lottie', 'url']
  ];

  // visit(raw, kind, element) returns a replacement string, or undefined to leave the value unchanged.
  function walkDocument(doc, visit) {
    const touched = new Set();
    const set = (el, attr, value) => { if (value != null && value !== el.getAttribute(attr)) { el.setAttribute(attr, value); touched.add(el); } };
    for (const el of doc.querySelectorAll('link[href]')) {
      const rel = el.getAttribute('rel') || '';
      if (LINK_RELS.test(rel)) set(el, 'href', visit(el.getAttribute('href'), /stylesheet/i.test(rel) || el.getAttribute('as') === 'style' ? 'css' : 'asset', el));
    }
    for (const el of doc.querySelectorAll('link[imagesrcset]')) set(el, 'imagesrcset', mapSrcset(el.getAttribute('imagesrcset'), u => visit(u, 'asset', el)));
    for (const el of doc.querySelectorAll('meta[content]')) {
      const name = el.getAttribute('property') || el.getAttribute('name') || el.getAttribute('itemprop') || '';
      if (META_IMAGE.test(name)) set(el, 'content', visit(el.getAttribute('content'), 'optional', el));
    }
    for (const [selector, attr, type] of ATTR_SPECS) {
      let nodes;
      try { nodes = doc.querySelectorAll(selector); } catch (e) { continue; }
      for (const el of nodes) {
        const raw = el.getAttribute(attr);
        if (raw == null) continue;
        if (type === 'srcset') set(el, attr, mapSrcset(raw, u => visit(u, 'asset', el)));
        else if (type === 'csv') set(el, attr, raw.split(',').map(u => visit(u.trim(), 'asset', el) || u.trim()).join(','));
        else if (type === 'svgref') {
          const hash = raw.indexOf('#');
          if (hash <= 0) continue;
          const r = visit(raw.slice(0, hash), 'asset', el);
          if (r) set(el, attr, r + raw.slice(hash));
        } else set(el, attr, visit(raw, el.tagName === 'SCRIPT' ? 'js' : 'asset', el));
      }
    }
    for (const el of doc.querySelectorAll('[xlink\\:href]')) {
      const raw = el.getAttribute('xlink:href');
      if (raw && raw[0] !== '#') {
        const hash = raw.indexOf('#');
        const r = visit(hash > 0 ? raw.slice(0, hash) : raw, 'asset', el);
        if (r) set(el, 'xlink:href', r + (hash > 0 ? raw.slice(hash) : ''));
      }
    }
    for (const el of doc.querySelectorAll('[style]')) {
      const css = el.getAttribute('style');
      if (/url\(/i.test(css)) set(el, 'style', mapCss(css, u => visit(u, 'asset', el)));
    }
    for (const el of doc.querySelectorAll('style')) {
      const css = el.textContent;
      if (/url\(|@import/i.test(css)) {
        const next = mapCss(css, u => visit(u, 'style', el));
        if (next !== css) el.textContent = next;
      }
    }
    for (const el of doc.querySelectorAll('a[href], area[href]')) set(el, 'href', visit(el.getAttribute('href'), 'link', el));
    return touched;
  }

  // ---------- engine ----------
  function create(userOptions) {
    const opt = Object.assign({}, DEFAULTS, userOptions || {});
    if (typeof opt.fetch !== 'function') throw new Error('SiteMirror needs a fetch transport');
    if (typeof DOMParser !== 'function') throw new Error('SiteMirror needs a DOM (DOMParser)');

    const state = {
      pages: new Map(),      // key -> {url, finalUrl, status, html, doc, depth, file, title}
      pageAlias: new Map(),  // requested key -> final key
      assets: new Map(),     // key -> {url, finalUrl, kind, type, bytes, path, optional}
      assetAlias: new Map(),
      failed: new Map(), skipped: [], warnings: new Set(),
      bytes: 0, usedPaths: new Set(['index.html']), taken: new Set(),
      embedded: new Map(), // local path -> offline-data script path
      embeddedBytes: 0, iframes: new Set(), moduleScripts: 0, forms: 0
    };
    let rootUrl = '', rootHost = '', baseDomain = '', robotsAllowed = () => true;
    let signal = null, progress = () => {};

    function check() { if (signal && signal.aborted) throw abortError(); }
    function emit(phase, current) {
      try {
        progress({ phase, current: current || '', pages: state.pages.size, assets: state.assets.size,
          failed: state.failed.size, bytes: state.bytes, maxPages: opt.maxPages });
      } catch (e) { /* progress callbacks never break a run */ }
    }
    function hostOk(host) {
      const h = String(host).replace(/^www\./, '');
      if (h === baseDomain) return true;
      return opt.includeSubdomains && h.endsWith('.' + baseDomain);
    }
    function isPageCandidate(k) {
      const u = new URL(k);
      if (!hostOk(u.host)) return false;
      if (ASSET_EXT.test(u.pathname)) return false;
      if (/\/(?:cdn-cgi|wp-admin|wp-json|xmlrpc\.php|wp-login\.php|feed)(?:\/|$)/i.test(u.pathname)) return false;
      if (u.search && !opt.includeQueryPages) return false;
      return true;
    }
    function fail(url, reason, status) { if (!state.failed.has(url)) state.failed.set(url, { url, reason: String(reason).slice(0, 200), status: status || null }); }

    async function get(url, kind) {
      check();
      const res = await opt.fetch(url, { kind, signal });
      check();
      if (!res || !(res.bytes instanceof Uint8Array)) throw new Error('Transport returned no data');
      return res;
    }

    function uniquePath(folder, base, ext, url) {
      base = base.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._]+/, '').slice(0, 80) || 'file';
      let path = (folder ? folder + '/' : '') + base + ext;
      if (state.usedPaths.has(path.toLowerCase())) path = (folder ? folder + '/' : '') + base + '-' + fnv(url) + ext;
      let n = 2;
      while (state.usedPaths.has(path.toLowerCase())) path = (folder ? folder + '/' : '') + base + '-' + fnv(url) + '-' + (n++) + ext;
      state.usedPaths.add(path.toLowerCase());
      return path;
    }
    function assetPath(url, kind, type) {
      let name = 'file';
      try { name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || 'file'); } catch (e) {}
      let ext = (/\.[A-Za-z0-9]{1,6}$/.exec(name) || [''])[0].toLowerCase();
      if (ext) name = name.slice(0, -ext.length);
      const wanted = EXT_BY_TYPE[mediaType(type)] || ({ css: '.css', js: '.js' })[kind] || '';
      if (!ext || (kind === 'css' && ext !== '.css') || (kind === 'js' && !/^\.m?js$/.test(ext))) ext = wanted || ext;
      if (/fonts\.googleapis\.com/.test(url)) name = 'google-fonts';
      return uniquePath(FOLDERS[kind] || 'files', name, ext, url);
    }
    function pageFile(k) {
      const u = new URL(k);
      let p = '';
      try { p = decodeURIComponent(u.pathname); } catch (e) { p = u.pathname; }
      p = p.replace(/\/index\.(?:html?|php)$/i, '/').replace(/\/+$/, '').replace(/^\/+/, '').replace(/\.(?:html?|php|aspx?|jsp)$/i, '');
      let base = p.replace(/\//g, '-') || 'index';
      const h = u.host.replace(/^www\./, '');
      if (h !== baseDomain) base = (h.endsWith('.' + baseDomain) ? h.slice(0, -baseDomain.length - 1) : h).replace(/[.:]/g, '-') + '--' + base;
      if (u.search) base += '-q' + fnv(u.search).slice(0, 6);
      if (base === 'index' && (u.pathname.replace(/\/index\.(?:html?|php)$/i, '/') !== '/' || h !== baseDomain || u.search)) base = 'index-page';
      if (base === 'index') return 'index.html';
      return uniquePath('', base, '.html', k);
    }

    // ----- pages -----
    async function crawlPages(startKey) {
      const queue = [{ k: startKey, depth: 0 }];
      const seen = new Set([startKey]);
      const enqueue = (k, depth) => {
        if (!k || seen.has(k) || opt.singlePage) return;
        seen.add(k);
        if (!isPageCandidate(k)) return;
        if (!robotsAllowed(new URL(k).pathname + new URL(k).search)) { state.skipped.push({ url: k, reason: 'robots.txt' }); return; }
        if (depth > opt.maxDepth) { state.skipped.push({ url: k, reason: 'depth limit' }); return; }
        queue.push({ k, depth });
      };
      const handle = async ({ k, depth }) => {
        if (state.pages.size >= opt.maxPages) { state.skipped.push({ url: k, reason: 'page limit' }); return; }
        emit('pages', k);
        let res;
        try { res = await get(k, 'page'); } catch (e) { if (isAbort(e)) throw e; fail(k, e.message); return; }
        const finalKey = key(res.url || k) || k;
        const type = mediaType(res.type);
        if (res.status >= 500 || (res.status >= 400 && depth === 0)) { fail(k, 'HTTP ' + res.status, res.status); return; }
        if (finalKey !== k) state.pageAlias.set(k, finalKey);
        if (!/html|xhtml/.test(type) && !(type === '' && /^\s*</.test(utf8(res.bytes.subarray(0, 200))))) {
          if (opt.downloadLinkedFiles) registerFetchedAsset(k, res, false);
          return;
        }
        if (state.pages.has(finalKey)) return;
        if (finalKey !== k && !isPageCandidate(finalKey)) { state.skipped.push({ url: k, reason: 'redirects off-site' }); return; }
        if (state.pages.size >= opt.maxPages) { state.skipped.push({ url: k, reason: 'page limit' }); return; }
        const html = decodeText(res.bytes, res.type);
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const page = { url: k, finalUrl: finalKey, status: res.status, doc, depth, file: null, title: (doc.title || '').trim().slice(0, 200), base: finalKey, meta: res.meta || null };
        const baseEl = doc.querySelector('base[href]');
        if (baseEl) page.base = key(baseEl.getAttribute('href'), finalKey) || finalKey;
        state.pages.set(finalKey, page);
        state.bytes += res.bytes.length;
        for (const a of doc.querySelectorAll('a[href], area[href]')) {
          const target = cleanRaw(a.getAttribute('href'));
          if (target) enqueue(key(target, page.base), depth + 1);
        }
        for (const f of doc.querySelectorAll('iframe[src], frame[src]')) {
          const target = key(f.getAttribute('src'), page.base);
          if (!target) continue;
          if (isPageCandidate(target)) enqueue(target, depth + 1); else state.iframes.add(target);
        }
      };
      await runPool(() => queue.shift(), handle);
    }

    // ----- assets -----
    const assetQueue = [];
    function want(raw, base, optional, hint) {
      const r = cleanRaw(raw);
      if (!r) return;
      const k = key(r, base);
      if (!k || state.assets.has(k) || state.assetAlias.has(k) || state.failed.has(k) || state.taken.has(k)) return;
      if (state.pages.has(k) || state.pageAlias.has(k)) return;
      state.taken.add(k);
      assetQueue.push({ k, optional: !!optional, hint });
    }
    function registerFetchedAsset(k, res, optional, hint) {
      const finalKey = key(res.url || k) || k;
      if (state.assets.has(finalKey)) { state.assetAlias.set(k, finalKey); return null; }
      const kind = hint === 'css' && !/html/.test(mediaType(res.type)) ? 'css' : kindOf(finalKey, res.type);
      const item = { url: k, finalUrl: finalKey, kind, type: mediaType(res.type), bytes: res.bytes, path: assetPath(finalKey, kind, res.type), optional };
      state.assets.set(finalKey, item);
      if (finalKey !== k) state.assetAlias.set(k, finalKey);
      state.bytes += res.bytes.length;
      return item;
    }
    async function fetchAsset({ k, optional, hint }) {
      if (state.bytes >= opt.maxBytes) { state.skipped.push({ url: k, reason: 'total size limit' }); return; }
      emit('assets', k);
      let res;
      try { res = await get(k, hint || 'asset'); } catch (e) { if (isAbort(e)) throw e; if (!optional) fail(k, e.message); return; }
      if (res.status >= 400) { if (!optional) fail(k, 'HTTP ' + res.status, res.status); return; }
      if (res.bytes.length > opt.maxAssetBytes) { fail(k, 'larger than the per-file limit'); return; }
      const t = mediaType(res.type);
      if (/text\/html/.test(t) && hint !== 'page') { if (!optional) fail(k, 'server returned an HTML page instead of a file'); return; }
      const item = registerFetchedAsset(k, res, optional, hint);
      if (item) discoverInAsset(item);
    }
    function discoverInAsset(item) {
      if (item.kind === 'css') {
        const css = utf8(item.bytes);
        for (const ref of cssRefs(css)) want(ref, item.finalUrl, false, /\.css(?:$|\?)/i.test(ref) ? 'css' : null);
      } else if (item.kind === 'js') {
        const text = utf8(item.bytes);
        for (const u of absUrlsInText(text)) want(u, item.finalUrl, true);
        // Runtime-built root-relative paths resolve against the page, not the script's host.
        for (const u of rootRelUrlsInText(text)) want(u, rootUrl, true);
        for (const u of webFontUrls(text)) want(u, item.finalUrl, true, 'css');
      } else if (item.kind === 'data' && /json|lottie/.test(item.type + item.path)) {
        try {
          const json = JSON.parse(utf8(item.bytes));
          for (const a of (json && Array.isArray(json.assets)) ? json.assets : []) {
            if (a && typeof a.p === 'string' && !/^data:/.test(a.p) && a.e !== 1 && /\.(png|jpe?g|webp|gif|svg)$/i.test(a.p)) want((a.u || '') + a.p, item.finalUrl, true);
          }
        } catch (e) { /* not JSON */ }
      } else if (item.kind === 'image' && /svg/.test(item.type + item.path)) {
        const svg = utf8(item.bytes);
        for (const ref of cssRefs(svg)) want(ref, item.finalUrl, true);
      }
    }
    function discoverInPage(page) {
      const base = page.base;
      walkDocument(page.doc, (raw, kind) => {
        if (kind === 'link') {
          const r = cleanRaw(raw);
          const k = r && key(r, base);
          if (k && opt.downloadLinkedFiles && ASSET_EXT.test(new URL(k).pathname) && hostOk(new URL(k).host)) want(k, base, true);
          return undefined;
        }
        if (kind === 'style') { want(raw, base, false, /\.css(?:$|\?)/i.test(raw) ? 'css' : null); return undefined; }
        want(raw, base, kind === 'optional', kind === 'css' ? 'css' : kind === 'js' ? 'js' : null);
        return undefined;
      });
      for (const s of page.doc.querySelectorAll('script:not([src])')) {
        const text = s.textContent || '';
        if (/application\/ld\+json/i.test(s.getAttribute('type') || '')) continue;
        for (const u of absUrlsInText(text)) want(u, base, true);
        for (const u of rootRelUrlsInText(text)) want(u, base, true);
        for (const u of webFontUrls(text)) want(u, base, false, 'css');
      }
      state.moduleScripts += page.doc.querySelectorAll('script[type="module"]').length;
      state.forms += page.doc.querySelectorAll('form').length;
    }

    function runPool(take, handle) {
      return new Promise((resolve, reject) => {
        let active = 0, finished = false;
        const pump = () => {
          if (finished) return;
          if (signal && signal.aborted) { finished = true; reject(abortError()); return; }
          let item;
          while (active < opt.concurrency && (item = take()) !== undefined) {
            active++;
            const current = item;
            Promise.resolve().then(() => handle(current)).then(() => { active--; pump(); }, e => {
              active--;
              if (isAbort(e)) { if (!finished) { finished = true; reject(e); } return; }
              state.warnings.add('Internal error: ' + (e && e.message)); if (typeof console !== 'undefined') console.warn('SiteMirror', e);
              pump();
            });
          }
          if (active === 0 && !finished) { finished = true; resolve(); }
        };
        pump();
      });
    }

    // ----- rewriting -----
    function localAsset(k) {
      if (!k) return null;
      const a = state.assets.get(state.assetAlias.get(k) || k);
      return a ? a.path : null;
    }
    function localPage(k) {
      if (!k) return null;
      const p = state.pages.get(state.pageAlias.get(k) || k);
      return p ? p.file : null;
    }
    function rewriteText(text, fromFile) {
      // Replace complete absolute asset URLs that stand alone in a string literal ("https://cdn/x.png").
      // Protocol-relative or concatenated fragments are left for the runtime shim, since rewriting part of an
      // expression such as location.protocol + "//cdn/x.css" would produce a broken address.
      return text.replace(/(["'`])((?:https?:)\/\/[^"'`\s<>]+)\1/g, (all, q, url) => {
        if (!ABS_URL_IN_TEXT.test(url)) { ABS_URL_IN_TEXT.lastIndex = 0; return all; }
        ABS_URL_IN_TEXT.lastIndex = 0;
        const local = localAsset(key(url));
        return local ? q + (fromFile ? relPath(fromFile, local) : local) + q : all;
      });
    }
    function buildMap() {
      const map = {};
      for (const [k, a] of state.assets) map[k] = a.path;
      for (const [k, target] of state.assetAlias) { const a = state.assets.get(target); if (a) map[k] = a.path; }
      for (const [k, a] of state.assets) {
        if (k.includes('fonts.googleapis.com')) {
          map[k.replace(/%7C/gi, '|')] = a.path; map[k.replace(/\|/g, '%7C')] = a.path;
        }
      }
      return map;
    }
    function embedData(files) {
      let n = 0;
      for (const a of state.assets.values()) {
        const embeddable = a.kind === 'data' || (a.kind === 'image' && /svg/.test(a.type + a.path));
        if (!embeddable || a.bytes.length > opt.embedMaxFile || state.embeddedBytes + a.bytes.length > opt.embedBudget) continue;
        const text = isUtf8Text(a.bytes);
        const payload = text ? '{t:' + jsString(a.type || 'application/octet-stream') + ',s:' + jsString(utf8(a.bytes)) + '}'
          : '{t:' + jsString(a.type || 'application/octet-stream') + ',b:' + jsString(toBase64(a.bytes)) + '}';
        const file = 'js/offline-data/' + (n++) + '.js';
        files.push({ path: file, data: '(window.__WAS_OFFLINE_DATA__=window.__WAS_OFFLINE_DATA__||{})[' + jsString(a.path) + ']=' + payload + ';\n' });
        state.embedded.set(a.path, file);
        state.embeddedBytes += a.bytes.length;
      }
    }
    function serializePage(page) {
      const doc = page.doc;
      const pageDataRefs = new Set();
      walkDocument(doc, (raw, kind, el) => {
        const r = cleanRaw(raw);
        if (!r) return undefined;
        const k = key(r, page.base);
        if (!k) return undefined;
        if (kind === 'link') {
          const local = localPage(k) || (ASSET_EXT.test(new URL(k).pathname) ? localAsset(k) : null);
          if (!local) return /^\//.test(r) || !/^[a-z]+:/i.test(r) ? new URL(r, page.base).href : undefined;
          const hash = /#.*$/.exec(r);
          return local + (hash ? hash[0] : '');
        }
        const local = localAsset(k);
        if (!local) return /^\/(?!\/)/.test(r) ? k : undefined; // root-relative would break on file://; keep it online
        if (state.embedded.has(local)) pageDataRefs.add(local);
        if (el && (el.tagName === 'SCRIPT' || el.tagName === 'LINK')) {
          el.removeAttribute('integrity'); el.removeAttribute('crossorigin');
          // Bundler runtimes (Turbopack, webpack) identify loaded chunks by the original attribute value;
          // the shim returns it from getAttribute().
          const attr = el.tagName === 'SCRIPT' ? 'src' : 'href';
          if (el.getAttribute(attr) === raw && raw !== local) el.setAttribute('data-was-' + attr, raw);
        }
        if (el && (el.tagName === 'IMG' || el.tagName === 'VIDEO' || el.tagName === 'AUDIO' || el.tagName === 'SOURCE')) el.removeAttribute('crossorigin');
        return local;
      });
      // Webflow shows a "Made in Webflow" badge when data-wf-domain differs from location.hostname,
      // which is always true offline. Webflow's own HTML export removes the attribute too.
      doc.documentElement.removeAttribute('data-wf-domain');
      for (const el of doc.querySelectorAll('link[rel~="preconnect"], link[rel~="dns-prefetch"], link[rel~="prefetch"][href^="http"], base, meta[http-equiv="Content-Security-Policy" i], meta[http-equiv="refresh" i]')) el.remove();
      for (const s of doc.querySelectorAll('script:not([src])')) {
        const text = s.textContent || '';
        if (!/https?:|\/\//.test(text)) continue;
        const next = rewriteText(text, '');
        if (next !== text) s.textContent = next;
        for (const local of state.embedded.keys()) if (next.includes(local)) pageDataRefs.add(local);
      }
      // Runtime shim first in <head>, before any captured script runs.
      const head = doc.head || doc.documentElement.insertBefore(doc.createElement('head'), doc.body);
      let charset = head.querySelector('meta[charset]');
      if (charset) charset.setAttribute('charset', 'utf-8');
      else { charset = doc.createElement('meta'); charset.setAttribute('charset', 'utf-8'); }
      for (const m of head.querySelectorAll('meta[http-equiv="Content-Type" i]')) m.remove();
      const nodes = [charset];
      const script = src => { const s = doc.createElement('script'); s.setAttribute('src', src); return s; };
      nodes.push(script('js/offline-map.js'));
      for (const local of [...pageDataRefs, ...globalData]) {
        const f = state.embedded.get(local);
        if (f && !nodes.some(n => n.getAttribute && n.getAttribute('src') === f)) nodes.push(script(f));
      }
      const shim = script('js/offline-shim.js');
      shim.setAttribute('data-page', page.finalUrl);
      nodes.push(shim);
      for (let i = nodes.length - 1; i >= 0; i--) head.insertBefore(nodes[i], head.firstChild);
      const doctype = doc.doctype ? '<!DOCTYPE ' + doc.doctype.name + (doc.doctype.publicId ? ' PUBLIC "' + doc.doctype.publicId + '"' : '') + (doc.doctype.systemId ? ' "' + doc.doctype.systemId + '"' : '') + '>' : '<!DOCTYPE html>';
      return doctype + '\n' + doc.documentElement.outerHTML;
    }
    let globalData = [];

    function finalize() {
      const files = [];
      for (const page of state.pages.values()) if (!page.file) page.file = page.finalUrl === rootUrl ? 'index.html' : pageFile(page.finalUrl);
      if (![...state.pages.values()].some(p => p.file === 'index.html')) {
        const first = state.pages.get(rootUrl) || state.pages.values().next().value;
        if (first) { state.usedPaths.delete(first.file.toLowerCase()); first.file = 'index.html'; }
      }
      embedData(files);
      // Data referenced from scripts/CSS (not a specific page) is preloaded on every page.
      const scripted = new Set();
      for (const a of state.assets.values()) {
        if (a.kind !== 'js') continue;
        const text = utf8(a.bytes);
        for (const local of state.embedded.keys()) {
          const asset = [...state.assets.values()].find(x => x.path === local);
          if (asset && text.includes(asset.finalUrl)) scripted.add(local);
        }
      }
      globalData = [...scripted];
      for (const a of state.assets.values()) {
        let data = a.bytes;
        if (a.kind === 'css') {
          const css = utf8(a.bytes);
          data = mapCss(css, raw => {
            const r = cleanRaw(raw);
            const local = r && localAsset(key(r, a.finalUrl));
            return local ? relPath(a.path, local) : null;
          });
        } else if (a.kind === 'js') {
          const text = utf8(a.bytes);
          const next = rewriteText(text, '');
          if (next !== text) data = next;
        } else if (a.kind === 'data' && /json|lottie/.test(a.type + a.path)) {
          try {
            const json = JSON.parse(utf8(a.bytes));
            let changed = false;
            for (const x of (json && Array.isArray(json.assets)) ? json.assets : []) {
              if (!x || typeof x.p !== 'string' || /^data:/.test(x.p)) continue;
              const local = localAsset(key((x.u || '') + x.p, a.finalUrl));
              if (local) { const rel = relPath(a.path, local); const cut = rel.lastIndexOf('/') + 1; x.u = rel.slice(0, cut); x.p = rel.slice(cut); changed = true; }
            }
            if (changed) data = JSON.stringify(json);
          } catch (e) { /* keep bytes */ }
        }
        files.push({ path: a.path, data });
      }
      for (const page of state.pages.values()) files.push({ path: page.file, data: serializePage(page) });
      const map = buildMap();
      // Saved pages, so links that a framework re-renders with original paths still open the local file.
      const pageMap = {};
      for (const [k, page] of state.pages) pageMap[k] = page.file;
      for (const [k, target] of state.pageAlias) { const page = state.pages.get(target); if (page) pageMap[k] = page.file; }
      const dataIndex = {};
      for (const [local, f] of state.embedded) dataIndex[local] = f;
      files.push({ path: 'js/offline-map.js', data: 'window.__WAS_OFFLINE__=' + JSON.stringify({ v: VERSION, root: rootUrl, map, data: dataIndex, pages: pageMap }).replace(/<\/(script)/gi, '<\\/$1') + ';\n' });
      files.push({ path: 'js/offline-shim.js', data: opt.shimSource || '/* offline shim unavailable */' });
      const report = buildReport();
      files.push({ path: 'EXPORT_REPORT.json', data: JSON.stringify(report, null, 2) });
      files.push({ path: 'README-OFFLINE.txt', data: readme(report) });
      if (report.needsLocalServer) for (const f of serverScripts()) files.push(f);
      return { files, report };
    }

    function buildReport() {
      const byKind = {};
      for (const a of state.assets.values()) byKind[a.kind] = (byKind[a.kind] || 0) + 1;
      const pages = [...state.pages.values()].map(p => ({ url: p.finalUrl, file: p.file, status: p.status, title: p.title }));
      const warnings = [...state.warnings];
      if (state.moduleScripts) warnings.push('This site uses JavaScript modules (type="module"). Browsers block those on file://, so open it with the included local-server script for full behavior.');
      if (state.iframes.size) warnings.push(state.iframes.size + ' embedded frame(s) from other sites (video players, maps, widgets) still need the internet.');
      if (state.forms) warnings.push('Forms are kept, but submitting them needs the original server.');
      if (state.failed.size) warnings.push(state.failed.size + ' resource(s) could not be downloaded; they keep their online address.');
      const skippedPages = state.skipped.filter(s => s.reason === 'page limit').length;
      if (skippedPages) warnings.push(skippedPages + ' page(s) were not downloaded because the page limit was reached.');
      return {
        tool: 'Web Audit Studio SiteMirror', version: VERSION, source: rootUrl, createdAt: new Date().toISOString(),
        options: { maxPages: opt.maxPages, maxDepth: opt.maxDepth, maxBytes: opt.maxBytes, includeSubdomains: opt.includeSubdomains,
          respectRobots: opt.respectRobots, singlePage: opt.singlePage, allSrcsetCandidates: opt.allSrcsetCandidates },
        totals: { pages: pages.length, assets: state.assets.size, bytes: state.bytes, embeddedDataBytes: state.embeddedBytes, failed: state.failed.size, skipped: state.skipped.length },
        assetsByKind: byKind, pages, failed: [...state.failed.values()].slice(0, 2000), skipped: state.skipped.slice(0, 2000),
        externalFrames: [...state.iframes].slice(0, 200), needsLocalServer: state.moduleScripts > 0, warnings,
        limitations: ['Content behind logins, server-side features (search, forms, carts) and content created only after user actions are not captured.',
          'Resources whose addresses are computed at runtime and never appear in HTML, CSS or JS text may be missing.']
      };
    }
    function readme(report) {
      return [
        'Offline copy of ' + report.source, '',
        'Open index.html in any browser. No internet connection is needed.',
        'আনজিপ করে index.html খুলুন। ইন্টারনেট লাগবে না।', '',
        'Pages: ' + report.totals.pages + '   Files: ' + report.totals.assets + '   Failed: ' + report.totals.failed,
        report.needsLocalServer ? '\nThis site uses JavaScript modules. For full behavior run open-offline-server (Windows: .bat, macOS: .command, Linux: .sh).' : '',
        report.warnings.length ? '\nNotes:\n- ' + report.warnings.join('\n- ') : '',
        '\nDetails: EXPORT_REPORT.json', 'Only download websites you have the right to copy.', ''
      ].join('\n');
    }
    function serverScripts() {
      const py = 'python3 -m http.server 8642 --bind 127.0.0.1';
      return [
        { path: 'open-offline-server.bat', data: '@echo off\r\ncd /d "%~dp0"\r\nstart "" http://127.0.0.1:8642/index.html\r\npy -3 -m http.server 8642 --bind 127.0.0.1 || python -m http.server 8642 --bind 127.0.0.1\r\n' },
        { path: 'open-offline-server.command', data: '#!/bin/sh\ncd "$(dirname "$0")"\n(sleep 1; open http://127.0.0.1:8642/index.html) &\n' + py + '\n' },
        { path: 'open-offline-server.sh', data: '#!/bin/sh\ncd "$(dirname "$0")"\n(sleep 1; xdg-open http://127.0.0.1:8642/index.html >/dev/null 2>&1) &\n' + py + '\n' }
      ];
    }

    async function run(startUrl, runOptions) {
      runOptions = runOptions || {};
      signal = runOptions.signal || null;
      progress = runOptions.onProgress || (() => {});
      const startKey = key(startUrl);
      if (!startKey) throw new Error('Enter a full http(s) website address.');
      const first = await get(startKey, 'page');
      if (first.status >= 400) throw new Error('The website answered HTTP ' + first.status + '.');
      rootUrl = key(first.url || startKey) || startKey;
      rootHost = new URL(rootUrl).host;
      baseDomain = rootHost.replace(/^www\./, '');
      if (!opt.singlePage) {
        try {
          const robots = await get(new URL('/robots.txt', rootUrl).href, 'data');
          scanInfo.robots.status = robots.status;
          if (robots.status === 200 && !/html/.test(mediaType(robots.type))) {
            const text = utf8(robots.bytes);
            if (opt.respectRobots) robotsAllowed = robotsRules(text);
            for (const m of text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)) await readSitemap(m[1], 0);
          }
        } catch (e) { if (isAbort(e)) throw e; }
        await readSitemap(new URL('/sitemap.xml', rootUrl).href, 0);
      }
      emit('pages', rootUrl);
      await crawlPages(rootUrl);
      for (const extra of sitemapPages) if (state.pages.size < opt.maxPages && !state.pages.has(extra)) await crawlPages(extra);
      if (!state.pages.size) throw new Error('No HTML page could be downloaded from this address.');
      for (const page of state.pages.values()) discoverInPage(page);
      if (runOptions.onScanned) {
        emit('scanned', '');
        await runOptions.onScanned({
          root: rootUrl,
          pages: [...state.pages.values()].map(p => ({ url: p.url, finalUrl: p.finalUrl, title: p.title, status: p.status, depth: p.depth, doc: p.doc, meta: p.meta })),
          skipped: state.skipped.slice(), failed: [...state.failed.values()], bytes: state.bytes, assetsQueued: assetQueue.length,
          moduleScripts: state.moduleScripts, forms: state.forms, iframes: [...state.iframes],
          robots: { status: scanInfo.robots.status }, sitemap: { files: scanInfo.sitemap.files, urls: scanInfo.sitemap.urls }
        });
        check();
      }
      await runPool(() => assetQueue.shift(), fetchAsset);
      emit('packing', '');
      return finalize();
    }
    const sitemapPages = [];
    const sitemapSeen = new Set();
    const scanInfo = { robots: { status: null }, sitemap: { files: 0, urls: 0 } };
    async function readSitemap(url, depth) {
      const k = key(url);
      if (!k || sitemapSeen.has(k) || sitemapSeen.size > 25 || depth > 2) return;
      sitemapSeen.add(k);
      try {
        const res = await get(k, 'data');
        const type = mediaType(res.type);
        if (res.status !== 200 || /html/.test(type)) return;
        const text = utf8(res.bytes);
        if (!/<(?:urlset|sitemapindex)/i.test(text)) return;
        const locs = [...text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map(m => m[1].replace(/&amp;/g, '&'));
        if (/<sitemapindex/i.test(text)) { for (const l of locs) await readSitemap(l, depth + 1); return; }
        scanInfo.sitemap.files++;
        scanInfo.sitemap.urls += locs.length;
        for (const l of locs) {
          const lk = key(l);
          if (lk && isPageCandidate(lk) && sitemapPages.length < opt.maxPages * 2) sitemapPages.push(lk);
        }
      } catch (e) { if (isAbort(e)) throw e; }
    }
    return { run, options: opt };
  }

  // ---------- transports ----------
  async function readBody(response, limit) {
    const announced = +(response.headers.get('content-length') || 0);
    if (limit && announced > limit) throw new Error('larger than the per-file limit');
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (limit && buffer.length > limit) throw new Error('larger than the per-file limit');
    return buffer;
  }
  // Direct fetch: Chrome extension pages (host permissions) or CORS-enabled sites.
  function directTransport(fetchImpl, limit) {
    const f = fetchImpl || fetch;
    return async (url, ctx) => {
      const r = await f(url, { credentials: 'omit', redirect: 'follow', cache: 'no-cache', signal: ctx && ctx.signal });
      return { ok: r.ok, status: r.status, url: r.url || url, type: r.headers.get('content-type') || '', bytes: await readBody(r, limit) };
    };
  }
  // Same-origin proxy on the Web Audit Studio server (/api/proxy) for sites without CORS.
  // limit: per-response size; totalLimit: largest file fetched in parts when it exceeds the per-response size.
  // options.onUnauthorized: called once when the proxy answers 401 (expired session); the request is then retried.
  function proxyTransport(endpoint, limit, totalLimit, options) {
    const onUnauthorized = options && options.onUnauthorized;
    const request = (url, ctx, part) => fetch(endpoint + (endpoint.includes('?') ? '&' : '?') + 'url=' + encodeURIComponent(url) + (part != null ? '&part=' + part : ''),
      { credentials: 'same-origin', signal: ctx && ctx.signal, headers: { 'x-mirror-kind': (ctx && ctx.kind) || 'asset' } });
    const wait = (seconds, signal) => new Promise((resolve, reject) => {
      if (signal && signal.aborted) { reject(abortError()); return; }
      const t = setTimeout(resolve, seconds * 1000);
      if (signal) signal.addEventListener('abort', () => { clearTimeout(t); reject(abortError()); }, { once: true });
    });
    const call = async (url, ctx, part) => {
      let r = await request(url, ctx, part);
      if (r.status === 401 && onUnauthorized) { await onUnauthorized(); r = await request(url, ctx, part); }
      if (r.status === 429) {
        await wait(Math.min(+(r.headers.get('retry-after') || 2) || 0, 10), ctx && ctx.signal);
        r = await request(url, ctx, part);
      }
      return r;
    };
    const failure = async r => {
      let detail = 'proxy HTTP ' + r.status;
      try { const j = await r.json(); if (j && typeof j.detail === 'string') detail = j.detail; } catch (e) {}
      const err = new Error(detail); err.status = r.status; return err;
    };
    const upstreamMeta = r => { try { const m = JSON.parse(r.headers.get('x-upstream-meta') || 'null'); return m && typeof m === 'object' ? m : null; } catch (e) { return null; } };
    const meta = (r, url) => ({ ok: true, status: +(r.headers.get('x-upstream-status') || 200), url: r.headers.get('x-final-url') || url, type: r.headers.get('x-upstream-type') || '', meta: upstreamMeta(r) });
    return async (url, ctx) => {
      const r = await call(url, ctx);
      if (r.ok) return Object.assign(meta(r, url), { bytes: await readBody(r, limit) });
      if (r.status !== 413 || !(totalLimit > limit)) throw await failure(r);
      // Too large for one response: fetch it in parts.
      const first = await call(url, ctx, 0);
      if (!first.ok) throw await failure(first);
      const total = +(first.headers.get('x-total-length') || 0), count = +(first.headers.get('x-part-count') || 1);
      if (total > totalLimit) throw new Error('larger than the per-file limit');
      const out = new Uint8Array(total);
      let offset = 0;
      const add = bytes => { out.set(bytes.subarray(0, Math.max(0, total - offset)), offset); offset += bytes.length; };
      add(await readBody(first, limit));
      for (let i = 1; i < count; i++) {
        const part = await call(url, ctx, i);
        if (!part.ok) throw await failure(part);
        add(await readBody(part, limit));
      }
      if (offset !== total) throw new Error('incomplete download');
      return Object.assign(meta(first, url), { bytes: out });
    };
  }

  async function toZip(JSZip, result, onProgress) {
    const zip = new JSZip();
    for (const f of result.files) zip.file(f.path, f.data, f.path.endsWith('.command') || f.path.endsWith('.sh') ? { unixPermissions: '755' } : undefined);
    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 }, platform: 'UNIX' }, m => onProgress && onProgress(m.percent));
  }
  function zipName(url) {
    try { return new URL(url).hostname.replace(/^www\./, '').replace(/[^a-z0-9.-]+/gi, '').slice(0, 80) + '.zip'; } catch (e) { return 'website.zip'; }
  }

  return { VERSION, create, directTransport, proxyTransport, toZip, zipName,
    _internals: { key, relPath, parseSrcset, mapSrcset, cssRefs, mapCss, absUrlsInText, rootRelUrlsInText, webFontUrls, robotsRules, kindOf, fnv } };
});
