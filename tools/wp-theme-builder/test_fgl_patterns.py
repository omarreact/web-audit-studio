"""Check pattern output (header, footer, footer-no-bar, not-found) against the master theme."""
import os
import re
import sys
from urllib.parse import urlsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import html2wp  # noqa: E402

ROOT = sys.argv[1]
PAT = os.path.join(ROOT, 'wordpress-theme/forexgreylabel/patterns')
BASE = 'https://site.test'


def php_url_fn(prefix=''):
    def fn(absu, orig):
        u = urlsplit(absu)
        if u.netloc != 'site.test':
            return None
        path = u.path
        if prefix and path.startswith(prefix):
            path = path[len(prefix) - 1:]
        tail = (('?' + u.query) if u.query else '') + (('#' + u.fragment) if u.fragment else '')
        if path.startswith('/assets/'):
            return '%%PHPTHEME:' + path[1:] + tail + '%%'
        return '%%PHPHOME:' + path + tail + '%%'

    return fn


def year_fn(s):
    return re.sub(r'(&copy;|©) ?20\d\d', lambda m: m.group(1) + ' %%PHPYEAR%%', s)


def php(s):
    s = re.sub(r'%%PHPTHEME:(.*?)%%', lambda m: "<?php echo esc_url( get_theme_file_uri( '" + m.group(1) + "' ) ); ?>", s)
    s = re.sub(r'%%PHPHOME:(.*?)%%', lambda m: "<?php echo esc_url( home_url( '" + m.group(1) + "' ) ); ?>", s)
    return s.replace('%%PHPYEAR%%', "<?php echo esc_html( gmdate( 'Y' ) ); ?>")


def body_of(page):
    f = os.path.join(ROOT, page)
    src = open(f, encoding='utf-8').read()
    return src, html2wp.parse(src)


def compare(name, got):
    got = php(got)
    want = open(os.path.join(PAT, name)).read().split('?>\n', 1)[1]
    if got == want:
        print(name, 'OK')
        return
    i = next((k for k in range(min(len(got), len(want))) if got[k] != want[k]), min(len(got), len(want)))
    print(name, 'DIFF at', i, len(got), len(want))
    print('  got :', got[max(0, i - 300):i + 200])
    print('  want:', want[max(0, i - 300):i + 200])


for page, route in [('index.html', '/'), ('about-us/index.html', '/about-us/'), ('get-quote/index.html', '/get-quote/')]:
    src, root = body_of(page)
    body = html2wp.find_all(root, lambda n: n.tag == 'body')[0]
    conv = html2wp.Converter(src, BASE + route, php_url_fn(), text_fn=year_fn)
    kids = [c for c in body.children if isinstance(c, html2wp.Node)]
    mi = next(i for i, c in enumerate(kids) if c.tag == 'main')
    before = [c for c in kids[:mi] if c.tag not in ('script',)]
    after = [c for c in kids[mi + 1:] if c.tag not in ('script',)]
    print('--', page)
    compare('header.php', conv.top(before) + '\n')
    compare('footer.php' if any(attr == 'data-quote-bar' for c in after for attr, _ in c.attrs) else 'footer-no-bar.php', conv.top(after) + '\n')

src, root = body_of('404.html')
main = html2wp.find_all(root, lambda n: n.tag == 'main')[0]
conv = html2wp.Converter(src, BASE + '/ForexGreyLabel.io/404.html', php_url_fn('/ForexGreyLabel.io/'), text_fn=year_fn)
compare('not-found.php', conv.top(main.children) + '\n')
