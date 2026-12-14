"""Check html2wp against the master theme: convert ForexGreyLabel.io's HTML pages and compare with inc/pages.json."""
import json
import os
import sys
from urllib.parse import urlsplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import html2wp  # noqa: E402

ROOT = sys.argv[1]
pages = json.load(open(os.path.join(ROOT, 'wordpress-theme/forexgreylabel/inc/pages.json')))
BASE = 'https://site.test'


def url_fn(absu, orig):
    u = urlsplit(absu)
    if u.netloc != 'site.test':
        return None
    path = u.path
    if path.startswith('/assets/'):
        return '%%THEME%%' + path + (('?' + u.query) if u.query else '') + (('#' + u.fragment) if u.fragment else '')
    return '%%HOME%%' + path + (('?' + u.query) if u.query else '') + (('#' + u.fragment) if u.fragment else '')


bad = 0
for p in pages:
    route = p['route']
    f = os.path.join(ROOT, route.strip('/'), 'index.html') if route != '/' else os.path.join(ROOT, 'index.html')
    src = open(f, encoding='utf-8').read()
    root = html2wp.parse(src)
    main = html2wp.find_all(root, lambda n: n.tag == 'main')[0]
    conv = html2wp.Converter(src, BASE + route, url_fn)
    got = conv.top(main.children)
    want = p['content']
    if got != want:
        bad += 1
        i = next((k for k in range(min(len(got), len(want))) if got[k] != want[k]), min(len(got), len(want)))
        if bad <= int(os.environ.get('SHOW', '3')):
            print('DIFF', route, 'at', i, len(got), len(want))
            print('  got :', got[max(0, i - 250):i + 200])
            print('  want:', want[max(0, i - 250):i + 200])
print('mismatched', bad, 'of', len(pages))
