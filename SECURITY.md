# Security policy

## Reporting a vulnerability

Please report security issues privately through GitHub's **Security → Report a vulnerability** form on this repository. Do not open a public issue. Include steps to reproduce and the affected route or file.

## Threat model and controls

Web Audit Studio fetches third-party websites, so its main risks are server-side request forgery, resource exhaustion and leaking captured data.

| Risk | Control |
| --- | --- |
| SSRF to private networks | HTTPS only, port 443, no credentials in URLs, DNS resolved once and pinned, non-global IPs rejected (`services/capture.py`) |
| Download proxy (`/api/proxy`) | Same-origin only (`Sec-Fetch-Site`, Origin/Referer fallback); http/https on ports 80/443; every DNS answer must be global and is pinned; each redirect re-validated; responses served as `application/octet-stream` with `Content-Disposition: attachment` and `Content-Security-Policy: sandbox`; per-IP rate limit, concurrency gate, size cap. Disable with `WEB_AUDIT_PROXY_ENABLED=0` |
| Crawling against site policy | `robots.txt` enforced before every server capture; optional for the user-driven downloader |
| Abuse of server capture | `/api/capture` disabled unless `WEB_AUDIT_CAPTURE_HOSTS` and a ≥24-character `WEB_AUDIT_CAPTURE_TOKEN` are set; constant-time token check |
| Resource exhaustion | Page, asset, byte and time budgets; one concurrent archive per instance; per-IP rate limit; request body cap |
| Cross-site use of the API | Same-origin check on `/api/auto-download`; explicit CORS allowlist for the analyzer |
| Executing captured code | Captured scripts are never executed by the server; converters strip scripts and event handlers; previews use sandboxed iframes |
| AI data exposure | Only a bounded, allowlisted profile is sent; Ollama must be loopback; cloud inference needs a server key **and** per-request consent |
| Clickjacking / MIME sniffing | `X-Frame-Options: SAMEORIGIN`, `frame-ancestors 'self'`, `nosniff` |

## Operator checklist

- Keep secrets in environment variables only (`.env` is git-ignored). Rotate `WEB_AUDIT_CAPTURE_TOKEN` if exposed.
- Set `WEB_AUDIT_TRUST_PROXY=1` only behind a reverse proxy that overwrites `X-Forwarded-For`.
- Review the `Content-Security-Policy-Report-Only` header in your browser console before tightening it to enforced.
- Use the tool only on websites you are authorized to inspect.
