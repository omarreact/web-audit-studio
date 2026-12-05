const test = require('node:test'), assert = require('node:assert/strict');
const WpTheme = require('../assets/wp-theme.js');

const T = '<?php echo esc_url( get_template_directory_uri() ); ?>/assets/';
const good = { name: 'Fexiva Theme', slug: 'fexiva', author: 'PINCODE IT', authorUri: 'https://pincodeit.com', version: '1.0.0', description: 'Converted from fexiva.io' };
const bin = new Uint8Array([137, 80, 78, 71]);
const home = `<!DOCTYPE html>
<html lang="en" data-wf-site="s1" class="w-mod-js"><head><meta charset="utf-8"><script src="js/offline-map.js"></script><script src="js/offline-data/d1.js"></script><script src="js/offline-shim.js" data-page="https://fexiva.io/"></script>
<title>Fexiva</title><meta name="viewport" content="width=device-width, initial-scale=1">
<link href="css/normalize.css" rel="stylesheet" type="text/css"><link rel="stylesheet" href="css/site.css" media="screen">
<link rel="icon" href="images/favicon.png">
<script src="js/head-lib.js"></script>
<style>.hero{background:url(images/hero.jpg)}</style>
</head><body class="home dark" data-wf-page="p1">
<div class="page"><header class="nav"><a href="index.html"><img src="images/logo.svg" srcset="images/logo.svg 1x, images/logo@2x.png 2x" alt=""></a><nav><a href="about.html">About</a><a href="blog/post-1.html#top">Post</a><a href="https://other.com/x">Out</a></nav></header>
<main><h1>Hello</h1><p><?php system('id'); ?></p><div style="background-image:url('images/bg.png')"></div><img src="images/pic.jpg" data-was-src="https://cdn.x/pic.jpg"></main>
<footer class="foot"><p>© Fexiva</p></footer></div>
<script src="js/jquery.js" integrity="sha-x" crossorigin="anonymous"></script><script src="js/webflow.js"></script><script>Webflow.push(function(){})</script><script type="module" src="js/mod.js"></script>
</body></html>`;
const files = [
  { path: 'index.html', data: home },
  { path: 'about.html', data: '<html>about</html>' },
  { path: 'css/normalize.css', data: 'html{}' },
  { path: 'css/site.css', data: '@import url("extra.css");body{background:url(../images/body.png)}@font-face{src:url("../fonts/f.woff2") format("woff2")}' },
  { path: 'css/extra.css', data: new TextEncoder().encode('.x{background:url(../images/x.png)}') },
  { path: 'css/unused.css', data: '' },
  { path: 'js/head-lib.js', data: '1' }, { path: 'js/jquery.js', data: '2' }, { path: 'js/webflow.js', data: '3' }, { path: 'js/mod.js', data: '4' },
  { path: 'js/offline-map.js', data: '' }, { path: 'js/offline-shim.js', data: '' }, { path: 'js/offline-data/d1.js', data: '' },
  ...['favicon.png', 'logo.svg', 'logo@2x.png', 'hero.jpg', 'bg.png', 'pic.jpg', 'body.png', 'x.png', 'unused.png'].map(n => ({ path: 'images/' + n, data: bin })),
  { path: 'fonts/f.woff2', data: bin },
  { path: 'EXPORT_REPORT.json', data: '{}' }, { path: 'README-OFFLINE.txt', data: '' }
];
const result = { files, report: { source: 'https://fexiva.io/' } };
const built = () => {
  const out = WpTheme.build(result, good);
  const get = p => { const f = out.find(x => x.path === 'fexiva/' + p); return f && f.data; };
  return { out, get };
};

test('validate accepts good fields', () => {
  assert.deepEqual(WpTheme.validate(good), { ok: true, errors: {} });
  assert.equal(WpTheme.validate({ ...good, authorUri: '', themeUri: '' }).ok, true);
});

