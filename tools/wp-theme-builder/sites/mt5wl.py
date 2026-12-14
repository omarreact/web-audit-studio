"""mt5whitelabel.net (https://mt5wl.vercel.app/), repository omarreact/mt5whitelabel.net: static site, compiled Tailwind."""
import glob
import html as h
import json
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import common  # noqa: E402
import html2wp  # noqa: E402

ROOT = os.environ.get('SITE_ROOT', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../repos/mt5whitelabel.net'))
SLUG = 'mt5wl'
NAME = 'MT5WhiteLabel'
SITE_URL = 'https://mt5whitelabel.net/'
AUTHOR = 'mt5whitelabel.net'
VERSION = '2.0.0'
TAILWIND = True
EXAMPLE_ROUTE = '/mt5-white-label/'
OG_IMAGE = 'assets/images/brand/og-image.jpg'
DESCRIPTION = ('Block theme for mt5whitelabel.net that looks exactly like the mt5whitelabel.net HTML site: it uses the '
               'same compiled stylesheet (css/style.css), fonts, images, main.js and HTML markup, and adds no CSS of its '
               'own. Every element of the pages, the header and the footer is its own block that you can select and '
               'edit in WordPress. Includes a one-click importer for all {n} pages.')

# The HTML site's <main>: <main id="main-content" class="bg-background-13">. The master theme's templates print
# <main id="main">, so the copies here carry the HTML site's id and class.
_MAIN_A = '{"tagName":"main","anchor":"main","layout":{"type":"default"}} -->\n<main class="wp-block-group" id="main">'
_MAIN_B = ('{"tagName":"main","anchor":"main-content","className":"bg-background-13","layout":{"type":"default"}} -->\n'
           '<main class="wp-block-group bg-background-13" id="main-content">')
CODE_REPLACE = {t: [(_MAIN_A, _MAIN_B)] for t in ['templates/index.html', 'templates/single.html', 'templates/404.html',
                                                    'templates/page.html', 'templates/page-no-bar.html']}


def fix_html(src, file):
    return src


def pages():
    files = ['index.html'] + sorted('pages/' + f for f in os.listdir(os.path.join(ROOT, 'pages')) if f.endswith('.html'))
    routes = ['/' if f == 'index.html' else '/' + f[len('pages/'):-len('.html')] + '/' for f in files]
    # Order: as the HTML site's sitemap page lists them.
    sm = open(os.path.join(ROOT, 'pages/sitemap.html'), encoding='utf-8').read()
    order = ['/']
    for href in re.findall(r'href="([^"#]*)"', sm[sm.index('<main'):]):
        r = '/' if href.endswith('index.html') else '/' + href[:-len('.html')] + '/' if href.endswith('.html') else None
        if r in routes and r not in order:
            order.append(r)
    for r in routes:
        if r not in order:
            order.append(r)
    out = [{'route': r, 'file': f, 'order': order.index(r), 'parent': ''} for f, r in zip(files, routes)]
    return sorted(out, key=lambda p: p['order'])


def page_url(p):
    return '/' + p['file']


ROUTES = None


def route_for_path(path):
    global ROUTES
    if ROUTES is None:
        ROUTES = {p['route'] for p in pages()}
    if path in ('/', '/index.html'):
        return '/'
    m = re.match(r'^/pages/([^/]+)\.html$', path)
    if m and '/' + m.group(1) + '/' in ROUTES:
        return '/' + m.group(1) + '/'
    return path if path in ROUTES else None


ASSET_DIRS = ('css', 'js', 'images', 'fonts', 'data')


def asset_path(path):
    if path.split('/')[1] in ASSET_DIRS and os.path.isfile(os.path.join(ROOT, path.lstrip('/'))):
        return 'assets' + path
    return None


def main_node(root):
    return html2wp.find_all(root, lambda n: n.tag == 'main')[0]


def page_title(src, root, p):
    from build_theme import meta
    t = meta(root, prop='og:title')
    if t:
        return re.sub(r'\s*\|\s*mt5whitelabel\.net$', '', h.unescape(t))
    return p['route']


NEUTRAL = 'pages/privacy-policy.html'
REGION_SELECTORS = ['body > .wp-site-blocks > a[href="#main-content"], body > .wp-site-blocks > header, '
                    'body > .wp-site-blocks > button, #mobile-nav-sidebar',
                    'body > .wp-site-blocks > footer']

# The HTML site has no 404 page. The theme's 404 page is the one the earlier mt5wl WordPress theme of the same
# repository (wordpress-theme/mt5wl/patterns/not-found.php) shows, made of the site's own classes.
NOT_FOUND = """<section aria-labelledby="not-found-heading" class="pt-36 pb-24 lg:pt-48 lg:pb-32">
  <div class="main-container">
    <div class="mx-auto max-w-2xl space-y-6 rounded-4xl bg-secondary px-8 py-14 text-center md:px-14" data-ns-animate="true">
      <span class="inline-block rounded-full border border-white/20 px-4 py-1.5 text-tagline-3 font-normal text-ns-green uppercase">Error 404</span>
      <h1 id="not-found-heading" class="text-heading-4 font-medium text-accent sm:text-heading-3 md:text-heading-2">Page Not Found</h1>
      <p class="text-tagline-1 text-accent/70">The page you requested may have moved or no longer exists. Return to the homepage or contact our team for assistance.</p>
      <div class="flex flex-col items-center justify-center gap-4 pt-2 sm:flex-row">
        <a href="../index.html" class="inline-flex h-12 items-center justify-center rounded-full bg-ns-green px-7 text-tagline-1 font-medium text-secondary transition-transform duration-300 hover:scale-[1.02]">Back to Home</a>
        <a href="contact-us.html" class="inline-flex h-12 items-center justify-center rounded-full bg-white px-7 text-tagline-1 font-medium text-secondary transition-transform duration-300 hover:scale-[1.02]">Contact Us</a>
      </div>
    </div>
  </div>
</section>"""


def _regions(file):
    src = open(os.path.join(ROOT, file), encoding='utf-8').read()
    root = html2wp.parse(src)
    before, after = common.body_parts(root, main_node(root))
    return src, root, common.strip_scripts(before), common.strip_scripts(after)


STATE = None


def chrome(site):
    global STATE
    src, root, before, after = _regions(NEUTRAL)
    conv = site.converter(src, '/pages/privacy-policy.html', 'pattern')
    parts = {
        'header': ('Header', 'header', conv.top(before)),
        'footer': ('Footer', 'footer', conv.top(after)),
    }
    nf_root = html2wp.parse(NOT_FOUND)
    conv = site.converter(NOT_FOUND, '/pages/404.html', 'pattern')
    parts['not-found'] = ('Page not found', 'text', conv.top(nf_root.children))
    neutral = [[n for n in before if isinstance(n, html2wp.Node)], [n for n in after if isinstance(n, html2wp.Node)]]
    per = {}
    for p in site.pages:
        _, _, b, a = _regions(p['file'])
        per[p['route']] = [[n for n in b if isinstance(n, html2wp.Node)], [n for n in a if isinstance(n, html2wp.Node)]]
    STATE = common.chrome_state(neutral, per, '/pages/privacy-policy.html')
    return parts


FONT = 'assets/fonts/ab57efd000576a30-s.p.3fofz6dws3mg0.woff2'


def functions_php(site):
    return common.functions_php(site, {
        'about': [
            'The site looks exactly like the mt5whitelabel.net HTML site because it uses the same files: the compiled',
            'css/style.css, the fonts, images and main.js, and the same HTML markup, stored as one Element block per',
            'HTML element (inc/element-block.php) so each element can be edited on its own. The theme adds no CSS of its',
            "own, and WordPress's own front-end CSS is switched off so it cannot change the design.",
        ],
        'editor_note': "the HTML site's stylesheet, so Element blocks look like the site in the editor\n"
                       "\t// (assets/editor/site.css: the same rules, outside of CSS layers and with its positioning !important, so\n"
                       "\t// that the editor's own styles do not win). assets/editor/editor.css shows content that the site reveals with scripts.",
        'editor_styles': ['assets/editor/site.css', 'assets/editor/editor.css'],
        'body_class': 'font-inter-tight antialiased',
        'theme_color': '#045f64',
        'icons': [('icon', 'assets/images/brand/logo-mark-dark.webp', 'any', 'image/webp'),
                  ('icon', 'assets/images/icons/favicon.ico', '', 'image/x-icon'),
                  ('apple-touch-icon', 'assets/images/brand/logo-mark-dark.webp', '180x180', '')],
        'head_raw_php': [
            "'<link rel=\"preload\" href=\"' . esc_url( get_theme_file_uri( '" + FONT + "' ) ) . '\" as=\"font\" type=\"font/woff2\" crossorigin=\"\">'",
            "'<link rel=\"manifest\" href=\"' . esc_url( get_theme_file_uri( 'assets/data/site.webmanifest' ) ) . '\">'",
            "'<script>document.documentElement.classList.add(\\'mt5wl-js\\');</script>'",
        ],
        'styles': [('mt5wl-style', 'assets/css/style.css')],
        'head_scripts': [('mt5wl-main', 'assets/js/main.js', ['fgl-wp'], 'defer')],
        'wp_js_deps': [],
        'wp_js_strategy': 'defer',
    })


WP_JS_TEMPLATE = """/* MT5WhiteLabel theme: the few things WordPress needs on top of the HTML site's main.js. No styles of its own. */
(() => {
__SITEPATH__
__NAV__
  // Logged in: the WordPress toolbar sits on top of the page, so the fixed header bar starts below it.
  const headerBar = document.querySelector('header [data-header-bar]');
  const adminBar = document.getElementById('wpadminbar');
  if (headerBar && adminBar) {
    const place = () => { headerBar.style.marginTop = getComputedStyle(adminBar).position === 'fixed' ? adminBar.offsetHeight + 'px' : ''; };
    place();
    addEventListener('resize', place);
  }
})();
"""

EDITOR_CSS = """/* Block editor only (never loaded on the site): show what the site's scripts reveal, so it can be edited. */
[data-ns-animate], [data-text-reveal], [data-ns-avatar], [data-fan-card], [data-fan-pill] { opacity: 1 !important; }
.editor-styles-wrapper { font-family: var(--font-inter-tight); -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }
"""


def extra_assets(site):
    out = []
    for d in ASSET_DIRS:
        for f in glob.glob(d + '/**/*', root_dir=ROOT, recursive=True):
            if os.path.isfile(os.path.join(ROOT, f)):
                out.append(('/' + f, 'assets/' + f))
    return out


def after_build(site, out):
    js = WP_JS_TEMPLATE.replace('__SITEPATH__', common.SITE_PATH_JS.rstrip('\n'))
    js = js.replace('__NAV__', common.nav_state_js(STATE, REGION_SELECTORS).rstrip('\n'))
    with open(os.path.join(out, 'assets/js/wp.js'), 'w', encoding='utf-8') as f:
        f.write(js)
    os.makedirs(os.path.join(out, 'assets/editor'), exist_ok=True)
    with open(os.path.join(out, 'assets/editor/editor.css'), 'w', encoding='utf-8') as f:
        f.write(EDITOR_CSS)
    css = open(os.path.join(out, 'assets/css/style.css'), encoding='utf-8').read()
    css = common.editor_important(common.unlayer(css))
    with open(os.path.join(out, 'assets/editor/site.css'), 'w', encoding='utf-8') as f:
        f.write('/* Block editor only: assets/css/style.css without CSS layers, positioning !important (generated by the theme builder). */\n' + css)
    # The web manifest's icon: an address relative to the manifest, so it works wherever WordPress is installed.
    p = os.path.join(out, 'assets/data/site.webmanifest')
    m = json.load(open(p, encoding='utf-8'))
    for icon in m.get('icons', []):
        if icon['src'].startswith('/'):
            icon['src'] = '..' + icon['src']
    with open(p, 'w', encoding='utf-8') as f:
        f.write(json.dumps(m, indent=2) + '\n')
    p = os.path.join(out, 'style.css')
    s = open(p, encoding='utf-8').read().replace('{n}', str(len(site.pages)))
    open(p, 'w', encoding='utf-8').write(s)
