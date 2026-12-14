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
