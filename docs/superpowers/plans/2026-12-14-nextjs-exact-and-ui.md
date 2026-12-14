# Exact Next.js Mode + New UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** save.pincodeit.com saves Next.js sites as their untouched built output (runs like the original), keeps the Offline HTML mode, gets a codexrui-style glass/dock UI, and goes live.

**Architecture:** A new UMD module `assets/exact-next.js` crawls same-origin pages and assets through the existing transport (`SiteMirror.proxyTransport` / `directTransport`) and stores every response byte-for-byte under `site/`, with a `manifest.json` (request path+query to file, content type, status) and a generated `serve.mjs` that replays it. It returns `{files, report}` like SiteMirror, so `SiteMirror.toZip` packs it. `assets/mirror-core.js` is NOT modified (it is copied into the extension and checked by `npm run check`). The page UI is restyled in `index.html` / `assets/save.css` with motion in a new `assets/save-ui.js`.

**Tech Stack:** Plain browser JS (UMD, no bundler), Node 20 `node:test` for tests, JSZip (vendored), Playwright for screenshots, FastAPI `app.py` host.

**Spec:** `docs/superpowers/specs/2026-12-14-nextjs-exact-and-ui-design.md`

## Global Constraints

- Exact mode never rewrites bytes: no URL rewriting, no stripping `integrity`/`crossorigin`, no UTF-8 round-trip of binaries.
- `assets/mirror-core.js`, `extension/`, and the Offline HTML code path stay unchanged.
- No new runtime dependency, no framework: plain HTML/CSS/JS. `assets/save.css` stays hand-written.
- Every first-party `.js` must pass `node --check` (`npm run lint`); tests are `tests/*.test.cjs` run by `npm test`.
- UI honors `prefers-reduced-motion: reduce`; UI copy stays Bengali + English like today.
- Local server for saved ZIPs binds `127.0.0.1`, port `8642`.
- Version becomes `2.1.0` in `package.json`, `app.py` (`VERSION`), `CHANGELOG.md`.
- Do not copy codexrui.com code or assets; effects are written from scratch.

## Review Focus

- Query-string assets such as `/_next/image?url=%2Fa.png&w=640&q=75`: saved and served only for the exact same path+query.
- Page URLs with and without trailing slash (`/about`, `/about/`) both resolve to the same saved page.
- Exact mode used on a non-Next.js address: clear error, no empty ZIP.
- Binary files (fonts, images, wasm) are byte-identical after ZIP and after the local server serves them.
- Path traversal: a URL like `/../../etc/passwd` or `/%2e%2e/x` can never write outside `site/` nor be served from outside it.

---

## File Structure

- Create `assets/exact-next.js`: detection, path mapping, crawl engine, manifest, server script generator, source-map extraction.
- Create `assets/save-ui.js`: dock/scroll/tab motion, with a pure `dockScale`.
- Modify `index.html`, `assets/save.css`: new layout, glass look, new mode radio, sources checkbox.
- Modify `assets/save.js`: auto-detect, route to exact engine, progress reuse.
- Create `tests/exact-next.test.cjs`, `tests/save-ui.test.cjs`, `tests/fixtures/exact-next/` (fixture map).
- Create `tools/ui_screenshots.py`: Playwright screenshots at 1440 and 390.
- Modify `package.json`, `app.py`, `CHANGELOG.md`, `README.md`.

### Task 1: Detection and path mapping

**Files:**
- Create: `assets/exact-next.js`
- Test: `tests/exact-next.test.cjs`

**Interfaces:**
- Produces: `ExactNext` UMD global/module with
  - `isNextHtml(html: string): boolean`: true when html contains `/_next/static/`, `__NEXT_DATA__` or `self.__next_f`.
  - `fileFor(url: string, type: string, used: Set<string>): string`: path relative to `site/` (see steps).
  - `manifestKey(url: string): string`: `pathname + search` of the URL.

