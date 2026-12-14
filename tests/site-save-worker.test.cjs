const test = require('node:test'), assert = require('node:assert/strict');
const path = require('node:path'), { pathToFileURL } = require('node:url');

let mod;
const load = async () => mod || (mod = await import(pathToFileURL(path.join(__dirname, '../cloudflare/site-save/src/proxy.js')).href));

const SITE = 'https://save.pincodeit.com';
const same = { 'sec-fetch-site': 'same-origin', referer: SITE + '/' };
const asPage = { ...same, 'x-mirror-kind': 'page' };
const req = (url, headers, extra) => new Request(SITE + '/api/proxy?url=' + encodeURIComponent(url) + (extra || ''), { headers: headers || same });
const env = more => Object.assign({ ENV: 'production', TURNSTILE_SITE_KEY: '', PROXY_LIMIT: { limit: async () => ({ success: true }) } }, more);
const ctx = () => { const waits = []; return { waits, waitUntil: p => waits.push(p) }; };
function stub(respond) {
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url: String(url), init: init || {} }); return respond ? respond(String(url), init || {}, calls.length) : new Response('ok', { headers: { 'content-type': 'text/plain' } }); };
  return { calls, fetch };
}
const run = async (request, e, deps) => (await load()).route(request, e || env(), ctx(), Object.assign({ cache: null }, deps));
const json = async r => JSON.parse(await r.text());
const slow = n => new ReadableStream({ start(c) { c.enqueue(new Uint8Array(n)); c.close(); } });

test('status', async () => {
  const r = await run(new Request(SITE + '/api/proxy/status'), env(), stub());
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(await json(r), { enabled: true, maxBytes: 4194304, maxTotalBytes: 104857600, parts: true, mode: 'same-origin-proxy', session: false, turnstileSiteKey: null });
  const on = await run(new Request(SITE + '/api/proxy/status'), env({ TURNSTILE_SECRET_KEY: 's', SESSION_HMAC_SECRET: 'h', TURNSTILE_SITE_KEY: 'k' }), stub());
  const body = await json(on);
  assert.equal(body.session, true);
  assert.equal(body.turnstileSiteKey, 'k');
});

test('only allowed origins', async () => {
  const cases = [
    [{}, 403], [{ 'sec-fetch-site': 'cross-site', referer: SITE + '/' }, 403], [{ 'sec-fetch-site': 'same-origin', referer: SITE + '/x' }, 200],
    [{ 'sec-fetch-site': 'same-origin' }, 403], [{ origin: SITE }, 200], [{ origin: 'https://evil.example' }, 403],
    [{ referer: 'https://evil.example/' }, 403], [{ origin: 'http://localhost:8787' }, 403], [{ origin: SITE, 'sec-fetch-site': 'same-site' }, 403]
  ];
  for (const [headers, want] of cases) {
    const s = stub();
    const r = await run(req('https://example.com/a.css', headers), env(), s);
    assert.equal(r.status, want, JSON.stringify(headers));
    if (want === 403) { assert.equal((await json(r)).detail, 'Forbidden'); assert.equal(s.calls.length, 0); }
  }
  const dev = await run(req('https://example.com/a.css', { origin: 'http://localhost:8787' }), env({ ENV: 'dev' }), stub());
  assert.equal(dev.status, 200);
  const dev2 = await run(req('https://example.com/a.css', { referer: 'http://127.0.0.1:8787/' }), env({ ENV: 'dev' }), stub());
  assert.equal(dev2.status, 200);
});

