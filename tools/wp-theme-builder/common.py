"""Shared pieces for the site configs: page discovery, chrome (header/footer/404) and functions.php."""
import json
import os
import re
import subprocess

import html2wp


def php_str(s):
    return "'" + s.replace('\\', '\\\\').replace("'", "\\'") + "'"


def body_parts(root, main):
    body = html2wp.find_all(root, lambda n: n.tag == 'body')[0]
    kids = body.children
    i = kids.index(main)
    return kids[:i], kids[i + 1:]


def strip_scripts(nodes):
    return [n for n in nodes if not (isinstance(n, html2wp.Node) and n.tag in ('script', 'noscript', 'style', 'link', 'template'))]


def functions_php(site, head):
    """functions.php in the master theme's form.

    head keys: about (doc comment lines), html_attrs (string printed in <html>), body_class, theme_color,
    icons [(rel, theme path, sizes or '', type or '')], styles [(handle, url or theme path)],
    head_scripts [(handle, url or theme path, deps)], footer_scripts [(handle, url or theme path, deps, strategy)],
    inline_before {handle: js}, editor_styles [url or theme path], wp_js_deps [handles], wp_js_data {key: php expr}.
    """
    cfg = site.cfg

    def src(u):
        return php_str(u) if re.match(r'^https?://', u) else "get_theme_file_uri( " + php_str(u) + " )"

    lines = []
    w = lines.append
    w('<?php')
    w('/**')
    w(' * ' + cfg.NAME + ' theme.')
    w(' *')
    for l in head['about']:
        w((' * ' + l).rstrip())
    w(' *')
    w(' * @package ' + cfg.SLUG)
    w(' */')
    w('')
    w("if ( ! defined( 'ABSPATH' ) ) {")
    w('\texit;')
    w('}')
    w('')
    w("define( 'FGL_VERSION', " + php_str(cfg.VERSION) + ' );')
    w("define( 'FGL_DIR', get_template_directory() );")
    w('')
    for inc in ['no-wp-css', 'structure', 'element-block', 'forms', 'seo', 'setup']:
        w("require FGL_DIR . '/inc/" + inc + ".php';")
    w('')
    w("add_action( 'after_setup_theme', function () {")
    w("\tadd_theme_support( 'title-tag' );")
    w("\tadd_theme_support( 'responsive-embeds' );")
    w("\tadd_theme_support( 'html5', array( 'search-form', 'gallery', 'caption', 'style', 'script' ) );")
    w("\t// Block editor only: " + head['editor_note'])
    w("\tadd_theme_support( 'editor-styles' );")
    w('\tadd_editor_style( array(')
    for e in head['editor_styles']:
        w('\t\t' + php_str(e) + ',')
    w('\t) );')
    w('} );')
    w('')
    if head.get('html_attrs'):
        w('/** <html> attributes of the HTML site. */')
        w("add_filter( 'language_attributes', function ( $output, $doctype ) {")
        w("\tif ( 'html' !== $doctype || is_admin() ) {")
        w('\t\treturn $output;')
        w('\t}')
        w("\treturn $output . ' " + head['html_attrs'].replace("'", "\\'") + "';")
        w('}, 10, 2 );')
        w('')
    if head.get('body_class'):
        w('/** <body> classes of the HTML site. */')
        w("add_filter( 'body_class', function ( $classes ) {")
        w("\treturn array_merge( $classes, explode( ' ', " + php_str(head['body_class']) + ' ) );')
        w('} );')
        w('')
    if head.get('body_attrs'):
        # Attributes of the HTML site's <body> that the body_class filter cannot add (an inline style). The <body> tag
        # sits between the end of wp_head and wp_body_open in every block template (wp-includes/template-canvas.php):
        # buffer exactly that piece of output and add the attributes to the tag.
        w('/** <body> attributes of the HTML site other than classes. */')
        w("add_action( 'wp_head', function () {")
        w('\tob_start();')
        w('}, PHP_INT_MAX );')
        w("add_action( 'wp_body_open', function () {")
        w('\t$html = ob_get_clean();')
        w("\techo preg_replace( '/<body\\b([^>]*)>/', '<body$1 ' . " + php_str(head['body_attrs']) + " . '>', (string) $html, 1 ); // phpcs:ignore WordPress.Security.EscapeOutput")
        w('}, -PHP_INT_MAX );')
        w('')
    w('/** Head of the HTML site: theme colour, icons and font preconnects. */')
    w("add_action( 'wp_head', function () {")
    if head.get('theme_color'):
        w("\techo '<meta name=\"theme-color\" content=\"" + head['theme_color'] + "\">' . \"\\n\";")
    if head.get('icons'):
        w('\t// A site icon chosen in Settings > General wins; otherwise the theme\'s brand icons.')
        w('\tif ( ! has_site_icon() ) {')
        for rel, path, sizes, typ in head['icons']:
            extra = (' sizes="' + sizes + '"' if sizes else '') + (' type="' + typ + '"' if typ else '')
            w("\t\techo '<link rel=\"" + rel + "\" href=\"' . esc_url( get_theme_file_uri( " + php_str(path) + " ) ) . '\"" + extra + ">' . \"\\n\";")
        w('\t}')
    for pre in head.get('preconnect', []):
        w("\techo '<link rel=\"preconnect\" href=\"" + pre[0] + "\"" + (' crossorigin' if pre[1] else '') + ">' . \"\\n\";")
    for raw in head.get('head_raw', []):
        w('\techo ' + php_str(raw) + ' . "\\n";')
    for expr in head.get('head_raw_php', []):
        w('\techo ' + expr + ' . "\\n";')
    w('}, 2 );')
    w('')
    w("add_action( 'wp_enqueue_scripts', function () {")
    for handle, u in head['styles']:
        if re.match(r'^https?://', u):
            w('\t// phpcs:ignore WordPress.WP.EnqueuedResourceParameters.MissingVersion -- the URL must stay as it is.')
            w("\twp_enqueue_style( " + php_str(handle) + ', ' + src(u) + ', array(), null );')
        else:
            w("\twp_enqueue_style( " + php_str(handle) + ', ' + src(u) + ', array(), FGL_VERSION );')
    for handle, u, deps, *rest in head.get('head_scripts', []):
        dep = 'array( ' + ', '.join(php_str(d) for d in deps) + ' )' if deps else 'array()'
        args = "array( 'in_footer' => false, 'strategy' => " + php_str(rest[0]) + ' )' if rest and rest[0] else 'false'
        if re.match(r'^https?://', u):
            w('\t// phpcs:ignore WordPress.WP.EnqueuedResourceParameters.MissingVersion -- the URL must stay as it is.')
            w("\twp_enqueue_script( " + php_str(handle) + ', ' + src(u) + ', ' + dep + ', null, ' + args + ' );')
        else:
            w("\twp_enqueue_script( " + php_str(handle) + ', ' + src(u) + ', ' + dep + ', FGL_VERSION, ' + args + ' );')
    for handle, u, deps, strategy in head.get('footer_scripts', []):
        dep = 'array( ' + ', '.join(php_str(d) for d in deps) + ' )' if deps else 'array()'
        ver = 'null' if re.match(r'^https?://', u) else 'FGL_VERSION'
        args = "array( 'in_footer' => true" + (", 'strategy' => " + php_str(strategy) if strategy else '') + ' )'
        w("\twp_enqueue_script( " + php_str(handle) + ', ' + src(u) + ', ' + dep + ', ' + ver + ', ' + args + ' );')
    for line in head.get('enqueue_php', []):
        w('\t' + line)
    for handle, js in head.get('inline_before', {}).items():
        w("\twp_add_inline_script( " + php_str(handle) + ', ' + js + ", 'before' );")
    deps = 'array( ' + ', '.join(php_str(d) for d in head.get('wp_js_deps', [])) + ' )' if head.get('wp_js_deps') else 'array()'
    strategy = head.get('wp_js_strategy', 'defer')
    w("\twp_enqueue_script( 'fgl-wp', get_theme_file_uri( 'assets/js/wp.js' ), " + deps + ", FGL_VERSION, array( 'in_footer' => true" + (", 'strategy' => " + php_str(strategy) if strategy else '') + " ) );")
    w("\twp_localize_script( 'fgl-wp', 'fglWp', array(")
    w("\t\t'home' => untrailingslashit( wp_make_link_relative( home_url( '/' ) ) ) . '/',")
    for k, v in head.get('wp_js_data', {}).items():
        w('\t\t' + php_str(k) + ' => ' + v + ',')
    w('\t) );')
    w('} );')
    return '\n'.join(lines) + '\n'


