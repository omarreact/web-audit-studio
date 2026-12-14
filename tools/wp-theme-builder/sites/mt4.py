"""mt4greylabel.io (https://mt4-six.vercel.app/), repository omarreact/mt4: static Tailwind site."""
import glob
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import common  # noqa: E402
import html2wp  # noqa: E402

ROOT = os.environ.get('SITE_ROOT', os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../repos/mt4'))
SLUG = 'mt4greylabel'
NAME = 'MT4GreyLabel'
SITE_URL = 'https://www.mt4greylabel.io/'
AUTHOR = 'MT4GreyLabel.io'
VERSION = '1.0.0'
TAILWIND = True
EXAMPLE_ROUTE = '/forex-grey-label/pricing/'
OG_IMAGE = 'assets/og-image.png'
DESCRIPTION = ('Block theme for MT4GreyLabel.io that looks exactly like the MT4GreyLabel.io HTML site: it uses the same '
               'Tailwind CDN, Tailwind config, site.css, main.js and HTML markup, and adds no CSS of its own. Every element '
               'of the pages, the header and the footer is its own block that you can select and edit in WordPress. '
               'Includes a one-click importer for all {n} pages.')

DUP_HEADER = '<header id="site-header" class="sticky top-0 z-50 bg-navy-deep/90 backdrop-blur-md border-b border-white/5 transition-shadow">\n'


def fix_html(src, file):
    # Every page of the HTML site opens the header twice (a typo in its generator); browsers then nest the whole page
    # inside the first, unclosed header. The second, identical opening tag is left out.
    if src.count(DUP_HEADER) == 2:
        src = src.replace(DUP_HEADER + DUP_HEADER, DUP_HEADER, 1)
    return src


def _route(file):
    return '/' if file == 'index.html' else '/' + file[:-len('index.html')]


def pages():
    files = sorted(f for f in glob.glob('**/index.html', root_dir=ROOT, recursive=True))
    routes = [_route(f) for f in files]
    # Order: as the HTML site's sitemap page lists them.
    sm = open(os.path.join(ROOT, 'sitemap/index.html'), encoding='utf-8').read()
    order = []
    for href in re.findall(r'href="([^"#]*)"', sm[sm.index('<main'):]):
        r = '/' + re.sub(r'^(\.\./)+|^\./', '', href)
        r = re.sub(r'index\.html$', '', r)
        if r in routes and r not in order:
            order.append(r)
    for r in ['/'] + routes:
        if r not in order:
            order.insert(0, r) if r == '/' else order.append(r)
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
    if path.startswith('/assets/'):
        return path[1:]
    if os.path.isfile(os.path.join(ROOT, path.lstrip('/'))):
        return 'assets/site' + path
    return None


def main_node(root):
    return html2wp.find_all(root, lambda n: n.tag == 'main')[0]


def main_children(main):
    # The sitemap page's filter script lives in assets/js/wp.js, as in the master theme.
    return [c for c in main.children if not (isinstance(c, html2wp.Node) and c.tag == 'script')]


def page_title(src, root, p):
    from build_theme import breadcrumb_name
    name = breadcrumb_name(src, root)
    if name:
        return name
    h1 = html2wp.find_all(root, lambda n: n.tag == 'h1')
    import html as h
    return h.unescape(re.sub(r'<[^>]+>', '', src[h1[0].s1:h1[0].e0])).strip() if h1 else p['route']


# The HTML site's site.css finds the header logo by its link address ("index.html"); WordPress links home as "/",
# so the theme's copy finds it by the link's label instead (the same element).
CSS_REPLACE = {'assets/css/site.css': [
    ('header a[href$="index.html"]>svg,header a[href$="index.html"] svg{', 'header a[aria-label="MT4GreyLabel.io home"]>svg,header a[aria-label="MT4GreyLabel.io home"] svg{'),
    ('header a[href$="index.html"]>svg>* ,header a[href$="index.html"] svg>*{', 'header a[aria-label="MT4GreyLabel.io home"]>svg>* ,header a[aria-label="MT4GreyLabel.io home"] svg>*{'),
]}

NEUTRAL = 'privacy-policy/index.html'
REGION_SELECTORS = ['body > .wp-site-blocks > a[href="#main"], #site-header, .wp-site-blocks > div.hidden.lg\\:block',
                    '.wp-site-blocks > footer, #back-top']


def _regions(site, file):
    src = fix_html(open(os.path.join(ROOT, file), encoding='utf-8').read(), file)
    root = html2wp.parse(src)
    before, after = common.body_parts(root, main_node(root))
    return src, root, common.strip_scripts(before), common.strip_scripts(after)


STATE = None


def chrome(site):
    global STATE
    src, root, before, after = _regions(site, NEUTRAL)
    conv = site.converter(src, '/privacy-policy/', 'pattern')
    parts = {
        'header': ('Header', 'header', conv.top(before)),
        'footer': ('Footer', 'footer', conv.top(after)),
    }
    s404 = fix_html(open(os.path.join(ROOT, '404.html'), encoding='utf-8').read(), '404.html')
    r404 = html2wp.parse(s404)
    conv = site.converter(s404, '/404.html', 'pattern')
    parts['not-found'] = ('Page not found', 'text', conv.top(main_node(r404).children))
    # Menu state per page. Regions: what comes before <main> (skip link, top bar, header), what comes after it.
    neutral = [[n for n in before if isinstance(n, html2wp.Node)], [n for n in after if isinstance(n, html2wp.Node)]]
    per = {}
    for p in site.pages:
        _, _, b, a = _regions(site, p['file'])
        per[p['route']] = [[n for n in b if isinstance(n, html2wp.Node)], [n for n in a if isinstance(n, html2wp.Node)]]
    STATE = common.chrome_state(neutral, per, '/privacy-policy/')
    return parts


def functions_php(site):
    return common.functions_php(site, {
        'about': [
            'The site looks exactly like the MT4GreyLabel.io HTML site because it uses the same files: the Tailwind CDN,',
            'the same tailwind.config.js, site.css and main.js, and the same HTML markup, stored as one Element block per',
            'HTML element (inc/element-block.php) so each element can be edited on its own. The theme adds no CSS of its',
            "own, and WordPress's own front-end CSS is switched off so it cannot change the design.",
        ],
        'editor_note': "the HTML site's fonts, site.css and Tailwind's output for its classes, so Element blocks\n"
                       "\t// look like the site in the editor. assets/editor/editor.css shows content that the site reveals with\n"
                       "\t// scripts (scroll animations, slides, menus). Never loaded on the site, which uses the Tailwind CDN.",
        'editor_styles': [
            'https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700;800&family=Moderustic:wght@400;500;600;700;800&display=swap',
            'assets/css/site.css', 'assets/editor/tailwind.css', 'assets/editor/editor.css',
        ],
        'html_attrs': 'class="scroll-smooth"',
        'body_class': 'bg-navy-deep text-white antialiased overflow-x-hidden',
        'theme_color': '#000420',
        'icons': [('icon', 'assets/favicon.svg', '', 'image/svg+xml'), ('icon', 'assets/favicon-32.png', '32x32', 'image/png'),
                  ('icon', 'assets/favicon-16.png', '16x16', 'image/png'), ('apple-touch-icon', 'assets/apple-touch-icon.png', '180x180', '')],
        'preconnect': [('https://fonts.googleapis.com', False), ('https://fonts.gstatic.com', True)],
        'styles': [
            ('fgl-fonts', 'https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@400;500;600;700;800&family=Moderustic:wght@400;500;600;700;800&display=swap'),
            ('fgl-site', 'assets/css/site.css'),
        ],
        'head_scripts': [('tailwindcss', 'https://cdn.tailwindcss.com', []),
                         ('fgl-tailwind-config', 'assets/js/tailwind.config.js', ['tailwindcss'])],
        # wp.js runs first: it sets the menu state before main.js adds its own elements (form honeypots...).
        'footer_scripts': [('fgl-main', 'assets/js/main.js', ['fgl-wp'], None)],
        # main.js sends the forms to this address (on the HTML site: /api/send/).
        'inline_before': {'fgl-main': "'window.MT4_FORM_ENDPOINT = ' . wp_json_encode( rest_url( 'mt4greylabel/v1/send' ) ) . ';'"},
        'wp_js_deps': [],
        'wp_js_strategy': None,
    })


WP_JS_TEMPLATE = """/* MT4GreyLabel theme: the few things WordPress needs on top of the HTML site's main.js. No styles of its own. */
(() => {
__SITEPATH__
__NAV__
__BAR__
})();

/* Sitemap page: the filter box, as on the HTML site's /sitemap/ page. */
(() => {
  const input = document.querySelector('[data-sm-filter]');
  if (!input) return;
  const cols = document.querySelectorAll('.sm-col');
  const status = document.querySelector('[data-sm-status]');
  const empty = document.querySelector('[data-sm-empty]');
  const total = document.querySelectorAll('.sm-list li').length;
  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    let shown = 0;
    cols.forEach(col => {
      let n = 0;
      col.querySelectorAll('li').forEach(li => {
        const ok = !q || li.textContent.toLowerCase().includes(q);
        li.hidden = !ok;
        if (ok) { n++; shown++; }
      });
      col.hidden = !n;
    });
    if (status) status.textContent = q ? shown + ' of ' + total + ' pages' : '';
    if (empty) empty.hidden = !!shown || !q;
  });
})();
"""

WP_JS = None

FORMS_PHP = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'mt4_forms.php'), encoding='utf-8').read()