test('blocked targets', async () => {
  const bad = ['http://localhost/', 'http://a.localhost/', 'http://localhost./', 'http://printer.local/', 'http://metadata.google.internal/', 'http://intranet/',
    'http://10.0.0.1/', 'http://192.168.1.1/', 'http://172.20.0.1/', 'http://100.64.0.1/', 'http://169.254.169.254/', 'http://198.18.0.1/', 'http://192.0.0.8/',
    'http://224.0.0.1/', 'http://240.0.0.1/', 'http://0.0.0.0/', 'http://2130706433/', 'http://0x7f.1/',
    'http://[::1]/', 'http://[::]/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:8.8.8.8]/', 'http://[::127.0.0.1]/', 'http://[64:ff9b::a00:1]/',
    'http://[fd00::1]/', 'http://[fe80::1]/', 'http://[ff02::1]/',
    'http://user:pass@example.com/', 'ftp://example.com/', 'http://example.com:8080/', 'https://example.com:8443/', 'javascript:alert(1)', 'not a url', ''];
  for (const url of bad) {
    const s = stub();
    const r = await run(req(url), env(), s);
    assert.equal(r.status, 400, url);
    assert.equal(s.calls.length, 0, url);
  }
  for (const url of ['http://example.com:80/', 'https://example.com:443/', 'https://172.32.0.1/', 'http://[2606:4700::1111]/', 'https://8.8.8.8/']) {
    const s = stub();
    const r = await run(req(url), env(), s);
    assert.equal(r.status, 200, url);
    assert.equal(s.calls.length, 1, url);
  }
});

test('redirect to a private host is refused', async () => {
  const s = stub(() => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } }));
  const r = await run(req('https://example.com/'), env(), s);
  assert.equal(r.status, 400);
  assert.equal(s.calls.length, 1);
});

test('redirects are followed up to five hops', async () => {
  const hops = n => stub((url, init, i) => (i <= n ? new Response(null, { status: 301, headers: { location: '/r' + i } }) : new Response('done', { headers: { 'content-type': 'text/html' } })));
  const ok = hops(5);
  const r = await run(req('https://example.com/', asPage), env(), ok);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-final-url'), 'https://example.com/r5');
  assert.deepEqual(JSON.parse(r.headers.get('x-upstream-meta')).redirects, ['https://example.com/', 'https://example.com/r1', 'https://example.com/r2', 'https://example.com/r3', 'https://example.com/r4']);
  assert.ok(ok.calls.every(c => c.init.redirect === 'manual'));
  const tooMany = await run(req('https://example.com/', asPage), env(), hops(6));
  assert.equal(tooMany.status, 502);
});

test('upstream error status is passed through', async () => {
  const r = await run(req('https://example.com/missing.png'), env(), stub(() => new Response('nope', { status: 404, headers: { 'content-type': 'text/html' } })));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-upstream-status'), '404');
});

test('success headers', async () => {
  const s = stub(() => new Response('body{}', { headers: { 'content-type': 'text/css', server: 'cloudflare', 'set-cookie': 'a=b', 'x-secret': 'no' } }));
  const r = await run(new Request(SITE + '/api/proxy?url=' + encodeURIComponent('https://example.com/a.css'), { headers: { ...same, cookie: 'ss=1', 'x-mirror-kind': 'css' } }), env(), s);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), 'body{}');
  assert.equal(r.headers.get('content-type'), 'application/octet-stream');
  assert.equal(r.headers.get('x-upstream-type'), 'text/css');
  assert.equal(r.headers.get('x-final-url'), 'https://example.com/a.css');
  assert.equal(r.headers.get('content-security-policy'), "default-src 'none'; sandbox");
  assert.equal(r.headers.get('content-disposition'), 'attachment');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('set-cookie'), null);
  const meta = JSON.parse(r.headers.get('x-upstream-meta'));
  assert.equal(meta.server, 'cloudflare');
  assert.equal(meta['x-secret'], undefined);
  const sent = new Headers(s.calls[0].init.headers);
  assert.equal(sent.get('cookie'), null);
  assert.ok(/Mozilla\/5\.0/.test(sent.get('user-agent')));
  assert.ok(s.calls[0].init.signal);
});