def tailwind_editor_css(out, config_js, content_globs, extra_css='', extra_js=''):
    """Tailwind's output for the classes the theme uses, for the block editor only (assets/editor/tailwind.css)."""
    work = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tw')
    os.makedirs(work, exist_ok=True)
    if not os.path.exists(os.path.join(work, 'node_modules', 'tailwindcss')):
        subprocess.run(['npm', 'install', '--silent', 'tailwindcss@3'], cwd=work, check=True)
    cfg_js = os.path.join(work, 'tw.config.cjs')
    with open(cfg_js, 'w') as f:
        f.write('const tailwind = {};\n' + re.sub(r'^\s*try\s*\{.*?\}\s*catch\s*\([^)]*\)\s*\{\s*\}\s*$', '', open(config_js).read(), flags=re.M | re.S).replace('document.', '(typeof document!=="undefined"?document:{documentElement:{classList:{remove(){},add(){}}}}).') +
                '\nconst c = tailwind.config || {};\nc.content = ' + json.dumps(content_globs) + ';\n'
                # !important: the editor's own styles (block outlines, positions) must not win over the site's classes.
                'c.important = true;\n' + extra_js + 'module.exports = c;\n')
    inp = os.path.join(work, 'in.css')
    with open(inp, 'w') as f:
        f.write('@tailwind base;\n@tailwind components;\n@tailwind utilities;\n' + extra_css)
    dst = os.path.join(os.path.abspath(out), 'assets/editor/tailwind.css')
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    subprocess.run([os.path.join(work, 'node_modules/.bin/tailwindcss'), '-c', cfg_js, '-i', inp, '-o', dst, '--minify'],
                   cwd=work, check=True, capture_output=True)
    return dst