- [ ] **Step 1: Write failing tests** in `tests/exact-next.test.cjs` using `node:test`:
  - `isNextHtml('<script src="/_next/static/chunks/a.js">')` true; `'<script id="__NEXT_DATA__">'` true; `'self.__next_f.push'` true; `'<html><body>wp-content</body></html>'` false.
  - `fileFor('https://x.com/', 'text/html', used) === 'index.html'`; `'https://x.com/about'` and `'https://x.com/about/'` (html) both `'about/index.html'`.
  - `fileFor('https://x.com/_next/static/chunks/a-1.js', 'text/javascript', used) === '_next/static/chunks/a-1.js'`.
  - `fileFor('https://x.com/_next/image?url=%2Fa.png&w=640&q=75', 'image/webp', used)` matches `/^_q\/[0-9a-z]+\.webp$/`, and a different query gives a different path.
  - Traversal: `fileFor('https://x.com/../../etc/passwd', 'text/plain', used)` and `'https://x.com/%2e%2e/%2e%2e/x.js'` contain no `..` segment and do not start with `/`.
  - `manifestKey('https://x.com/a/b?c=1#h') === '/a/b?c=1'`.
- [ ] **Step 2:** Run `node --test tests/exact-next.test.cjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** the three functions in `assets/exact-next.js` using the same UMD wrapper as `assets/mirror-core.js` (global name `ExactNext`). Hash for `_q/` names: `SiteMirror._internals.fnv` when available, otherwise an inline FNV-1a (the module must load in Node without SiteMirror). Drop `.`/`..`/empty segments after `decodeURIComponent` (catch malformed escapes by dropping the segment); extension for `_q/` files from content type (`image/webp` `.webp`, `image/avif` `.avif`, `image/png` `.png`, `image/jpeg` `.jpg`, `image/svg+xml` `.svg`, `application/json` `.json`, else `.bin`). On a name collision in `used`, append `-` + hash.
- [ ] **Step 4:** Run the test file. Expected: PASS.
- [ ] **Step 5:** `git add assets/exact-next.js tests/exact-next.test.cjs && git commit -m "exact-next: detection and path mapping"`

### Task 2: Exact crawl engine

**Files:**
- Modify: `assets/exact-next.js`
- Create: `tests/fixtures/exact-next/site.cjs` (exports `makeSite(): Map<string, {status, type, bytes: Uint8Array}>` keyed by absolute URL for origin `https://fixture.example`: `/` and `/about` HTML pages linking each other and loading `/_next/static/chunks/main.js` + `/_next/static/css/app.css`; `main.js` text mentions `"/_next/static/media/f.woff2"` and `"static/chunks/lazy.js"`; `app.css` has `url(/_next/static/media/f.woff2)`; `/_next/image?url=%2Flogo.png&w=64&q=75` referenced from `/` html; a binary `f.woff2` with bytes `[0,255,1,254,128,129]`; `/robots.txt` and `/sitemap.xml` absent returning 404; one `https://cdn.other.com/x.js` referenced from `/` that must NOT be fetched.)
- Test: `tests/exact-next.test.cjs`

**Interfaces:**
- Consumes: `fileFor`, `manifestKey`, `isNextHtml` (Task 1).
- Produces: `ExactNext.create(options): { run(startUrl: string, runOptions?: { signal?: AbortSignal, onProgress?: (p) => void }): Promise<{ files: {path: string, data: string|Uint8Array}[], report: object }> }`.
  - `options`: `{ fetch: (url, ctx) => Promise<{ok, status, url, type, bytes: Uint8Array}> (same transport contract as SiteMirror), maxPages = 500, maxBytes = 500*1024*1024, concurrency = 6, includeSources = false }`.
  - `onProgress` receives `{phase: 'pages'|'assets'|'packing', current, pages, assets, failed, bytes, maxPages}`.
  - Result `files` paths: `site/<fileFor path>`, `manifest.json`, `EXPORT_REPORT.json`, `README-EXACT.txt`. Manifest: `{version: 1, origin, entries: {[manifestKey]: {file, type, status}}}`; trailing-slash alias keys point at the same file.
  - `report`: `{tool, version: '2.1.0', mode: 'exact-next', source, createdAt, totals: {pages, assets, bytes, failed}, externalAssets: string[], failed: {url, reason}[], warnings: string[]}`.

