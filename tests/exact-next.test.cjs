const test = require('node:test'), assert = require('node:assert/strict');
const ExactNext = require('../assets/exact-next.js');

test('isNextHtml recognises Next.js markers and rejects other sites', () => {
  assert.equal(ExactNext.isNextHtml('<script src="/_next/static/chunks/a.js"></script>'), true);
  assert.equal(ExactNext.isNextHtml('<script id="__NEXT_DATA__" type="application/json">{}</script>'), true);
  assert.equal(ExactNext.isNextHtml('<script>self.__next_f.push([1,"x"])</script>'), true);
  assert.equal(ExactNext.isNextHtml('<html><body>wp-content</body></html>'), false);
});

test('fileFor maps pages to folder index files with or without trailing slash', () => {
  const used = new Set();
  assert.equal(ExactNext.fileFor('https://x.com/', 'text/html', used), 'index.html');
  assert.equal(ExactNext.fileFor('https://x.com/about', 'text/html', new Set()), 'about/index.html');
  assert.equal(ExactNext.fileFor('https://x.com/about/', 'text/html', new Set()), 'about/index.html');
});

test('fileFor keeps the original asset path', () => {
  assert.equal(ExactNext.fileFor('https://x.com/_next/static/chunks/a-1.js', 'text/javascript', new Set()), '_next/static/chunks/a-1.js');
});