test('size caps', async () => {
  const big = (n, kind) => run(new Request(SITE + '/api/proxy?url=' + encodeURIComponent('https://example.com/x'), { headers: { ...same, 'x-mirror-kind': kind } }), env(),
    stub(() => new Response('x', { headers: { 'content-type': kind === 'page' ? 'text/html' : 'image/png', 'content-length': String(n) } })));
  assert.equal((await big(5000000, 'image')).status, 413);
  assert.equal((await big(3000000, 'page')).status, 413);
  assert.equal((await big(2000000, 'page')).status, 200);
  assert.equal((await big(4194304, 'image')).status, 200);
});

test('streams without length stop at the cap', async () => {
  const s = stub(() => new Response(slow(5000), { headers: { 'content-type': 'image/png' } }));
  const r = await run(req('https://example.com/a.png'), env(), Object.assign(s, { limitAsset: 1000 }));
  assert.equal(r.status, 200);
  await assert.rejects(r.arrayBuffer());
  const small = stub(() => new Response(slow(500), { headers: { 'content-type': 'image/png' } }));
  const ok = await run(req('https://example.com/a.png'), env(), Object.assign(small, { limitAsset: 1000 }));
  assert.equal((await ok.arrayBuffer()).byteLength, 500);
});

test('file types', async () => {
  const typed = (type, kind) => run(new Request(SITE + '/api/proxy?url=' + encodeURIComponent('https://example.com/x'), { headers: { ...same, 'x-mirror-kind': kind } }), env(),
    stub(() => new Response('x', { headers: { 'content-type': type } })));
  assert.equal((await typed('text/html; charset=utf-8', 'image')).status, 415);
  assert.equal((await typed('application/x-msdownload', 'file')).status, 415);
  assert.equal((await typed('text/html', 'page')).status, 200);
  assert.equal((await typed('text/html', 'data')).status, 200);
  for (const t of ['text/css', 'application/javascript', 'image/svg+xml', 'font/woff2', 'application/font-woff', 'application/json', 'video/mp4', 'application/wasm', 'application/pdf', ''])
    assert.equal((await typed(t, 'asset')).status, 200, t);
});

