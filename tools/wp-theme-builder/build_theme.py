"""Build a WordPress block theme from an HTML site, using the master ForexGreyLabel theme's codebase.

The theme prints the HTML site's own markup (one Element block per HTML element) and loads the HTML site's own
CSS and JS, so it looks and works exactly like the HTML site and adds no CSS of its own.

Usage: python3 build_theme.py <site-config.py> <master theme dir> <out dir>
"""
import importlib.util
import json
import os
import re
import shutil
import sys
from urllib.parse import urlsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import html2wp  # noqa: E402

HOST = 'site.test'
BASE = 'https://' + HOST


def load_config(path):
    spec = importlib.util.spec_from_file_location('site_config', path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read().replace('\r\n', '\n')


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(text)


def php_str(s):
    return "'" + s.replace('\\', '\\\\').replace("'", "\\'") + "'"


class Site:
    def __init__(self, cfg):
        self.cfg = cfg
        self.root = cfg.ROOT
        self.pages = cfg.pages()  # list of dicts: route, file, order, parent, template?
        self.routes = {p['route'] for p in self.pages}
        self.used_assets = set()

    # Map a URL on the HTML site to a WordPress address (placeholder form).
    def map_url(self, absu, mode):
        u = urlsplit(absu)
        if u.netloc != HOST:
            return None
        path = self.cfg.normalize_path(u.path) if hasattr(self.cfg, 'normalize_path') else u.path
        tail = (('?' + u.query) if u.query else '') + (('#' + u.fragment) if u.fragment else '')
        route = self.cfg.route_for_path(path)
        if route is not None:
            return ('%%HOME%%' if mode == 'page' else '%%PHPHOME:') + route + tail + ('' if mode == 'page' else '%%')
        theme_path = self.cfg.asset_path(path)
        if theme_path is None:
            return None
        self.used_assets.add((path, theme_path))
        if mode == 'page':
            return '%%THEME%%/' + theme_path + tail
        return '%%PHPTHEME:' + theme_path + tail + '%%'

    def converter(self, src, route, mode):
        page_url = BASE + (route if route.startswith('/') else '/' + route)
        text_fn = None
        if mode != 'page':
            text_fn = lambda s: re.sub(r'(&copy;|©)( ?)20\d\d', lambda m: m.group(1) + m.group(2) + '%%PHPYEAR%%', s)  # noqa: E731
        return html2wp.Converter(src, page_url, lambda a, o: self.map_url(a, mode),
                                 inline=getattr(self.cfg, 'INLINE', html2wp.INLINE),
                                 raw=getattr(self.cfg, 'RAW', html2wp.RAW), text_fn=text_fn)


def php_markup(s):
    s = re.sub(r'%%PHPTHEME:(.*?)%%', lambda m: "<?php echo esc_url( get_theme_file_uri( '" + m.group(1) + "' ) ); ?>", s)
    s = re.sub(r'%%PHPHOME:(.*?)%%', lambda m: "<?php echo esc_url( home_url( '" + m.group(1) + "' ) ); ?>", s)
    return s.replace('%%PHPYEAR%%', "<?php echo esc_html( gmdate( 'Y' ) ); ?>")


def pattern_file(slug, title, pslug, category, markup):
    return ('<?php\n/**\n * Title: ' + title + '\n * Slug: ' + slug + '/' + pslug + '\n * Categories: ' + category +
            '\n * Inserter: no\n */\n?>\n' + php_markup(markup) + '\n')


def meta(root, name=None, prop=None):
    for n in html2wp.find_all(root, lambda n: n.tag == 'meta'):
        if (name and html2wp.attr(n, 'name') == name) or (prop and html2wp.attr(n, 'property') == prop):
            return html2wp.attr(n, 'content') or ''
    return ''


def page_title_text(src, root):
    t = html2wp.find_all(root, lambda n: n.tag == 'title')
    if not t:
        return ''
    import html as h
    return h.unescape(src[t[0].s1:t[0].e0]).strip()


def breadcrumb_name(src, root):
    import html as h
    for n in html2wp.find_all(root, lambda n: n.tag == 'script' and html2wp.attr(n, 'type') == 'application/ld+json'):
        try:
            data = json.loads(src[n.s1:n.e0])
        except ValueError:
            continue
        for d in (data if isinstance(data, list) else [data]):
            if isinstance(d, dict) and d.get('@type') == 'BreadcrumbList' and d.get('itemListElement'):
                return h.unescape(d['itemListElement'][-1].get('name', ''))
    return ''


def build(cfg, master, out):
    site = Site(cfg)
    slug, name = cfg.SLUG, cfg.NAME
    if os.path.exists(out):
        shutil.rmtree(out)

    # 1. Generic code from the master theme.
    for rel in ['blocks/element/block.json', 'blocks/element/index.js', 'blocks/element/index.asset.php',
                'inc/element-block.php', 'inc/no-wp-css.php', 'inc/setup.php', 'inc/seo.php', 'inc/forms.php',
                'assets/js/setup.js', 'templates/index.html', 'templates/single.html', 'templates/404.html',
                'templates/page.html', 'templates/page-no-bar.html']:
        text = read(os.path.join(master, rel))
        text = text.replace('forexgreylabel/', slug + '/').replace("'forexgreylabel'", "'" + slug + "'")
        text = text.replace('"forexgreylabel"', '"' + slug + '"').replace('@package forexgreylabel', '@package ' + slug)
        text = text.replace('wp:pattern {"slug":"forexgreylabel/', 'wp:pattern {"slug":"' + slug + '/')
        text = text.replace('ForexGreyLabel website', name + ' website').replace('ForexGreyLabel Setup', name + ' Setup')
        text = text.replace('ForexGreyLabel theme', name + ' theme').replace('the 58 ForexGreyLabel pages', 'the ' + name + ' pages')
        text = text.replace('(58 pages,', '(' + str(len(site.pages)) + ' pages,')
        if rel == 'inc/setup.php':
            text = text.replace("(for example /forex-grey-label/pricing/)", '(for example ' + cfg.EXAMPLE_ROUTE + ')')
        if rel == 'inc/seo.php':
            text = text.replace("'assets/img/brand/forexgreylabel-banner.jpg'", php_str(cfg.OG_IMAGE))
        if rel == 'blocks/element/index.js' and not cfg.TAILWIND:
            text = text.replace("'Classes (Tailwind)'", "'Classes'")
        if rel == 'blocks/element/block.json' and not cfg.TAILWIND:
            text = text.replace('Tailwind classes', 'classes').replace('"tailwind", ', '')
        if rel.endswith('index.asset.php'):
            text = re.sub(r"'version'\s*=>\s*'[^']*'", "'version'      => '" + cfg.VERSION + "'", text)
        for a, b in getattr(cfg, 'CODE_REPLACE', {}).get(rel, []):
            assert a in text, (rel, a)
            text = text.replace(a, b)
        if hasattr(cfg, 'fix_code'):
            text = cfg.fix_code(rel, text)
        write(os.path.join(out, rel), text)
    write(os.path.join(out, 'inc/structure.php'), STRUCTURE_PHP.replace('@package x', '@package ' + slug))
    if getattr(cfg, 'FORMS_PHP', None):
        write(os.path.join(out, 'inc/forms.php'), cfg.FORMS_PHP.replace('@package x', '@package ' + slug))

    # 2. Pages.
    records = []
    for p in site.pages:
        src = cfg.fix_html(read(os.path.join(site.root, p['file'])), p['file'])
        root = html2wp.parse(src)
        main = cfg.main_node(root)
        # Relative links of the page resolve against the page's own address on the HTML site.
        conv = site.converter(src, cfg.page_url(p) if hasattr(cfg, 'page_url') else p['route'], 'page')
        content = conv.top(cfg.main_children(main) if hasattr(cfg, 'main_children') else main.children)
        content = content.replace('wp:forexgreylabel/element', 'wp:' + slug + '/element')
        rec = {
            'route': p['route'],
            'slug': p['route'].strip('/').split('/')[-1] if p['route'] != '/' else 'home',
            'parent': p['parent'],
            'title': p.get('title') or cfg.page_title(src, root, p),
            'order': p['order'],
            'seo_title': page_title_text(src, root),
            'description': meta(root, name='description'),
            'content': content,
        }
        if p.get('template'):
            rec['template'] = p['template']
        records.append(rec)
    records += getattr(cfg, 'EXTRA_RECORDS', [])
    write(os.path.join(out, 'inc/pages.json'), json.dumps(records, ensure_ascii=False, indent='\t') + '\n')

    # 3. Header, footer(s) and the 404 page as patterns.
    parts = cfg.chrome(site)  # dict: pattern slug -> (title, category, markup)
    for pslug, (title, category, markup) in parts.items():
        markup = markup.replace('wp:forexgreylabel/element', 'wp:' + slug + '/element')
        write(os.path.join(out, 'patterns', pslug + '.php'), pattern_file(slug, title, pslug, category, markup))
    tparts = [{'name': 'header', 'title': 'Header', 'area': 'header'}, {'name': 'footer', 'title': 'Footer', 'area': 'footer'}]
    custom = []
    write(os.path.join(out, 'parts/header.html'), '<!-- wp:pattern {"slug":"' + slug + '/header"} /-->\n')
    write(os.path.join(out, 'parts/footer.html'), '<!-- wp:pattern {"slug":"' + slug + '/footer"} /-->\n')
    if 'footer-no-bar' in parts:
        write(os.path.join(out, 'parts/footer-no-bar.html'), '<!-- wp:pattern {"slug":"' + slug + '/footer-no-bar"} /-->\n')
        tparts.append({'name': 'footer-no-bar', 'title': parts['footer-no-bar'][0], 'area': 'footer'})
        custom.append({'name': 'page-no-bar', 'title': cfg.NO_BAR_TEMPLATE_TITLE, 'postTypes': ['page']})
    else:
        os.remove(os.path.join(out, 'templates/page-no-bar.html'))
    theme_json = json.loads(read(os.path.join(master, 'theme.json')))
    theme_json['templateParts'] = tparts
    theme_json['customTemplates'] = custom
    write(os.path.join(out, 'theme.json'), json.dumps(theme_json, indent=2) + '\n')

    # 4. Head, scripts and forms: functions.php, wp.js, style.css.
    write(os.path.join(out, 'functions.php'), cfg.functions_php(site))
    if getattr(cfg, 'WP_JS', None):
        write(os.path.join(out, 'assets/js/wp.js'), cfg.WP_JS)
    write(os.path.join(out, 'style.css'), STYLE_CSS.format(name=name, uri=cfg.SITE_URL, author=cfg.AUTHOR,
                                                           desc=cfg.DESCRIPTION, version=cfg.VERSION, slug=slug))

    # 5. Assets: every file of the HTML site that the theme links to, plus the site's own CSS/JS and extra files.
    for path, theme_path in sorted(site.used_assets) + list(cfg.extra_assets(site)):
        srcf = os.path.join(site.root, path.lstrip('/'))
        if os.path.isfile(srcf):
            dst = os.path.join(out, theme_path)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copyfile(srcf, dst)
        else:
            print('missing asset', path)
    # The site's stylesheets: root-relative url() paths become paths relative to the stylesheet inside the theme.
    for path, theme_path in sorted(site.used_assets) + list(cfg.extra_assets(site)):
        if theme_path.endswith('.css') and os.path.isfile(os.path.join(out, theme_path)):
            fix_css(site, os.path.join(out, theme_path), path, theme_path)
    if hasattr(cfg, 'after_build'):
        cfg.after_build(site, out)
    return site, records


def fix_css(site, file, site_path, theme_path):
    from urllib.parse import urljoin
    css = read(file)

    def repl(m):
        q, u = m.group(1), m.group(2).strip()
        if re.match(r'^(data:|https?:|//|#)', u):
            return m.group(0)
        absu = urljoin(BASE + site_path, u)
        mapped = site.map_url(absu, 'page')
        if not mapped or not mapped.startswith('%%THEME%%/'):
            return m.group(0)
        target = mapped[len('%%THEME%%/'):]
        rel = os.path.relpath(target.split('?')[0].split('#')[0], os.path.dirname(theme_path))
        return 'url(' + q + rel + target[len(target.split('?')[0].split('#')[0]):] + q + ')'
    new = re.sub(r'url\(\s*([\'"]?)([^)\'"]+)\1\s*\)', repl, css)
    for a, b in getattr(site.cfg, 'CSS_REPLACE', {}).get(theme_path, []):
        assert a in new, (theme_path, a)
        new = new.replace(a, b)
    if new != css:
        write(file, new)


STYLE_CSS = """/*
Theme Name: {name}
Theme URI: {uri}
Author: {author}
Description: {desc}
Version: {version}
Requires at least: 6.6
Tested up to: 7.1
Requires PHP: 7.4
License: GNU General Public License v2 or later
License URI: https://www.gnu.org/licenses/gpl-2.0.html
Text Domain: {slug}
Tags: full-site-editing, block-patterns, one-column, custom-colors
*/

/* This theme intentionally has no CSS: the design comes from the HTML site's own classes and stylesheets. */
"""

STRUCTURE_PHP = """<?php
/**
 * Keeps the page structure of the HTML site on the front end.
 *
 * WordPress wraps the header and footer template parts and the page content in extra <div> elements. The HTML
 * site has none, and its CSS and JS depend on that: a sticky header only sticks when its parent is the page, and
 * scripts look for sections that are direct children of <main>. So those wrappers are left out on the site.
 * The block editor is not affected.
 *
 * @package x
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The HTML inside the outermost element of $html.
 *
 * @param string $html Block output.
 * @return string
 */
function fgl_unwrap( $html ) {
	if ( preg_match( '/\\A\\s*<(div|main|header|footer|section)\\b[^>]*>(.*)<\\/\\1>\\s*\\z/s', $html, $m ) ) {
		return $m[2];
	}
	return $html;
}

add_filter( 'render_block_core/template-part', function ( $html ) {
	return is_admin() ? $html : fgl_unwrap( $html );
} );

add_filter( 'render_block_core/post-content', function ( $html ) {
	return is_admin() ? $html : fgl_unwrap( $html );
} );

/**
 * WordPress runs the whole page template (header and footer included) through the same filters as post content:
 * curly quotes and dashes, and extra image attributes. inc/no-wp-css.php turns them off for the content; these
 * turn them off for the template too, so the header and footer are printed exactly as stored.
 */
add_action( 'template_redirect', function () {
	add_filter( 'run_wptexturize', '__return_false' );
	add_filter( 'wp_lazy_loading_enabled', '__return_false' );
	add_filter( 'wp_img_tag_add_decoding_attr', '__return_false' );
	add_filter( 'wp_img_tag_add_loading_optimization_attrs', '__return_false' );
	add_filter( 'wp_img_tag_add_width_and_height_attr', '__return_false' );
	add_filter( 'wp_img_tag_add_srcset_and_sizes_attr', '__return_false' );
	add_filter( 'wp_img_tag_add_auto_sizes', '__return_false' );
	add_filter( 'wp_iframe_tag_add_loading_attr', '__return_false' );
	add_filter( 'wp_get_loading_optimization_attributes', '__return_empty_array' );
} );
"""


if __name__ == '__main__':
    cfg = load_config(sys.argv[1])
    site, records = build(cfg, os.path.abspath(sys.argv[2]), os.path.abspath(sys.argv[3]))
    print('pages', len(records), 'assets', len(site.used_assets))
