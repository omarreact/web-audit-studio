/* save.pincodeit.com Worker.
 * Static files (the downloader page) are served by Workers Assets without running this script.
 * This script answers only /api/*:
 *   GET  /api/proxy/status  proxy settings for the page (also shipped at build time in assets/site-config.js)
 *   POST /api/session       Turnstile check -> short HMAC-signed HttpOnly cookie (only when configured)
 *   GET  /api/proxy?url=    same-origin proxy for SiteMirror: public hosts only, size/time/type caps, rate limit
 * Bodies are streamed, never buffered; the response is a sandboxed octet-stream download. */

export const MAX_BYTES = 104857600; // largest file fetched in parts
export const PART_BYTES = 4194304; // largest single proxy response (asset kinds)
export const PAGE_BYTES = 2621440; // largest page (HTML) response
const SITE_ORIGIN = 'https://save.pincodeit.com';
const SITE_HOST = 'save.pincodeit.com';
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';
const CSP = "default-src 'none'; sandbox";
const MAX_HOPS = 5;
const TIMEOUT_MS = 10000;
const SESSION_TTL = 900;
const RENEW_UNDER = 300;
const CACHE_TTL = 86400;
const META_KEYS = ['server', 'x-powered-by', 'x-generator', 'x-shopid', 'x-shopify-stage', 'x-wix-request-id', 'x-vercel-id', 'x-nf-request-id',
  'x-drupal-cache', 'x-pingback', 'via', 'cf-cache-status', 'content-security-policy', 'cf-ray', 'x-amz-cf-id', 'x-fastly-request-id',
  'x-vercel-cache', 'x-cache'];
const UPSTREAM_KEYS = ['x-upstream-status', 'x-upstream-type', 'x-final-url', 'x-upstream-meta', 'x-total-length', 'x-part-count'];
const TRACKING = /^(?:utm_.*|gclid|fbclid|mc_eid|_ga)$/i;
const ASSET_TYPE = /^(?:text\/css|(?:application|text)\/(?:x-)?(?:java|ecma)script|image\/[\w.+-]+|font\/[\w.+-]+|application\/(?:x-)?font-[\w.+-]+|application\/vnd\.ms-fontobject|(?:application|binary)\/octet-stream|application\/(?:ld\+|manifest\+)?json|text\/(?:plain|csv|vtt)|(?:application|text)\/xml|video\/[\w.+-]+|audio\/[\w.+-]+|model\/[\w.+-]+|application\/(?:wasm|pdf|zip))$/;
const HTML_TYPE = /^(?:text\/html|application\/xhtml\+xml)$/;

const enc = new TextEncoder();
const now = () => Math.floor(Date.now() / 1000);

function httpError(status, detail) {
  const e = new Error(detail);
  e.status = status;
  return e;
}
function jsonResponse(status, body, extra) {
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  if (extra) for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(JSON.stringify(body), { status, headers });
}
function cancel(res) {
  try { if (res && res.body) res.body.cancel().catch(() => {}); } catch (e) { /* already consumed */ }
}