- [ ] **Step 1: Write failing tests** with a fake `fetch` over `makeSite()` (returns `{ok: false, status: 404, ...}` for missing URLs, records every requested URL):
  - `run('https://fixture.example/')` result contains `site/index.html`, `site/about/index.html`, `site/_next/static/chunks/main.js`, `site/_next/static/chunks/lazy.js`? (only if the fixture serves it), `site/_next/static/css/app.css`, `site/_next/static/media/f.woff2`.
  - Byte identity: for each saved file, `data` equals the fixture bytes exactly (`Buffer.compare === 0`), including the woff2 bytes and the HTML (still contains its original `integrity` attribute and absolute `/_next/...` paths).
  - Manifest has keys `/`, `/about`, `/about/`, `/_next/image?url=%2Flogo.png&w=64&q=75`, and the image entry's `file` starts with `_q/`.
  - `https://cdn.other.com/x.js` was never requested and appears in `report.externalAssets`.
  - Non-Next fixture (html without Next markers): `run` rejects with message `This address is not a Next.js site.`
  - Abort: aborted `signal` rejects with `err.name === 'AbortError'`.
  - A failed asset (404) is listed in `report.failed` and the run still resolves.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Implement `create`/`run`.** Approach: fetch start page; require `isNextHtml`; same-origin only (compare `URL.origin`, treat `www.` variant of the final redirected host as the origin). Extract page links from `href="..."` attributes by regex (no DOMParser, so it runs in Node), keep same-origin non-asset paths without hash, cap by `maxPages`. Discover assets from each HTML and each fetched JS/CSS text using `SiteMirror._internals.absUrlsInText`, `rootRelUrlsInText`, `cssRefs` when `typeof SiteMirror` exists, otherwise equivalent inline regexes (tests run in Node, so require `../assets/mirror-core.js` and assign `globalThis.SiteMirror` in the test before loading `exact-next.js`). Also add every `src`/`href`/`srcset` URL from HTML. Pages-router sites: read `buildId` from `__NEXT_DATA__` JSON and try `/_next/data/<buildId>/<route>.json` for each saved page (failures non-fatal, no warning). Stop fetching when total bytes exceed `maxBytes` (add warning). Pool of `concurrency` workers; check `signal` between requests. Store `res.bytes` untouched; content type from `res.type`.
- [ ] **Step 4:** Run the tests. Expected: PASS. Also run `npm run lint`. Expected: PASS.
- [ ] **Step 5:** commit `exact-next: byte-identical crawl engine with manifest`.

### Task 3: Local replay server in the ZIP

**Files:**
- Modify: `assets/exact-next.js`
- Test: `tests/exact-next.test.cjs`

