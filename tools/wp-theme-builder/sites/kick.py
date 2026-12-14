"""MT4 Grey Label (https://mt4-grey-label-kickgent-next.vercel.app/), repository omarreact/mt4-grey-label-kickgent-next.

A Next.js site. The theme is built from its static export (`next build`, output: "export", in KICK_OUT): the HTML that
Next.js renders on the server. What React does in the browser on top of that HTML (menus, hero slides, tabs, the
inner page hero images, scroll animations) is done by assets/js/site.js, written from the React components.
"""
import glob
import html as h
import json
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import common  # noqa: E402
import html2wp  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.environ.get('KICK_REPO', os.path.join(HERE, '../../build/kick'))
ROOT = os.environ.get('KICK_OUT', os.path.join(REPO, 'out'))
SLUG = 'mt4greylabel-kickgent'
NAME = 'MT4 Grey Label Kickgent'
SITE_URL = 'https://mt4-grey-label-kickgent-next.vercel.app/'
AUTHOR = 'MT4 Grey Label'
VERSION = '1.0.0'
TAILWIND = True
EXAMPLE_ROUTE = '/mt4-grey-label/'
OG_IMAGE = 'assets/brand/mt4-grey-label-icon.svg'
DESCRIPTION = ('Block theme for the MT4 Grey Label Next.js site that looks exactly like it: it uses the stylesheets '
               'Next.js builds from the site, its brand files and the HTML markup Next.js renders, and adds no CSS of its '
               'own. What React does in the browser is done by assets/js/site.js. Every element of the pages, the header '
               'and the footer is its own block that you can select and edit in WordPress. Includes a one-click importer '
               'for all {n} pages.')

# <div id="main-content"> holds each page on the Next.js site (app/layout.tsx); the master theme's templates print
# <main id="main">.
_MAIN_A = '{"tagName":"main","anchor":"main","layout":{"type":"default"}} -->\n<main class="wp-block-group" id="main">'
_MAIN_B = '{"anchor":"main-content","layout":{"type":"default"}} -->\n<div class="wp-block-group" id="main-content">'


def fix_code(rel, text):
    if rel.startswith('templates/'):
        assert _MAIN_A in text, rel
        text = text.replace(_MAIN_A, _MAIN_B).replace('</main>\n<!-- /wp:group -->', '</div>\n<!-- /wp:group -->')
    return text


def fix_html(src, file):
    # React's markers in server-rendered HTML: Suspense boundaries, the separator between text pieces, and the hidden
    # <div> Next.js streams metadata into. None of them are content.
    src = src.replace('<div hidden=""><!--$--><!--/$--></div>', '')
    return src.replace('<!--$-->', '').replace('<!--/$-->', '').replace('<!-- -->', '')


def _route(file):
    return '/' if file == 'index.html' else '/' + file[:-len('index.html')]


def _sitemap_labels():
    sm = fix_html(open(os.path.join(ROOT, 'sitemap/index.html'), encoding='utf-8').read(), '')
    sm = sm[sm.index('data-sitemap'):]
    out = []
    for href, label in re.findall(r'<a [^>]*href="([^"]+)"[^>]*><span[^>]*>([^<]*)</span><code', sm):
        out.append((href if href.endswith('/') else href + '/', h.unescape(label)))
    return out


def pages():
    files = sorted(f for f in glob.glob('**/index.html', root_dir=ROOT, recursive=True) if not f.startswith(('404/', '_next/')))
    routes = [_route(f) for f in files]
    labels = dict(_sitemap_labels())
    order = ['/'] + [r for r, _ in _sitemap_labels() if r != '/']
    order += [r for r in routes if r not in order]
    out = []
    for f, r in zip(files, routes):
        title = 'Home' if r == '/' else labels.get(r)
        out.append({'route': r, 'file': f, 'order': order.index(r), 'parent': '', 'title': title})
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
    if path.startswith('/_next/static/css/'):
        return 'assets/css/' + path.rsplit('/', 1)[1]
    if os.path.isfile(os.path.join(ROOT, path.lstrip('/'))) and not path.startswith('/_next/'):
        return 'assets' + path
    return None


def main_node(root):
    return html2wp.find_all(root, lambda n: n.tag == 'div' and html2wp.attr(n, 'id') == 'main-content')[0]


def page_title(src, root, p):
    from build_theme import page_title_text
    return re.sub(r'\s*\|\s*MT4 Grey Label$', '', page_title_text(src, root))


NEUTRAL = 'sitemap/index.html'
REGION_SELECTORS = ['body > .wp-site-blocks > a[href="#main-content"], [data-site-header]',
                    '#main-content ~ section, #main-content ~ footer, #main-content ~ button[data-scroll-top]']


def _regions(file):
    src = fix_html(open(os.path.join(ROOT, file), encoding='utf-8').read(), file)
    root = html2wp.parse(src)
    before, after = common.body_parts(root, main_node(root))
    return src, root, common.strip_scripts(before), common.strip_scripts(after)


STATE = None


def chrome(site):
    global STATE
    src, root, before, after = _regions(NEUTRAL)
    conv = site.converter(src, '/sitemap/', 'pattern')
    parts = {
        'header': ('Header', 'header', conv.top(before)),
        'footer': ('Footer', 'footer', conv.top(after)),
    }
    s404, r404, _, _ = _regions('404.html')
    conv = site.converter(s404, '/404.html', 'pattern')
    parts['not-found'] = ('Page not found', 'text', conv.top(main_node(r404).children))
    neutral = [[n for n in before if isinstance(n, html2wp.Node)], [n for n in after if isinstance(n, html2wp.Node)]]
    per = {}
    for p in site.pages:
        _, _, b, a = _regions(p['file'])
        per[p['route']] = [[n for n in b if isinstance(n, html2wp.Node)], [n for n in a if isinstance(n, html2wp.Node)]]
    STATE = common.chrome_state(neutral, per, '/sitemap/')
    return parts


