"""Same-origin resource proxy for the in-browser site downloader (SiteMirror).

The browser crawls and zips; this endpoint only fetches one public URL per request so sites without CORS
can be saved. Safety properties:
- GET only, http/https on ports 80/443, no credentials in URLs, no cookies or client headers forwarded.
- DNS is resolved once, every address must be public, and the connection is pinned to that address
  (no DNS rebinding). Each redirect hop is re-validated the same way.
- Only pages served by this app may call it (Sec-Fetch-Site/Origin check); other websites cannot use it.
- Responses are returned as opaque downloads (octet-stream, sandbox CSP, attachment), never rendered
  as HTML on this origin. Size, time and per-IP rate limits apply.
"""
import http.client
import ipaddress
import os
import re
import socket
import ssl
import threading
import time
from urllib.parse import urlsplit, urlunsplit, urljoin

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response

from services.security import RateLimiter, client_ip

router = APIRouter(prefix='/api/proxy')
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
MAX_REDIRECTS = 6
TIMEOUT = 15
DEADLINE = 25
HOST_RE = re.compile(r'^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$')


def max_bytes():
    default = 4 * 1024 * 1024 if os.getenv('VERCEL') else 50 * 1024 * 1024  # Vercel caps responses at 4.5 MB
    try:
        return max(1024, int(os.getenv('WEB_AUDIT_PROXY_MAX_BYTES', default)))
    except ValueError:
        return default


def max_total_bytes():
    """Largest file served in parts (each part <= max_bytes()), for responses above the platform limit."""
    try:
        return max(max_bytes(), int(os.getenv('WEB_AUDIT_PROXY_MAX_TOTAL_BYTES', 100 * 1024 * 1024)))
    except ValueError:
        return max(max_bytes(), 100 * 1024 * 1024)


def enabled():
    return os.getenv('WEB_AUDIT_PROXY_ENABLED', '1') != '0'


LIMITER = RateLimiter(int(os.getenv('WEB_AUDIT_PROXY_RATE_PER_MINUTE', '1200') or 0))
_CACHE_LOCK = threading.Lock()
_CACHE = {}  # url -> (expires, status, type, final_url, body); one recent large file, so later parts skip the refetch


def _cached(url):
    with _CACHE_LOCK:
        hit = _CACHE.get(url)
        if hit and hit[0] > time.monotonic():
            return hit[1:]
        _CACHE.pop(url, None)
        return None


def _remember(url, value):
    with _CACHE_LOCK:
        _CACHE.clear()
        _CACHE[url] = (time.monotonic() + 120,) + value


GATE = threading.BoundedSemaphore(int(os.getenv('WEB_AUDIT_PROXY_CONCURRENCY', '24') or 24))


def validate(url):
    if not isinstance(url, str) or len(url) > 4096 or any(ord(c) < 33 or ord(c) == 127 for c in url):
        raise HTTPException(400, 'Invalid URL')
    try:
        u = urlsplit(url)
        port = u.port
    except ValueError as exc:
        raise HTTPException(400, 'Invalid URL') from exc
    host = (u.hostname or '').lower().rstrip('.')
    if u.scheme not in ('http', 'https') or not host or u.username or u.password:
        raise HTTPException(400, 'Only public http(s) addresses without credentials are allowed')
    if port not in (None, 80, 443) or not HOST_RE.match(host) or host.endswith(('.local', '.internal', '.localhost', '.lan', '.home.arpa')):
        raise HTTPException(403, 'This destination is not allowed')
    return u, host, port or (443 if u.scheme == 'https' else 80)


def resolve_public(host, port):
    try:
        records = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError as exc:
        raise HTTPException(502, 'The website address could not be found') from exc
    addresses = list(dict.fromkeys(r[4][0] for r in records))
    if not addresses:
        raise HTTPException(502, 'The website address could not be found')
    for value in addresses:
        ip = ipaddress.ip_address(value.split('%')[0])
        if not ip.is_global or ip.is_multicast or ip.is_reserved:
            raise HTTPException(403, 'Private or internal network addresses are not allowed')
    return addresses[0]


class _Pinned:
    def __init__(self, scheme, host, port, ip):
        self.scheme, self.host, self.port, self.ip = scheme, host, port, ip

    def connection(self):
        if self.scheme == 'https':
            conn = http.client.HTTPSConnection(self.host, self.port, timeout=TIMEOUT, context=ssl.create_default_context())
        else:
            conn = http.client.HTTPConnection(self.host, self.port, timeout=TIMEOUT)
        ip, port, scheme, host = self.ip, self.port, self.scheme, self.host

        def connect():
            raw = socket.create_connection((ip, port), TIMEOUT)
            if scheme == 'https':
                try:
                    conn.sock = conn._context.wrap_socket(raw, server_hostname=host)
                except BaseException:
                    raw.close()
                    raise
            else:
                conn.sock = raw
        conn.connect = connect
        return conn


