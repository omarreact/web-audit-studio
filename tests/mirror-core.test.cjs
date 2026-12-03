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
