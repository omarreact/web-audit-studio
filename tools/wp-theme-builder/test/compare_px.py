"""python3 compare_px.py <out dir>: DOM diff and pixel diff for each route compare.js captured."""
import difflib
import glob
import os
import sys

from PIL import Image, ImageChops

out = sys.argv[1]
worst = []
for txt in sorted(glob.glob(os.path.join(out, '*.html.txt'))):
    base = txt[:-len('.html.txt')]
    a = open(txt, encoding='utf-8').read().split('\n')
    b = open(base + '.wp.txt', encoding='utf-8').read().split('\n')
    diff = [l for l in difflib.unified_diff(a, b, lineterm='', n=0) if l[:1] in '+-' and not l.startswith(('+++', '---'))]
    ia, ib = Image.open(base + '.html.png').convert('RGB'), Image.open(base + '.wp.png').convert('RGB')
    if ia.size != ib.size:
        h = min(ia.height, ib.height)
        px_note = 'SIZE %s vs %s' % (ia.size, ib.size)
        ia, ib = ia.crop((0, 0, ia.width, h)), ib.crop((0, 0, ib.width, h))
    else:
        px_note = ''
    d = ImageChops.difference(ia, ib).convert('L').point(lambda v: 255 if v > 24 else 0)
    changed = sum(d.histogram()[255:]) / (d.width * d.height)
    bbox = d.getbbox()
    name = os.path.basename(base)
    print('%-45s dom-diff-lines=%-4d px-changed=%.4f%% %s %s' % (name, len(diff), changed * 100, px_note, bbox or ''))
    if diff and len(sys.argv) > 2:
        for l in diff[:int(sys.argv[2])]:
            print('     ', l[:240])
    worst.append((changed, name))
