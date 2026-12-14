// In-memory Next.js-like site for ExactNext tests. Keys are absolute URLs on https://fixture.example.
const enc = s => new TextEncoder().encode(s);
const ORIGIN = 'https://fixture.example';

const HOME = '<!DOCTYPE html><html><head><link rel="stylesheet" href="/_next/static/css/app.css" integrity="sha256-abc" crossorigin="anonymous">' +
  '<script src="/_next/static/chunks/main.js" integrity="sha256-xyz" defer></script><script src="https://cdn.other.com/x.js"></script></head>' +
  '<body><a href="/about">About</a><img src="/_next/image?url=%2Flogo.png&amp;w=64&amp;q=75" alt="">' +
  '<script id="__NEXT_DATA__" type="application/json">{"buildId":"b1","page":"/"}</script></body></html>';
const ABOUT = '<!DOCTYPE html><html><head><link rel="stylesheet" href="/_next/static/css/app.css">' +
  '<script src="/_next/static/chunks/missing.js"></script></head><body><a href="/">Home</a><h1>About</h1>' +
  '<script id="__NEXT_DATA__" type="application/json">{"buildId":"b1","page":"/about"}</script></body></html>';
const MAIN_JS = 'var a="/_next/static/media/f.woff2";var b=["static/chunks/lazy.js"];\n//# sourceMappingURL=main.js.map\n';
const APP_CSS = '@font-face{font-family:F;src:url(/_next/static/media/f.woff2) format("woff2")}body{margin:0}';
const WOFF2 = new Uint8Array([0, 255, 1, 254, 128, 129]);
const WEBP = new Uint8Array([82, 73, 70, 70, 0, 255, 200, 1]);

function makeSite() {
  const site = new Map();
  const put = (path, type, bytes, status) => site.set(ORIGIN + path, { status: status || 200, type, bytes: typeof bytes === 'string' ? enc(bytes) : bytes });
  put('/', 'text/html; charset=utf-8', HOME);
  put('/about', 'text/html; charset=utf-8', ABOUT);
  put('/_next/static/chunks/main.js', 'application/javascript', MAIN_JS);
  put('/_next/static/chunks/lazy.js', 'application/javascript', 'console.log("lazy")');
  put('/_next/static/chunks/main.js.map', 'application/json', JSON.stringify({ version: 3, sources: ['webpack://_N_E/./app/page.tsx', 'webpack://_N_E/./node_modules/react/index.js'], sourcesContent: ['export default function Page() { return null; }', 'module.exports = {};'] }));
  put('/_next/static/css/app.css', 'text/css', APP_CSS);
  put('/_next/static/media/f.woff2', 'font/woff2', WOFF2);
  put('/_next/image?url=%2Flogo.png&w=64&q=75', 'image/webp', WEBP);
  return site;
}

function makePlainSite() {
  const site = new Map();
  site.set(ORIGIN + '/', { status: 200, type: 'text/html', bytes: enc('<html><body>wp-content</body></html>') });
  return site;
}

// Transport double with the SiteMirror contract: unknown URLs answer HTTP 404, never throw.
function transportFor(site, log) {
  return async (url, ctx) => {
    if (ctx && ctx.signal && ctx.signal.aborted) { const e = new Error('Download cancelled'); e.name = 'AbortError'; throw e; }
    if (log) log.push(url);
    const hit = site.get(url);
    if (!hit) return { ok: true, status: 404, url, type: 'text/plain', bytes: new Uint8Array() };
    return { ok: true, status: hit.status, url, type: hit.type, bytes: hit.bytes };
  };
}

module.exports = { ORIGIN, makeSite, makePlainSite, transportFor, WOFF2, WEBP, enc };