// --- Targets: public http(s) hosts only ---
function v6words(s) {
  let text = s;
  const dotted = /(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(text);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(1).map(Number);
    text = text.slice(0, dotted.index) + ((a << 8) | b).toString(16) + ':' + ((c << 8) | d).toString(16);
  }
  const halves = text.split('::');
  if (halves.length > 2) return [];
  const part = x => (x ? x.split(':') : []);
  const head = part(halves[0]), tail = halves.length === 2 ? part(halves[1]) : [];
  const words = halves.length === 2 ? head.concat(Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), tail) : head;
  return words.map(w => (/^[0-9a-f]{1,4}$/i.test(w) ? parseInt(w, 16) : NaN));
}
function blockedV6(s) {
  const w = v6words(s);
  if (w.length !== 8 || w.some(n => Number.isNaN(n))) return true;
  const zero = (from, to) => w.slice(from, to).every(n => n === 0);
  if (zero(0, 6)) return true; // ::, ::1, IPv4-compatible
  if (zero(0, 5) && w[5] === 0xffff) return true; // ::ffff:0:0/96
  if (w[0] === 0x64 && w[1] === 0xff9b && zero(2, 6)) return true; // 64:ff9b::/96
  return (w[0] & 0xfe00) === 0xfc00 || (w[0] & 0xffc0) === 0xfe80 || (w[0] & 0xff00) === 0xff00;
}
function blockedV4([a, b, c]) {
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19));
}
function blockedHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!h) return true;
  if (h.startsWith('[')) return blockedV6(h.slice(1, -1));
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) return blockedV4(h.split('.').map(Number));
  if (h === 'localhost' || /\.(?:localhost|local|internal)$/.test(h)) return true;
  return !h.includes('.');
}
export function assertPublic(raw) {
  let url;
  try { url = new URL(String(raw == null ? '' : raw)); } catch (e) { throw httpError(400, 'Invalid URL'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw httpError(400, 'Only http and https links');
  if (url.username || url.password) throw httpError(400, 'Links with a user name or password are not fetched');
  if (url.port && url.port !== '80' && url.port !== '443') throw httpError(400, 'Only ports 80 and 443');
  if (blockedHost(url.hostname)) throw httpError(400, 'This address is not allowed');
  return url;
}

// --- Callers: save.pincodeit.com's own page only ---
function allowedOrigin(origin, env) {
  if (origin === SITE_ORIGIN) return true;
  return !!env && env.ENV === 'dev' && /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/.test(origin);
}
export function isSameOrigin(request, env) {
  const h = request.headers;
  const site = h.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  const origin = h.get('origin');
  if (origin != null) return allowedOrigin(origin, env);
  const referer = h.get('referer');
  if (!referer) return false;
  try { return allowedOrigin(new URL(referer).origin, env); } catch (e) { return false; }
}
async function allow(request, env) {
  if (!env || !env.PROXY_LIMIT || typeof env.PROXY_LIMIT.limit !== 'function') return true;
  try {
    const { success } = await env.PROXY_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' });
    return success !== false;
  } catch (e) { return true; }
}

// --- Session cookie: <exp>.<nonce>.<base64url HMAC-SHA256(exp.nonce)> ---
const sessionEnforced = env => !!(env && env.TURNSTILE_SECRET_KEY && env.SESSION_HMAC_SECRET && env.TURNSTILE_SITE_KEY);
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function fromB64url(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
const hmacKey = secret => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
export async function makeSession(secret, exp) {
  const data = exp + '.' + b64url(crypto.getRandomValues(new Uint8Array(16)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(data)));
  return data + '.' + b64url(sig);
}
async function readSession(request, secret) {
  const m = /(?:^|;\s*)ss_session=([^;]+)/.exec(request.headers.get('cookie') || '');
  if (!m) return null;
  const [exp, nonce, sig, extra] = m[1].trim().split('.');
  if (extra != null || !/^\d{1,12}$/.test(exp || '') || !/^[\w-]{16,64}$/.test(nonce || '') || !/^[\w-]{43}$/.test(sig || '')) return null;
  let bytes;
  try { bytes = fromB64url(sig); } catch (e) { return null; }
  if (b64url(bytes) !== sig) return null; // only the canonical encoding
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), bytes, enc.encode(exp + '.' + nonce));
  return ok && +exp > now() ? { exp: +exp } : null;
}
const sessionCookie = value => 'ss_session=' + value + '; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=' + SESSION_TTL;

export async function session(request, env, ctx, deps) {
  deps = withDefaults(deps);
  if (!isSameOrigin(request, env)) return jsonResponse(403, { detail: 'Forbidden' });
  if (!(await allow(request, env))) return jsonResponse(429, { detail: 'Too many requests, wait a few seconds' }, { 'retry-after': '10' });
  if (!sessionEnforced(env)) return jsonResponse(200, { ok: true, session: false });
  if (+(request.headers.get('content-length') || 0) > 8192) return jsonResponse(413, { detail: 'Request too large' });
  let token = null;
  try { const body = JSON.parse((await request.text()).slice(0, 8192)); token = body && body.token; } catch (e) { /* not JSON */ }
  if (typeof token !== 'string' || !token || token.length > 4096) return jsonResponse(400, { detail: 'Missing human-check token' });
  const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token });
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) form.set('remoteip', ip);
  let result = null;
  try {
    const r = await deps.fetch(SITEVERIFY, { method: 'POST', body: form, signal: AbortSignal.timeout(deps.timeout) });
    result = await r.json();
  } catch (e) {
    return jsonResponse(502, { detail: 'The human check could not be verified, try again' });
  }
  const hostOk = env.ENV === 'dev' || (result && result.hostname === SITE_HOST);
  if (!result || result.success !== true || !hostOk || result.action !== 'scan') return jsonResponse(403, { detail: 'Human check failed' });
  const value = await makeSession(env.SESSION_HMAC_SECRET, now() + SESSION_TTL);
  return jsonResponse(200, { ok: true, session: true }, { 'set-cookie': sessionCookie(value) });
}

