# save.pincodeit.com: scan the whole site first, then download it for offline use

Date: 2026-12-05 · Branch: `feat/save-scan-and-mirror`

## Intent

The owner wants save.pincodeit.com to do two things, in order:

1. Read every page of a website and say what it is built with (platform, framework, libraries).
2. Then download the whole website so the unzipped folder opens locally (`index.html`) and looks the same.

The page live today (deployed 2026-11-28 through the API, source not kept anywhere) decides the platform from the home page
only, leaves Google Fonts files online, and leaves skipped pages such as `/login` as dead root links offline. This repo
already has a stronger engine, SiteMirror (`assets/mirror-core.js` + `assets/offline-shim.js`, merged 2026-12-03),
but it is not on save.pincodeit.com and it has no platform detection.

## Approaches

| | Approach | Trade-off |
| --- | --- | --- |
| **1 (picked)** | Put the SiteMirror downloader on save.pincodeit.com, add a scan step with platform detection, and add a same-origin `/api/proxy` to the Cloudflare Worker | The WordPress theme button of the current page goes away from the main page |
| 2 | Rebuild the current React page from scratch with SiteMirror inside | Keeps the look and the theme feature, but the whole app must be rewritten without its source |
| 3 | Keep the current page and add SiteMirror at `/full` | Fastest, but the weak downloader stays on the main page and the domain has two tools |

The owner picked 1.

## Goals

- **Scan step.** Crawl the same-site pages (and `sitemap.xml`) and show, before anything is downloaded:
  platform with confidence and evidence, frameworks, libraries, hosting/CDN hints, number of pages with a list, bytes
  read so far, and notes that matter offline (module scripts, forms, iframes, pages skipped by limits).
- **Download step.** Continue the same run: reuse the pages already read (no second fetch), fetch every asset, and build
  the ZIP exactly as SiteMirror does today (relative links, `js/offline-shim.js`, `open-offline-server.*`,
  `EXPORT_REPORT.json`, `README-OFFLINE.txt`).
- **Worker proxy.** `/api/proxy` and `/api/proxy/status` on the Worker, compatible with `SiteMirror.proxyTransport`, that only
  answer save.pincodeit.com's own page, block private and internal hosts, cap size and time, and rate-limit per IP.
- **Source of truth.** Everything save.pincodeit.com serves is built from this repo and deployed with `wrangler deploy`.

## Non-goals

- WordPress theme generation on save.pincodeit.com (the older compiler stays in `siteforge/`).
- Login pages, form submission, search, payments, third-party embeds offline (unchanged SiteMirror limits).
- Changes to the Chrome extension's behaviour. It shares `mirror-core.js`, so the change there must be backward compatible.

## Anti-goals

- An open proxy that other websites or scripts can use freely.
- Breaking SiteMirror's existing tests, the GitHub Pages build or the extension.
- Claiming every site will be pixel-identical offline.

## Constraints

- Cloudflare Workers: the proxy streams the upstream body through without buffering or transforming it (CPU limits); a
  Worker response has no 4 MB cap, so parts are not needed (`parts: false`). Each proxy call is one upstream fetch plus at
  most 6 redirect hops.
- The ZIP is built in the visitor's browser memory. Keep SiteMirror's defaults: 500 pages, 500 MB, 6 at a time.
- If the account is on the Workers Free plan, 100,000 requests a day are shared by all visitors. A 500-page site with 4,000
  files is about 4,500 requests.

## Design

### 1. SiteMirror hook (`assets/mirror-core.js`, backward compatible)

- New run option `onScanned(scan)`. `run()` awaits it after the page crawl and the sitemap pages, before
  `discoverInPage`/assets. Without the option nothing changes (the extension does not pass it).
- `scan` carries `root`, `pages` (url, finalUrl, title, status, depth, `doc`, `meta`), `skipped`, `failed`, `bytes`,
  `moduleScripts`, `forms`, `iframes`.
- If the hook throws (the visitor cancels), the run stops with that error.
- Transports may return `meta` (public upstream headers). `proxyTransport` reads the JSON in `X-Upstream-Meta`; pages keep
  it as `page.meta`.
- Unit tests in `tests/mirror-core.test.cjs`: the hook is called once with every page, the asset phase waits for it,
  a throw cancels, and a run without the hook behaves as before.

### 2. Platform detection (`assets/site-detect.js`, new, same UMD shape as mirror-core)

- `SiteDetect.detect(pages)` returns `{ platform, frameworks, libraries, hosting, notes }`. Each finding lists its
  evidence and on how many pages it was seen.
