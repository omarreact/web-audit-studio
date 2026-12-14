/* ExactNext: saves a Next.js site as its untouched built output.
 *
 * Every response is stored byte-for-byte under site/ in the original URL layout, with manifest.json mapping
 * each request (path + query) to its file, and a small serve.mjs that replays the manifest locally.
 * Nothing is rewritten, so the saved site runs exactly like the original (third-party hosts stay online).
 * Shares the transport contract of mirror-core.js and returns the same { files, report } shape.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ExactNext = api;
})(typeof globalThis === 'object' ? globalThis : this, function (root) {
  'use strict';

  const VERSION = '2.1.0';
  const NEXT_MARKERS = /\/_next\/static\/|__NEXT_DATA__|self\.__next_f/;
  const EXT_BY_TYPE = {
    'image/webp': '.webp', 'image/avif': '.avif', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif',
    'image/svg+xml': '.svg', 'application/json': '.json', 'text/css': '.css', 'text/javascript': '.js',
    'application/javascript': '.js', 'font/woff2': '.woff2', 'font/woff': '.woff', 'text/html': '.html'
  };

  function mediaType(type) { return String(type || '').split(';')[0].trim().toLowerCase(); }
  function fnv(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
  }

  function isNextHtml(html) { return NEXT_MARKERS.test(String(html || '')); }

  // 'auto' picks the exact build for Next.js pages and Offline HTML for everything else; explicit choices pass through.
  function pickMode(selected, firstPageHtml) {
    if (selected === 'auto') return isNextHtml(firstPageHtml) ? 'exact' : 'site';
    return selected;
  }

  function manifestKey(url) {
    const u = new URL(url);
    return u.pathname + u.search;
  }

  // Path segments with dot segments removed after decoding, so nothing can leave site/.
  function segments(pathname) {
    const out = [];
    for (const raw of pathname.split('/')) {
      let decoded;
      try { decoded = decodeURIComponent(raw); } catch (e) { continue; }
      for (const part of decoded.split(/[\\/]/)) {
        if (part === '' || part === '.' || part === '..') continue;
        out.push(part.replace(/[:*?"<>|\u0000-\u001f]/g, '_'));
      }
    }
    return out;
  }

  function fileFor(url, type, used) {
    const u = new URL(url);
    const media = mediaType(type);
    const isPage = media === 'text/html' || media === 'application/xhtml+xml';
    const segs = segments(u.pathname);
    let file;
    if (u.search) {
      file = '_q/' + fnv(u.pathname + u.search) + (EXT_BY_TYPE[media] || '.bin');
    } else if (isPage) {
      file = (segs.length ? segs.join('/') + '/' : '') + 'index.html';
    } else {
      file = segs.length ? segs.join('/') : '_root.bin';
    }
    if (used) {
      if (used.has(file.toLowerCase())) {
        const dot = file.lastIndexOf('.'), slash = file.lastIndexOf('/');
        const stem = dot > slash ? file.slice(0, dot) : file, ext = dot > slash ? file.slice(dot) : '';
        file = stem + '-' + fnv(url) + ext;
      }
      used.add(file.toLowerCase());
    }
    return file;
  }

  // ---------- crawl engine ----------
  const DEFAULTS = { maxPages: 500, maxBytes: 500 * 1024 * 1024, concurrency: 6, includeSources: false, retries: 6, retryDelay: 1500 };
  const SKIP_SCHEME = /^(?:data:|blob:|javascript:|mailto:|tel:|sms:|about:|#)/i;
  const ASSET_EXT = /\.(?:css|m?js|json|png|jpe?g|gif|webp|avif|svg|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|mov|mp3|wav|ogg|pdf|txt|xml|webmanifest|lottie|riv|glb|gltf|wasm|zip|csv|map)$/i;
  const SKIPPED_LINK_RELS = /\b(?:canonical|alternate|prev|next|author|dns-prefetch|preconnect)\b/i;

  function mirrorHelpers() {
    const m = root.SiteMirror;
    if (!m || !m._internals) throw new Error('ExactNext needs mirror-core.js loaded first.');
    return m._internals;
  }
  function abortError() { const e = new Error('Download cancelled'); e.name = 'AbortError'; return e; }
  function isAbort(e) { return e && e.name === 'AbortError'; }
  function utf8(bytes) { return new TextDecoder('utf-8').decode(bytes); }
  function unescapeAttr(v) { return String(v).replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#x27;|&#39;/gi, "'").trim(); }
  function bareHost(host) { return String(host).toLowerCase().replace(/^www\./, ''); }

  // URLs referenced by tags (a-links separated from everything else) plus script/payload text.
  function scanHtml(html) {
    const pageLinks = [], assetUrls = [];
    for (const tag of html.matchAll(/<([a-z][\w-]*)\b([^>]*)>/gi)) {
      const name = tag[1].toLowerCase(), attrs = {};
      for (const a of tag[2].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1].toLowerCase()] = unescapeAttr(a[2] != null ? a[2] : a[3]);
      if (name === 'a') { if (attrs.href) pageLinks.push(attrs.href); continue; }
      if (name === 'link' && SKIPPED_LINK_RELS.test(attrs.rel || '')) continue;
      for (const k of ['href', 'src', 'poster', 'data-src']) if (attrs[k]) assetUrls.push(attrs[k]);
      for (const k of ['srcset', 'imagesrcset']) if (attrs[k]) for (const part of attrs[k].split(',')) assetUrls.push(part.trim().split(/\s+/)[0]);
    }
    return { pageLinks, assetUrls };
  }

  // serve.mjs: replays manifest.json from site/ on 127.0.0.1. Query URLs match only exactly; nothing outside site/ is served.
  function serverSource() {
    return [
      "import http from 'node:http';",
      "import fs from 'node:fs';",
      "import path from 'node:path';",
      "import { fileURLToPath } from 'node:url';",
      "",
      "const here = path.dirname(fileURLToPath(import.meta.url));",
      "const siteRoot = path.join(here, 'site');",
      "const entries = JSON.parse(fs.readFileSync(path.join(here, 'manifest.json'), 'utf8')).entries;",
      "",
      "function reply(req, res, status, type, body) {",
      "  res.writeHead(status, { 'content-type': type, 'content-length': body.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });",
      "  res.end(req.method === 'HEAD' ? undefined : body);",
      "}",
      "",
      "const server = http.createServer((req, res) => {",
      "  if (req.method !== 'GET' && req.method !== 'HEAD') return reply(req, res, 405, 'text/plain', Buffer.from('Method not allowed'));",
      "  let key;",
      "  try { const u = new URL(req.url, 'http://127.0.0.1'); key = u.pathname + u.search; } catch (e) { return reply(req, res, 400, 'text/plain', Buffer.from('Bad request')); }",
      "  const entry = Object.prototype.hasOwnProperty.call(entries, key) ? entries[key] : null;",
      "  const file = entry ? path.resolve(siteRoot, entry.file) : '';",
      "  if (!entry || !file.startsWith(siteRoot + path.sep)) return reply(req, res, 404, 'text/plain', Buffer.from('Not found'));",
      "  fs.readFile(file, (err, data) => {",
      "    if (err) return reply(req, res, 404, 'text/plain', Buffer.from('Not found'));",
      "    reply(req, res, entry.status || 200, entry.type || 'application/octet-stream', data);",
      "  });",
      "});",
      "",
      "const port = process.env.PORT !== undefined ? Number(process.env.PORT) : 8642;",
      "server.listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + server.address().port + '/'));",
      ""
    ].join('\n');
  }
  function launchers() {
    const sh = cmd => '#!/bin/sh\ncd "$(dirname "$0")"\n(sleep 1; ' + cmd + ' http://127.0.0.1:8642/ >/dev/null 2>&1) &\nnode serve.mjs\n';
    return [
      { path: 'open-exact.bat', data: '@echo off\r\ncd /d "%~dp0"\r\nstart "" http://127.0.0.1:8642/\r\nnode serve.mjs\r\n' },
      { path: 'open-exact.command', data: sh('open') },
      { path: 'open-exact.sh', data: sh('xdg-open') }
    ];
  }

  // Rebuilds readable project files from a source map's embedded sourcesContent.
  function extractSources(mapJson) {
    let map;
    try { map = JSON.parse(mapJson); } catch (e) { return []; }
    if (!map || !Array.isArray(map.sources) || !Array.isArray(map.sourcesContent)) return [];
    const out = [];
    map.sources.forEach((src, i) => {
      const content = map.sourcesContent[i];
      if (typeof src !== 'string' || typeof content !== 'string') return;
      const clean = src.replace(/^[a-z][\w+.-]*:\/\/[^/]*\//i, '').replace(/^\.\//, '').replace(/\?.*$/, '');
      const parts = clean.split('/');
      if (!clean || clean.startsWith('/') || parts.some(p => p === '..' || p === '.' || p === 'node_modules' || p === '')) return;
      out.push({ path: parts.join('/'), content });
    });
    return out;
  }

  function create(userOptions) {
    const opt = Object.assign({}, DEFAULTS, userOptions || {});
    if (typeof opt.fetch !== 'function') throw new Error('ExactNext needs a fetch transport');

    async function run(startUrl, runOptions) {
      runOptions = runOptions || {};
      const signal = runOptions.signal || null;
      const progress = runOptions.onProgress || (() => {});
      const helpers = mirrorHelpers();
      const used = new Set(), entries = {}, files = [], seen = new Set(), failed = [], external = new Set(), warnings = [];
      const pages = [], assetQueue = [], pageQueue = [], dataQueue = [], mapQueue = [], sources = new Map();
      let bytes = 0, origin = '', siteHost = '', assetCount = 0, truncated = false, buildId = '';

      const check = () => { if (signal && signal.aborted) throw abortError(); };
      const emit = (phase, current) => { try { progress({ phase, current: current || '', pages: pages.length, assets: assetCount, failed: failed.length, bytes, maxPages: opt.maxPages }); } catch (e) { /* ignore */ } };
      const sameSite = u => u.origin === origin || bareHost(u.host) === siteHost;
      const limitedError = e => e && (e.status === 429 || /too many requests|server is busy/i.test(String(e.message)));
      const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
      // Servers (and the download proxy) answer 429 when a big site is pulled quickly: wait, then try again.
      async function get(url, kind) {
        for (let attempt = 0; ; attempt++) {
          check();
          let res = null, error = null;
          try { res = await opt.fetch(url, { kind, signal }); } catch (e) { if (isAbort(e) || !limitedError(e)) throw e; error = e; }
          check();
          if (res && res.status !== 429) {
            if (!(res.bytes instanceof Uint8Array)) throw new Error('Transport returned no data');
            return res;
          }
          if (attempt >= opt.retries) {
            if (error) throw error;
            return res;
          }
          await pause(Math.min(opt.retryDelay * Math.pow(2, attempt), 15000));
        }
      }
      function resolve(raw, base) {
        const v = String(raw || '').trim();
        if (!v || SKIP_SCHEME.test(v)) return null;
        try {
          const u = new URL(v, base);
          if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
          u.hash = '';
          return u;
        } catch (e) { return null; }
      }
      function store(url, res, isPage) {
        if (bytes + res.bytes.length > opt.maxBytes) {
          if (!truncated) warnings.push('The size limit was reached; remaining files were not downloaded.');
          truncated = true;
          return false;
        }
        const type = res.type || '';
        const file = fileFor(url, isPage ? 'text/html' : type, used);
        const entry = { file, type, status: res.status };
        const key = manifestKey(url);
        entries[key] = entry;
        const u = new URL(url);
        if (isPage && !u.search && u.pathname !== '/') {
          entries[u.pathname.endsWith('/') ? u.pathname.slice(0, -1) : u.pathname + '/'] = entry;
        }
        files.push({ path: 'site/' + file, data: res.bytes });
        bytes += res.bytes.length;
        return true;
      }
      function offerAsset(raw, base) {
        const u = resolve(raw, base);
        if (!u) return;
        if (!sameSite(u)) { external.add(u.href); return; }
        if (!seen.has(u.href)) { seen.add(u.href); assetQueue.push(u.href); }
      }
      function offerPage(raw, base) {
        const u = resolve(raw, base);
        if (!u || !sameSite(u)) return;
        if (ASSET_EXT.test(u.pathname)) { offerAsset(raw, base); return; }
        if (!seen.has(u.href)) { seen.add(u.href); pageQueue.push(u.href); }
      }
      function discoverHtml(html, base) {
        const found = scanHtml(html);
        found.pageLinks.forEach(l => offerPage(l, base));
        found.assetUrls.forEach(l => offerAsset(l, base));
        helpers.absUrlsInText(html).forEach(l => offerAsset(l, base));
        helpers.rootRelUrlsInText(html).forEach(l => offerAsset(l, base));
      }
      function discoverText(text, kind, base) {
        if (kind === 'css') helpers.cssRefs(text).forEach(l => offerAsset(l, base));
        helpers.absUrlsInText(text).forEach(l => offerAsset(l, base));
        if (kind === 'js') helpers.rootRelUrlsInText(text).forEach(l => offerAsset(l, base));
      }
      const textKind = (url, type) => {
        const t = mediaType(type), path = new URL(url).pathname;
        if (t === 'text/css' || /\.css$/i.test(path)) return 'css';
        if (/javascript/.test(t) || /\.m?js$/i.test(path)) return 'js';
        return '';
      };

      const startKey = (() => { const u = resolve(startUrl); if (!u) throw new Error('Enter a full http(s) website address.'); return u.href; })();
      const first = await get(startKey, 'page');
      if (first.status >= 400) throw new Error('The website answered HTTP ' + first.status + '.');
      const firstHtml = utf8(first.bytes);
      if (!isNextHtml(firstHtml)) throw new Error('This address is not a Next.js site.');
      const final = new URL(first.url || startKey);
      origin = final.origin;
      siteHost = bareHost(final.host);
      seen.add(startKey);
      emit('pages', startKey);

      // Pages: start page, sitemap entries, then links found on saved pages.
      const sitemap = await get(origin + '/sitemap.xml', 'data').catch(e => { if (isAbort(e)) throw e; return null; });
      const startPage = { url: startKey, res: first, html: firstHtml };
      const handlePage = (url, res, html) => {
        if (!store(url, res, true)) return;
        pages.push(url);
        const id = /"buildId"\s*:\s*"([^"]+)"/.exec(html);
        if (id && !buildId) buildId = id[1];
        discoverHtml(html, res.url || url);
        emit('pages', url);
      };
      handlePage(startPage.url, startPage.res, startPage.html);
      if (sitemap && sitemap.status === 200 && !/html/.test(mediaType(sitemap.type))) {
        for (const m of utf8(sitemap.bytes).matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) offerPage(m[1].replace(/&amp;/g, '&'), origin);
      }
      while (pageQueue.length && pages.length < opt.maxPages && !truncated) {
        const batch = pageQueue.splice(0, Math.min(opt.concurrency, opt.maxPages - pages.length));
        const got = await Promise.all(batch.map(async url => {
          try { return { url, res: await get(url, 'page') }; } catch (e) { if (isAbort(e)) throw e; failed.push({ url, reason: String(e && e.message || e).slice(0, 200) }); return null; }
        }));
        for (const g of got) {
          if (!g) continue;
          if (g.res.status >= 400) { failed.push({ url: g.url, reason: 'HTTP ' + g.res.status }); continue; }
          const type = mediaType(g.res.type);
          if (type && !/html/.test(type)) { assetQueue.push(g.url); continue; }
          handlePage(g.url, g.res, utf8(g.res.bytes));
        }
      }
      if (pageQueue.length) warnings.push(pageQueue.length + ' page(s) were not downloaded because the page limit was reached.');

      // Pages-router JSON for client-side navigation (quiet: absent for app-router sites).
      if (buildId) {
        for (const url of pages) {
          const route = new URL(url).pathname.replace(/^\/+|\/+$/g, '') || 'index';
          dataQueue.push(origin + '/_next/data/' + buildId + '/' + route + '.json');
        }
      }

      // Assets: everything discovered, including files found inside saved css/js.
      emit('assets', '');
      const work = async url => {
        let res;
        try { res = await get(url, 'asset'); } catch (e) { if (isAbort(e)) throw e; failed.push({ url, reason: String(e && e.message || e).slice(0, 200) }); return; }
        if (res.status >= 400) { failed.push({ url, reason: 'HTTP ' + res.status }); return; }
        if (!store(url, res, false)) return;
        assetCount++;
        const kind = textKind(url, res.type);
        if (kind) discoverText(utf8(res.bytes), kind, res.url || url);
        if (kind === 'js' && opt.includeSources) {
          const m = /\/\/[#@]\s*sourceMappingURL=(\S+)\s*$/.exec(utf8(res.bytes));
          const u = m && resolve(m[1], res.url || url);
          if (u && sameSite(u) && !seen.has(u.href)) { seen.add(u.href); mapQueue.push(u.href); }
        }
        emit('assets', url);
      };
      const workQuiet = async url => {
        let res;
        try { res = await get(url, 'data'); } catch (e) { if (isAbort(e)) throw e; return; }
        if (res.status >= 400 || !store(url, res, false)) return;
        assetCount++;
      };
      const drain = async (queue, fn) => {
        const runners = Array.from({ length: Math.max(1, opt.concurrency) }, async () => {
          while (queue.length && !truncated) { check(); await fn(queue.shift()); }
        });
        await Promise.all(runners);
      };
      await drain(assetQueue, work);
      await drain(dataQueue, workQuiet);
      if (opt.includeSources) {
        await drain(mapQueue, async url => {
          let res;
          try { res = await get(url, 'data'); } catch (e) { if (isAbort(e)) throw e; return; }
          if (res.status >= 400 || !store(url, res, false)) return;
          assetCount++;
          for (const f of extractSources(utf8(res.bytes))) sources.set(f.path, f.content);
        });
      }

      emit('packing', '');
      const report = {
        tool: 'Web Audit Studio ExactNext', version: VERSION, mode: 'exact-next', source: startKey, createdAt: new Date().toISOString(),
        totals: { pages: pages.length, assets: assetCount, bytes, failed: failed.length, sources: sources.size },
        externalAssets: [...external].slice(0, 500), failed: failed.slice(0, 2000), warnings
      };
      if (external.size) report.warnings.push(external.size + ' file(s) come from other websites and still load from the internet.');
      if (failed.length) report.warnings.push(failed.length + ' file(s) could not be downloaded.');
      files.push({ path: 'manifest.json', data: JSON.stringify({ version: 1, origin, entries }, null, 2) });
      files.push({ path: 'EXPORT_REPORT.json', data: JSON.stringify(report, null, 2) });
      files.push({ path: 'README-EXACT.txt', data: [
        'Exact Next.js copy of ' + startKey, '',
        'The files under site/ are the original responses, byte for byte. Nothing was rewritten.',
        'Run it with Node.js 18+ (open-exact.bat / .command / .sh, or: node serve.mjs), then open http://127.0.0.1:8642/',
        'Files hosted on other websites still need the internet. Server code and secrets are never part of a website download.',
        'Only download websites you have the right to copy.', ''].join('\n') });
      for (const [p, content] of sources) files.push({ path: 'sources/' + p, data: content });
      files.push({ path: 'serve.mjs', data: serverSource() });
      for (const f of launchers()) files.push(f);
      return { files, report };
    }

    return { run, options: opt };
  }

  return { VERSION, isNextHtml, pickMode, manifestKey, fileFor, create, serverSource, extractSources, _internals: { mediaType, fnv, segments, scanHtml } };
});