def _css_files():
    s = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    return [u.rsplit('/', 1)[1] for u in re.findall(r'<link rel="stylesheet" href="(/_next/static/css/[^"]+)"', s)]


def functions_php(site):
    css = _css_files()
    return common.functions_php(site, {
        'about': [
            'The site looks exactly like the MT4 Grey Label Next.js site because it uses the same files: the stylesheets',
            'Next.js builds for the site (assets/css/), its brand files and the HTML markup Next.js renders, stored as one',
            'Element block per HTML element (inc/element-block.php) so each element can be edited on its own. What React',
            'does in the browser is done by assets/js/site.js. The theme adds no CSS of its own, and WordPress\'s own',
            'front-end CSS is switched off so it cannot change the design.',
        ],
        'editor_note': "the site's stylesheets, so Element blocks look like the site in the editor (assets/editor/:\n"
                       "\t// copies of assets/css/ outside of CSS layers and with the site's positioning !important, so that the\n"
                       "\t// editor's own styles do not win over them). Never loaded on the site.",
        'editor_styles': ['assets/editor/' + c for c in css] + ['assets/editor/editor.css'],
        'theme_color': '#6D28D9',
        'icons': [('icon', 'assets/brand/mt4-grey-label-icon.svg', '', 'image/svg+xml'), ('icon', 'assets/icon.svg', '', 'image/svg+xml'),
                  ('apple-touch-icon', 'assets/brand/mt4-grey-label-icon.svg', '', '')],
        'head_raw_php': ["'<link rel=\"manifest\" href=\"' . esc_url( get_theme_file_uri( 'assets/site.webmanifest' ) ) . '\">'"],
        'styles': [('kg-style-' + str(i), 'assets/css/' + c) for i, c in enumerate(css)],
        'footer_scripts': [('kg-site', 'assets/js/site.js', ['fgl-wp'], 'defer')],
        'wp_js_deps': [],
        'wp_js_strategy': 'defer',
    })


WP_JS_TEMPLATE = """/* MT4 Grey Label theme: the few things WordPress needs on top of assets/js/site.js. No styles of its own. */
(() => {
__SITEPATH__
__NAV__
__BAR__
})();
"""

EDITOR_CSS = """/* Block editor only (never loaded on the site): show what the site's scripts reveal, so it can be edited. */
.editor-styles-wrapper [data-hero-copy], .editor-styles-wrapper [data-journey-panel] { visibility: visible !important; opacity: 1 !important; }
"""


def extra_assets(site):
    out = []
    for f in glob.glob('**/*', root_dir=ROOT, recursive=True):
        if os.path.isfile(os.path.join(ROOT, f)) and not f.startswith('_next/') and not f.endswith(('.html', '.txt')):
            out.append(('/' + f, 'assets/' + f))
    for c in _css_files():
        out.append(('/_next/static/css/' + c, 'assets/css/' + c))
    return out


def _backgrounds():
    src = open(os.path.join(REPO, 'components/KickgentExperience.tsx'), encoding='utf-8').read()
    block = src[src.index('const innerPageBackgrounds'):]
    block = block[block.index('{') + 1:block.index('};')]
    return dict(re.findall(r'"?([\w-]+)"?\s*:\s*"([^"]+)"', block))


def after_build(site, out):
    js = WP_JS_TEMPLATE.replace('__SITEPATH__', common.SITE_PATH_JS.rstrip('\n'))
    js = js.replace('__NAV__', common.nav_state_js(STATE, REGION_SELECTORS).rstrip('\n'))
    js = js.replace('__BAR__', common.admin_bar_js('[data-site-header]', 'fixed').rstrip('\n'))
    with open(os.path.join(out, 'assets/js/wp.js'), 'w', encoding='utf-8') as f:
        f.write(js)
    site_js = open(os.path.join(HERE, 'kick_site.js'), encoding='utf-8').read()
    site_js = site_js.replace('__BACKGROUNDS__', json.dumps(_backgrounds(), indent=2).replace('\n', '\n  '))
    with open(os.path.join(out, 'assets/js/site.js'), 'w', encoding='utf-8') as f:
        f.write(site_js)
    os.makedirs(os.path.join(out, 'assets/editor'), exist_ok=True)
    with open(os.path.join(out, 'assets/editor/editor.css'), 'w', encoding='utf-8') as f:
        f.write(EDITOR_CSS)
    for c in _css_files():
        css = open(os.path.join(out, 'assets/css', c), encoding='utf-8').read()
        with open(os.path.join(out, 'assets/editor', c), 'w', encoding='utf-8') as f:
            f.write('/* Block editor only: assets/css/' + c + ' for the editor (generated by the theme builder). */\n'
                    + common.editor_important(common.unlayer(css)))
    # The web manifest's icon: an address relative to the manifest, so it works wherever WordPress is installed.
    p = os.path.join(out, 'assets/site.webmanifest')
    m = json.load(open(p, encoding='utf-8'))
    for icon in m.get('icons', []):
        if icon['src'].startswith('/'):
            icon['src'] = '.' + icon['src']
    with open(p, 'w', encoding='utf-8') as f:
        f.write(json.dumps(m, indent=2) + '\n')
    p = os.path.join(out, 'style.css')
    s = open(p, encoding='utf-8').read().replace('{n}', str(len(site.pages)))
    open(p, 'w', encoding='utf-8').write(s)