# --- Active menu state ---------------------------------------------------------------------------------------------
# Each page of the HTML site marks its own menu entries (current page, open sub-menu...). WordPress shows one shared
# header, so the theme records, for every page, the attributes that differ from the plain header and wp.js applies
# them on that page. Elements are counted in document order; if the header was changed in the editor and no longer
# has the same number of elements, nothing is applied.

def element_list(nodes):
    out = []

    def walk(n):
        if isinstance(n, html2wp.Node):
            out.append(n)
            for c in n.children:
                walk(c)
    for n in nodes:
        walk(n)
    return out


def _sig(n, route):
    from urllib.parse import urljoin, urlsplit
    h = html2wp.attr(n, 'href')
    if h is None:
        return (n.tag, None)
    p = urlsplit(urljoin('https://site.test' + route, h))
    return (n.tag, re.sub(r'index\.html$', '', p.path) + ('#' + p.fragment if p.fragment else ''))


def link_state(ri, base, els, route, neutral_route='/'):
    import difflib
    a = [_sig(n, NEUTRAL_ROUTE[0]) for n in base]
    b = [_sig(n, route) for n in els]
    out = []
    sm = difflib.SequenceMatcher(None, a, b, autojunk=False)
    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag != 'equal':
            continue
        for k in range(i2 - i1):
            x, y = base[i1 + k], els[j1 + k]
            if x.tag != 'a' or a[i1 + k][1] is None:
                continue
            dx, dy = dict(x.attrs), dict(y.attrs)
            for name in ('class', 'aria-current'):
                if (name in dx, dx.get(name)) != (name in dy, dy.get(name)):
                    out.append([ri, i1 + k, name, (dy.get(name) or '') if name in dy else None])
    return out


NEUTRAL_ROUTE = ['/']


def chrome_state(neutral, per_route, neutral_route='/'):
    NEUTRAL_ROUTE[0] = neutral_route
    """neutral: (list of region node lists); per_route: {route: list of region node lists}.
    Returns {'count': [n per region], 'routes': {route: [[region, index, name, value or null], ...]}}."""
    base = [element_list(r) for r in neutral]
    counts = [len(b) for b in base]
    routes = {}
    for route, regions in per_route.items():
        changes = []
        for ri, region in enumerate(regions):
            els = element_list(region)
            if len(els) != counts[ri]:
                # Older markup on this page: match its links to the shared header's links by address and take over
                # only their classes and aria-current.
                print('  menu state: different markup on', route, 'region', ri, '- matching links only')
                changes.extend(link_state(ri, base[ri], els, route))
                continue
            for i, (a, b) in enumerate(zip(base[ri], els)):
                if a.tag != b.tag:
                    print('  menu state: structure differs on', route, i, a.tag, b.tag)
                    break
                da, db = dict(a.attrs), dict(b.attrs)
                for k in sorted(set(da) | set(db)):
                    if k in ('href', 'src', 'srcset'):
                        continue
                    if (k in da, da.get(k)) != (k in db, db.get(k)):
                        # An attribute without a value (data-current) is present: ''; null means removed.
                        changes.append([ri, i, k, (db.get(k) or '') if k in db else None])
        if changes:
            routes[route] = changes
    return {'count': counts, 'routes': routes}


