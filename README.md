# Website Downloader · সাইট সেভ

লিংক দিন — পুরো ওয়েবসাইট (সব পেজ, CSS, JavaScript, ছবি, ফন্ট, ভিডিও, Lottie অ্যানিমেশন) একটা জিপে আসে। আনজিপ করে `index.html` খুললেই ইন্টারনেট ছাড়া হুবহু একই দেখায়, আর পেজের লিংকগুলো একে অপরের সাথে কাজ করে।

Give it a link and the whole website comes down as one ZIP. Unzip, open `index.html`, and it looks the same with no internet; links between pages work.

```text
index.html  about.html  blog-first-post.html …   ← every page, flat at the root
css/  js/  images/  fonts/  media/  data/  files/
js/offline-map.js  js/offline-shim.js           ← maps original URLs to local files at runtime
EXPORT_REPORT.json  README-OFFLINE.txt          ← what was saved, what failed, known limits
```

লাইভ পেজ: https://omarreact.github.io/web-audit-studio/

## তিনভাবে ব্যবহার · Three ways to use it

| | কোথায় | কোন সাইট | সীমা |
| --- | --- | --- | --- |
| **Chrome এক্সটেনশন** (সবচেয়ে ভালো) | হোমপেজে "Get the extension", অথবা রিপোর `extension/` ফোল্ডার → `chrome://extensions` → Developer mode → Load unpacked | যে কোনো পাবলিক সাইট | ডিফল্ট ৫০০ পেজ / ৫০০ MB, সেটিংসে বাড়ানো বা আনলিমিটেড (0) |
| **সার্ভার মোড** (Vercel / Docker) | হোমপেজ | যে কোনো পাবলিক সাইট, `/api/proxy` দিয়ে | Vercel-এ প্রতি ফাইল ৪ MB (Vercel-এর রেসপন্স সীমা), Docker-এ ৫০ MB |
| **ব্রাউজার মোড** (GitHub Pages) | হোমপেজ | শুধু যে সাইট CORS অনুমতি দেয় | — |

Modes: **পুরো সাইট** follows every link on the same host (optionally subdomains), reads `sitemap.xml`; **শুধু এই পেজ** saves one page with everything it needs. The extension opens in Chrome's side panel from the toolbar icon and saves straight to Downloads.

## কীভাবে হুবহু থাকে · How the copy stays pixel-identical

- The engine (`assets/mirror-core.js`, shared by the website and the extension) downloads assets referenced from HTML, `srcset`, inline styles, CSS `url()`/`@import` (recursively), scripts, Webflow `data-src`/background-video attributes, Lottie JSON and Google Fonts loaded by WebFont.
- Pages are rewritten to relative local paths. Webflow's `data-wf-domain` is removed so the "Made in Webflow" badge does not appear offline; `integrity`/`crossorigin` are dropped because rewritten files are byte-identical but served from disk.
- `js/offline-shim.js` runs first on every page and redirects URLs that scripts build at runtime (`fetch`, `XMLHttpRequest`, `img.src`, `setAttribute`, CSS) to the local copy. On `file://`, JSON/SVG data is embedded as scripts so it loads without a server.
- `tools/parity_check.py` proves it per site: it opens each live page and the offline copy (with every network request blocked) in Chromium and compares pixels.

```bash
pip install -r requirements-dev.txt
python tools/parity_check.py path/to/unzipped-site --widths 1440,390 --full
```

**Verified on https://fexiva.webflow.io/ (2026-12-03):** 34 pages, 215 files, ~10 MB. All 34 pages × 2 widths pass: viewport difference 0.00%, full-page at most ~0.1% (sub-pixel animation timing), zero offline JavaScript errors.

## Exact Next.js build · হুবহু Next.js বিল্ড

For Next.js sites (auto-detected, or pick **Exact Next.js build**) the ZIP holds the original responses untouched:

```text
site/…                 every page, /_next/static chunks, CSS, fonts, images, in the original URL layout
manifest.json          request path+query → file, content type, status
serve.mjs              local replay server (Node 18+), also open-exact.bat / .command / .sh
sources/…              only with "recover sources": rebuilt from public source maps
EXPORT_REPORT.json     what was saved, what failed, files that stay online
```

Run `node serve.mjs`, then open http://127.0.0.1:8642/. Limits: server code, `.env` and unpublished source can never be downloaded; third-party hosts still load from the internet; client-side navigation requests that were not captured fall back to full page loads.

## সীমা · Limits

