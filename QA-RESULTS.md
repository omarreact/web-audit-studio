# QA status

Last full local run: 2026-12-03.

- JavaScript syntax (29 first-party files): PASS (`npm run lint`).
- Generated files current (Tailwind CSS, 7 focused tool pages, `single-file.html`): PASS (`npm run check`).
- Node tests (core, organized export, API intelligence): PASS (`npm test`).
- SiteForge compiler in Chromium: PASS (`npm run test:siteforge`).
- Python (API, hardening, auto-download, capture, AI service, Chromium converters, download proxy, offline mirror end-to-end): 69 passed (`python -m pytest -q`).
- Website Downloader end-to-end (`tests/test_mirror_offline.py`): a two-origin Webflow-like fixture downloaded through the homepage UI and through the Chrome extension, opened from `file://` with all network blocked — pixel-identical to the live page, zero requests, Lottie/fetch/runtime CSS working, page links navigate locally: PASS.
- Real site parity, https://fexiva.webflow.io/ (`tools/parity_check.py --full`, 1440 px and 390 px): 34 pages, 68/68 PASS; viewport difference 0.00% on every page, full-page at most ~0.1%; no offline JavaScript errors. Remaining blocked requests are third-party only (Cloudflare Turnstile, a review widget).
- Download proxy against real hosts: covered by unit tests with mocked DNS/upstream; not exercised end to end in the sandbox (no direct DNS).
- Hardened server under uvicorn: all pages load and the demo runs with no CSP violations in Chromium; 404 page, gzip and security headers verified.
- Docker image: build and container smoke test run in CI (`docker-image` job). Not verified locally on 2026-12-02 because Docker Hub rate-limited the sandbox.
- Offline JSZip dependency: INCLUDED (v3.10.1).
- Cross-origin websites without CORS: NOT SUPPORTED in browser-only mode (GitHub Pages); use server mode (`/api/proxy`) or the Chrome extension.
- Original hosted site source parity and real-site visual parity: NOT VERIFIED. Generated conversions need human review before publication.

## Consolidated validation

The consolidated branch includes Chromium export tests, Python API tests, and a generated Next.js fixture typecheck/build in CI. Phase 2A adds multi-page component/token fixtures, oversized input bounds, and Analysis JSON download coverage. Run `node tools/build-single-file.cjs --check` to verify the portable build is current. These tests establish deterministic fixture behavior; source-to-output visual review on authorized real sites remains required for generated sites.

CI now captures the local demo at 390, 768, and 1440 pixels, checks horizontal overflow and the preview heading, and uploads screenshots for human review. A disposable WordPress container activates the importer, parses native blocks, verifies executable markup is removed, persists a draft page, and submits a fixture manifest through the nonce-protected admin upload. A converted real site's media, layout, and interactive behavior still need source/target staging review.
