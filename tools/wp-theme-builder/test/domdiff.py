# domdiff.py <outdir>: DOM differences per route, ignoring inline styles (animation state), data-bg URL form and
# WordPress body classes.
import glob, re, sys, difflib, collections
def norm(t):
    t = re.sub(r' style=[^=]*?(?= [a-z-]+=|$)', '', t)
    t = re.sub(r'data-bg=\S+', lambda m: 'data-bg=' + m.group(0).split('/assets/')[-1], t)
    t = re.sub(r'^body .*', 'body', t)
    return t
tot = collections.Counter()
for f in sorted(glob.glob(sys.argv[1] + '/*.html.txt')):
    a = [norm(l) for l in open(f).read().split('\n')]
    b = [norm(l) for l in open(f.replace('.html.txt', '.wp.txt')).read().split('\n')]
    d = [l for l in difflib.unified_diff(a, b, lineterm='', n=0) if l[:1] in '+-' and not l.startswith(('+++', '---'))]
    if d:
        print(f.split('/')[-1][:-9], len(d))
        for l in d[:int(sys.argv[2]) if len(sys.argv) > 2 else 4]: print('   ', l.strip()[:230])
