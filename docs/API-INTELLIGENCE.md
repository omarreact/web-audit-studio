# API & Server Intelligence

Open api-intelligence.html from the homepage. Paste authorized HTML/JavaScript or import a sanitized HAR. The pure browser engine parses literal fetch, axios, XHR and form references and recorded same-origin XHR/fetch/JSON/XML traffic. It does not execute imported scripts or replay discovered endpoints. Report status codes come from recordings, and technologies are inferred from header/source markers. This is not a vulnerability scanner.

Optional live page capture uses the existing /api/capture endpoint and its WEB_AUDIT_CAPTURE_HOSTS / WEB_AUDIT_CAPTURE_TOKEN, HTTPS, pinned public IP, robots policy, size and redirect restrictions. It fetches only the supplied page and returns a limited header allowlist; GitHub Pages is offline-only. No credentials or HAR contents are sent to the capture endpoint. No authenticated browsing, directory guessing, API replay or data extraction is performed. Reports omit query values and request/response bodies, but review paths and header values for personal data before sharing. HAR/source imports may be incomplete. Server banners can be spoofed; database and origin server cannot be established from them.

Test: node --test tests/api-intelligence.test.cjs