def fetch_upstream(url, limit):
    """Return (status, content_type, final_url, body). Follows and re-validates redirects."""
    started = time.monotonic()
    for _ in range(MAX_REDIRECTS + 1):
        u, host, port = validate(url)
        ip = resolve_public(host, port)
        conn = _Pinned(u.scheme, host, port, ip).connection()
        try:
            path = urlunsplit(('', '', u.path or '/', u.query, ''))
            conn.request('GET', path, headers={
                'Host': host if port in (80, 443) else f'{host}:{port}', 'User-Agent': UA,
                'Accept': '*/*', 'Accept-Language': 'en-US,en;q=0.9', 'Accept-Encoding': 'identity', 'Connection': 'close'})
            resp = conn.getresponse()
            if resp.status in (301, 302, 303, 307, 308) and resp.getheader('Location'):
                url = urljoin(url, resp.getheader('Location').strip())
                continue
            announced = resp.getheader('Content-Length')
            if announced and announced.isdigit() and int(announced) > limit:
                raise HTTPException(413, 'File is larger than the server download limit')
            chunks, size = [], 0
            while True:
                if time.monotonic() - started > DEADLINE:
                    raise HTTPException(504, 'The website took too long to respond')
                chunk = resp.read1(min(65536, limit - size + 1))
                if not chunk:
                    break
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, 'File is larger than the server download limit')
                chunks.append(chunk)
            return resp.status, (resp.getheader('Content-Type') or '')[:200], url, b''.join(chunks)
        except HTTPException:
            raise
        except (OSError, http.client.HTTPException, ValueError) as exc:
            raise HTTPException(502, 'The website could not be reached') from exc
        finally:
            conn.close()
    raise HTTPException(502, 'Too many redirects')


def same_origin(request: Request):
    site = request.headers.get('sec-fetch-site')
    if site is not None:
        return site == 'same-origin'
    origin = request.headers.get('origin') or request.headers.get('referer') or ''
    try:
        return bool(origin) and urlsplit(origin).netloc == request.headers.get('host', '')
    except ValueError:
        return False


@router.get('/status')
def status():
    return {'enabled': enabled(), 'maxBytes': max_bytes(), 'maxTotalBytes': max_total_bytes(), 'parts': True, 'mode': 'same-origin-proxy'}


@router.get('')
def proxy(request: Request, url: str = Query(..., min_length=8, max_length=4096), part: int | None = Query(None, ge=0, le=10000)):
    if not enabled():
        raise HTTPException(503, 'The download proxy is turned off on this server')
    if not same_origin(request):
        raise HTTPException(403, 'This proxy only serves the Web Audit Studio page on this server')
    retry = LIMITER.check(client_ip(request))
    if retry:
        raise HTTPException(429, 'Too many requests; please wait a moment', headers={'Retry-After': str(retry)})
    if not GATE.acquire(blocking=False):
        raise HTTPException(429, 'Server is busy; please retry', headers={'Retry-After': '2'})
    extra = {}
    try:
        if part is None:
            code, content_type, final_url, body = fetch_upstream(url, max_bytes())
        else:
            # Files above the per-response limit are sent in slices of max_bytes(); the browser joins them.
            hit = _cached(url)
            if hit is None:
                hit = fetch_upstream(url, max_total_bytes())
                _remember(url, hit)
            code, content_type, final_url, whole = hit
            size = max_bytes()
            count = max(1, -(-len(whole) // size))
            if part >= count:
                raise HTTPException(416, 'Part out of range')
            body = whole[part * size:(part + 1) * size]
            extra = {'X-Total-Length': str(len(whole)), 'X-Part-Count': str(count)}
    finally:
        GATE.release()
    return Response(body, media_type='application/octet-stream', headers={
        'X-Upstream-Status': str(code), 'X-Upstream-Type': content_type, 'X-Final-Url': final_url,
        'Content-Disposition': 'attachment', 'Content-Security-Policy': "default-src 'none'; sandbox",
        'Cache-Control': 'private, max-age=600',
        'Access-Control-Expose-Headers': 'X-Upstream-Status, X-Upstream-Type, X-Final-Url, X-Total-Length, X-Part-Count', **extra})