test('parts use upstream ranges', async () => {
  const part = (n, respond, kind) => {
    const s = stub(respond);
    return run(new Request(SITE + '/api/proxy?url=' + encodeURIComponent('https://example.com/v.mp4') + '&part=' + n, { headers: { ...same, 'x-mirror-kind': kind || 'media' } }), env(), s).then(r => ({ r, s }));
  };
  const { r, s } = await part(1, () => new Response('p', { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 4194304-8388607/10000000' } }));
  assert.equal(r.status, 200);
  assert.equal(new Headers(s.calls[0].init.headers).get('range'), 'bytes=4194304-8388607');
  assert.equal(r.headers.get('x-total-length'), '10000000');
  assert.equal(r.headers.get('x-part-count'), '3');
  assert.equal((await part(0, () => new Response('all', { headers: { 'content-type': 'video/mp4' } }))).r.status, 413);
  assert.equal((await part(0, () => new Response('p', { status: 206, headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-4194303/200000000' } }))).r.status, 413);
  assert.equal((await part(0, () => new Response('p'), 'page')).r.status, 413);
  assert.equal((await part('x', () => new Response('p'))).r.status, 400);
  assert.equal((await part(25, () => new Response('p'))).r.status, 400);
});

test('rate limited', async () => {
  const r = await run(req('https://example.com/'), env({ PROXY_LIMIT: { limit: async () => ({ success: false }) } }), stub());
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '10');
});

test('methods and paths', async () => {
  assert.equal((await run(new Request(SITE + '/api/proxy?url=https://example.com/', { method: 'POST', headers: { origin: SITE } }), env(), stub())).status, 405);
  assert.equal((await run(new Request(SITE + '/api/session', { headers: same }), env(), stub())).status, 405);
  const r = await run(new Request(SITE + '/anything'), env(), stub());
  assert.equal(r.status, 404);
  assert.deepEqual(await json(r), { detail: 'Not found' });
});

test('timeouts and unreachable hosts', async () => {
  const hang = stub((url, init) => new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason))));
  const keepAlive = setInterval(() => {}, 20); // Node's AbortSignal.timeout timer does not hold the event loop open
  try { assert.equal((await run(req('https://example.com/'), env(), Object.assign(hang, { timeout: 50 }))).status, 504); } finally { clearInterval(keepAlive); }
  const down = stub(() => { throw new TypeError('fetch failed'); });
  assert.equal((await run(req('https://example.com/'), env(), down)).status, 502);
});

test('upstream meta is ASCII and cut', async () => {
  const W = await load();
  const meta = W.publicMeta(new Headers({ server: 'café', 'x-powered-by': 'x'.repeat(400), 'content-security-policy': 'y'.repeat(400), 'x-other': 'no' }));
  assert.equal(meta.server, 'café');
  assert.equal(meta['x-powered-by'].length, 180);
  assert.equal(meta['content-security-policy'].length, 300);
  assert.equal(meta['x-other'], undefined);
  const r = await run(req('https://example.com/', asPage), env(), stub(() => new Response('x', { headers: { 'content-type': 'text/html', server: 'café' } })));
  const raw = r.headers.get('x-upstream-meta');
  assert.ok(/^[\x20-\x7e]*$/.test(raw), raw);
  assert.equal(JSON.parse(raw).server, 'café');
});

test('session is optional until configured', async () => {
  const r = await run(new Request(SITE + '/api/session', { method: 'POST', headers: { origin: SITE, 'content-type': 'application/json' }, body: '{"token":"t"}' }), env(), stub());
  assert.equal(r.status, 200);
  assert.deepEqual(await json(r), { ok: true, session: false });
  assert.equal((await run(req('https://example.com/'), env(), stub())).status, 200);
});

test('turnstile session gates the proxy', async () => {
  const W = await load();
  const secured = env({ TURNSTILE_SECRET_KEY: 's3cret', SESSION_HMAC_SECRET: 'hmac-key', TURNSTILE_SITE_KEY: 'site-key' });
  const verify = (answer, seen) => stub((url, init) => {
    if (url.startsWith('https://challenges.cloudflare.com/turnstile/v0/siteverify')) { if (seen) seen.push(init); return new Response(JSON.stringify(answer), { headers: { 'content-type': 'application/json' } }); }
    return new Response('ok', { headers: { 'content-type': 'text/plain' } });
  });
  const open = (answer, e, headers, body, seen) => run(new Request(SITE + '/api/session', { method: 'POST',
    headers: Object.assign({ origin: SITE, 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.9' }, headers), body: body == null ? '{"token":"tok"}' : body }), e || secured, verify(answer, seen));
  const good = { success: true, hostname: 'save.pincodeit.com', action: 'scan' };

  assert.equal((await run(req('https://example.com/'), secured, stub())).status, 401);
  const seen = [];
  const r = await open(good, secured, {}, null, seen);
  assert.equal(r.status, 200);
  const form = new URLSearchParams(await new Response(seen[0].body).text());
  assert.equal(form.get('secret'), 's3cret');
  assert.equal(form.get('response'), 'tok');
  assert.equal(form.get('remoteip'), '203.0.113.9');
  const cookie = r.headers.get('set-cookie');
  assert.match(cookie, /^ss_session=\d+\.[\w-]+\.[\w-]+; Path=\/api; HttpOnly; Secure; SameSite=Strict; Max-Age=900$/);
  const value = cookie.split(';')[0];
  const withCookie = c => new Request(SITE + '/api/proxy?url=' + encodeURIComponent('https://example.com/'), { headers: { ...same, cookie: 'theme=1; ' + c } });
  const passed = await run(withCookie(value), secured, stub());
  assert.equal(passed.status, 200);
  assert.equal(passed.headers.get('set-cookie'), null, 'fresh cookie is not renewed');

  for (const bad of [{ ...good, hostname: 'evil.com' }, { ...good, action: 'login' }, { ...good, success: false }]) assert.equal((await open(bad)).status, 403, JSON.stringify(bad));
  assert.equal((await open({ ...good, hostname: 'localhost' }, Object.assign({}, secured, { ENV: 'dev' }))).status, 200);
  assert.equal((await open(good, secured, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await open(good, secured, {}, 'not json')).status, 400);
  assert.equal((await open(good, secured, {}, '{}')).status, 400);

  const tampered = value.replace(/.$/, c => (c === 'A' ? 'B' : 'A'));
  assert.equal((await run(withCookie(tampered), secured, stub())).status, 401);
  const now = Math.floor(Date.now() / 1000);
  assert.equal((await run(withCookie('ss_session=' + await W.makeSession('hmac-key', now - 5)), secured, stub())).status, 401);
  assert.equal((await run(withCookie('ss_session=' + await W.makeSession('other-key', now + 600)), secured, stub())).status, 401);
  const renewed = await run(withCookie('ss_session=' + await W.makeSession('hmac-key', now + 100)), secured, stub());
  assert.equal(renewed.status, 200);
  assert.match(renewed.headers.get('set-cookie') || '', /^ss_session=\d+\./);

  const down = stub(() => { throw new TypeError('fetch failed'); });
  const r502 = await run(new Request(SITE + '/api/session', { method: 'POST', headers: { origin: SITE }, body: '{"token":"t"}' }), secured, down);
  assert.equal(r502.status, 502);
});

test('assets are cached by normalized target', async () => {
  const store = new Map();
  const cache = { match: async k => { const hit = store.get(k.url); return hit ? hit.clone() : undefined; }, put: async (k, res) => { store.set(k.url, new Response(await res.arrayBuffer(), res)); } };
  const fetches = stub(() => new Response('PNGDATA', { headers: { 'content-type': 'image/png', 'content-length': '7' } }));
  const go = async (url, kind) => {
    const c = ctx();
    const r = await (await load()).route(new Request(SITE + '/api/proxy?url=' + encodeURIComponent(url), { headers: { ...same, 'x-mirror-kind': kind } }), env(), c, { fetch: fetches.fetch, cache });
    await Promise.all(c.waits);
    return r;
  };
  const first = await go('https://Example.com:443/a.png?utm_source=x&id=1#top', 'image');
  assert.equal(await first.text(), 'PNGDATA');
  assert.equal(store.size, 1);
  assert.ok(![...store.keys()][0].includes('utm_source'));
  const second = await go('https://example.com/a.png?id=1&gclid=abc', 'image');
  assert.equal(second.status, 200);
  assert.equal(await second.text(), 'PNGDATA');
  assert.equal(second.headers.get('cache-control'), 'no-store');
  assert.equal(second.headers.get('x-upstream-type'), 'image/png');
  assert.equal(fetches.calls.length, 1, 'second request came from the cache');
  await go('https://example.com/page', 'page');
  assert.equal(store.size, 1, 'pages are not cached');

  const html = stub(() => new Response('<p>', { headers: { 'content-type': 'text/html', 'content-length': '3' } }));
  const c = ctx();
  await (await load()).route(new Request(SITE + '/api/proxy?url=' + encodeURIComponent('https://example.com/h'), { headers: { ...same, 'x-mirror-kind': 'data' } }), env(), c, { fetch: html.fetch, cache });
  await Promise.all(c.waits);
  const asImage = await (await load()).route(new Request(SITE + '/api/proxy?url=' + encodeURIComponent('https://example.com/h'), { headers: { ...same, 'x-mirror-kind': 'image' } }), env(), ctx(), { fetch: html.fetch, cache });
  assert.equal(asImage.status, 415, 'a cached HTML body is still refused as an image');
});

test('the entry module exports only the Worker handler', async () => {
  // workerd treats every named export of the main module as an entrypoint and refuses constants.
  const entry = await import(pathToFileURL(path.join(__dirname, '../cloudflare/site-save/src/worker.js')).href);
  assert.deepEqual(Object.keys(entry), ['default']);
  assert.equal(typeof entry.default.fetch, 'function');
  const r = await entry.default.fetch(new Request(SITE + '/api/proxy/status'), env(), ctx());
  assert.equal(r.status, 200);
});
