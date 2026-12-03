# Changelog

## 2.0.0 — 2026-12-03

Whole-website offline downloader.

### Added
- `assets/mirror-core.js`: crawl engine shared by the website and the extension — same-site link following (optional subdomains), sitemap discovery, 500 page / 500 MB defaults (configurable, unlimited in the extension), CSS/JS/Lottie/Webflow/Google Fonts asset discovery, relative-path rewriting, `EXPORT_REPORT.json`.
- `assets/offline-shim.js`: runtime URL redirection for fetch/XHR/element setters, embedded data for `file://`.
- `/api/proxy`: same-origin, SSRF-safe download proxy (public IPs only, pinned DNS, re-validated redirects, opaque sandboxed responses, rate limit, size cap). Configure with `WEB_AUDIT_PROXY_ENABLED`, `WEB_AUDIT_PROXY_MAX_BYTES`, `WEB_AUDIT_PROXY_RATE_PER_MINUTE`.
- Chrome extension (`extension/`, MV3 side panel) — downloads any public site without server limits and saves to Downloads. The homepage packages it as a ZIP.
- `tools/parity_check.py`: live vs offline pixel comparison; `tools/build-extension.cjs`.
- Tests: engine unit tests, proxy security tests, end-to-end offline pixel-identity tests for the homepage and the extension.

### Changed
- Homepage rewritten as the Website Downloader (whole site / single page, options, progress, cancel).

## 1.0.0 — 2026-12-02

Production readiness release.

### Added
- Server hardening middleware: security headers, baseline CSP plus a Report-Only full CSP, per-IP rate limiting for API POSTs, request body cap, request IDs and access logs.
- `/healthz`, `robots.txt`, favicon, HTML 404 page, JSON error handler that hides stack traces, gzip and static cache headers.
- `Dockerfile` (non-root, health check), `docker-compose.yml`, `.dockerignore`, `.env.example`.
- `package.json` scripts (`build`, `check`, `lint`, `test`, `test:siteforge`, `test:all`), `requirements-dev.txt`, `pytest.ini`.
- GitHub Pages `_config.yml` that keeps backend code, tests and tooling out of the published site.
- CI: npm-based checks, SiteForge compiler test, full pytest run, Docker build and container smoke test. Dependabot.
- `SECURITY.md`, production deployment docs.

### Changed
- Replaced the Tailwind Play CDN runtime with a compiled, minified `assets/tailwind.css` (also embedded in `single-file.html`).

### Fixed
- `tests/api-intelligence.test.cjs` failed because it asserted the word "private" was absent from the whole report, while the fixed limitations text mentions "private APIs". It now checks the extracted evidence only.
- `HEAD /` returned 405.