test('fileFor stores query URLs under _q with a stable per-query name', () => {
  const a = ExactNext.fileFor('https://x.com/_next/image?url=%2Fa.png&w=640&q=75', 'image/webp', new Set());
  const b = ExactNext.fileFor('https://x.com/_next/image?url=%2Fa.png&w=640&q=75', 'image/webp', new Set());
  const c = ExactNext.fileFor('https://x.com/_next/image?url=%2Fa.png&w=1280&q=75', 'image/webp', new Set());
  assert.match(a, /^_q\/[0-9a-z]+\.webp$/);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('fileFor never escapes site/ through dot segments', () => {
  for (const u of ['https://x.com/../../etc/passwd', 'https://x.com/%2e%2e/%2e%2e/x.js', 'https://x.com/a/%2e%2e%2fb.js']) {
    const f = ExactNext.fileFor(u, 'text/plain', new Set());
    assert.ok(!f.split('/').includes('..'), f);
    assert.ok(!f.startsWith('/'), f);
    assert.ok(f.length > 0);
  }
});

test('fileFor avoids collisions with already used paths', () => {
  const used = new Set();
  const first = ExactNext.fileFor('https://x.com/a.js', 'text/javascript', used);
  const second = ExactNext.fileFor('https://x.com/A.js', 'text/javascript', used);
  assert.notEqual(first.toLowerCase(), second.toLowerCase());
});

test('manifestKey is pathname plus search without the hash', () => {
  assert.equal(ExactNext.manifestKey('https://x.com/a/b?c=1#h'), '/a/b?c=1');
  assert.equal(ExactNext.manifestKey('https://x.com'), '/');
});

// ---------- Task 2: crawl engine ----------
globalThis.SiteMirror = require('../assets/mirror-core.js');
const fx = require('./fixtures/exact-next/site.cjs');
const byPath = result => new Map(result.files.map(f => [f.path, f.data]));
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

test('run saves pages, chunks, css, fonts and discovered lazy chunks', async () => {
  const result = await ExactNext.create({ fetch: fx.transportFor(fx.makeSite()) }).run('https://fixture.example/');
  const files = byPath(result);
  for (const p of ['site/index.html', 'site/about/index.html', 'site/_next/static/chunks/main.js', 'site/_next/static/chunks/lazy.js',
    'site/_next/static/css/app.css', 'site/_next/static/media/f.woff2', 'manifest.json', 'EXPORT_REPORT.json']) {
    assert.ok(files.has(p), 'missing ' + p);
  }
});

test('saved bytes are identical to the original responses, html and binaries alike', async () => {
  const site = fx.makeSite();
  const files = byPath(await ExactNext.create({ fetch: fx.transportFor(site) }).run('https://fixture.example/'));
  assert.ok(same(files.get('site/index.html'), site.get('https://fixture.example/').bytes));
  assert.ok(same(files.get('site/_next/static/media/f.woff2'), fx.WOFF2));
  assert.match(Buffer.from(files.get('site/index.html')).toString(), /integrity="sha256-abc" crossorigin="anonymous"/);
  assert.match(Buffer.from(files.get('site/index.html')).toString(), /href="\/_next\/static\/css\/app\.css"/);
});

test('manifest maps path+query keys, trailing-slash aliases and _q files', async () => {
  const files = byPath(await ExactNext.create({ fetch: fx.transportFor(fx.makeSite()) }).run('https://fixture.example/'));
  const manifest = JSON.parse(Buffer.from(files.get('manifest.json')).toString());
  assert.equal(manifest.version, 1);
  assert.equal(manifest.origin, 'https://fixture.example');
  for (const k of ['/', '/about', '/about/']) assert.ok(manifest.entries[k], k);
  assert.equal(manifest.entries['/about'].file, manifest.entries['/about/'].file);
  const image = manifest.entries['/_next/image?url=%2Flogo.png&w=64&q=75'];
  assert.ok(image && image.file.startsWith('_q/'));
  assert.ok(files.has('site/' + image.file));
  assert.equal(image.type, 'image/webp');
});

test('third-party hosts are reported but never fetched', async () => {
  const log = [];
  const result = await ExactNext.create({ fetch: fx.transportFor(fx.makeSite(), log) }).run('https://fixture.example/');
  assert.ok(!log.some(u => u.includes('cdn.other.com')));
  assert.ok(result.report.externalAssets.includes('https://cdn.other.com/x.js'));
});

test('a non-Next.js address is rejected with a clear error', async () => {
  await assert.rejects(ExactNext.create({ fetch: fx.transportFor(fx.makePlainSite()) }).run('https://fixture.example/'),
    { message: 'This address is not a Next.js site.' });
});

test('an aborted run rejects with AbortError', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(ExactNext.create({ fetch: fx.transportFor(fx.makeSite()) }).run('https://fixture.example/', { signal: controller.signal }),
    { name: 'AbortError' });
});

test('a missing asset is listed in report.failed and the run still finishes; pages-router data probes stay quiet', async () => {
  const result = await ExactNext.create({ fetch: fx.transportFor(fx.makeSite()) }).run('https://fixture.example/');
  const failed = result.report.failed.map(f => f.url);
  assert.ok(failed.includes('https://fixture.example/_next/static/chunks/missing.js'));
  assert.ok(!failed.some(u => u.includes('/_next/data/')));
  assert.equal(result.report.mode, 'exact-next');
  assert.equal(result.report.totals.pages, 2);
});

test('progress reports phases with counts', async () => {
  const seen = [];
  await ExactNext.create({ fetch: fx.transportFor(fx.makeSite()) }).run('https://fixture.example/', { onProgress: p => seen.push(p) });
  assert.ok(seen.some(p => p.phase === 'pages') && seen.some(p => p.phase === 'assets') && seen.some(p => p.phase === 'packing'));
  assert.ok(seen.every(p => typeof p.pages === 'number' && typeof p.bytes === 'number'));
});

// ---------- Task 3: replay server ----------
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { spawn } = require('node:child_process');

function rawGet(base, rawPath) {
  return new Promise((resolve, reject) => {
    const u = new URL(base);
    http.get({ host: u.hostname, port: u.port, path: rawPath }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

async function withServer(result, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'exact-next-'));
  for (const f of result.files) {
    const target = path.join(dir, f.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.data);
  }
  const child = spawn(process.execPath, ['serve.mjs'], { cwd: dir, env: Object.assign({}, process.env, { PORT: '0' }) });
  try {
    const base = await new Promise((resolve, reject) => {
      let out = '';
      child.stdout.on('data', d => { out += d; const m = /(http:\/\/127\.0\.0\.1:\d+\/)/.exec(out); if (m) resolve(m[1]); });
      child.on('error', reject);
      child.on('exit', code => reject(new Error('serve.mjs exited ' + code + ' ' + out)));
      setTimeout(() => reject(new Error('serve.mjs did not start')), 5000);
    });
    return await fn(base);
  } finally { child.kill(); fs.rmSync(dir, { recursive: true, force: true }); }
}

test('result includes the replay server and launchers', async () => {
  const files = byPath(await ExactNext.create({ fetch: fx.transportFor(fx.makeSite()) }).run('https://fixture.example/'));
  for (const p of ['serve.mjs', 'open-exact.bat', 'open-exact.command', 'open-exact.sh']) assert.ok(files.has(p), p);
  assert.match(String(files.get('open-exact.sh')), /node serve\.mjs/);
});

test('served bytes equal captured bytes, with and without trailing slash', async () => {
  const site = fx.makeSite();
  const result = await ExactNext.create({ fetch: fx.transportFor(site) }).run('https://fixture.example/');
  await withServer(result, async base => {
    const home = await rawGet(base, '/');
    assert.equal(home.status, 200);
    assert.match(home.type, /^text\/html/);
    assert.ok(same(home.body, site.get('https://fixture.example/').bytes));
    assert.equal((await rawGet(base, '/about')).status, 200);
    assert.equal((await rawGet(base, '/about/')).status, 200);
    const font = await rawGet(base, '/_next/static/media/f.woff2');
    assert.ok(same(font.body, fx.WOFF2));
    const image = await rawGet(base, '/_next/image?url=%2Flogo.png&w=64&q=75');
    assert.equal(image.status, 200);
    assert.ok(same(image.body, fx.WEBP));
  });
});

test('a different query never returns another file, and unknown paths are 404', async () => {
  const result = await ExactNext.create({ fetch: fx.transportFor(fx.makeSite()) }).run('https://fixture.example/');
  await withServer(result, async base => {
    assert.equal((await rawGet(base, '/_next/image?url=%2Fother.png&w=64&q=75')).status, 404);
    assert.equal((await rawGet(base, '/nope')).status, 404);
  });
});

test('the server cannot be pointed outside site/', async () => {
  const result = await ExactNext.create({ fetch: fx.transportFor(fx.makeSite()) }).run('https://fixture.example/');
  await withServer(result, async base => {
    for (const p of ['/%2e%2e/manifest.json', '/..%2fmanifest.json', '/../manifest.json', '/%2e%2e%2f%2e%2e%2fserve.mjs', '/manifest.json', '/serve.mjs']) {
      const r = await rawGet(base, p);
      assert.equal(r.status, 404, p);
    }
  });
});

// ---------- Task 4: source recovery ----------
test('extractSources keeps app files with content and drops node_modules, traversal and empty entries', () => {
  const map = JSON.stringify({ version: 3,
    sources: ['webpack://_N_E/./app/page.tsx', 'webpack://_N_E/./node_modules/react/index.js', '../../etc/passwd', 'webpack://_N_E/./app/no-content.tsx'],
    sourcesContent: ['export default 1', 'x', 'y', null] });
  assert.deepEqual(ExactNext.extractSources(map), [{ path: 'app/page.tsx', content: 'export default 1' }]);
  assert.deepEqual(ExactNext.extractSources('not json'), []);
  assert.deepEqual(ExactNext.extractSources(JSON.stringify({ version: 3, sources: ['a.ts'] })), []);
});

test('includeSources saves the source map untouched and rebuilds sources/', async () => {
  const site = fx.makeSite();
  const result = await ExactNext.create({ fetch: fx.transportFor(site), includeSources: true }).run('https://fixture.example/');
  const files = byPath(result);
  assert.equal(Buffer.from(files.get('sources/app/page.tsx')).toString(), 'export default function Page() { return null; }');
  assert.ok(same(files.get('site/_next/static/chunks/main.js.map'), site.get('https://fixture.example/_next/static/chunks/main.js.map').bytes));
  assert.equal(result.report.totals.sources, 1);
});

test('without includeSources no source map is requested and sources/ is absent', async () => {
  const log = [];
  const result = await ExactNext.create({ fetch: fx.transportFor(fx.makeSite(), log) }).run('https://fixture.example/');
  assert.ok(!log.some(u => u.endsWith('.map')));
  assert.ok(!result.files.some(f => f.path.startsWith('sources/')));
});

// ---------- Task 5: mode routing ----------
test('pickMode sends Next.js pages to exact only when the user left it on auto', () => {
  const next = '<script src="/_next/static/chunks/a.js"></script>', plain = '<html><body>hello</body></html>';
  assert.equal(ExactNext.pickMode('auto', next), 'exact');
  assert.equal(ExactNext.pickMode('auto', plain), 'site');
  assert.equal(ExactNext.pickMode('page', next), 'page');
  assert.equal(ExactNext.pickMode('site', next), 'site');
  assert.equal(ExactNext.pickMode('exact', plain), 'exact');
});

// ---------- Rate limits (found on a real site: the server proxy answered 429 to thousands of files) ----------
function limited(site, url, failures) {
  const base = fx.transportFor(site);
  let left = failures;
  return async (u, ctx) => {
    if (u === url && left > 0) { left--; const e = new Error('Too many requests; please wait a moment'); e.status = 429; throw e; }
    return base(u, ctx);
  };
}

test('a file that is rate limited a few times is retried and saved', async () => {
  const url = 'https://fixture.example/_next/static/chunks/lazy.js';
  const result = await ExactNext.create({ fetch: limited(fx.makeSite(), url, 3), retryDelay: 1 }).run('https://fixture.example/');
  assert.ok(byPath(result).has('site/_next/static/chunks/lazy.js'));
  assert.ok(!result.report.failed.some(f => f.url === url));
});

test('a file that stays rate limited is reported as failed after the retries and the run still finishes', async () => {
  const url = 'https://fixture.example/_next/static/chunks/lazy.js';
  const result = await ExactNext.create({ fetch: limited(fx.makeSite(), url, 99), retryDelay: 1, retries: 3 }).run('https://fixture.example/');
  assert.ok(!byPath(result).has('site/_next/static/chunks/lazy.js'));
  assert.ok(result.report.failed.some(f => f.url === url && /too many requests/i.test(f.reason)));
});

test('an HTTP 429 response (direct transport) is retried the same way', async () => {
  const site = fx.makeSite(), base = fx.transportFor(site);
  let left = 2;
  const fetchImpl = async (u, ctx) => (u.endsWith('/lazy.js') && left-- > 0) ? { ok: false, status: 429, url: u, type: 'text/plain', bytes: new Uint8Array() } : base(u, ctx);
  const result = await ExactNext.create({ fetch: fetchImpl, retryDelay: 1 }).run('https://fixture.example/');
  assert.ok(byPath(result).has('site/_next/static/chunks/lazy.js'));
});
