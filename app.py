"""Unified Vercel entry point; retain the optional analyzer and serve the UI."""
import os
from pathlib import Path
from fastapi import HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from services.analyzer.app import app, ALLOWED_ORIGINS
from services.capture import router
from services.auto_download import router as automatic_router

ROOT = Path(__file__).resolve().parent
for hostname in ('web-audit-studio.vercel.app', os.getenv('VERCEL_URL', '')):
    if hostname:
        origin = 'https://' + hostname
        if origin not in ALLOWED_ORIGINS:
            ALLOWED_ORIGINS.append(origin)

app.title = 'Web Audit Studio'
app.include_router(router)
app.include_router(automatic_router)
app.mount('/assets', StaticFiles(directory=ROOT / 'assets'), name='assets')
app.mount('/vendor', StaticFiles(directory=ROOT / 'vendor'), name='vendor')

@app.get('/', include_in_schema=False)
@app.get('/index.html', include_in_schema=False)
def homepage():
    return FileResponse(ROOT / 'index.html', media_type='text/html', headers={'Cache-Control': 'no-cache'})

@app.get('/single-file.html', include_in_schema=False)
def portable():
    return FileResponse(ROOT / 'single-file.html', media_type='text/html')

@app.get('/api-intelligence.html', include_in_schema=False)
def api_intelligence_page():
    return FileResponse(ROOT / 'api-intelligence.html', media_type='text/html')

# Explicit allowlist; no arbitrary file paths.
TOOL_PAGES = ["tools.html","studio.html","website-audit.html","ai-analysis.html","website-editor.html","html-converter.html","wordpress-converter.html","nextjs-converter.html","website-export.html"]

from fastapi import Request

def focused_tool_page(request: Request):
    page = request.url.path.lstrip('/')
    if page not in TOOL_PAGES:
        raise HTTPException(404)
    return FileResponse(ROOT / page, media_type='text/html')

for page in TOOL_PAGES:
    app.add_api_route('/' + page, focused_tool_page, methods=['GET'], include_in_schema=False)
