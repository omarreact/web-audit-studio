/* Web Audit Studio offline shim. Loaded first on every saved page.
 * Scripts on the original site sometimes build resource URLs at runtime (font loaders, Lottie, lazy
 * images, script loaders). This maps those original addresses to the downloaded copies, and serves
 * embedded data through blob: URLs so fetch/XHR keep working when the page is opened from file://.
 */
(function () {
  'use strict';
  var cfg = window.__WAS_OFFLINE__;
  if (!cfg || window.__WAS_SHIM__) return;
  window.__WAS_SHIM__ = true;
  var me = document.currentScript;
  var page = (me && me.getAttribute('data-page')) || cfg.root || location.href;
  var map = cfg.map || {}, dataIndex = cfg.data || {}, pages = cfg.pages || {};
  var isFile = location.protocol === 'file:';
  var blobs = {};
  var SKIP = /^(?:data:|blob:|javascript:|about:|mailto:|tel:|#)/i;

  function resolve(raw) {
    try { var u = new URL(raw, page); u.hash = ''; return u.href; } catch (e) { return null; }
  }
  // Only absolute, protocol-relative and root-relative addresses refer to the original site.
  function local(raw) {
    if (raw == null) return null;
    raw = String(raw).trim();
    if (!raw || SKIP.test(raw)) return null;
    if (!/^(?:https?:)?\/\//i.test(raw) && raw.charAt(0) !== '/') return null;
    if (raw.slice(0, 2) === '//') raw = 'https:' + raw; // protocol-relative would become file:// offline
    var k = resolve(raw);
    if (!k) return null;
    if (map[k]) return map[k];
    // Loaders often copy the page protocol, which is http:/file: offline; try the other scheme.
    var alt = /^http:/.test(k) ? 'https:' + k.slice(5) : /^https:/.test(k) ? 'http:' + k.slice(6) : null;
    if (alt && map[alt]) return map[alt];
    try { var d = decodeURI(k); if (map[d]) return map[d]; } catch (e) {}
    try { var e2 = encodeURI(decodeURI(k)); if (map[e2]) return map[e2]; } catch (e) {}
    return null;
  }
  // Already-rewritten relative paths (e.g. Lottie data-src="data/x.json") still need the embedded copy on file://.
  function localOrData(raw) {
    var l = local(raw);
    if (l || !isFile || raw == null) return l;
    var r = String(raw).trim().replace(/^\.\//, '').split('#')[0];
    if (dataIndex[r]) return r;
    try { var abs = new URL(r, location.href).href, here = location.href.replace(/[^/]*$/, '');
      if (abs.indexOf(here) === 0 && dataIndex[abs.slice(here.length)]) return abs.slice(here.length); } catch (e) {}
    return null;
  }
  function store() { return window.__WAS_OFFLINE_DATA__ || (window.__WAS_OFFLINE_DATA__ = {}); }
  function blobFor(path) {
    if (blobs[path]) return blobs[path];
    var entry = store()[path];
    if (!entry) return null;
    var body;
    if (entry.b != null) {
      var bin = atob(entry.b), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      body = bytes;
    } else body = entry.s;
    blobs[path] = URL.createObjectURL(new Blob([body], { type: entry.t || 'application/octet-stream' }));
    return blobs[path];
  }
  var nativeScriptSrc = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
  var loading = {};
  function loadData(path, done) {
    var ready = blobFor(path);
    if (ready || !dataIndex[path]) { done(ready); return; }
    if (loading[path]) { loading[path].push(done); return; }
    loading[path] = [done];
    var s = document.createElement('script');
    nativeScriptSrc.set.call(s, dataIndex[path]);
    var finish = function () { var cbs = loading[path] || []; delete loading[path]; var b = blobFor(path); cbs.forEach(function (cb) { cb(b); }); };
    s.onload = finish; s.onerror = finish;
    (document.head || document.documentElement).appendChild(s);
  }
  // On file:// prefer embedded data (fetch/XHR of file: URLs is blocked); over http the copy is a normal file.
  function target(path) { return isFile && dataIndex[path] ? blobFor(path) : path; }
  function mapUrl(v) { var l = local(v); return l ? (target(l) || l) : v; }
  function mapSrcset(v) {
    return String(v).split(/,(?=\s*\S)/).map(function (part) {
      var bits = part.trim().split(/\s+/);
      bits[0] = mapUrl(bits[0]);
      return bits.join(' ');
    }).join(', ');
  }
  function mapCss(v) {
    return String(v).replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^"'()\s][^()\s]*))\s*\)/gi, function (all, dq, sq, bare) {
      var l = local(dq != null ? dq : sq != null ? sq : bare);
      return l ? 'url("' + (target(l) || l) + '")' : all;
    });
  }
  function mapCsv(v) { return String(v).split(',').map(function (x) { return mapUrl(x.trim()); }).join(','); }
  window.__WAS_LOCAL__ = local;

  // fetch
  if (window.fetch) {
    var nativeFetch = window.fetch;
    window.fetch = function (input, init) {
      var url = typeof input === 'string' || input instanceof URL ? String(input) : input && input.url;
      var l = localOrData(url);
      if (!l) return nativeFetch.apply(this, arguments);
      var args = arguments;
      if (isFile && dataIndex[l]) {
        return new Promise(function (resolve, reject) {
          loadData(l, function (b) { b ? resolve(nativeFetch.call(window, b, init)) : reject(new TypeError('Offline copy is missing ' + url)); });
        });
      }
      return nativeFetch.call(window, l, init);
    };
  }

  // XMLHttpRequest: swap the URL in open(); load embedded data lazily if it was not preloaded.
  var XHR = XMLHttpRequest.prototype, xOpen = XHR.open, xSend = XHR.send, xHeader = XHR.setRequestHeader;
  XHR.open = function (method, url) {
    var args = Array.prototype.slice.call(arguments);
    var l = localOrData(url);
    this.__wasPending = null;
    if (l) {
      if (isFile && dataIndex[l]) {
        var b = blobFor(l);
        if (b) args[1] = b;
        else { this.__wasPending = { args: args, path: l, headers: [] }; args[1] = l; }
      } else args[1] = l;
    }
    return xOpen.apply(this, args);
  };
  XHR.setRequestHeader = function (n, v) {
    if (this.__wasPending) this.__wasPending.headers.push([n, v]);
    return xHeader.apply(this, arguments);
  };
  XHR.send = function (body) {
    var x = this, p = x.__wasPending;
    if (!p || p.args[2] === false) return xSend.apply(x, arguments);
    x.__wasPending = null;
    loadData(p.path, function (b) {
      if (b) {
        p.args[1] = b;
        xOpen.apply(x, p.args);
        p.headers.forEach(function (h) { xHeader.apply(x, h); });
      }
      xSend.call(x, body);
    });
  };

  // Element properties and attributes that load resources.
  function patch(proto, prop, fn) {
    if (!proto) return;
    var d = Object.getOwnPropertyDescriptor(proto, prop);
    if (!d || !d.set || !d.configurable) return;
    Object.defineProperty(proto, prop, {
      configurable: true, enumerable: d.enumerable, get: d.get,
      set: function (v) { return d.set.call(this, fn(v)); }
    });
  }
  patch(window.HTMLImageElement && HTMLImageElement.prototype, 'src', mapUrl);
  patch(window.HTMLImageElement && HTMLImageElement.prototype, 'srcset', mapSrcset);
  patch(window.HTMLSourceElement && HTMLSourceElement.prototype, 'src', mapUrl);
  patch(window.HTMLSourceElement && HTMLSourceElement.prototype, 'srcset', mapSrcset);
  // Script and link URLs: page code (bundler runtimes such as Turbopack/webpack) must keep seeing the
  // original value, because it identifies loaded chunks by it. The original is remembered per element.
  var original = typeof WeakMap === 'function' ? new WeakMap() : null;
  function remember(el, v, mapped) { if (original && mapped !== v) original.set(el, String(v)); return mapped; }
  var getAttr = Element.prototype.getAttribute;
  function originalOf(el, n) {
    if (original && original.has(el)) return original.get(el);
    return getAttr.call(el, 'data-was-' + n);
  }
  function patchRemember(proto, prop) {
    if (!proto) return;
    var d = Object.getOwnPropertyDescriptor(proto, prop);
    if (!d || !d.set || !d.configurable) return;
    Object.defineProperty(proto, prop, {
      configurable: true, enumerable: d.enumerable,
      // e.g. Next.js derives its asset prefix from document.currentScript.src.
      get: function () {
        var o = originalOf(this, prop);
        if (o != null) { try { return new URL(o, page).href; } catch (e) {} }
        return d.get.call(this);
      },
      set: function (v) { return d.set.call(this, remember(this, v, mapUrl(v))); }
    });
  }
  patchRemember(HTMLScriptElement.prototype, 'src');
  patchRemember(window.HTMLLinkElement && HTMLLinkElement.prototype, 'href');
  Element.prototype.getAttribute = function (name) {
    var tag = this.tagName;
    if ((tag === 'SCRIPT' || tag === 'LINK') && typeof name === 'string') {
      var n = name.toLowerCase();
      if ((tag === 'SCRIPT' && n === 'src') || (tag === 'LINK' && n === 'href')) {
        var was = originalOf(this, n);
        if (was != null) return was;
      }
    }
    return getAttr.apply(this, arguments);
  };
  // Selectors written with original URLs (script[src="/_next/..."]) must find the local elements.
  function mapSelector(sel) {
    if (typeof sel !== 'string' || sel.indexOf('[') < 0) return sel;
    return sel.replace(/\[(src|href)(\^?=)(["'])([^"']+)\3\]/g, function (all, attr, op, q, v) {
      var l = local(v);
      return l ? '[' + attr + op + q + l + q + ']' : all;
    });
  }
  [Document.prototype, Element.prototype, window.DocumentFragment && DocumentFragment.prototype].forEach(function (proto) {
    if (!proto) return;
    ['querySelector', 'querySelectorAll'].forEach(function (fn) {
      var nativeFn = proto[fn];
      if (typeof nativeFn !== 'function') return;
      proto[fn] = function (sel) { return nativeFn.call(this, mapSelector(sel)); };
    });
  });
  patch(window.HTMLLinkElement && HTMLLinkElement.prototype, 'imageSrcset', mapSrcset);
  patch(window.HTMLMediaElement && HTMLMediaElement.prototype, 'src', mapUrl);
  patch(window.HTMLVideoElement && HTMLVideoElement.prototype, 'poster', mapUrl);
  patch(window.HTMLObjectElement && HTMLObjectElement.prototype, 'data', mapUrl);
  patch(window.HTMLEmbedElement && HTMLEmbedElement.prototype, 'src', mapUrl);

  var ATTRS = { src: mapUrl, href: mapUrl, srcset: mapSrcset, 'data-src': mapUrl, 'data-srcset': mapSrcset, imagesrcset: mapSrcset, poster: mapUrl,
    'data-poster-url': mapUrl, 'data-video-urls': mapCsv, 'data-bg': mapUrl, 'data-background': mapUrl, data: mapUrl, style: mapCss, 'xlink:href': mapUrl };
  var setAttr = Element.prototype.setAttribute, setAttrNS = Element.prototype.setAttributeNS;
  Element.prototype.setAttribute = function (name, value) {
    var n = String(name).toLowerCase(), fn = ATTRS[n];
    // Page links map to saved pages only (never to downloaded assets).
    if (n === 'href' && (this.tagName === 'A' || this.tagName === 'AREA')) value = mapLink(value);
    else if (fn) {
      var mapped = fn(value);
      if ((n === 'src' && this.tagName === 'SCRIPT') || (n === 'href' && this.tagName === 'LINK')) remember(this, value, mapped);
      value = mapped;
    }
    return setAttr.call(this, name, value);
  };
  Element.prototype.setAttributeNS = function (ns, name, value) {
    if (/(?:^|:)href$/i.test(String(name)) && this.tagName !== 'A') value = mapUrl(value);
    return setAttrNS.call(this, ns, name, value);
  };

  // Links to saved pages. Frameworks may re-render links with their original paths ("/services"),
  // which do not exist on disk; map them to the saved file, keeping the #hash.
  function localPage(raw) {
    if (raw == null) return null;
    raw = String(raw).trim();
    if (!raw || SKIP.test(raw)) return null;
    var u;
    try { u = new URL(raw, page); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol)) return null;
    var hash = u.hash; u.hash = '';
    var k = u.href, f = pages[k] || pages[k.replace(/\/$/, '')] || pages[k + '/'];
    if (!f && u.search) { var bare = k.slice(0, k.indexOf('?')); f = pages[bare] || pages[bare.replace(/\/$/, '')]; }
    return f ? f + hash : null;
  }
  function mapLink(v) {
    var s = v == null ? '' : String(v);
    if (!/^(?:https?:)?\/\//i.test(s) && s.charAt(0) !== '/') return v; // relative links are already local
    var l = localPage(s);
    if (l) return l;
    // Not saved: a root-relative path would point at the disk root offline, so keep the online address.
    if (s.charAt(0) === '/' && s.charAt(1) !== '/') { try { return new URL(s, page).href; } catch (e) {} }
    return v;
  }
  patch(window.HTMLAnchorElement && HTMLAnchorElement.prototype, 'href', mapLink);
  patch(window.HTMLAreaElement && HTMLAreaElement.prototype, 'href', mapLink);

  // Single-page-app routers (Next.js, Nuxt, Gatsby, SvelteKit) intercept link clicks and fetch server data
  // that does not exist offline. Links to saved pages load the saved file instead.
  function isSpa() {
    return !!(window.__next_f || self.__next_f || window.__NEXT_DATA__ || window.__NUXT__ || window.___gatsby ||
      document.getElementById('__next') || document.getElementById('__nuxt') || document.getElementById('___gatsby') ||
      document.querySelector('[data-sveltekit-preload-data],[data-sveltekit-reload]'));
  }
  window.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || a.hasAttribute('download') || (a.target && a.target !== '_self')) return;
    var href = getAttr.call(a, 'href') || '';
    if (!href || href.charAt(0) === '#') return;
    var dest = /^[a-z][a-z0-9+.-]*:|^\/\/|^\//i.test(href) ? localPage(href) : (/\.html?(?:[?#]|$)/i.test(href) ? href : null);
    if (!dest) return;
    if (dest !== href) { e.preventDefault(); e.stopPropagation(); location.href = new URL(dest, location.href).href; return; }
    if (isSpa()) e.stopPropagation(); // the framework handler never runs; the browser follows the saved-page link
  }, true);

  // Inline styles set from script (background images).
  var CSSP = window.CSSStyleDeclaration && CSSStyleDeclaration.prototype;
  if (CSSP) {
    var setProp = CSSP.setProperty;
    CSSP.setProperty = function (name, value, priority) {
      return setProp.call(this, name, typeof value === 'string' && /url\(/i.test(value) ? mapCss(value) : value, priority);
    };
    ['backgroundImage', 'background', 'maskImage', 'webkitMaskImage', 'listStyleImage', 'content'].forEach(function (prop) {
      patch(CSSP, prop, function (v) { return typeof v === 'string' && /url\(/i.test(v) ? mapCss(v) : v; });
    });
  }
})();
