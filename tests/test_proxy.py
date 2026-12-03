"""Download proxy safety: same-origin only, public destinations only, opaque responses, limits."""
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

import app as unified
from services import proxy

client = TestClient(unified.app)
SAME = {'sec-fetch-site': 'same-origin'}


@pytest.fixture(autouse=True)
def _reset_proxy_limiter():
    proxy.LIMITER.reset()
    yield
    proxy.LIMITER.reset()


def test_status():
    s = client.get('/api/proxy/status').json()
    assert s['enabled'] is True and s['maxBytes'] > 0


def test_cross_site_and_missing_origin_rejected():
    assert client.get('/api/proxy', params={'url': 'https://example.com/'}).status_code == 403
    assert client.get('/api/proxy', params={'url': 'https://example.com/'}, headers={'sec-fetch-site': 'cross-site'}).status_code == 403
    assert client.get('/api/proxy', params={'url': 'https://example.com/'}, headers={'origin': 'https://evil.example'}).status_code == 403


@pytest.mark.parametrize('url', ['ftp://example.com/', 'https://user:pw@example.com/', 'https://example.com:8443/',
                                 'http://localhost/', 'https://printer.local/', 'https://10.0.0.1/', 'file:///etc/passwd'])
def test_invalid_destinations(url):
    r = client.get('/api/proxy', params={'url': url}, headers=SAME)
    assert r.status_code in (400, 403), url


@pytest.mark.parametrize('ip', ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.1', '::1', 'fd00::1', '100.64.0.1'])
def test_private_dns_answers_rejected(ip):
    family = 10 if ':' in ip else 2
    with patch.object(proxy.socket, 'getaddrinfo', return_value=[(family, 1, 6, '', (ip, 443))]):
        with pytest.raises(HTTPException) as ex:
            proxy.resolve_public('example.com', 443)
        assert ex.value.status_code == 403


def test_successful_fetch_is_opaque():
    with patch.object(proxy, 'fetch_upstream', return_value=(200, 'text/html; charset=utf-8', 'https://example.com/final', b'<h1>x</h1>')):
        r = client.get('/api/proxy', params={'url': 'https://example.com/'}, headers=SAME)
    assert r.status_code == 200 and r.content == b'<h1>x</h1>'
    assert r.headers['content-type'] == 'application/octet-stream'
    assert r.headers['x-upstream-status'] == '200'
    assert r.headers['x-upstream-type'].startswith('text/html')
    assert r.headers['x-final-url'] == 'https://example.com/final'
    assert 'sandbox' in r.headers['content-security-policy']
    assert r.headers['content-disposition'] == 'attachment'


def test_referer_fallback_for_older_browsers():
    with patch.object(proxy, 'fetch_upstream', return_value=(200, 'text/css', 'https://example.com/a.css', b'a{}')):
        r = client.get('/api/proxy', params={'url': 'https://example.com/a.css'}, headers={'referer': 'http://testserver/index.html'})
    assert r.status_code == 200


def test_upstream_errors_are_passed_as_headers_not_failures():
    with patch.object(proxy, 'fetch_upstream', return_value=(404, 'text/html', 'https://example.com/x', b'nf')):
        r = client.get('/api/proxy', params={'url': 'https://example.com/x'}, headers=SAME)
    assert r.status_code == 200 and r.headers['x-upstream-status'] == '404'


def test_redirect_to_private_address_is_blocked():
    class Resp:
        status = 302
        def getheader(self, name, default=None):
            return {'Location': 'http://169.254.169.254/latest/meta-data'}.get(name, default)
    class Conn:
        def request(self, *a, **k): pass
        def getresponse(self): return Resp()
        def close(self): pass
    calls = []
    def fake_resolve(host, port):
        calls.append(host)
        if host != 'example.com':
            raise HTTPException(403, 'private')
        return '93.184.216.34'
    with patch.object(proxy, 'resolve_public', side_effect=fake_resolve), patch.object(proxy._Pinned, 'connection', return_value=Conn()):
        with pytest.raises(HTTPException) as ex:
            proxy.fetch_upstream('https://example.com/', 1000)
    assert ex.value.status_code in (403,) and calls == ['example.com', '169.254.169.254']


def test_rate_limit():
    with patch.object(proxy, 'fetch_upstream', return_value=(200, 'text/plain', 'https://example.com/', b'ok')):
        original = proxy.LIMITER.limit
        proxy.LIMITER.limit = 3
        try:
            codes = [client.get('/api/proxy', params={'url': 'https://example.com/'}, headers=SAME).status_code for _ in range(5)]
        finally:
            proxy.LIMITER.limit = original
    assert codes[:3] == [200, 200, 200] and codes[3] == 429


def test_disabled(monkeypatch):
    monkeypatch.setenv('WEB_AUDIT_PROXY_ENABLED', '0')
    assert client.get('/api/proxy/status').json()['enabled'] is False
    assert client.get('/api/proxy', params={'url': 'https://example.com/'}, headers=SAME).status_code == 503


def test_large_files_are_served_in_parts(monkeypatch):
    monkeypatch.setenv('WEB_AUDIT_PROXY_MAX_BYTES', '1024')
    body = bytes(range(256)) * 10  # 2560 bytes -> 3 parts of 1024
    calls = []
    def fake(url, limit):
        calls.append(limit)
        if limit < len(body):
            raise HTTPException(413, 'File is larger than the server download limit')
        return (200, 'image/png', url, body)
    proxy._CACHE.clear()
    with patch.object(proxy, 'fetch_upstream', side_effect=fake):
        assert client.get('/api/proxy', params={'url': 'https://example.com/big.png'}, headers=SAME).status_code == 413
        parts = [client.get('/api/proxy', params={'url': 'https://example.com/big.png', 'part': i}, headers=SAME) for i in range(3)]
        assert client.get('/api/proxy', params={'url': 'https://example.com/big.png', 'part': 3}, headers=SAME).status_code == 416
    assert all(r.status_code == 200 for r in parts)
    assert parts[0].headers['x-total-length'] == '2560' and parts[0].headers['x-part-count'] == '3'
    assert b''.join(r.content for r in parts) == body
    assert calls.count(proxy.max_total_bytes()) == 1  # later parts come from the short-lived cache
    assert client.get('/api/proxy/status').json()['maxTotalBytes'] >= 1024
