# save.pincodeit.com: exact Next.js mode + new UI (design)

Date: 2026-12-14. Size: small-to-medium change; owner approved approach (a) on 2026-12-14.

## Intent
The owner of save.pincodeit.com (Website Downloader) wants Next.js sites saved as exactly as possible,
the existing plain HTML download kept, and the page restyled with the look and motion of codexrui.com.
Then it goes live.

## Goals
- New download mode "Exact Next.js build": when the target is a Next.js site, save the built output
  byte-for-byte unmodified (HTML, `/_next/static/**` chunks, CSS, fonts, images, RSC payloads, public files)
  in the original URL layout, plus a tiny local server script so it runs like the original.
- Keep today's "Offline HTML" mode (whole site / this page only) exactly as is.
- Auto-detect Next.js (`/_next/static`, `__NEXT_DATA__`, `self.__next_f`) and preselect the exact mode, user can switch.
- If source maps are publicly reachable, optional extra: `sources/` folder rebuilt from `sourcesContent`.
- Restyle `index.html` + `assets/save.css`: dark glass cards with backdrop blur, dock-style navbar that
  swells on hover and slims on scroll, animated mode tabs with a lit active indicator, smooth progress bar,
  reduced-motion respected. Built from scratch from the described behavior, no copied code.
- Deploy to whatever host serves save.pincodeit.com (confirm first: Vercel via `app.py` vs Cloudflare Worker `site-save`).

## Non-goals
- Recovering true original source (TSX, server code, env) when the site does not expose source maps. Not possible from outside.
- Changing the crawl engine's Offline HTML behavior, the extension, or the other tool pages.
- Copying codexrui.com code or assets (paid library).

## Anti-goals
- Exact mode must never rewrite URLs or strip `integrity`/`crossorigin`; if it rewrites, it is not "exact".
- No regression of the offline HTML parity tests.

## Constraints
- Browser-side engine (`assets/mirror-core.js`) fetches through `/api/proxy`; Vercel caps responses at 4 MB (parts up to 100 MB).
- Static-first: UI stays plain HTML/CSS/JS, no framework added.
- Tailwind is precompiled; `assets/save.css` is hand-written and stays so.

## Approaches
1. Extend `mirror-core.js` with a `mode: 'exact'` branch that skips rewriting (chosen). Reuses crawl, proxy, size limits, report.
2. Separate new engine for Next.js only. Cleaner but duplicates fetch/limit logic.
3. Server-side headless capture. Heavy, breaks the Vercel limits.
Owner chose (a), built output untouched, over (b) source-map-only project; (b) kept as optional extra.

## Left to the builder
Exact file layout inside the ZIP, the local-server script flavor (Node `serve.mjs` plus .bat/.sh launcher),
animation tuning, and the deployment mechanics once the host is confirmed.
