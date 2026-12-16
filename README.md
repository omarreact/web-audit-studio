# Web Audit Studio

A browser-based website downloader, technical audit and migration workspace. Start at **https://save.pincodeit.com/**.

Enter a website URL to scan its public pages and technologies, then export an offline copy or move the capture through the focused tools. The suite is designed for websites you own or have explicit permission to inspect and archive.

## Product

The production site serves the full suite on one origin:

- **Website Downloader** — save one public page or crawl a permitted site into an offline ZIP with HTML, CSS, JavaScript, images, fonts and supported media.
- **Exact Next.js build** — preserve captured public build responses and URL paths for local replay. This does not recover private source or server code.
- **Website Audit** — inspect detected technologies, accessibility signals and page metadata.
- **API & Server Intelligence** — identify API candidates from public source and sanitized, authorized HAR recordings; report only evidence visible in the supplied material.
- **AI Website Intelligence** — analyze an authorized capture and export structured findings.
- **Website Editor** — inspect, edit and preview captured files in a local browser workspace.
- **HTML / CSS Converter** — produce a sanitized static HTML archive.
- **WordPress FSE Converter** — generate experimental editable WordPress block-theme output.
- **Next.js Converter** — generate an experimental Next.js App Router static export.
- **Website Export** — export captured assets, reports and supported archive formats.
- **Full Workspace** — the combined browser-based capture, inspection, editor and export workspace.

Open the [All Tools hub](https://save.pincodeit.com/tools.html) to access every tool, or go directly to [SiteForge](https://save.pincodeit.com/siteforge/) for WordPress block-theme generation. Each focused workspace keeps its own in-memory session; use ZIP export/import to move a capture between pages.

## Website archive structure

A standard offline HTML export is organized like this:

```text
index.html
about.html
blog-first-post.html
css/
js/
images/
fonts/
media/
data/
files/
js/offline-map.js
js/offline-shim.js
EXPORT_REPORT.json
README-OFFLINE.txt
```

The mirror engine in `assets/mirror-core.js` discovers assets referenced by HTML, `srcset`, inline styles, CSS `url()` and `@import`, scripts, background media, Lottie JSON and supported Google Fonts. Pages are rewritten to relative local paths, and the offline shim maps supported runtime URL requests to the local archive.

For exact Next.js capture, the ZIP can include the original public responses, `/_next/static` assets, a request manifest and a local replay server. Public source maps may expose source files; source recovery is optional and only uses files already publicly served by the target.

## Important limits

A browser-accessible archive is not a full server backup. It cannot download private backend source code, unpublished application code, database contents, environment variables, secrets or pages the user is not authorized to access. Server-side logic such as authentication, search, payments and form submissions does not become functional offline. Third-party embeds and runtime-generated URLs may remain unavailable. Review `EXPORT_REPORT.json` for files that failed or remained online-only.

The browser workspace is subject to CORS. The downloader's Cloudflare proxy is limited to public HTTP(S) hosts and applies request, size, time, content-type and rate limits. The Chrome extension can capture the active browser tab and its permitted resources, but it still operates within browser and website access controls.

**Use this project only on websites you own or have explicit permission to inspect, archive or convert.** Remove credentials and personal data before importing or sharing HAR recordings or reports.

## Ways to use it

| Mode | Best for | Constraints |
| --- | --- | --- |
| Website Downloader on save.pincodeit.com | Single-page or whole-site archive | Proxy limits apply; larger media may need the Chrome extension |
| Chrome extension (`extension/`) | Capturing the active tab and permitted assets | Requires Chrome and the relevant browser/site permissions |
| Browser workspace | Audit, edit, convert and export captures | Cross-origin requests require CORS or an imported ZIP |
| FastAPI service | Optional authorized server capture and analyzer APIs | Requires server configuration, host allowlists and secrets |

## Run locally

Requirements: Node.js 20 or later and Python 3.11+.

```bash
npm ci
python -m venv .venv
# Activate the virtual environment, then:
pip install -r requirements-dev.txt
python -m playwright install chromium

npm run build
python app.py
```

Open http://127.0.0.1:8000/.

Run checks:

```bash
npm run test:all
python -m pytest -q
```

The CI workflow runs JavaScript linting, generated-page checks, Node tests, SiteForge tests, Python tests, browser export checks and deployment build checks.

## Deploy the complete production site

The Cloudflare Worker route is configured for `save.pincodeit.com`. The build step creates `cloudflare/site-save/public/` with the full HTML tool suite, shared assets, extension files, robots policy and sitemap.

```bash
npm ci
npm run build
npx wrangler@4 deploy -c cloudflare/site-save/wrangler.jsonc
```

Set Cloudflare secrets outside Git:

```bash
npx wrangler@4 secret put TURNSTILE_SECRET_KEY -c cloudflare/site-save/wrangler.jsonc
npx wrangler@4 secret put SESSION_HMAC_SECRET -c cloudflare/site-save/wrangler.jsonc
```

Configure a Turnstile site key in the Worker vars before setting both secrets. Never commit secret values.

## Main project links

- Production website: https://save.pincodeit.com/
- All tools: https://save.pincodeit.com/tools.html
- API & Server Intelligence: https://save.pincodeit.com/api-intelligence.html
- Full Workspace: https://save.pincodeit.com/studio.html
- Source repository: https://github.com/omarreact/web-audit-studio
- Security policy: [SECURITY.md](SECURITY.md)
- Changelog: [CHANGELOG.md](CHANGELOG.md)