// --- Proxy ---
export function publicMeta(headers) {
  const out = {};
  for (const k of META_KEYS) {
    const v = headers.get(k);
    if (v) out[k] = v.slice(0, k === 'content-security-policy' ? 300 : 180);
  }
  return out;
}
const asciiJson = value => JSON.stringify(value).replace(/[\u007f-￿]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
function typeAllowed(type, htmlOk) {
  const t = String(type || '').split(';')[0].trim().toLowerCase();
  return !t || ASSET_TYPE.test(t) || (htmlOk && HTML_TYPE.test(t));
}
function cacheKey(target, base) {
  const u = new URL(target.href);
  u.hash = '';
  const drop = [...u.searchParams.keys()].filter(k => TRACKING.test(k));
  for (const k of drop) u.searchParams.delete(k);
  return new Request(new URL('/__proxy-cache/' + encodeURIComponent(u.href), base).href);
}
function capped(body, limit) {
  let seen = 0;
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      seen += chunk.byteLength;
      if (seen > limit) controller.error(new Error('Response is larger than the limit'));
      else controller.enqueue(chunk);
    }
  }));
}
function download(body, upstream) {
  const headers = new Headers({ 'content-type': 'application/octet-stream', 'content-disposition': 'attachment', 'content-security-policy': CSP,
    'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
  const up = upstream instanceof Headers ? upstream : new Headers(upstream);
  for (const k of UPSTREAM_KEYS) { const v = up.get(k); if (v != null) headers.set(k, v); }
  return new Response(body, { status: 200, headers });
}

async function fetchTarget(request, ctx, deps) {
  const query = new URL(request.url).searchParams;
  const target = assertPublic(query.get('url'));
  const kind = (request.headers.get('x-mirror-kind') || 'asset').toLowerCase();
  const isPage = kind === 'page', htmlOk = isPage || kind === 'data';
  const partRaw = query.get('part');
  let part = null;
  if (partRaw != null) {
    if (!/^\d{1,3}$/.test(partRaw) || +partRaw * PART_BYTES >= MAX_BYTES) throw httpError(400, 'Invalid part');
    if (isPage) throw httpError(413, 'Pages are not fetched in parts');
    part = +partRaw;
  }
  const limit = isPage ? deps.limitPage : deps.limitAsset;
  const key = !isPage && part == null && deps.cache ? cacheKey(target, request.url) : null;
  if (key) {
    const hit = await Promise.resolve(deps.cache.match(key)).catch(() => null);
    if (hit) {
      if (!typeAllowed(hit.headers.get('x-upstream-type'), htmlOk)) { cancel(hit); throw httpError(415, 'This file type is not fetched'); }
      return download(hit.body, hit.headers);
    }
  }

  const signal = AbortSignal.timeout(deps.timeout);
  const headers = { 'user-agent': UA, accept: '*/*', 'accept-language': 'en-US,en;q=0.9' };
  if (part != null) headers.range = 'bytes=' + part * PART_BYTES + '-' + ((part + 1) * PART_BYTES - 1);
  const hops = [];
  let url = target, res;
  url.hash = '';
  for (;;) {
    try {
      res = await deps.fetch(url.href, { method: 'GET', headers, redirect: 'manual', signal });
    } catch (e) {
      throw (e && e.name === 'TimeoutError') || signal.aborted ? httpError(504, 'The site took too long to answer') : httpError(502, 'The site could not be reached');
    }
    const location = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null;
    if (!location) break;
    cancel(res);
    if (hops.length >= MAX_HOPS) throw httpError(502, 'Too many redirects');
    hops.push(url.href);
    let next;
    try { next = new URL(location, url); } catch (e) { throw httpError(502, 'Bad redirect'); }
    url = assertPublic(next.href);
    url.hash = '';
  }

  const status = res.status, type = res.headers.get('content-type') || '';
  const length = res.headers.get('content-length');
  const known = length != null && /^\d+$/.test(length) && !res.headers.get('content-encoding');
  const up = {};
  if (part != null) {
    if (status !== 206) { cancel(res); throw httpError(413, 'This server does not send files in parts'); }
    const m = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec(res.headers.get('content-range') || '');
    if (!m || +m[1] !== part * PART_BYTES) { cancel(res); throw httpError(502, 'Bad partial response'); }
    if (+m[3] > MAX_BYTES) { cancel(res); throw httpError(413, 'The file is larger than 100 MB'); }
    up['x-total-length'] = m[3];
    up['x-part-count'] = String(Math.ceil(+m[3] / PART_BYTES));
  }
  if (status >= 200 && status < 300 && !typeAllowed(type, htmlOk)) { cancel(res); throw httpError(415, 'This file type is not fetched'); }
  if (known && +length > limit) { cancel(res); throw httpError(413, 'The file is too large'); }

  const meta = publicMeta(res.headers);
  if (hops.length) meta.redirects = hops.map(h => h.slice(0, 180));
  Object.assign(up, { 'x-upstream-status': String(status), 'x-upstream-type': type.slice(0, 200), 'x-final-url': url.href, 'x-upstream-meta': asciiJson(meta) });
  let body = res.body ? (known ? res.body : capped(res.body, limit)) : null;
  if (key && body && status === 200 && known && +length <= PART_BYTES) {
    const [mine, stored] = body.tee();
    body = mine;
    const cached = new Headers(up);
    cached.set('content-type', 'application/octet-stream');
    cached.set('content-length', length);
    cached.set('cache-control', 'public, max-age=' + CACHE_TTL);
    const put = Promise.resolve(deps.cache.put(key, new Response(stored, { headers: cached }))).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(put);
  }
  return download(body, up);
}

export async function proxy(request, env, ctx, deps) {
  deps = withDefaults(deps);
  if (request.method !== 'GET') return jsonResponse(405, { detail: 'Method not allowed' }, { allow: 'GET' });
  if (!isSameOrigin(request, env)) return jsonResponse(403, { detail: 'Forbidden' });
  if (!(await allow(request, env))) return jsonResponse(429, { detail: 'Too many requests, wait a few seconds' }, { 'retry-after': '10' });
  let renew = null;
  if (sessionEnforced(env)) {
    const s = await readSession(request, env.SESSION_HMAC_SECRET);
    if (!s) return jsonResponse(401, { detail: 'Session expired' });
    if (s.exp - now() < RENEW_UNDER) renew = sessionCookie(await makeSession(env.SESSION_HMAC_SECRET, now() + SESSION_TTL));
  }
  try {
    const res = await fetchTarget(request, ctx, deps);
    if (renew) res.headers.append('set-cookie', renew);
    return res;
  } catch (e) {
    const status = e && e.status ? e.status : 502;
    return jsonResponse(status, { detail: e && e.status ? e.message : 'The site could not be reached' });
  }
}

export function status(env) {
  return { enabled: true, maxBytes: PART_BYTES, maxTotalBytes: MAX_BYTES, parts: true, mode: 'same-origin-proxy',
    session: sessionEnforced(env), turnstileSiteKey: (env && env.TURNSTILE_SITE_KEY) || null };
}

function withDefaults(deps) {
  const d = deps || {};
  return {
    fetch: d.fetch || ((url, init) => fetch(url, init)),
    cache: d.cache === undefined ? null : d.cache,
    limitPage: d.limitPage || PAGE_BYTES,
    limitAsset: d.limitAsset || PART_BYTES,
    timeout: d.timeout || TIMEOUT_MS
  };
}

export async function route(request, env, ctx, deps) {
  const { pathname } = new URL(request.url);
  if (pathname === '/api/proxy/status') {
    return request.method === 'GET' || request.method === 'HEAD' ? jsonResponse(200, status(env)) : jsonResponse(405, { detail: 'Method not allowed' }, { allow: 'GET' });
  }
  if (pathname === '/api/session') {
    return request.method === 'POST' ? session(request, env, ctx, deps) : jsonResponse(405, { detail: 'Method not allowed' }, { allow: 'POST' });
  }
  if (pathname === '/api/proxy') return proxy(request, env, ctx, deps);
  return jsonResponse(404, { detail: 'Not found' });
}

export default {
  fetch(request, env, ctx) {
    return route(request, env, ctx, { cache: typeof caches !== 'undefined' && caches.default ? caches.default : null });
  }
};
