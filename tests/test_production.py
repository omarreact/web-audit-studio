"""Production hardening: headers, rate limiting, body caps, error pages and static allowlist."""
from fastapi.testclient import TestClient

import app as unified
from services.security import RateLimiter, HardeningMiddleware

client = TestClient(unified.app)


def test_security_headers_on_pages_and_api():
    for route in ('/', '/studio.html', '/healthz', '/assets/app.js'):
        r = client.get(route)
        assert r.status_code == 200, route
        assert r.headers['x-content-type-options'] == 'nosniff'
        assert r.headers['x-frame-options'] == 'SAMEORIGIN'
        assert "object-src 'none'" in r.headers['content-security-policy']
        assert r.headers['x-request-id']
    assert 'max-age' in client.get('/assets/app.js').headers['cache-control']
    assert client.get('/').headers['cache-control'] == 'no-cache'


def test_health_robots_favicon():
    assert client.get('/healthz').json() == {'status': 'ok', 'version': unified.VERSION}
    assert 'Disallow: /api/' in client.get('/robots.txt').text
    assert client.get('/favicon.ico').headers['content-type'].startswith('image/svg+xml')


def test_not_found_html_and_json():
    r = client.get('/missing-page', headers={'accept': 'text/html'})
    assert r.status_code == 404 and 'Page not found' in r.text
    r = client.get('/api/missing', headers={'accept': 'text/html'})
    assert r.status_code == 404 and r.json()['detail']
    for path in ('/app.py', '/services/capture.py', '/.git/config', '/assets/../app.py', '/tests/e2e.py'):
        assert client.get(path).status_code == 404, path


def test_body_cap():
    r = client.post('/api/auto-download', content=b'x' * 300000, headers={'content-type': 'application/json'})
    assert r.status_code == 413


def test_rate_limiter_window():
    limiter = RateLimiter(2, window=60)
    assert limiter.check('a', now=0) == 0
    assert limiter.check('a', now=1) == 0
    assert limiter.check('a', now=2) > 0
    assert limiter.check('b', now=2) == 0
    assert limiter.check('a', now=61) == 0
    assert RateLimiter(0).check('a') == 0


def test_rate_limit_applies_to_api_posts():
    assert any(m.cls is HardeningMiddleware for m in unified.app.user_middleware)
    statuses = [client.post('/api/capture', json={'url': 'https://example.com/'}).status_code for _ in range(40)]
    assert 429 in statuses
    limited = client.post('/api/capture', json={'url': 'https://example.com/'})
    assert limited.status_code == 429 and int(limited.headers['retry-after']) >= 1
    assert client.get('/healthz').status_code == 200  # reads are never limited