NAV_STATE_JS = """
  // Menu state of the current page, as each page of the HTML site writes it (current item, open sub-menu...).
  // Recorded from the HTML site by the theme builder: [region, element number, attribute, value or null].
  const NAV = __NAV__;
  const REGIONS = __REGIONS__;
  const here = sitePath(location.href) || '/';
  const changes = NAV.routes[here];
  if (changes) {
    const lists = REGIONS.map(sel => {
      const out = [];
      document.querySelectorAll(sel).forEach(n => { out.push(n, ...n.querySelectorAll('*')); });
      return out;
    });
    if (lists.every((l, i) => l.length === NAV.count[i])) {
      changes.forEach(([r, i, name, value]) => {
        const el = lists[r][i];
        if (value === null) el.removeAttribute(name); else el.setAttribute(name, value);
      });
    }
  }
"""


def nav_state_js(state, regions):
    return NAV_STATE_JS.replace('__NAV__', json.dumps(state, separators=(',', ':'))).replace('__REGIONS__', json.dumps(regions))


SITE_PATH_JS = """  const cfg = window.fglWp || {};
  const home = cfg.home || '/';
  // Path of a URL inside the site, e.g. "/about-us/why-choose-us/".
  const sitePath = url => {
    try {
      const u = new URL(url, location.href);
      if (u.origin !== location.origin) return null;
      let p = u.pathname.startsWith(home) ? '/' + u.pathname.slice(home.length) : u.pathname;
      return p.endsWith('/') ? p : p + '/';
    } catch (e) { return null; }
  };
"""

ADMIN_BAR_JS = """
  // Logged in: the WordPress toolbar sits on top of the page, so the __WHAT__ header starts below it.
  const header = document.querySelector(__SEL__);
  const bar = document.getElementById('wpadminbar');
  if (header && bar) {
    const place = () => { header.style.top = getComputedStyle(bar).position === 'fixed' ? bar.offsetHeight + 'px' : ''; };
    place();
    addEventListener('resize', place);
  }
"""


def admin_bar_js(selector, what):
    return ADMIN_BAR_JS.replace('__SEL__', json.dumps(selector)).replace('__WHAT__', what)


def unlayer(css):
    """css without @layer blocks (their rules kept, in order) and without the @layer order statement."""
    css = re.sub(r'@layer\s+[\w\s,.-]+;', '', css)
    out, i = [], 0
    stack = []  # for every open brace: True when it opened a @layer block
    while i < len(css):
        m = re.compile(r'@layer\s+[\w.-]+\s*\{').match(css, i)
        if m:
            stack.append(True)
            i = m.end()
            continue
        c = css[i]
        if c == '\\':
            out.append(css[i:i + 2])
            i += 2
            continue
        if c == '{':
            stack.append(False)
        elif c == '}':
            if stack.pop():
                i += 1
                continue
        elif c in '"\'':
            j = i + 1
            while css[j] != c:
                j += 2 if css[j] == '\\' else 1
            out.append(css[i:j + 1])
            i = j + 1
            continue
        out.append(c)
        i += 1
    return ''.join(out)


def editor_important(css, props=('position', 'top', 'right', 'bottom', 'left', 'inset')):
    """For the block editor's copy of a site stylesheet: the given declarations get !important. The editor gives
    every block position:relative (and offsets for some), which would otherwise win over the site's own
    absolute/fixed positioning."""
    names = '|'.join(re.escape(p) for p in props)
    return re.sub(r'(?<=[{;])(\s*(?:' + names + r')\s*:\s*)([^;{}!]+?)(\s*)(?=[;}])',
                  lambda m: m.group(1) + m.group(2) + ' !important' + m.group(3), css)
