"""Screenshot the downloader page at desktop and phone widths; fail on console errors or horizontal overflow."""
import argparse
import shutil
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument('--url', required=True)
parser.add_argument('--out', required=True)
args = parser.parse_args()
out = Path(args.out)
out.mkdir(parents=True, exist_ok=True)
problems = []

with sync_playwright() as pw:
    exe = shutil.which('chromium') or shutil.which('chromium-browser') or shutil.which('google-chrome')
    browser = pw.chromium.launch(headless=True, args=['--no-sandbox'], **({'executable_path': exe} if exe else {}))
    for name, width, height in (('1440', 1440, 900), ('390', 390, 844)):
        page = browser.new_page(viewport={'width': width, 'height': height})
        # A static host has no /api/proxy/status; the page falls back to browser mode by design.
        page.on('console', lambda m, n=name: problems.append(n + ' console: ' + m.text) if m.type == 'error' and not m.location.get('url', '').endswith('/api/proxy/status') else None)
        page.on('pageerror', lambda e, n=name: problems.append(n + ' pageerror: ' + str(e)))
        page.goto(args.url)
        page.wait_for_timeout(1200)  # let the entrance finish
        page.screenshot(path=str(out / ('home-%s.png' % name)))
        if page.evaluate('document.documentElement.scrollWidth > window.innerWidth'):
            problems.append(name + ': horizontal overflow')
        if name == '1440':
            page.click('input[name=mode][value=exact]')
            page.mouse.move(700, 40)
            page.wait_for_timeout(700)
            page.screenshot(path=str(out / 'home-1440-exact-tab.png'))
            page.mouse.wheel(0, 400)
            page.wait_for_timeout(700)
            page.screenshot(path=str(out / 'home-1440-slim.png'))
            if not page.evaluate("document.querySelector('.dock').classList.contains('slim')"):
                problems.append('1440: dock did not slim after scrolling')
        page.close()
    browser.close()

for p in problems:
    print('PROBLEM', p)
print('screenshots in', out)
sys.exit(1 if problems else 0)
