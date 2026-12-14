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

  return { VERSION, isNextHtml, manifestKey, fileFor, _internals: { mediaType, fnv, segments } };
});
