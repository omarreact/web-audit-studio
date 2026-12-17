# site-save: save.pincodeit.com

The Worker behind save.pincodeit.com. It serves the complete Web Audit Studio frontend—Website Downloader, the tools hub,
API Intelligence, focused audit/conversion pages, SiteForge and the full workspace—as same-origin static files. It answers three API routes:

| Route | What it does |
| --- | --- |
| `GET /api/proxy/status` | Proxy settings (the page normally reads them from `assets/site-config.js`, so a page load makes no Worker call) |
| `POST /api/session` | Checks a Turnstile token and sets a 15-minute `HttpOnly; Secure; SameSite=Strict` session cookie (only when configured) |
| `GET /api/proxy?url=…` | Same-origin proxy for SiteMirror: public http(s) hosts only, 5 redirect hops, 10 s, 2.5 MB pages / 4 MB files (larger files in Range parts up to 100 MB), file-type allowlist, per-IP rate limit, Cache API for assets |

Every API response has `X-Content-Type-Options: nosniff`; proxied bodies are sent as `application/octet-stream` with
`Content-Security-Policy: default-src 'none'; sandbox` and `Content-Disposition: attachment`. Requests must come from
`https://save.pincodeit.com` (`Sec-Fetch-Site: same-origin` when present, and an allowed `Origin` or `Referer`);
`http://localhost:*` is allowed only with `ENV=dev`.

## Build

```sh
node cloudflare/site-save/build.mjs
```

It empties and fills `public/` (git-ignored): all public tool pages, SiteForge runtime assets, shared `assets/` and `vendor/` directories, the downloader page with versioned `?v=<hash>` asset URLs, `assets/site-config.js`, the Chrome extension, `robots.txt`, `sitemap.xml` and `_headers`. Tool links stay on `save.pincodeit.com`; static assets use revalidating cache headers so updates are not pinned for a year.

## Run locally

```sh
node cloudflare/site-save/build.mjs
npx wrangler@4 dev -c cloudflare/site-save/wrangler.jsonc --port 8787 --local-upstream localhost:8787 --var ENV:dev
```

Open http://localhost:8787/. `--local-upstream` matters: without it Wrangler rewrites `Host` and `Referer` to the
production route (`http://save.pincodeit.com`), which the origin check refuses.

## Human check (Turnstile), once

1. Cloudflare dashboard → Turnstile → Add widget for `save.pincodeit.com` (mode: Managed).
2. Put the public **site key** in `wrangler.jsonc` → `vars.TURNSTILE_SITE_KEY`, then rebuild.
3. Set the two secrets (Wrangler asks for each value; nothing is stored in the repo):

```sh
npx wrangler@4 secret put TURNSTILE_SECRET_KEY -c cloudflare/site-save/wrangler.jsonc
npx wrangler@4 secret put SESSION_HMAC_SECRET -c cloudflare/site-save/wrangler.jsonc
```

For `SESSION_HMAC_SECRET` use a long random value, for example the output of
`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.
The session is enforced only when the site key and both secrets are set; until then the origin check and the rate
limit still apply.

## Deploy

```sh
npx wrangler@4 login
node cloudflare/site-save/build.mjs
npx wrangler@4 deploy -c cloudflare/site-save/wrangler.jsonc
```

`workers_dev: false` and `preview_urls: false` turn off the `*.workers.dev` address, so only save.pincodeit.com serves it.

## Check the live site

```sh
# settings (open)
curl -s https://save.pincodeit.com/api/proxy/status

# no origin -> 403
curl -s -o /dev/null -w "%{http_code}\n" "https://save.pincodeit.com/api/proxy?url=https://example.com/"

# allowed origin -> 200 (401 once the human check is on, because there is no session cookie)
curl -s -o /dev/null -w "%{http_code}\n" -H "Origin: https://save.pincodeit.com" "https://save.pincodeit.com/api/proxy?url=https://example.com/"

# private address -> 400
curl -s -H "Origin: https://save.pincodeit.com" "https://save.pincodeit.com/api/proxy?url=http://169.254.169.254/"

# security headers on the page
curl -sI https://save.pincodeit.com/ | grep -iE "x-frame-options|referrer-policy|x-content-type-options|content-security-policy"

# workers.dev address no longer serves (expect an error, not the page)
curl -s -o /dev/null -w "%{http_code}\n" https://site-save.<your-subdomain>.workers.dev/
```

## Roll back

Dashboard → Workers & Pages → site-save → Deployments → roll back to version `47b97c38` (the React page that was live
before this Worker).

## Tests

`npm test` runs `tests/site-save-worker.test.cjs` (proxy, origins, blocked hosts, redirects, caps, parts, types,
sessions, cache) against `src/worker.js` with stubbed `fetch` and cache.