- লগইনের পেছনের পেজ, সার্ভারের কাজ (ফর্ম পাঠানো, সার্চ, পেমেন্ট), অন্য সাইটের এম্বেড (YouTube, Google Maps, captcha) অফলাইনে চলে না।
- যে URL স্ক্রিপ্ট রানটাইমে হিসাব করে বানায় এবং পেজে কোথাও লেখা থাকে না, তা মিস হতে পারে — `EXPORT_REPORT.json`-এ ব্যর্থ ফাইলের তালিকা থাকে।
- `type="module"` স্ক্রিপ্ট `file://` থেকে চলে না; তখন জিপে `open-offline-server` (.bat / .command / .sh) দেওয়া হয় (লোকাল সার্ভার, ইন্টারনেট লাগে না)।
- প্রতিটা সাইট পিক্সেল-পারফেক্ট হবে এমন গ্যারান্টি দেওয়া যায় না; `parity_check.py` দিয়ে মেপে দেখুন।
- শুধু সেই সাইট সেভ করুন যেটা কপি করার অধিকার আপনার আছে।

## চালানো · Running locally

```bash
pip install -r requirements.txt && uvicorn app:app --port 8000   # server mode with /api/proxy
# or static only (browser mode):
python -m http.server 8000
```

পুরনো স্টুডিও আছে [`studio.html`](studio.html)-এ। আগের রিডমি [`docs/LEGACY-README.md`](docs/LEGACY-README.md)-এ।

## Focused tools

Open [All tools](tools.html) for separate audit, API intelligence, AI analysis, editor, HTML, WordPress, Next.js and export pages. The root downloader stays simple. Each focused Studio page shares the original application engine and has its own in-memory capture; use ZIP import/export to transfer data between pages. Regenerate the focused pages after editing `studio.html` with `node tools/build-tool-pages.cjs`. The legacy portable build is generated from `studio.html`, not the downloader.

## Production deployment

Web Audit Studio runs three ways from the same source. Copy `.env.example` to `.env` for any server deployment.

| Target | What runs | Command |
| --- | --- | --- |
| GitHub Pages | Static UI only (browser capture, CORS-gated) | Push to `main`; `_config.yml` excludes backend code and tests from the published site |
| Vercel | `app.py` FastAPI: UI + `/api/auto-download`, `/api/capture`, `/v1/analyze` | Import the repo; set env vars from `.env.example` in the project settings |
| Docker / VPS | Same FastAPI app under uvicorn, non-root, health-checked | `docker compose up -d --build` → http://localhost:8000 |

Local development:

```bash
npm ci                                   # Tailwind CLI + Playwright for tests
python -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt && python -m playwright install chromium
python app.py                            # http://127.0.0.1:8000
```

### Hardening built into the server

- Security headers on every response (`nosniff`, `SAMEORIGIN` framing, referrer/permissions policy, HSTS on HTTPS, an enforced baseline CSP plus a full `Report-Only` CSP).
- Per-IP rate limit on `POST /api/*` and `/v1/*` (`WEB_AUDIT_RATE_LIMIT_PER_MINUTE`, default 30) and a request body cap (`WEB_AUDIT_MAX_BODY_BYTES`, default 256 KiB). The limiter is in memory, so each instance counts on its own.
- `X-Forwarded-For` is trusted only on Vercel or with `WEB_AUDIT_TRUST_PROXY=1`.
- Gzip, cache headers for `/assets` and `/vendor`, `/healthz` (version) and `/health` (analyzer), `robots.txt`, favicon, HTML 404 page and JSON errors for APIs. Unhandled errors are logged with a request ID and never leak stack traces.
- Only allowlisted pages are served; backend source, tests and dotfiles return 404.

### Build and checks

Tailwind is compiled to `assets/tailwind.css`. The Play CDN is not for production use and has been removed. After editing `studio.html`, classes, or `assets/app.js`:

```bash
npm run build      # Tailwind CSS + focused tool pages + single-file.html
npm run test:all   # syntax lint, stale-build check, Node tests, SiteForge compiler test
python -m pytest -q
```

CI (`.github/workflows/validate.yml`) runs all of the above, the Chromium export tests, the generated Next.js build, WordPress staging and a Docker build with a container smoke test. Dependabot keeps pip, npm, Actions and the Docker base image current.

See [SECURITY.md](SECURITY.md) for the threat model and how to report issues, and [CHANGELOG.md](CHANGELOG.md) for release notes.