test('validate rejects bad fields', () => {
  const bad = (patch, key) => {
    const r = WpTheme.validate({ ...good, ...patch });
    assert.equal(r.ok, false, JSON.stringify(patch));
    assert.ok(r.errors[key], key + ' error for ' + JSON.stringify(patch));
  };
  bad({ name: '' }, 'name'); bad({ name: 'x'.repeat(61) }, 'name'); bad({ name: 'A */ B' }, 'name');
  bad({ slug: '1abc' }, 'slug'); bad({ slug: 'Abc' }, 'slug'); bad({ slug: 'a_b' }, 'slug'); bad({ slug: 'a' + 'b'.repeat(40) }, 'slug');
  bad({ version: '1.0' }, 'version'); bad({ version: 'v1.0.0' }, 'version');
  bad({ author: '' }, 'author'); bad({ author: 'x'.repeat(81) }, 'author');
  bad({ authorUri: 'ftp://x.com' }, 'authorUri'); bad({ authorUri: 'javascript:alert(1)' }, 'authorUri'); bad({ themeUri: 'nope' }, 'themeUri');
  bad({ description: 'x'.repeat(301) }, 'description'); bad({ description: 'one\ntwo' }, 'description');
});

test('build writes a classic theme folder', () => {
  const { out, get } = built();
  for (const p of ['style.css', 'functions.php', 'header.php', 'index.php', 'footer.php']) assert.equal(typeof get(p), 'string', p);
  assert.ok(out.every(f => f.path.startsWith('fexiva/')));
  assert.throws(() => WpTheme.build(result, { ...good, slug: 'Bad Slug' }), /slug/i);
});

test('style.css carries the theme header', () => {
  const css = built().get('style.css');
  for (const line of ['Theme Name: Fexiva Theme', 'Author: PINCODE IT', 'Author URI: https://pincodeit.com', 'Version: 1.0.0',
    'Description: Converted from fexiva.io', 'Text Domain: fexiva']) assert.ok(css.includes(line), line);
  assert.ok(css.startsWith('/*'));
});

test('functions.php enqueues assets in order', () => {
  const php = built().get('functions.php');
  assert.ok(php.startsWith('<?php'));
  assert.ok(php.includes("add_theme_support( 'title-tag' );"));
  assert.ok(php.includes("add_action( 'after_setup_theme', 'fexiva_setup' );"));
  assert.ok(php.includes("add_action( 'wp_enqueue_scripts', 'fexiva_assets' );"));
  const lines = [
    "wp_enqueue_style( 'fexiva-style-1', get_template_directory_uri() . '/assets/css/normalize.css', array(), $ver, 'all' );",
    "wp_enqueue_style( 'fexiva-style-2', get_template_directory_uri() . '/assets/css/site.css', array( 'fexiva-style-1' ), $ver, 'screen' );",
    "wp_enqueue_script( 'fexiva-script-1', get_template_directory_uri() . '/assets/js/head-lib.js', array(), $ver, false );",
    "wp_enqueue_script( 'fexiva-script-2', get_template_directory_uri() . '/assets/js/jquery.js', array( 'fexiva-script-1' ), $ver, true );",
    "wp_enqueue_script( 'fexiva-script-3', get_template_directory_uri() . '/assets/js/webflow.js', array( 'fexiva-script-2' ), $ver, true );"
  ];
  let at = -1;
  for (const l of lines) { const i = php.indexOf(l); assert.ok(i > at, 'missing or out of order: ' + l); at = i; }
  assert.ok(!/offline/.test(php));
  assert.ok(!/mod\.js/.test(php), 'module scripts stay in markup');
});

