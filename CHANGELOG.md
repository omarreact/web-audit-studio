# Changelog

## 2.1.0 — 2026-12-14

### Added
- **Exact Next.js build** mode (`assets/exact-next.js`): for Next.js sites the built output is saved byte-for-byte under `site/` with a `manifest.json` and a Node replay server (`serve.mjs`, launchers `open-exact.*`), so the copy runs like the original. Nothing is rewritten. Files hosted on other websites stay online and are listed in `EXPORT_REPORT.json`.
- **Auto mode** (default): Next.js pages get the exact build, every other site gets the Offline HTML copy.
- Optional source recovery: with public source maps, readable project files are rebuilt into `sources/`.
- New downloader page look (`assets/save-glass.css`, `assets/save-ui.js`): glass cards, dock-style navbar that slims on scroll, lit mode tabs, neon progress bar; respects reduced motion.
- `tools/ui_screenshots.py` for visual checks.

### Unchanged
- Offline HTML modes (whole site, this page only), the Chrome extension and `assets/mirror-core.js`.

## 2.0.1 — 2026-12-03

### Fixed
- Next.js (Turbopack/webpack) sites opened blank offline: bundler runtimes identify chunks by the original script `src`, so content hidden until hydration (scroll/reveal animations) never appeared. Saved pages now keep the original URL in `data-was-src`/`data-was-href`; the shim returns it from `getAttribute`/`.src`, and selectors written with original URLs match the local files.
- Links that frameworks re-render with original paths (`/services`) now open the saved page; client-side routers no longer intercept clicks to saved pages.
- Lazily loaded chunks listed only inside script text (`"static/chunks/x.js"`, root-relative paths in framework payloads) are downloaded.
- `<link rel=preload imagesrcset>` is rewritten.
- Server mode: files above the per-response limit (4 MB on Vercel) are downloaded in parts, up to 100 MB (`WEB_AUDIT_PROXY_MAX_TOTAL_BYTES`).
- `parity_check.py` retries live pages and reports live-site errors as SKIP instead of a copy failure.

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