EDITOR_CSS = """/* Block editor only (never loaded on the site): show what the site's scripts reveal, so it can be edited. */
.reveal, .rv, .hero-slide, .hero-slide [data-h], .mega { opacity: 1 !important; visibility: visible !important; transform: none !important; }
.hero-stage .hero-slide { position: relative !important; }
.tab-panel { display: block !important; }
"""


def extra_assets(site):
    out = []
    for f in glob.glob('assets/**/*', root_dir=ROOT, recursive=True):
        if os.path.isfile(os.path.join(ROOT, f)):
            out.append(('/' + f, f))
    return out


def after_build(site, out):
    global WP_JS
    js = WP_JS_TEMPLATE.replace('__SITEPATH__', common.SITE_PATH_JS.rstrip('\n'))
    js = js.replace('__NAV__', common.nav_state_js(STATE, REGION_SELECTORS).rstrip('\n'))
    js = js.replace('__BAR__', common.admin_bar_js('#site-header', 'sticky').rstrip('\n'))
    with open(os.path.join(out, 'assets/js/wp.js'), 'w', encoding='utf-8') as f:
        f.write(js)
    os.makedirs(os.path.join(out, 'assets/editor'), exist_ok=True)
    with open(os.path.join(out, 'assets/editor/editor.css'), 'w', encoding='utf-8') as f:
        f.write(EDITOR_CSS)
    common.tailwind_editor_css(out, os.path.join(ROOT, 'assets/js/tailwind.config.js'),
                               [os.path.join(out, 'inc/pages.json'), os.path.join(out, 'patterns/*.php'), os.path.join(ROOT, 'assets/js/*.js')],
                               extra_css='body { @apply bg-navy-deep text-white antialiased; }\n')
    # style.css: page count in the description.
    p = os.path.join(out, 'style.css')
    s = open(p, encoding='utf-8').read().replace('{n}', str(len(site.pages)))
    open(p, 'w', encoding='utf-8').write(s)
