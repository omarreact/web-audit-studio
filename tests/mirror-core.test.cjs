const test = require('node:test'), assert = require('node:assert/strict');
const { _internals: m, VERSION } = require('../assets/mirror-core.js');

test('css url() parsing keeps parentheses inside quotes and handles @import', () => {
  const css = 'a{background:url("bg%20(1).webp")} b{background:url(y.png)} @import "z.css"; c{src:url( \'f.woff2\' ) format("woff2")} d{background:url(data:image/png;base64,AA)}';
  assert.deepEqual(m.cssRefs(css), ['bg%20(1).webp', 'y.png', 'z.css', 'f.woff2', 'data:image/png;base64,AA']);
  assert.equal(m.mapCss('a{background:url("x (1).png")}', u => 'images/' + u), 'a{background:url("images/x (1).png")}');
  assert.equal(m.mapCss('@import "a.css";', u => 'css/' + u), '@import "css/a.css";');
  assert.equal(m.mapCss('a{b:url(keep.png)}', () => null), 'a{b:url(keep.png)}');
});

test('srcset candidates are all mapped with descriptors preserved', () => {
  assert.equal(m.mapSrcset('a.jpg 500w, https://cdn.x/b.jpg 800w', u => 'images/' + u.split('/').pop()), 'images/a.jpg 500w, images/b.jpg 800w');
  assert.deepEqual(m.parseSrcset('x.png 1x,y.png 2x').map(c => c.url), ['x.png', 'y.png']);
});

test('WebFont.load google families become the URLs webfont.js requests', () => {
  const urls = m.webFontUrls('WebFont.load({  google: {    families: ["Plus Jakarta Sans:200,300,400","Inter:400"]  }});');
  assert.ok(urls.includes('https://fonts.googleapis.com/css?family=Plus+Jakarta+Sans:200,300,400%7CInter:400'));
  assert.ok(urls.includes('https://fonts.googleapis.com/css?family=Plus+Jakarta+Sans:200,300,400|Inter:400'));
});

test('absolute asset URLs are found in script text, including IP hosts', () => {
  const found = m.absUrlsInText("a='https://cdn.prod.website-files.com/6a/x.json'; b=\"//127.0.0.1:8772/css/d.css\"; c='https://example.com/page'");
  assert.deepEqual(found, ['https://cdn.prod.website-files.com/6a/x.json', '//127.0.0.1:8772/css/d.css']);
});

test('robots rules: longest match wins, allow beats disallow on ties', () => {
  const allowed = m.robotsRules('User-agent: *\nDisallow: /private\nAllow: /private/ok\nDisallow: /*.pdf$');
  assert.equal(allowed('/'), true);
  assert.equal(allowed('/private/x'), false);
  assert.equal(allowed('/private/ok/page'), true);
  assert.equal(allowed('/doc.pdf'), false);
  assert.equal(m.robotsRules('User-agent: other\nDisallow: /')('/'), true);
});

test('url keys and relative paths', () => {
  assert.equal(m.key('/a#b', 'https://x.com/p/q'), 'https://x.com/a');
  assert.equal(m.key('javascript:alert(1)', 'https://x.com/'), null);
  assert.equal(m.key('https://u:p@x.com/', undefined), null);
  assert.equal(m.relPath('css/a.css', 'fonts/b.woff2'), '../fonts/b.woff2');
  assert.equal(m.relPath('css/a.css', 'css/c.css'), 'c.css');
  assert.equal(m.relPath('index.html', 'images/x.png'), 'images/x.png');
  assert.equal(m.kindOf('https://fonts.googleapis.com/css?family=A', 'text/css'), 'css');
  assert.equal(m.kindOf('https://x.com/a.json', ''), 'data');
  assert.ok(VERSION);
});

test('root-relative and Next.js chunk paths are found in script text, including JSON-escaped payloads', () => {
  const text = 'self.__next_f.push([1,"2:I[\\"/_next/static/chunks/a-1.js\\",\\"/_next/static/media/x.svg\\"]"]); u="//cdn.x/y.js"; v="/api/thing"; w=["static/chunks/b.js","static/css/c.css"]';
  assert.deepEqual(m.rootRelUrlsInText(text), ['/_next/static/chunks/a-1.js', '/_next/static/media/x.svg', '/_next/static/chunks/b.js', '/_next/static/css/c.css']);
});

