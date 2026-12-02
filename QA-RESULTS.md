# QA status

Last full local run: 2026-12-02.

- JavaScript syntax (23 first-party files): PASS (`npm run lint`).
- Generated files current (Tailwind CSS, 7 focused tool pages, `single-file.html`): PASS (`npm run check`).
- Node tests (core, organized export, API intelligence): PASS (`npm test`).
- SiteForge compiler in Chromium: PASS (`npm run test:siteforge`).
- Python (API, hardening, auto-download, capture, AI service, Chromium converters): 44 passed (`python -m pytest -q`).
- Hardened server under uvicorn: all pages load and the demo runs with no CSP violations in Chromium; 404 page, gzip and security headers verified.
- Docker image: build and container smoke test run in CI (`docker-image` job). Not verified locally on 2026-12-02 because Docker Hub rate-limited the sandbox.
- Offline JSZip dependency: INCLUDED (v3.10.1).
- Cross-origin websites without CORS: NOT SUPPORTED in browser-only mode; use the server capture on Vercel/Docker.
- Original hosted site source parity and real-site visual parity: NOT VERIFIED. Generated conversions need human review before publication.

## Consolidated validation

The consolidated branch includes Chromium export tests, Python API tests, and a generated Next.js fixture typecheck/build in CI. Phase 2A adds multi-page component/token fixtures, oversized input bounds, and Analysis JSON download coverage. Run `node tools/build-single-file.cjs --check` to verify the portable build is current. These tests establish deterministic fixture behavior; source-to-output visual review on authorized real sites remains required for generated sites.

CI now captures the local demo at 390, 768, and 1440 pixels, checks horizontal overflow and the preview heading, and uploads screenshots for human review. A disposable WordPress container activates the importer, parses native blocks, verifies executable markup is removed, persists a draft page, and submits a fixture manifest through the nonce-protected admin upload. A converted real site's media, layout, and interactive behavior still need source/target staging review.
