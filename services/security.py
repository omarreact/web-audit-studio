"""Production HTTP hardening: security headers, request size cap, rate limiting and access logs.

All settings are environment driven so the same code runs on Vercel, Docker and localhost.
"""
import logging
import os
import threading
import time
import uuid
from collections import defaultdict, deque

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse

log = logging.getLogger('web_audit.access')

# Enforced: directives that cannot break the UI (no plugins, no <base> hijack, no framing by other sites).
ENFORCED_CSP = "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'"
# Reported only: full policy for review. Monaco loads from cdnjs and the crawler fetches user-chosen CORS origins.
REPORT_ONLY_CSP = (
    "default-src 'self'; "
    "script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; "
    "style-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com; "
    "font-src 'self' data: https://cdnjs.cloudflare.com; "
    "img-src 'self' data: blob: https:; "
    "worker-src 'self' blob:; "
    "connect-src 'self' https: http://127.0.0.1:* http://localhost:*; "
    "frame-src 'self' blob: data:; "
    "object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'"
)


def _int_env(name, default):
    try:
        return max(0, int(os.getenv(name, default)))
    except ValueError:
        return default


def client_ip(request: Request) -> str:
    """Trust X-Forwarded-For only behind a known proxy (Vercel or WEB_AUDIT_TRUST_PROXY=1)."""
    if os.getenv('VERCEL') or os.getenv('WEB_AUDIT_TRUST_PROXY') == '1':
        forwarded = request.headers.get('x-forwarded-for', '')
        if forwarded:
            return forwarded.split(',')[0].strip()[:64]
    return request.client.host if request.client else 'unknown'


class RateLimiter:
    """Thread-safe sliding window counter. In-memory: per instance, which is the intended scope."""

    def __init__(self, limit, window=60.0, max_keys=10000):
        self.limit, self.window, self.max_keys = limit, window, max_keys
        self.hits = defaultdict(deque)
        self.lock = threading.Lock()

    def check(self, key, now=None):
        """Return seconds until retry (0 when allowed)."""
        if self.limit <= 0:
            return 0
        now = time.monotonic() if now is None else now
        with self.lock:
            if len(self.hits) > self.max_keys:
                self.hits.clear()
            q = self.hits[key]
            while q and now - q[0] >= self.window:
                q.popleft()
            if len(q) >= self.limit:
                return max(1, int(self.window - (now - q[0])) + 1)
            q.append(now)
            return 0

    def reset(self):
        with self.lock:
            self.hits.clear()


# One limiter per process, shared by every middleware instance.
LIMITER = RateLimiter(_int_env('WEB_AUDIT_RATE_LIMIT_PER_MINUTE', 30))


class HardeningMiddleware(BaseHTTPMiddleware):
    def __init__(self, app):
        super().__init__(app)
        self.max_body = _int_env('WEB_AUDIT_MAX_BODY_BYTES', 262144)

    def limited(self, request: Request) -> bool:
        return request.method == 'POST' and (request.url.path.startswith('/api/') or request.url.path.startswith('/v1/'))

    async def dispatch(self, request: Request, call_next):
        started = time.perf_counter()
        request_id = request.headers.get('x-request-id', '')[:64] or uuid.uuid4().hex
        response = None
        if request.method in ('POST', 'PUT', 'PATCH'):
            length = request.headers.get('content-length', '0') or '0'
            if not length.isdigit() or int(length) > self.max_body:
                response = JSONResponse({'detail': 'Payload too large'}, status_code=413)
        if response is None and self.limited(request):
            retry = LIMITER.check(client_ip(request))
            if retry:
                response = JSONResponse({'detail': 'Too many requests; slow down and retry later.'}, status_code=429, headers={'Retry-After': str(retry)})
        if response is None:
            response = await call_next(request)
        headers = response.headers
        headers.setdefault('X-Content-Type-Options', 'nosniff')
        headers.setdefault('Referrer-Policy', 'strict-origin-when-cross-origin')
        headers.setdefault('X-Frame-Options', 'SAMEORIGIN')
        headers.setdefault('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
        headers.setdefault('Cross-Origin-Opener-Policy', 'same-origin')
        headers.setdefault('Content-Security-Policy', ENFORCED_CSP)
        headers.setdefault('Content-Security-Policy-Report-Only', REPORT_ONLY_CSP)
        if request.url.scheme == 'https' or request.headers.get('x-forwarded-proto') == 'https':
            headers.setdefault('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
        headers['X-Request-ID'] = request_id
        log.info('%s %s %s %d %.1fms', request_id, request.method, request.url.path, response.status_code, (time.perf_counter() - started) * 1000)
        return response