**Interfaces:**
- Consumes: result shape and manifest from Task 2.
- Produces: `run()` result also contains `serve.mjs`, `open-exact.bat`, `open-exact.command`, `open-exact.sh` (same launcher style as SiteMirror's `open-offline-server.*`, but running `node serve.mjs`, port 8642). `ExactNext.serverSource(): string` returns the `serve.mjs` text.

- [ ] **Step 1: Write failing test** `served bytes equal captured bytes`: run the engine on the fixture, write `files` into a temp dir (`os.tmpdir()`), spawn `node serve.mjs` with env `PORT=0`-style override (`serve.mjs` reads `process.env.PORT || 8642` and prints `http://127.0.0.1:<port>/` on its first stdout line), then with `fetch`:
  - `GET /` body equals fixture HTML bytes, `content-type` starts with `text/html`.
  - `GET /about/` and `/about` both 200.
  - `GET /_next/static/media/f.woff2` bytes equal `[0,255,1,254,128,129]`.
  - `GET /_next/image?url=%2Flogo.png&w=64&q=75` 200 and `?w=65` (different query) falls back to path-only match or 404, never another file's bytes (assert 404 for `/_next/image?url=%2Fother.png`).
  - `GET /%2e%2e/manifest.json` and `GET /..%2fmanifest.json` return 404.
  - Kill the child in a `finally`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement `serverSource()`** as a template string: `node:http` server, loads `manifest.json` once, lookup by exact `pathname+search`, then by pathname alone only when the entry key has no query, serves `site/<file>` after `path.resolve` containment check (`startsWith(siteRoot + path.sep)`), headers `content-type` from manifest, `cache-control: no-store`, `x-content-type-options: nosniff`; unknown paths get the manifest `/404` entry body with 404 if captured, else plain `Not found`. Bind `127.0.0.1`.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** commit `exact-next: local replay server`.

### Task 4: Optional source recovery

**Files:**
- Modify: `assets/exact-next.js`
- Test: `tests/exact-next.test.cjs`

**Interfaces:**
- Produces: `ExactNext.extractSources(mapJson: string): {path: string, content: string}[]`; with `includeSources: true` the engine fetches `//# sourceMappingURL=` targets of saved `.js` files and adds `sources/<path>` files plus `report.totals.sources: number`.

- [ ] **Step 1: Write failing tests:** `extractSources(JSON.stringify({version: 3, sources: ['webpack://_N_E/./app/page.tsx', 'webpack://_N_E/./node_modules/react/index.js', '../../etc/passwd'], sourcesContent: ['export default 1', 'x', 'y']}))` returns exactly `[{path: 'app/page.tsx', content: 'export default 1'}]`; entries without `sourcesContent` are skipped; invalid JSON returns `[]`. Engine test: with `includeSources: true` and a fixture `.map` for `main.js`, result contains `sources/app/page.tsx`; with `includeSources: false` no `sources/` file and no `.map` request.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** `extractSources` (strip `webpack://<name>/`, leading `./`, drop `node_modules`, drop any `..` segment or absolute path) and the engine hook. The `.map` files themselves are also saved byte-identical under `site/` when fetched, so the replay stays exact.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** commit `exact-next: optional source recovery from source maps`.

### Task 5: Page wiring (auto-detect, exact mode)

**Files:**
- Modify: `index.html`, `assets/save.js`
- Test: `tests/exact-next.test.cjs` (pure routing helper)

**Interfaces:**
- Consumes: `ExactNext.create`, `ExactNext.isNextHtml`, `SiteMirror.toZip`, `SiteMirror.zipName`.
- Produces: radio group `name="mode"` with values `auto` (default, checked), `site`, `page`, `exact`; checkbox `#sources` ("source map থেকে সোর্স · recover sources when available"); `ExactNext.pickMode(selected: 'auto'|'site'|'page'|'exact', firstPageHtml: string): 'site'|'page'|'exact'` (auto returns `'exact'` when `isNextHtml`, else `'site'`; explicit values pass through).

- [ ] **Step 1: Write failing test** for `pickMode`: auto+Next html gives `exact`; auto+plain html gives `site`; explicit `page` stays `page` even for Next html; explicit `exact` stays `exact`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** `pickMode` in `assets/exact-next.js`. In `index.html` add the radios (keep existing two with unchanged `value`s and the `Options` details) and load `assets/exact-next.js` after `mirror-core.js`. In `assets/save.js` `start()`: when mode is `auto` or `exact`, fetch the root through `transport` and call `pickMode`; for `exact` call `ExactNext.create({fetch: transport, maxPages, maxBytes, includeSources: $('sources').checked}).run(url, {signal, onProgress})` mapping progress with the existing `show(...)` strings, then `SiteMirror.toZip` and the existing save/again flow; the status title for exact saves reads `সেভ হয়েছে (Exact Next.js build)`. For `site`/`page` the existing code path is untouched. Show the engine's error text (`This address is not a Next.js site.`) through `fail` when the user forced `exact`.
- [ ] **Step 4:** Run `npm test` and `npm run lint`. Expected: PASS. Then run `python -m http.server 8000` in the repo root, open `/` with Playwright (`tools/ui_screenshots.py` from Task 7 once present, otherwise a one-off script) and confirm no console errors.
- [ ] **Step 5:** commit `downloader page: auto-detect Next.js and exact mode`.

### Task 6: Dock navbar, glass UI, motion

**Files:**
- Create: `assets/save-ui.js`
- Modify: `index.html`, `assets/save.css`
- Test: `tests/save-ui.test.cjs`

**Interfaces:**
- Produces: `SaveUI` UMD with `dockScale(distance: number, radius: number, maxScale: number): number` = `1 + (maxScale - 1) * (0.5 + 0.5 * Math.cos(Math.PI * distance / radius))` for `distance < radius`, else `1`; `SaveUI.init(): void` wires the DOM when `document` exists.

- [ ] **Step 1: Write failing tests:** `dockScale(0, 120, 1.6) === 1.6`; `dockScale(120, 120, 1.6) === 1`; `Math.abs(dockScale(60, 120, 1.6) - 1.3) < 1e-9`; `dockScale(500, 120, 1.6) === 1`.
- [ ] **Step 2:** Run `node --test tests/save-ui.test.cjs`. Expected: FAIL.
- [ ] **Step 3: Implement `dockScale` and `init`.** `init`: (a) `.dock` nav items scale with pointer distance using `dockScale` (radius 120px, max 1.6 for icons, skipped on `(hover: none)`); (b) `.dock` gets class `slim` when `scrollY > 24` (smaller height/padding, CSS transition); (c) mode tabs: a `.tab-glow` element slides to the checked radio's label (`transform: translateX` + width) with a soft lit gradient, updated on `change` and `resize`; (d) cards fade/translate in via IntersectionObserver; (e) all JS motion is skipped when `matchMedia('(prefers-reduced-motion: reduce)').matches`. `index.html`: replace `<header class="top">` with `<nav class="dock">` (links: Download `#form`, Extension `#extension`, How it works `#steps`, All tools `tools.html`, plus the theme button), wrap modes in `.tabs`, add ids `extension`/`steps` to the matching sections, load `assets/save-ui.js` last. `save.css`: default dark glass theme (`:root.dark` becomes the default; `:root.light` keeps a light variant), `backdrop-filter: blur(16px) saturate(1.4)` cards with 1px translucent borders, radial gradient background glow, primary button with animated gradient sheen on hover, progress bar with moving highlight, `@media (prefers-reduced-motion: reduce)` disables all keyframes and transitions. Keep the existing width rule (`min(1800px, calc(100% - 3rem))`).
- [ ] **Step 4:** Run `npm test` and `npm run lint`. Expected: PASS.
- [ ] **Step 5:** commit `downloader page: glass UI, dock navbar, motion`.

### Task 7: Visual check

**Files:**
- Create: `tools/ui_screenshots.py`

**Interfaces:**
- Produces: `python tools/ui_screenshots.py --url http://127.0.0.1:8000/ --out /tmp/ui-shots` writes `home-1440.png`, `home-390.png`, `home-1440-slim.png` (after scrolling 200px) and exits non-zero on any console error or page error, or on horizontal overflow at 390px (`document.documentElement.scrollWidth > innerWidth`).

- [ ] **Step 1:** Write the script with Playwright sync API, reusing the Chromium launch pattern of `tests/create_next_fixture.py`.
- [ ] **Step 2:** Start `python -m http.server 8000` in the repo root, run the script. Expected: exit 0 and three PNGs.
- [ ] **Step 3:** Open each PNG with the Read tool; fix visible defects (overlap, unreadable contrast, broken tab glow) in `assets/save.css` and rerun until clean.
- [ ] **Step 4:** commit `tools: UI screenshot check`.

### Task 8: End-to-end proof, docs, version

**Files:**
- Modify: `package.json`, `app.py`, `CHANGELOG.md`, `README.md`, `tests/e2e.py` (only if it asserts old homepage markup)

- [ ] **Step 1:** Run `grep -rn "2\.0\.1" --include=*.py --include=*.json --include=*.js --include=*.md . | grep -v node_modules` and update the app/package versions to `2.1.0` (leave `mirror-core.js` `VERSION` and extension files alone). Add a `2.1.0` entry to `CHANGELOG.md` (Added: exact Next.js mode, source recovery, new UI; Unchanged: Offline HTML mode) and a short README section "Exact Next.js build" (what it saves, limits: third-party hosts stay online, no server code or `.env`, RSC client navigation falls back to full page loads).
- [ ] **Step 2:** Run `npm ci && npm run build && npm run test:all && python -m pytest -q`. Expected: all PASS (install `requirements-dev.txt` and Playwright Chromium first if missing). If `npm run check` reports a stale generated file, run `npm run build` and commit the regenerated files.
- [ ] **Step 3:** Real-site proof: start `python app.py`, use Playwright to open `http://127.0.0.1:8000/`, enter a public Next.js site URL (`https://nextjs.org/`), click download, wait for the ZIP, unzip, run `node serve.mjs`, and screenshot `http://127.0.0.1:8642/` offline against the live site at 1440px. Record the result (pass, or the first visible difference) in the final report. If the server transport blocks the site, say so rather than substituting another.
- [ ] **Step 4:** commit `release 2.1.0`.

### Task 9: Deploy and verify live

**Files:** none (deployment).

- [ ] **Step 1: Find the host.** Live responses show `server: cloudflare` and `/healthz` returns `{"detail":"Not found"}`, which the repo's `app.py` would not return, so the live origin may be an older deployment or another app. Determine the origin (Vercel project linked to `omarreact/web-audit-studio`, or a Cloudflare Worker) from DNS records for `save.pincodeit.com` and the project configuration. The Vercel MCP returned 403, so use the Cloudflare tools and the GitHub deployments API; if the origin cannot be determined, stop and ask the owner which dashboard serves it.
- [ ] **Step 2:** Push to `main` (or the branch the host deploys from) with `git push origin HEAD:main` (fall back to the GitHub contents/push_files tools if plain git push is blocked), then wait for the deployment.
- [ ] **Step 3: Verify live.** `curl -s https://save.pincodeit.com/healthz` returns `{"status":"ok","version":"2.1.0"}`; `curl -s https://save.pincodeit.com/ | grep -c exact-next.js` is `1`; run `tools/ui_screenshots.py --url https://save.pincodeit.com/` and Read the PNGs; repeat the Task 8 Step 3 download against the live URL.
- [ ] **Step 4:** Report the live URL and anything that did not pass.

---

## Self-review

- Spec coverage: exact mode (Tasks 1 to 3, 5), keep HTML mode (Task 5, constraints), auto-detect (Task 5), optional sources (Task 4), UI restyle (Tasks 6 and 7), deploy (Task 9), anti-goals (byte identity tests in Tasks 2 and 3, parity left untouched via unchanged `mirror-core.js`).
- The spec's chosen approach changed (separate module instead of extending `mirror-core.js`); the spec Approaches section records why.
- Names consistent across tasks: `fileFor`, `manifestKey`, `isNextHtml`, `pickMode`, `serverSource`, `extractSources`, `dockScale`.
