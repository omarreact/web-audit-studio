"""Pixel parity check: compare every page of an offline copy against the live site.

    python tools/parity_check.py OUTPUT_DIR [--widths 1440,390] [--pages 10] [--json parity.json]

OUTPUT_DIR is an unzipped SiteMirror export (it contains EXPORT_REPORT.json). The live page is loaded
normally; the offline copy is opened from file:// with every http(s) request blocked, so a page only
passes if it renders without the internet. Both sides get the same viewport, the same time to settle
and the same scroll sequence. Results: percentage of pixels that differ (channel delta > 24).
"""
import argparse
import json
import os
import pathlib
import sys
import time

from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

SETTLE_MS = 2500
# Freeze CSS animation/transition clocks and hide carets so both captures are taken at a stable frame.
STABILIZE = """
(() => { const s = document.createElement('style'); s.textContent = '*,*::before,*::after{caret-color:transparent!important}';
document.documentElement.appendChild(s); })();
"""


def launch(pw):
    kwargs = {}
    proxy = os.environ.get('PARITY_PROXY') or os.environ.get('HTTPS_PROXY')
    if proxy:
        kwargs['proxy'] = {'server': proxy, 'bypass': '127.0.0.1,localhost'}
    return pw.chromium.launch(args=['--ignore-certificate-errors', '--disable-gpu', '--font-render-hinting=none'], **kwargs)


def capture(browser, url, width, height, offline, out_png, full_png=None):
    context = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=1,
                                  reduced_motion='no-preference', ignore_https_errors=True)
    blocked = []
    if offline:
        def guard(route):
            if route.request.url.startswith(('http://', 'https://')):
                blocked.append(route.request.url)
                return route.abort()
            return route.continue_()
        context.route('**/*', guard)
    errors = []
    page = context.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)[:200]))
    response = page.goto(url, wait_until='load', timeout=60000)
    status = response.status if response else 0
    if not offline and status >= 400:
        context.close()
        return status, blocked, errors
    page.wait_for_timeout(SETTLE_MS)
    page.evaluate(STABILIZE)
    # Same scroll walk on both sides triggers scroll animations and lazy media identically.
    total = page.evaluate('document.documentElement.scrollHeight')
    y = 0
    while y < total and y < 40000:
        y += height // 2
        page.evaluate(f'window.scrollTo(0, {y})')
        page.wait_for_timeout(120)
    page.wait_for_timeout(800)
    page.evaluate('window.scrollTo(0, 0)')
    page.wait_for_timeout(1500)
    page.screenshot(path=str(out_png), full_page=False, animations='disabled')
    if full_png:
        page.screenshot(path=str(full_png), full_page=True, animations='disabled')
    context.close()
    return status, blocked, errors


def diff(a_path, b_path, out_path):
    """Percent of pixels that differ. Height differences (full-page) count as fully different rows."""
    a, b = Image.open(a_path).convert('RGB'), Image.open(b_path).convert('RGB')
    width = min(a.size[0], b.size[0])
    height = min(a.size[1], b.size[1])
    total = max(a.size[0] * a.size[1], b.size[0] * b.size[1])
    ac, bc = a.crop((0, 0, width, height)), b.crop((0, 0, width, height))
    delta = ImageChops.difference(ac, bc).convert('L').point(lambda v: 255 if v > 24 else 0)
    changed = delta.histogram()[255] + (total - width * height)
    if changed:
        overlay = ac.copy()
        overlay.paste((255, 0, 64), mask=delta)
        Image.blend(ac, overlay, 0.6).save(out_path)
    return 100.0 * changed / total


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('folder')
    ap.add_argument('--widths', default='1440,390')
    ap.add_argument('--pages', type=int, default=0, help='limit number of pages (0 = all)')
    ap.add_argument('--json', default='')
    ap.add_argument('--threshold', type=float, default=1.0, help='max %% differing pixels to pass')
    ap.add_argument('--full', action='store_true', help='also compare full-page screenshots')
    args = ap.parse_args()
    folder = pathlib.Path(args.folder).resolve()
    report = json.loads((folder / 'EXPORT_REPORT.json').read_text())
    pages = report['pages'][: args.pages or None]
    shots = folder.parent / (folder.name + '-parity')
    shots.mkdir(exist_ok=True)
    results = []
    with sync_playwright() as pw:
        browser = launch(pw)
        for p in pages:
            for width in [int(w) for w in args.widths.split(',')]:
                height = 900 if width >= 768 else 844
                stem = p['file'].replace('.html', '') + f'-{width}'
                online, offline = shots / f'{stem}-online.png', shots / f'{stem}-offline.png'
                full_on = shots / f'{stem}-full-online.png' if args.full else None
                full_off = shots / f'{stem}-full-offline.png' if args.full else None
                live = 0
                for attempt in range(3):  # live sites sometimes answer with a transient 5xx
                    live = capture(browser, p['url'], width, height, False, online, full_on)[0]
                    if live < 400:
                        break
                    time.sleep(2 + attempt * 3)
                if live >= 400:
                    results.append({'page': p['file'], 'url': p['url'], 'width': width, 'pass': None, 'liveStatus': live})
                    print(f"SKIP {p['file']:<58} {width:>5}px  the live page answered HTTP {live}; nothing to compare", flush=True)
                    continue
                _, blocked, errors = capture(browser, (folder / p['file']).as_uri(), width, height, True, offline, full_off)
                pct = diff(online, offline, shots / f'{stem}-diff.png')
                full_pct = diff(full_on, full_off, shots / f'{stem}-full-diff.png') if args.full else None
                ok = pct <= args.threshold and (full_pct is None or full_pct <= args.threshold)
                row = {'page': p['file'], 'url': p['url'], 'width': width, 'diffPercent': round(pct, 3),
                       'fullPageDiffPercent': None if full_pct is None else round(full_pct, 3), 'pass': ok,
                       'blockedNetworkRequests': len(blocked), 'blockedSample': blocked[:5], 'offlineErrors': errors[:5]}
                results.append(row)
                full_txt = '' if full_pct is None else f'  full-page {full_pct:6.2f}%'
                print(f"{'PASS' if ok else 'FAIL'} {p['file']:<58} {width:>5}px  viewport {pct:6.2f}%{full_txt}  net-attempts {len(blocked)}", flush=True)
        browser.close()
    compared = [r for r in results if r['pass'] is not None]
    passed = sum(1 for r in compared if r['pass'])
    skipped = len(results) - len(compared)
    print(f'\n{passed}/{len(compared)} captures within {args.threshold}%' + (f' · {skipped} skipped (live site error)' if skipped else '') + f' · screenshots in {shots}')
    if args.json:
        pathlib.Path(args.json).write_text(json.dumps({'source': report['source'], 'threshold': args.threshold, 'results': results}, indent=2))
    sys.exit(0 if compared and passed == len(compared) else 1)


if __name__ == '__main__':
    main()
