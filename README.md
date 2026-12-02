# সাইট সেভ

একটা কাজ: পাবলিক পেজের লিংক দিলে সাধারণ স্ট্যাটিক সাইট জিপ হয়।

আনজিপ করলে এই গঠন পাবেন, আর `index.html` সরাসরি ফোন বা ডেস্কটপ ব্রাউজারে খোলে।

```text
index.html
css/
js/
images/
fonts/
media/
```

লাইভ পেজ: https://omarreact.github.io/web-audit-studio/

## কেন বদলানো হলো

আগের হোমপেজ একসাথে স্ক্যানার, অডিট, Monaco এডিটর, আট রকম ফ্রেমওয়ার্ক এক্সপোর্ট আর AI কনভার্টার ছিল। সেই UI দিয়ে বোঝা যাচ্ছিল না আসল ফল কী। এখন সামনের দরজা শুধু সেভ।

পুরনো টুল সরানো হয়নি। সেটা আছে [`studio.html`](studio.html)-এ। আগের রিডমি আছে [`docs/LEGACY-README.md`](docs/LEGACY-README.md)-এ।

## সীমা

GitHub Pages-এ কোনো প্রক্সি নেই। ব্রাউজার শুধু সেই সাইট আনতে পারে যেটা CORS অনুমতি দেয়। জাভাস্ক্রিপ্ট না চালিয়ে সেভ হয়, তাই অনেক আধুনিক অ্যাপের প্রথম HTML শেলই পাওয়া যায় — পুরো অ্যাপ নয়। সার্ভার কোড, ডাটাবেস বা লগইন-এর পেছনের ফাইল এই টুল দিয়ে আসে না।

নমুনা বাটন নেট ছাড়াই `index.html` + `css/` + `images/` জিপ বানায়, যাতে গঠনটা দেখা যায়।

## চালানো

রুটের `index.html` খুলুন, অথবা:

```bash
python -m http.server 8000
```

Vercel-এ আগের মতো `app.py` দিয়ে পুরনো স্টুডিও ও ক্যাপচার API চালু থাকে। হোমপেজ এখন নতুন সেভ স্ক্রিন।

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
