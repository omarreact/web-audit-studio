"""Forex Trade Technology (https://forex-trade-technology-omar.vercel.app/), repository omarreact/Forex-Trade-Technology-Omar.

A Next.js site. The theme is built from its static export (GITHUB_PAGES_EXPORT=true next build, in FTT_OUT, with
basePath '' so that addresses start at the site root): the HTML that Next.js renders on the server. What React does
in the browser on top of that HTML (the menus, the home page slides and carousel, the sitemap filter, the contact and
feedback forms, the back-to-top button) is done by assets/js/site.js, written from the React components. The forms
are sent by inc/forms.php, written from app/api/contact/route.ts.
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
REPO = os.environ.get('FTT_REPO', os.path.join(HERE, '../../build/ftt'))
ROOT = os.environ.get('FTT_OUT', os.path.join(REPO, 'out'))
SLUG = 'forex-trade-technology'
NAME = 'Forex Trade Technology'
SITE_URL = 'https://forex-trade-technology-omar.vercel.app/'
AUTHOR = 'Forex Trade Technology'
VERSION = '1.0.0'
TAILWIND = False
EXAMPLE_ROUTE = '/solutions/brokerage-setup/'
OG_IMAGE = 'assets/FTT-logo.jpeg'
DESCRIPTION = ('Block theme for the Forex Trade Technology Next.js site that looks exactly like it: it uses the '
               'stylesheets Next.js builds from the site, its images and the HTML markup Next.js renders, and adds no CSS '
               'of its own. What React does in the browser is done by assets/js/site.js. Every element of the pages, the '
               'header and the footer is its own block that you can select and edit in WordPress. Includes a one-click '
               'importer for all {n} pages.')

# <main id="main-content" class="bs-main ..."> holds each page on the Next.js site (templates/PageTemplate.tsx), and
# <main class="bs-missing bs-shell"> the page that is not found (app/not-found.tsx); the master theme's templates print
# <main id="main">.
_MAIN_A = '{"tagName":"main","anchor":"main","layout":{"type":"default"}} -->\n<main class="wp-block-group" id="main">'
_MAIN_CLASS = 'bs-main bs-v4-dense bs-v5 bs-clean-page'
_MAIN_B = ('{"tagName":"main","anchor":"main-content","className":"' + _MAIN_CLASS + '","layout":{"type":"default"}} -->\n'
           '<main class="wp-block-group ' + _MAIN_CLASS + '" id="main-content">')
_MAIN_404 = ('{"tagName":"main","className":"bs-missing bs-shell","layout":{"type":"default"}} -->\n'
             '<main class="wp-block-group bs-missing bs-shell">')


# The pages under /products/, /solutions/ and /technology/ need a parent page in WordPress, but the Next.js site has
# no page at those addresses (they are not found). The importer creates the three parents as private pages with no
# content: they give the child pages their addresses, and visitors get the "page not found" page there, as on the
# Next.js site. The setup screen counts only the site's own pages.
EXTRA_RECORDS = [{'route': '/' + s + '/', 'slug': s, 'parent': '', 'title': t, 'order': 100 + i, 'seo_title': '',
                  'description': '', 'content': '', 'status': 'private'}
                 for i, (s, t) in enumerate([('solutions', 'Solutions'), ('products', 'Products'), ('technology', 'Technology')])]
CODE_REPLACE = {'inc/setup.php': [
    ("\t\t'post_status'  => 'publish',", "\t\t'post_status'  => isset( $p['status'] ) ? $p['status'] : 'publish',"),
    ("\tforeach ( fgl_setup_pages() as $p ) {\n\t\t$page = get_page_by_path(",
     "\tforeach ( fgl_setup_pages() as $p ) {\n\t\tif ( isset( $p['status'] ) ) {\n\t\t\tcontinue;\n\t\t}\n\t\t$page = get_page_by_path("),
    ("return array( 'found' => $found, 'total' => count( fgl_setup_pages() ) );",
     "return array( 'found' => $found, 'total' => count( array_filter( fgl_setup_pages(), function ( $p ) {\n\t\treturn ! isset( $p['status'] );\n\t} ) ) );"),
]}


def fix_code(rel, text):
    if rel.startswith('templates/'):
        assert _MAIN_A in text, rel
        text = text.replace(_MAIN_A, _MAIN_404 if rel == 'templates/404.html' else _MAIN_B)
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
    sm = sm[sm.index('bs-sm-grid'):]
    out = []
    for href, label in re.findall(r'<a [^>]*href="([^"]+)"[^>]*><span[^>]*>([^<]*)</span><code', sm):
        out.append((href if href.endswith('/') else href + '/', h.unescape(label)))
    return out


def _title(file):
    s = open(os.path.join(ROOT, file), encoding='utf-8').read()
    t = h.unescape(re.search(r'<title>([^<]*)</title>', s).group(1))
    return re.sub(r'\s*\|.*$', '', t)


def pages():
    files = sorted(f for f in glob.glob('**/index.html', root_dir=ROOT, recursive=True) if not f.startswith(('404/', '_next/')))
    routes = [_route(f) for f in files]
    labels = dict(_sitemap_labels())
    order = ['/'] + [r for r, _ in _sitemap_labels() if r != '/']
    order += [r for r in routes if r not in order]
    out = []
    for f, r in zip(files, routes):
        title = 'Home' if r == '/' else labels.get(r) or _title(f)
        parent = '/' + r.strip('/').split('/')[0] + '/' if r.count('/') > 2 else ''
        out.append({'route': r, 'file': f, 'order': order.index(r), 'parent': parent, 'title': title})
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
    return html2wp.find_all(root, lambda n: n.tag == 'main')[0]


def page_title(src, root, p):
    return p['title']


NEUTRAL = 'sitemap/index.html'
REGION_SELECTORS = ['body > .wp-site-blocks > a[href="#main-content"], header.bs-site-header',
                    '#main-content ~ footer, #main-content ~ button']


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


def _body_style():
    s = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    return re.search(r'<body style="([^"]*)"', s).group(1)


def functions_php(site):
    css = _css_files()
    return common.functions_php(site, {
        'about': [
            'The site looks exactly like the Forex Trade Technology Next.js site because it uses the same files: the',
            'stylesheets Next.js builds for the site (assets/css/), its images and the HTML markup Next.js renders, stored',
            'as one Element block per HTML element (inc/element-block.php) so each element can be edited on its own. What',
            'React does in the browser is done by assets/js/site.js. The theme adds no CSS of its own, and WordPress\'s own',
            'front-end CSS is switched off so it cannot change the design.',
        ],
        'editor_note': "the site's stylesheets, so Element blocks look like the site in the editor (assets/editor/:\n"
                       "\t// copies of assets/css/ outside of CSS layers and with the site's positioning !important, so that the\n"
                       "\t// editor's own styles do not win over them). Never loaded on the site.",
        'editor_styles': ['assets/editor/' + c for c in css] + ['assets/editor/editor.css'],
        # The site's colours and sizes, as CSS variables on <body> (theme/css-variables.ts on the Next.js site).
        'body_attrs': 'style="' + _body_style() + '"',
        'styles': [('ftt-style-' + str(i), 'assets/css/' + c) for i, c in enumerate(css)],
        'footer_scripts': [('ftt-site', 'assets/js/site.js', ['fgl-wp'], 'defer')],
        # site.js sends the forms to this address (on the Next.js site: /api/contact).
        'inline_before': {'ftt-site': "'window.FTT_FORM_ENDPOINT = ' . wp_json_encode( rest_url( 'ftt/v1/contact' ) ) . ';'"},
        'wp_js_deps': [],
        'wp_js_strategy': 'defer',
    })


FORMS_PHP = open(os.path.join(HERE, 'ftt_forms.php'), encoding='utf-8').read()

WP_JS_TEMPLATE = """/* Forex Trade Technology theme: the few things WordPress needs on top of assets/js/site.js. No styles of its own. */
(() => {
__SITEPATH__
__NAV__
__BAR__
})();
"""


def extra_assets(site):
    out = []
    for f in glob.glob('*', root_dir=ROOT):
        if os.path.isfile(os.path.join(ROOT, f)) and f.endswith(('.png', '.jpeg', '.jpg', '.svg', '.webp', '.ico')):
            out.append(('/' + f, 'assets/' + f))
    for c in _css_files():
        out.append(('/_next/static/css/' + c, 'assets/css/' + c))
    return out


def after_build(site, out):
    js = WP_JS_TEMPLATE.replace('__SITEPATH__', common.SITE_PATH_JS.rstrip('\n'))
    js = js.replace('__NAV__', common.nav_state_js(STATE, REGION_SELECTORS).rstrip('\n'))
    js = js.replace('__BAR__', common.admin_bar_js('header.bs-site-header', 'sticky').rstrip('\n'))
    with open(os.path.join(out, 'assets/js/wp.js'), 'w', encoding='utf-8') as f:
        f.write(js)
    cfg = json.load(open(os.path.join(REPO, 'content/site.config.json'), encoding='utf-8'))
    form = json.load(open(os.path.join(REPO, 'content/form.config.json'), encoding='utf-8'))
    home = json.load(open(os.path.join(REPO, 'content/pages/home.json'), encoding='utf-8'))
    interval = re.search(r'"intervalMs":\s*(\d+)', json.dumps(home)).group(1)
    site_js = open(os.path.join(HERE, 'ftt_site.js'), encoding='utf-8').read()
    site_js = (site_js.replace('__SLIDER_INTERVAL__', interval)
               .replace('__SUBMITTING__', json.dumps(form['submitting'], ensure_ascii=False))
               .replace('__SCROLL_THRESHOLD__', str(cfg['features']['scrollToTop']['threshold'])))
    with open(os.path.join(out, 'assets/js/site.js'), 'w', encoding='utf-8') as f:
        f.write(site_js)
    os.makedirs(os.path.join(out, 'assets/editor'), exist_ok=True)
    with open(os.path.join(out, 'assets/editor/editor.css'), 'w', encoding='utf-8') as f:
        f.write('/* Block editor only (never loaded on the site): the CSS variables the site sets on <body>, and the\n'
                '   home page slides one under the other so each can be edited. */\n'
                '.editor-styles-wrapper { ' + _body_style().replace(';', '; ') + '; }\n'
                '.editor-styles-wrapper .bs-slide { position: relative !important; opacity: 1 !important; visibility: visible !important; }\n')
    for c in _css_files():
        css = open(os.path.join(out, 'assets/css', c), encoding='utf-8').read()
        with open(os.path.join(out, 'assets/editor', c), 'w', encoding='utf-8') as f:
            # The pages' sections are styled inside <main class="bs-main bs-v4-dense bs-v5 bs-clean-page">; in the
            # editor, the page content sits in .is-root-container instead.
            css = re.sub(r'\.(?:bs-main|bs-v4-dense|bs-v5|bs-clean-page)(?![\w-])', '.is-root-container',
                         common.editor_important(common.unlayer(css)))
            f.write('/* Block editor only: assets/css/' + c + ' for the editor (generated by the theme builder). */\n' + css)
    p = os.path.join(out, 'style.css')
    s = open(p, encoding='utf-8').read().replace('{n}', str(len(site.pages)))
    open(p, 'w', encoding='utf-8').write(s)
