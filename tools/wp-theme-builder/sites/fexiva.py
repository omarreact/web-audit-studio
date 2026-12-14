"""greylabelforex.net (https://grey-label-forex-net.vercel.app/), repository omarreact/Fexiva: static Webflow-style site."""
import glob
import json
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import common  # noqa: E402
import html2wp  # noqa: E402

ROOT = os.environ.get('SITE_ROOT', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../repos/Fexiva'))
SLUG = 'greylabelforex'
NAME = 'GreyLabelForexNet'
SITE_URL = 'https://www.greylabelforex.net/'
AUTHOR = 'GreyLabelForexNet'
VERSION = '2.0.0'
TAILWIND = True
EXAMPLE_ROUTE = '/forex-grey-label/pricing/'
OG_IMAGE = 'assets/brand/og-image.webp'
DESCRIPTION = ('Block theme for greylabelforex.net that looks exactly like the greylabelforex.net HTML site: it uses the '
               'same stylesheets (style.css, content.css, tailwind.css), fonts, images and scripts (Webflow, GSAP, Lenis, '
               'content.js) and the same HTML markup, and adds no CSS of its own. Every element of the pages, the header '
               'and the footer is its own block that you can select and edit in WordPress. Includes a one-click importer '
               'for all {n} pages.')

SKIP_DIRS = ('tools/', 'wordpress-theme/', 'downloads/', 'node_modules/')

# Every page of the HTML site sits inside <div class="page-wrapper ...">, the same on all pages. The theme's
# templates print it as a Group block around the header, the content and the footer, and <main> keeps the
# site's class.
PAGE_WRAPPER = None


def _page_wrapper_class():
    global PAGE_WRAPPER
    if PAGE_WRAPPER is None:
        s = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
        PAGE_WRAPPER = re.search(r'<body><div class="(page-wrapper[^"]*)"', s).group(1)
    return PAGE_WRAPPER


def _json_attr(d):
    s = json.dumps(d, ensure_ascii=False, separators=(',', ':'))
    return s.replace('--', '\\u002d\\u002d').replace('<', '\\u003c').replace('>', '\\u003e').replace('&', '\\u0026')


def fix_code(rel, text):
    if not rel.startswith('templates/'):
        return text
    a = '{"tagName":"main","anchor":"main","layout":{"type":"default"}} -->\n<main class="wp-block-group" id="main">'
    b = ('{"tagName":"main","anchor":"main","className":"main-wrapper","layout":{"type":"default"}} -->\n'
         '<main class="wp-block-group main-wrapper" id="main">')
    assert a in text, rel
    text = text.replace(a, b)
    cls = _page_wrapper_class()
    import html as h
    return ('<!-- wp:group ' + _json_attr({'className': cls, 'layout': {'type': 'default'}}) + ' -->\n'
            '<div class="wp-block-group ' + h.escape(cls, quote=True) + '">' + text.rstrip('\n') + '</div>\n'
            '<!-- /wp:group -->\n')


def fix_html(src, file):
    # The sitemap page offers the HTML site's own downloads; they stay on the HTML site.
    return src.replace('href="../downloads/', 'href="' + SITE_URL + 'downloads/')


def _route(file):
    return '/' if file == 'index.html' else '/' + file[:-len('index.html')]


def pages():
    files = sorted(f for f in glob.glob('**/index.html', root_dir=ROOT, recursive=True) if not f.startswith(SKIP_DIRS))
    routes = [_route(f) for f in files]
    sm = open(os.path.join(ROOT, 'sitemap/index.html'), encoding='utf-8').read()
    order = []
    for href in re.findall(r'href="([^"#]*)"', sm[sm.index('<main'):]):
        r = '/' + re.sub(r'^(\.\./)+|^\./', '', href)
        r = re.sub(r'index\.html$', '', r)
        if r in routes and r not in order:
            order.append(r)
    if '/' in order:
        order.remove('/')
    order.insert(0, '/')
    for r in routes:
        if r not in order:
            order.append(r)
    out = []
    for f, r in zip(files, routes):
        parent = '/' + '/'.join(r.strip('/').split('/')[:-1]) + '/' if r.count('/') > 2 else ''
        out.append({'route': r, 'file': f, 'order': order.index(r), 'parent': parent if parent in routes else ''})
    return sorted(out, key=lambda p: p['order'])


ROUTES = None


def route_for_path(path):
    global ROUTES
    if ROUTES is None:
        ROUTES = {p['route'] for p in pages()}
    p = re.sub(r'index\.html$', '', path)
    if not p.endswith('/') and p + '/' in ROUTES:
        p += '/'
    return p if p in ROUTES else None


def asset_path(path):
    if path.startswith('/assets/') and os.path.isfile(os.path.join(ROOT, path.lstrip('/'))):
        return path[1:]
    if path == '/favicon.ico':
        return 'assets/brand/favicon.ico'
    return None


def main_node(root):
    return html2wp.find_all(root, lambda n: n.tag == 'main')[0]


def page_title(src, root, p):
    from build_theme import breadcrumb_name
    name = breadcrumb_name(src, root)
    if name:
        return name
    return 'Home' if p['route'] == '/' else p['route']


NEUTRAL = 'privacy-policy/index.html'
REGION_SELECTORS = ['.page-wrapper > a.gl-skip, .page-wrapper > header', '.page-wrapper > footer']


def _regions(file):
    src = fix_html(open(os.path.join(ROOT, file), encoding='utf-8').read(), file)
    root = html2wp.parse(src)
    main = main_node(root)
    wrapper = main.parent
    kids = wrapper.children
    i = kids.index(main)
    return src, root, common.strip_scripts(kids[:i]), common.strip_scripts(kids[i + 1:])


STATE = None


def chrome(site):
    global STATE
    src, root, before, after = _regions(NEUTRAL)
    conv = site.converter(src, '/privacy-policy/', 'pattern')
    parts = {
        'header': ('Header', 'header', conv.top(before)),
        'footer': ('Footer', 'footer', conv.top(after)),
    }
    s404 = fix_html(open(os.path.join(ROOT, '404.html'), encoding='utf-8').read(), '404.html')
    r404 = html2wp.parse(s404)
    conv = site.converter(s404, '/404.html', 'pattern')
    parts['not-found'] = ('Page not found', 'text', conv.top(main_node(r404).children))
    neutral = [[n for n in before if isinstance(n, html2wp.Node)], [n for n in after if isinstance(n, html2wp.Node)]]
    per = {}
    for p in site.pages:
        _, _, b, a = _regions(p['file'])
        per[p['route']] = [[n for n in b if isinstance(n, html2wp.Node)], [n for n in a if isinstance(n, html2wp.Node)]]
    STATE = common.chrome_state(neutral, per, '/privacy-policy/')
    return parts


# The HTML site loads these at the end of <body>, with defer, in this order. The home page and the 404 page use a
# larger Webflow bundle than the other pages.
WEBFLOW_HOME = ['webflow.schunk.c42549641b7d4501.js', 'webflow.schunk.586efc6f9f297b85.js',
                'webflow.schunk.61d0cf372c33aec0.js', 'webflow.7d442e23.ccd5fdfebe350c93.js']
WEBFLOW_PAGE = ['webflow.schunk.586efc6f9f297b85.js', 'webflow.e89ed423.3ed4ba9a27cc5de8.js']


def _arr(items):
    return 'array( ' + ', '.join("'" + i + "'" for i in items) + ' )'


ENQUEUE = [
    "// The HTML site's scripts, in its order (end of <body>, deferred). jQuery is the site's own copy (3.5.1), which",
    "// its Webflow bundle was built with.",
    "$fgl_footer = array( 'in_footer' => true, 'strategy' => 'defer' );",
    "wp_enqueue_script( 'fgl-jquery', get_theme_file_uri( 'assets/vendor/jquery/jquery-3.5.1.min.js' ), array(), FGL_VERSION, $fgl_footer );",
    "$fgl_webflow = ( is_front_page() || is_404() ) ? " + _arr(WEBFLOW_HOME) + " : " + _arr(WEBFLOW_PAGE) + ";",
    "$fgl_prev    = 'fgl-jquery';",
    "foreach ( $fgl_webflow as $fgl_i => $fgl_file ) {",
    "\twp_enqueue_script( 'fgl-webflow-' . $fgl_i, get_theme_file_uri( 'assets/js/' . $fgl_file ), array( $fgl_prev ), FGL_VERSION, $fgl_footer );",
    "\t$fgl_prev = 'fgl-webflow-' . $fgl_i;",
    "}",
    "wp_enqueue_script( 'fgl-gsap', get_theme_file_uri( 'assets/vendor/gsap/gsap.min.js' ), array( $fgl_prev ), FGL_VERSION, $fgl_footer );",
    "wp_enqueue_script( 'fgl-scrolltrigger', get_theme_file_uri( 'assets/vendor/gsap/ScrollTrigger.min.js' ), array( 'fgl-gsap' ), FGL_VERSION, $fgl_footer );",
    "wp_enqueue_script( 'fgl-splittext', get_theme_file_uri( 'assets/vendor/gsap/SplitText.min.js' ), array( 'fgl-scrolltrigger' ), FGL_VERSION, $fgl_footer );",
    "wp_enqueue_script( 'fgl-lenis', get_theme_file_uri( 'assets/vendor/lenis/lenis.min.js' ), array( 'fgl-splittext' ), FGL_VERSION, $fgl_footer );",
    "wp_enqueue_script( 'fgl-boot', get_theme_file_uri( 'assets/js/boot.js' ), array( 'fgl-lenis' ), FGL_VERSION, $fgl_footer );",
    "wp_enqueue_script( 'fgl-content', get_theme_file_uri( 'assets/js/content.js' ), array( 'fgl-boot', 'fgl-wp' ), FGL_VERSION, $fgl_footer );",
]


def functions_php(site):
    return common.functions_php(site, {
        'about': [
            'The site looks exactly like the greylabelforex.net HTML site because it uses the same files: its stylesheets',
            '(style.css, content.css, tailwind.css), fonts, images and scripts, and the same HTML markup, stored as one',
            'Element block per HTML element (inc/element-block.php) so each element can be edited on its own. The theme',
            "adds no CSS of its own, and WordPress's own front-end CSS is switched off so it cannot change the design.",
        ],
        'editor_note': "the HTML site's stylesheets, so Element blocks look like the site in the editor\n"
                       "\t// (assets/editor/: copies of assets/css/ outside of CSS layers and with the site's positioning !important,\n"
                       "\t// so that the editor's own styles do not win over them). Never loaded on the site.",
        'editor_styles': ['assets/editor/style.css', 'assets/editor/content.css', 'assets/editor/tailwind.css', 'assets/editor/editor.css'],
        'theme_color': '#030a06',
        'icons': [('icon', 'assets/brand/favicon.ico', 'any', ''), ('icon', 'assets/brand/icon-192.webp', '192x192', 'image/webp'),
                  ('apple-touch-icon', 'assets/brand/icon-192.webp', '192x192', '')],
        'head_raw': ['<script type="text/javascript">!function(o,c){var n=c.documentElement,t=" w-mod-";n.className+=t+"js",("ontouchstart"in o||o.DocumentTouch&&c instanceof DocumentTouch)&&(n.className+=t+"touch")}(window,document);</script>'],
        'head_raw_php': [
            "'<link rel=\"preload\" href=\"' . esc_url( get_theme_file_uri( 'assets/fonts/switzer-regular.woff2' ) ) . '\" as=\"font\" type=\"font/woff2\" crossorigin>'",
            "'<link rel=\"preload\" href=\"' . esc_url( get_theme_file_uri( 'assets/fonts/switzer-medium.woff2' ) ) . '\" as=\"font\" type=\"font/woff2\" crossorigin>'",
        ],
        'styles': [('fgl-style', 'assets/css/style.css'), ('fgl-content', 'assets/css/content.css'),
                   ('fgl-tailwind', 'assets/css/tailwind.css'), ('fgl-lenis', 'assets/vendor/lenis/lenis.css')],
        'enqueue_php': ENQUEUE,
        'wp_js_deps': [],
        'wp_js_strategy': 'defer',
    })


WP_JS_TEMPLATE = """/* GreyLabelForexNet theme: the few things WordPress needs on top of the HTML site's scripts. No styles of its own. */
(() => {
__SITEPATH__
__NAV__
__BAR__

  // Webflow marks links to the current page with "w--current", but only links written as relative addresses; the
  // theme's links are full addresses (home_url), so the theme marks them the same way.
  const pageUrl = location.href.split('#')[0];
  document.querySelectorAll('a[href]').forEach(a => {
    const href = a.getAttribute('href');
    if (!href || href.charAt(0) === '#' || a.hash.length > 1) return;
    if (a.href.split('#')[0] === pageUrl) a.classList.add('w--current');
  });
})();
"""

EDITOR_CSS = """/* Block editor only (never loaded on the site). The site's pages sit inside .page-wrapper; the editor has none. */
.editor-styles-wrapper .main-wrapper { display: block; }
"""


def extra_assets(site):
    out = []
    for f in glob.glob('assets/**/*', root_dir=ROOT, recursive=True):
        if os.path.isfile(os.path.join(ROOT, f)):
            out.append(('/' + f, f))
    return out


def after_build(site, out):
    js = WP_JS_TEMPLATE.replace('__SITEPATH__', common.SITE_PATH_JS.rstrip('\n'))
    js = js.replace('__NAV__', common.nav_state_js(STATE, REGION_SELECTORS).rstrip('\n'))
    js = js.replace('__BAR__', common.admin_bar_js('.page-wrapper > header', 'fixed').rstrip('\n'))
    with open(os.path.join(out, 'assets/js/wp.js'), 'w', encoding='utf-8') as f:
        f.write(js)
    os.makedirs(os.path.join(out, 'assets/editor'), exist_ok=True)
    with open(os.path.join(out, 'assets/editor/editor.css'), 'w', encoding='utf-8') as f:
        f.write(EDITOR_CSS)
    # Editor copies of the site's stylesheets: outside of CSS layers, and with the site's positioning marked
    # !important, so the editor's own block styles do not win over them.
    for name in ('style.css', 'content.css', 'tailwind.css'):
        css = open(os.path.join(out, 'assets/css', name), encoding='utf-8').read()
        with open(os.path.join(out, 'assets/editor', name), 'w', encoding='utf-8') as f:
            f.write('/* Block editor only: assets/css/' + name + ' for the editor (generated by the theme builder). */\n'
                    + common.editor_important(common.unlayer(css)))
    p = os.path.join(out, 'style.css')
    s = open(p, encoding='utf-8').read().replace('{n}', str(len(site.pages)))
    open(p, 'w', encoding='utf-8').write(s)