test('header.php opens the document', () => {
  const h = built().get('header.php');
  assert.ok(h.startsWith('<!DOCTYPE html>'));
  assert.ok(h.includes('<html <?php language_attributes(); ?> data-wf-site="s1" class="w-mod-js">'));
  assert.ok(h.includes('<meta charset="<?php bloginfo( \'charset\' ); ?>">'));
  assert.ok(h.includes('<meta name="viewport" content="width=device-width, initial-scale=1">'));
  assert.ok(!/<title/i.test(h) && !/offline/.test(h));
  assert.ok(!/<link[^>]*normalize/.test(h) && !/head-lib/.test(h), 'enqueued files stay out of the markup');
  assert.ok(h.includes('<link rel="icon" href="' + T + 'images/favicon.png">'));
  assert.ok(h.includes('.hero{background:url(' + T + 'images/hero.jpg)}'));
  assert.ok(h.indexOf('<?php wp_head(); ?>') < h.indexOf('</head>') && h.includes('<?php wp_head(); ?>'));
  assert.ok(h.includes('<body <?php body_class( \'home dark\' ); ?> data-wf-page="p1">'));
  assert.ok(h.includes('<?php wp_body_open(); ?>'));
  assert.ok(h.includes('srcset="' + T + 'images/logo.svg 1x, ' + T + 'images/logo@2x.png 2x"'));
  assert.ok(h.includes('href="<?php echo esc_url( home_url( \'/\' ) ); ?>"'));
  assert.ok(h.includes('href="<?php echo esc_url( home_url( \'/about/\' ) ); ?>"'));
  assert.ok(h.includes('href="<?php echo esc_url( home_url( \'/blog/post-1/\' ) ); ?>#top"'));
  assert.ok(h.includes('href="https://other.com/x"'));
  assert.ok(h.trimEnd().endsWith('</header>'));
});

test('index.php holds the main markup', () => {
  const p = built().get('index.php');
  assert.ok(p.startsWith('<?php get_header(); ?>'));
  assert.ok(p.trimEnd().endsWith('<?php get_footer(); ?>'));
  assert.ok(p.includes('<main><h1>Hello</h1>'));
  assert.ok(p.includes("url('" + T + "images/bg.png')"));
  assert.ok(p.includes('<img src="' + T + 'images/pic.jpg">'), 'data-was-src is dropped');
  assert.ok(!/<footer/.test(p) && !/<\/header>/.test(p));
});

test('scraped PHP never runs', () => {
  const { out, get } = built();
  assert.ok(get('index.php').includes("&lt;?php system('id'); ?>"));
  for (const f of out) if (typeof f.data === 'string') assert.ok(!f.data.includes('<?php system'), f.path);
});

test('footer.php closes the document', () => {
  const f = built().get('footer.php');
  assert.ok(f.startsWith('<footer class="foot">'));
  const wp = f.indexOf('<?php wp_footer(); ?>');
  assert.ok(wp > 0);
  assert.ok(f.indexOf('<script type="module" src="' + T + 'js/mod.js"></script>') > 0);
  assert.ok(f.indexOf('<script type="module"') < wp);
  assert.ok(f.indexOf('Webflow.push') > wp, 'inline scripts after the enqueued ones run after wp_footer');
  assert.ok(!/jquery\.js|webflow\.js/.test(f));
  assert.ok(f.trimEnd().endsWith('</body>\n</html>'));
});

test('only referenced assets are copied', () => {
  const { out, get } = built();
  const assets = out.map(f => f.path).filter(p => p.startsWith('fexiva/assets/')).map(p => p.slice('fexiva/assets/'.length)).sort();
  assert.deepEqual(assets, ['css/extra.css', 'css/normalize.css', 'css/site.css', 'fonts/f.woff2',
    'images/bg.png', 'images/body.png', 'images/favicon.png', 'images/hero.jpg', 'images/logo.svg', 'images/logo@2x.png', 'images/pic.jpg', 'images/x.png',
    'js/head-lib.js', 'js/jquery.js', 'js/mod.js', 'js/webflow.js']);
  assert.equal(get('assets/images/pic.jpg'), bin, 'binary data kept as is');
});

test('header falls back to nav, then to nothing', () => {
  const one = html => WpTheme.build({ files: [{ path: 'index.html', data: new TextEncoder().encode(html) }], report: {} }, good);
  const pick = (out, p) => out.find(f => f.path === 'fexiva/' + p).data;
  const nav = one('<html><head></head><body><nav><a href="index.html">Home</a></nav><main>M</main></body></html>');
  assert.ok(pick(nav, 'header.php').trimEnd().endsWith('</nav>'));
  assert.ok(pick(nav, 'index.php').includes('<main>M</main>'));
  assert.ok(pick(nav, 'footer.php').trimStart().startsWith('<?php wp_footer(); ?>'));
  const bare = one('<html><head></head><body><main>X</main></body></html>');
  assert.ok(pick(bare, 'header.php').trimEnd().endsWith('<?php wp_body_open(); ?>'));
  assert.ok(pick(bare, 'index.php').includes('<main>X</main>'));
});