test('proxy transport joins parts when a file is larger than one response', async () => {
  const { proxyTransport } = require('../assets/mirror-core.js');
  const body = new Uint8Array(2500).map((_, i) => i % 251), size = 1000, seen = [];
  const headers = h => ({ get: n => h[n.toLowerCase()] ?? null });
  global.fetch = async url => {
    const part = /[?&]part=(\d+)/.exec(url);
    seen.push(part ? +part[1] : 'whole');
    if (!part) return { ok: false, status: 413, headers: headers({}), json: async () => ({ detail: 'File is larger than the server download limit' }) };
    const i = +part[1], slice = body.slice(i * size, (i + 1) * size);
    return { ok: true, status: 200, arrayBuffer: async () => slice.buffer,
      headers: headers({ 'x-upstream-status': '200', 'x-upstream-type': 'image/png', 'x-final-url': 'https://x.com/a.png', 'x-total-length': '2500', 'x-part-count': '3', 'content-length': String(slice.length) }) };
  };
  try {
    const r = await proxyTransport('api/proxy', size, 10000)('https://x.com/a.png', {});
    assert.deepEqual(seen, ['whole', 0, 1, 2]);
    assert.equal(r.type, 'image/png');
    assert.deepEqual(Array.from(r.bytes), Array.from(body));
    await assert.rejects(proxyTransport('api/proxy', size, 2000)('https://x.com/a.png', {}), /larger than the per-file limit/);
    await assert.rejects(proxyTransport('api/proxy', size)('https://x.com/a.png', {}), /larger than the server download limit/);
  } finally { delete global.fetch; }
});

const okResponse = (h, bytes) => {
  const headers = { 'x-upstream-status': '200', 'x-upstream-type': 'text/css', 'x-final-url': 'https://x.com/a.css', ...h };
  return { ok: true, status: 200, headers: { get: n => headers[n.toLowerCase()] ?? null }, arrayBuffer: async () => (bytes || new Uint8Array([97])).buffer };
};
const errResponse = (status, h) => ({ ok: false, status, headers: { get: n => (h || {})[n.toLowerCase()] ?? null }, json: async () => ({ detail: 'HTTP ' + status }) });

test('proxy transport returns upstream meta', async () => {
  const { proxyTransport } = require('../assets/mirror-core.js');
  try {
    global.fetch = async () => okResponse({ 'x-upstream-meta': '{"server":"cloudflare","redirects":["https://x.com/"]}' });
    const r = await proxyTransport('api/proxy', 1000)('https://x.com/a.css', {});
    assert.deepEqual(r.meta, { server: 'cloudflare', redirects: ['https://x.com/'] });
    global.fetch = async () => okResponse({ 'x-upstream-meta': 'not-json' });
    assert.equal((await proxyTransport('api/proxy', 1000)('https://x.com/a.css', {})).meta, null);
    global.fetch = async () => okResponse({});
    assert.equal((await proxyTransport('api/proxy', 1000)('https://x.com/a.css', {})).meta, null);
  } finally { delete global.fetch; }
});

test('proxy transport retries once after 429', async () => {
  const { proxyTransport } = require('../assets/mirror-core.js');
  let calls = 0;
  try {
    global.fetch = async () => (++calls === 1 ? errResponse(429, { 'retry-after': '0' }) : okResponse({}));
    const r = await proxyTransport('api/proxy', 1000)('https://x.com/a.css', {});
    assert.equal(r.ok, true);
    assert.equal(calls, 2);
    calls = 0;
    global.fetch = async () => { calls++; return errResponse(429, { 'retry-after': '0' }); };
    await assert.rejects(proxyTransport('api/proxy', 1000)('https://x.com/a.css', {}), e => e.status === 429);
    assert.equal(calls, 2);
  } finally { delete global.fetch; }
});

test('proxy transport refreshes the session once after 401', async () => {
  const { proxyTransport } = require('../assets/mirror-core.js');
  let calls = 0, refreshed = 0;
  try {
    global.fetch = async () => (++calls === 1 ? errResponse(401) : okResponse({}));
    const r = await proxyTransport('api/proxy', 1000, 0, { onUnauthorized: async () => { refreshed++; } })('https://x.com/a.css', {});
    assert.equal(r.ok, true);
    assert.deepEqual([calls, refreshed], [2, 1]);
    calls = 0; refreshed = 0;
    global.fetch = async () => { calls++; return errResponse(401); };
    await assert.rejects(proxyTransport('api/proxy', 1000, 0, { onUnauthorized: async () => { refreshed++; } })('https://x.com/a.css', {}), e => e.status === 401);
    assert.deepEqual([calls, refreshed], [2, 1]);
    calls = 0;
    await assert.rejects(proxyTransport('api/proxy', 1000)('https://x.com/a.css', {}), e => e.status === 401);
    assert.equal(calls, 1);
  } finally { delete global.fetch; }
});
