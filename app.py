"""Unified entry point (Vercel, Docker, uvicorn): optional analyzer, capture APIs and the static UI."""
import logging
import os
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException

from services.analyzer.app import app, ALLOWED_ORIGINS
from services.capture import router
from services.auto_download import router as automatic_router
from services.proxy import router as proxy_router
from services.security import HardeningMiddleware

VERSION = '2.0.0'
ROOT = Path(__file__).resolve().parent
logging.basicConfig(level=os.getenv('LOG_LEVEL', 'INFO').upper(), format='%(asctime)s %(levelname)s %(name)s %(message)s')

for hostname in ('web-audit-studio.vercel.app', os.getenv('VERCEL_URL', ''), *os.getenv('WEB_AUDIT_PUBLIC_HOSTS', '').split(',')):
    hostname = hostname.strip()
    if hostname:
        origin = 'https://' + hostname
        if origin not in ALLOWED_ORIGINS:
            ALLOWED_ORIGINS.append(origin)

app.title = 'Web Audit Studio'
app.version = VERSION
app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(HardeningMiddleware)
app.include_router(router)
app.include_router(automatic_router)
app.include_router(proxy_router)


class CachedStatic(StaticFiles):
    """Static assets revalidate cheaply; filenames are not hashed, so avoid long immutable caching."""

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers['Cache-Control'] = 'public, max-age=3600, must-revalidate'
        return response


app.mount('/assets', CachedStatic(directory=ROOT / 'assets'), name='assets')
app.mount('/vendor', CachedStatic(directory=ROOT / 'vendor'), name='vendor')
app.mount('/extension', CachedStatic(directory=ROOT / 'extension'), name='extension')

# Explicit allowlist; no arbitrary file paths are ever served.
PAGES = ['index.html', 'single-file.html', 'api-intelligence.html', 'tools.html', 'studio.html', 'website-audit.html',
         'ai-analysis.html', 'website-editor.html', 'html-converter.html', 'wordpress-converter.html',
         'nextjs-converter.html', 'website-export.html']
TOOL_PAGES = PAGES[3:]  # kept for backwards compatibility


def page_response(name):
    return FileResponse(ROOT / name, media_type='text/html', headers={'Cache-Control': 'no-cache'})


@app.api_route('/', methods=['GET', 'HEAD'], include_in_schema=False)
def homepage():
    return page_response('index.html')


def static_page(request: Request):
    page = request.url.path.lstrip('/')
    if page not in PAGES:
        raise HTTPException(404)
    return page_response(page)


for page in PAGES:
    app.add_api_route('/' + page, static_page, methods=['GET', 'HEAD'], include_in_schema=False)


@app.get('/favicon.ico', include_in_schema=False)
@app.get('/favicon.svg', include_in_schema=False)
def favicon():
    return FileResponse(ROOT / 'favicon.svg', media_type='image/svg+xml', headers={'Cache-Control': 'public, max-age=86400'})


@app.get('/robots.txt', include_in_schema=False)
def robots_txt():
    return PlainTextResponse('User-agent: *\nDisallow: /api/\nDisallow: /v1/\nAllow: /\n')


@app.get('/healthz', include_in_schema=False)
def healthz():
    return {'status': 'ok', 'version': VERSION}


NOT_FOUND = (ROOT / '404.html')


@app.exception_handler(StarletteHTTPException)
async def http_error(request: Request, exc: StarletteHTTPException):
    wants_html = request.method == 'GET' and 'text/html' in request.headers.get('accept', '') \
        and not request.url.path.startswith(('/api/', '/v1/'))
    if exc.status_code == 404 and wants_html and NOT_FOUND.exists():
        return HTMLResponse(NOT_FOUND.read_text(encoding='utf-8'), status_code=404)
    return JSONResponse({'detail': exc.detail}, status_code=exc.status_code, headers=getattr(exc, 'headers', None))


@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception):
    logging.getLogger('web_audit').exception('Unhandled error on %s %s', request.method, request.url.path)
    return JSONResponse({'detail': 'Internal server error'}, status_code=500)


if __name__ == '__main__':
    import uvicorn
    uvicorn.run('app:app', host=os.getenv('HOST', '127.0.0.1'), port=int(os.getenv('PORT', '8000')), proxy_headers=True)