- Rules: the 22 platform rules of the current live page (Webflow, Shopify, WordPress, Squarespace, Wix, Framer, Ghost,
  Drupal, Joomla, HubSpot, Weebly, Carrd, Tilda, Bubble, Next.js, Nuxt, Gatsby, Astro, SvelteKit, Remix, Angular, React)
  plus common libraries (jQuery, Bootstrap, Tailwind, GSAP, Swiper, Lottie, Alpine, Vue, Font Awesome, Google Fonts,
  Google Tag Manager/Analytics) and header rules (`server`, `x-powered-by`, `x-generator`, Cloudflare, Vercel, Netlify,
  nginx, Apache, LiteSpeed).
- Confidence: weight × share of pages that match → high, medium or low. No platform marker → "Static HTML / custom".
- Node unit tests with small HTML fixtures (one per family, plus mixed sites).

### 3. Page (`index.html`, `assets/save.js`, `assets/save.css`)

Two steps on one page; "This page only" mode scans one page and then offers the download.

```text
[ https://example.com            ] (o) Whole website  ( ) This page only   [ Scan · স্ক্যান করুন ]

Finding pages · পেজ খোঁজা হচ্ছে    37 pages · 2.1 MB      [Cancel]

Built with · কী দিয়ে বানানো
  Webflow            high   — generator tag, data-wf-page (37/37 pages)
  Frameworks         —
  Libraries          jQuery, GSAP, Lottie, Google Fonts
  Hosting            Cloudflare
  Pages (37)         ▸ show list
  Notes              2 forms will not submit offline

[ Download the whole site · পুরো সাইট ডাউনলোড ]   [Cancel]
```

The download continues with the existing progress, result and warnings UI.

### 4. Worker (`cloudflare/site-save/`)

- `wrangler.jsonc`: name `site-save`, `main: src/worker.js`, assets from `./public`, custom domain `save.pincodeit.com`,
  a `ratelimits` binding, `workers_dev: false` (the `*.workers.dev` address stops serving, so nobody can go around the domain).
- `GET /api/proxy/status` → `{ enabled: true, maxBytes, maxTotalBytes: maxBytes, parts: false, mode: 'same-origin-proxy' }`,
  with `maxBytes` = 100 MB.
- `GET /api/proxy?url=`:
  - only http/https on ports 80 and 443, no credentials, no localhost, `.local`, `.internal`, numeric or private hosts
    (same checks as today's worker); every redirect hop is checked again (at most 6 hops).
  - same-origin only: `Sec-Fetch-Site: same-origin`, or else an `Origin`/`Referer` whose host equals the request host.
    Anything else gets 403.
  - rate limit keyed on `CF-Connecting-IP`; limit set high enough for one full crawl at 6 parallel requests; 429 with
    `Retry-After` when exceeded.
  - 20 s timeout. `Content-Length` above the cap → 413; otherwise the body streams through a byte counter that stops at the cap.
  - the response is 200 with the body as `application/octet-stream`, plus `X-Upstream-Status`, `X-Upstream-Type`,
    `X-Final-Url`, `X-Upstream-Meta`, `Content-Disposition: attachment`, `Content-Security-Policy: default-src 'none'; sandbox`,
    `X-Content-Type-Options: nosniff`. Errors are JSON `{ "detail": "..." }`, as the Python proxy does.
- The old `/api/inspect` and `/api/asset` routes are removed with the old page.
- `cloudflare/site-save/build.mjs` copies into `public/`: `index.html`, `favicon.svg`, `assets/save.css`, `assets/save.js`,
  `assets/mirror-core.js`, `assets/offline-shim.js`, `assets/site-detect.js`, `vendor/jszip.min.js` and the `extension/` files
  (so "Get the extension" works). Footer links to Studio pages are rewritten to the GitHub Pages site.
  `public/` is a build output and is git-ignored.

### 5. Deploy and rollback

- The owner approves `npx wrangler login` once in the browser. Then `node cloudflare/site-save/build.mjs && npx wrangler deploy`.
- The deploy replaces all of the worker's files, so nothing of the old React page is kept by accident.
- Rollback: Dashboard → site-save → Deployments → roll back to version `47b97c38` (today's live version).

### 6. Testing

- `npm test` (existing plus new unit tests) passes.
- Worker locally with `wrangler dev`: status works; a request without same-origin headers gets 403; localhost,
  `10.0.0.1` and `user:pass@` URLs get 400; a normal public file streams with the expected headers.
- End to end against `wrangler dev` in the browser: scan and download quotes.toscrape.com and fexiva.webflow.io; check
  that the reported platform is right (Static HTML / Webflow), every internal link in the ZIP resolves, and pages open
  from `file://` and look right.
- After deploy, repeat one end-to-end run on save.pincodeit.com and confirm the workers.dev address no longer serves.

## Left to the builder

Exact wording and styling of the report card, the confidence thresholds, the rate-limit number (start at 1,500
requests per 60 s per IP), and the exact library rule list.
