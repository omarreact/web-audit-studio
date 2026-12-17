"""End-to-end: download a two-origin, Webflow-like fixture site with the homepage UI and with the Chrome
extension, then open the copy from file:// with every network request blocked and compare pixels."""
import functools
import http.server
import io
import pathlib
import subprocess
import threading
import zipfile

import pytest
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIXTURE = ROOT / 'tests' / 'fixtures' / 'mirror-site'
SITE, CDN, APP = 8771, 8772, 8773


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()


class CleanUrls(Handler):
    """Serves /about as about.html like Webflow; 404 for anything else."""
    def send_head(self):
        path = self.path.split('?')[0].split('#')[0]
        if path != '/' and '.' not in path.rsplit('/', 1)[-1]:
            self.path = path.rstrip('/') + '.html'
        return super().send_head()


def serve(port, directory, handler=Handler):
    server = http.server.ThreadingHTTPServer(('127.0.0.1', port), functools.partial(handler, directory=str(directory)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


@pytest.fixture(scope='module')
def servers():
    started = [serve(SITE, FIXTURE / 'site', CleanUrls), serve(CDN, FIXTURE / 'cdn'), serve(APP, ROOT)]
    yield
    for s in started:
        s.shutdown()


def screenshot(browser, url, offline):
    context = browser.new_context(viewport={'width': 900, 'height': 700}, device_scale_factor=1)
    blocked = []
    if offline:
        def guard(route):
            if route.request.url.startswith(('http://', 'https://')):
                blocked.append(route.request.url)
                return route.abort()
            return route.continue_()
        context.route('**/*', guard)
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url, wait_until='load')
    page.wait_for_function("document.getElementById('lottie').className === 'ok' && document.getElementById('fetched') && document.getElementById('bundler').textContent !== 'bundler: waiting'", timeout=10000)
    page.wait_for_timeout(500)
    state = page.evaluate("""() => ({
        lottie: document.getElementById('lottie').textContent,
        fetched: document.getElementById('fetched').textContent,
        bundler: document.getElementById('bundler').textContent,
        spaLink: document.getElementById('spa-link').getAttribute('href'),
        dyn: document.querySelector('#dyn img').naturalWidth,
        pic: document.getElementById('pic').naturalWidth,
        nav: getComputedStyle(document.querySelector('nav')).backgroundColor,
        h1: getComputedStyle(document.querySelector('h1')).color,
        wfDomain: document.documentElement.hasAttribute('data-wf-domain')
    })""")
    png = page.screenshot()
    if offline:
        page.click('text=About')
        page.wait_for_load_state('load')
        state['afterClick'] = page.url
    context.close()
    return png, state, blocked, errors


def assert_offline_identical(browser, folder):
    names = {p.relative_to(folder).as_posix() for p in folder.rglob('*') if p.is_file()}
    assert {'index.html', 'about.html', 'blog-first-post.html', 'EXPORT_REPORT.json', 'js/offline-shim.js', 'js/offline-map.js'} <= names
    assert any(n.startswith('images/bg') for n in names) and any(n.startswith('images/logo') for n in names)
    assert 'css/dynamic.css' in names  # only referenced from script text, built at runtime
    post = (folder / 'blog-first-post.html').read_text()
    assert 'href="about.html"' in post and 'href="index.html"' in post
    online, online_state, _, _ = screenshot(browser, f'http://127.0.0.1:{SITE}/', False)
    offline, offline_state, blocked, errors = screenshot(browser, (folder / 'index.html').as_uri(), True)
    assert blocked == [] and errors == []
    assert offline_state['lottie'] == 'Lottie frames: 42' and offline_state['fetched'] == 'Fetched offline OK'
    assert offline_state['dyn'] > 0 and offline_state['pic'] > 0
    assert online_state['bundler'] == offline_state['bundler'] == 'bundler: ok'  # Turbopack-style chunk identity
    assert offline_state['spaLink'] == 'about.html' and online_state['spaLink'] == '/about'
    assert 'js/lazy.js' in names  # found only in a relative chunk list inside script text
    assert offline_state['nav'] == online_state['nav'] == 'rgb(34, 34, 34)'
    assert offline_state['h1'] == online_state['h1']
    assert offline_state['wfDomain'] is False
    assert offline_state['afterClick'].endswith('/about.html')
    a, b = Image.open(io.BytesIO(online)).convert('RGB'), Image.open(io.BytesIO(offline)).convert('RGB')
    assert a.size == b.size
    assert ImageChops.difference(a, b).getbbox() is None, 'offline copy differs from the live page'


def test_homepage_downloads_pixel_identical_offline_copy(servers, tmp_path):
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(accept_downloads=True)
        page.goto(f'http://127.0.0.1:{APP}/index.html')  # static server: no /api/proxy, so direct (CORS) mode
        page.fill('#url', f'http://127.0.0.1:{SITE}/')
        page.check('input[value=site]')  # this fixture is Next-style, so Auto would choose the exact build
        with page.expect_download(timeout=60000) as d:
            page.click('#go')
            page.click('#download')  # the scan step stops at the report until you choose to download
        target = tmp_path / 'site.zip'
        d.value.save_as(target)
        assert d.value.suggested_filename == '127.0.0.1.zip'
        page.wait_for_selector('#again:not([hidden])')
        assert '3 pages' in page.inner_text('#statusDetail')
        folder = tmp_path / 'site'
        zipfile.ZipFile(target).extractall(folder)
        assert_offline_identical(browser, folder)
        browser.close()


def test_auto_mode_saves_next_sites_as_exact_build_that_replays_like_the_live_site(servers, tmp_path):
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(accept_downloads=True)
        page.goto(f'http://127.0.0.1:{APP}/index.html')
        page.fill('#url', f'http://127.0.0.1:{SITE}/')  # default mode is Auto
        with page.expect_download(timeout=60000) as d:
            page.click('#go')
        target = tmp_path / 'exact.zip'
        d.value.save_as(target)
        page.wait_for_selector('#again:not([hidden])')
        assert 'Exact Next.js build' in page.inner_text('#statusTitle')
        folder = tmp_path / 'exact'
        zipfile.ZipFile(target).extractall(folder)
        names = {p.relative_to(folder).as_posix() for p in folder.rglob('*') if p.is_file()}
        assert {'serve.mjs', 'manifest.json', 'site/index.html', 'site/about/index.html', 'EXPORT_REPORT.json'} <= names
        assert 'index.html' not in names  # exact mode never writes a rewritten root page
        assert (folder / 'site' / 'index.html').read_bytes() == (FIXTURE / 'site' / 'index.html').read_bytes()
        proc = subprocess.Popen(['node', 'serve.mjs'], cwd=folder, env={**__import__('os').environ, 'PORT': '0'}, stdout=subprocess.PIPE, text=True)
        try:
            base = proc.stdout.readline().strip()
            assert base.startswith('http://127.0.0.1:')
            online, online_state, _, _ = screenshot(browser, f'http://127.0.0.1:{SITE}/', False)
            replay, replay_state, _, errors = screenshot(browser, base, False)
        finally:
            proc.terminate()
        assert errors == []
        assert replay_state == online_state
        a, b = Image.open(io.BytesIO(online)).convert('RGB'), Image.open(io.BytesIO(replay)).convert('RGB')
        assert a.size == b.size and ImageChops.difference(a, b).getbbox() is None, 'exact replay differs from the live page'
        browser.close()


def test_single_page_mode(servers, tmp_path):
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(accept_downloads=True)
        page.goto(f'http://127.0.0.1:{APP}/index.html')
        page.fill('#url', f'http://127.0.0.1:{SITE}/about')
        page.check('input[value=page]')
        with page.expect_download(timeout=60000) as d:
            page.click('#go')
            page.click('#download')  # the scan step stops at the report until you choose to download
        names = zipfile.ZipFile(io.BytesIO(pathlib.Path(d.value.path()).read_bytes())).namelist()
        assert [n for n in names if n.endswith('.html')] == ['index.html']
        browser.close()


def test_chrome_extension_downloads_site(servers, tmp_path):
    ext = ROOT / 'extension'
    with sync_playwright() as pw:
        ctx = pw.chromium.launch_persistent_context(str(tmp_path / 'profile'), channel='chromium', headless=True, accept_downloads=True,
                                                    args=[f'--disable-extensions-except={ext}', f'--load-extension={ext}'])
        worker = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
        ext_id = worker.url.split('/')[2]
        page = ctx.new_page()
        page.goto(f'chrome-extension://{ext_id}/sidepanel.html')
        page.fill('#url', f'http://127.0.0.1:{SITE}/')
        with page.expect_download(timeout=60000) as d:
            page.click('#go')
        target = tmp_path / 'ext.zip'
        d.value.save_as(target)
        page.wait_for_selector('text=Saved to Downloads')
        folder = tmp_path / 'ext-site'
        zipfile.ZipFile(target).extractall(folder)
        browser = pw.chromium.launch()
        assert_offline_identical(browser, folder)
        browser.close()
        ctx.close()
