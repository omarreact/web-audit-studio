/* Website Downloader page: drives SiteMirror in the browser and saves the ZIP. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const form = $('form'), go = $('go'), urlInput = $('url'), errorBox = $('error');
  const statusBox = $('status'), statusTitle = $('statusTitle'), statusDetail = $('statusDetail');
  const bar = $('bar'), current = $('current'), cancel = $('cancel'), again = $('again'), notes = $('notes');
  let busy = false, controller = null, lastBlob = null, lastName = 'website.zip';
  let transport = null, transportLimit = 0, shimSource = null;

  // Dark glass is the default; the toggle switches to the light variant (class "light").
  try {
    if (localStorage.getItem('site-save-theme-v3') === 'light') document.documentElement.classList.add('light');
  } catch (e) {}
  $('theme').addEventListener('click', () => {
    const light = document.documentElement.classList.toggle('light');
    try { localStorage.setItem('site-save-theme-v3', light ? 'light' : 'dark'); } catch (e) {}
  });

  // Prefer the same-origin server proxy (Vercel/Docker); fall back to direct CORS fetches (GitHub Pages).
  const ready = fetch('api/proxy/status', { credentials: 'same-origin' })
    .then(r => (r.ok ? r.json() : null)).catch(() => null)
    .then(s => {
      if (s && s.enabled) {
        // Files above the per-response size are fetched in parts, up to maxTotalBytes.
        transportLimit = Math.max(s.maxBytes, s.parts ? s.maxTotalBytes || 0 : 0);
        transport = SiteMirror.proxyTransport('api/proxy', s.maxBytes, transportLimit);
        $('transportNote').textContent = 'সার্ভার মোড: যে কোনো পাবলিক সাইট। প্রতি ফাইলের সীমা ' + Math.round(transportLimit / 1048576) + ' MB; আরও বড় ভিডিওর জন্য Chrome এক্সটেনশন ব্যবহার করুন।';
      } else {
        transport = SiteMirror.directTransport(fetch.bind(window), 100 * 1024 * 1024);
        $('transportNote').textContent = 'ব্রাউজার মোড: শুধু যে সাইট CORS অনুমতি দেয়। সব সাইটের জন্য Chrome এক্সটেনশন নিন।';
      }
    });
  const shimReady = fetch('assets/offline-shim.js').then(r => r.text()).then(t => { shimSource = t; }).catch(() => {});

  form.addEventListener('submit', e => { e.preventDefault(); start(); });
  cancel.addEventListener('click', () => { if (controller) controller.abort(); });
  again.addEventListener('click', () => { if (lastBlob) save(lastBlob, lastName); });
  $('getExtension').addEventListener('click', buildExtensionZip);
  const prefill = new URLSearchParams(location.search).get('url');
  if (prefill) urlInput.value = prefill;

  function normalize(raw) {
    const v = String(raw || '').trim();
    if (!v) throw new Error('আগে ওয়েবসাইটের লিংক দিন · Enter a website address');
    const url = new URL(/^https?:\/\//i.test(v) ? v : 'https://' + v);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('শুধু http বা https লিংক · Only http(s) links');
    return url.href;
  }
  function fmt(bytes) {
    if (!bytes) return '0 B';
    const u = ['B', 'KB', 'MB', 'GB'], i = Math.min(u.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
    const v = bytes / Math.pow(1024, i);
    return (v >= 10 || i === 0 ? v.toFixed(0) : v.toFixed(1)) + ' ' + u[i];
  }
  function show(title, detail, pct) {
    statusBox.hidden = false;
    statusTitle.textContent = title;
    statusDetail.textContent = detail;
    if (pct == null) bar.parentElement.classList.add('busy'); else { bar.parentElement.classList.remove('busy'); bar.style.width = Math.max(0, Math.min(100, pct)) + '%'; }
  }
  function fail(message) { errorBox.textContent = message; errorBox.hidden = false; }

  async function start() {
    if (busy) return;
    let url;
    try { url = normalize(urlInput.value); } catch (e) { fail(e.message); return; }
    urlInput.value = url;
    errorBox.hidden = true; notes.hidden = true; notes.textContent = ''; again.hidden = true;
    busy = true; go.disabled = true; cancel.hidden = false;
    controller = new AbortController();
    show('শুরু হচ্ছে · Starting', url, null);
    try {
      await Promise.all([ready, shimReady]);
      const mode = await chooseMode(url);
      const single = mode === 'page';
      const common = { fetch: transport, maxPages: single ? 1 : Math.max(1, +$('maxPages').value || 500), maxBytes: Math.max(10, +$('maxMb').value || 500) * 1024 * 1024 };
      const engine = mode === 'exact'
        ? ExactNext.create(Object.assign({ includeSources: $('sources').checked }, common))
        : SiteMirror.create(Object.assign({
          shimSource: shimSource || '', singlePage: single, maxAssetBytes: transportLimit || 100 * 1024 * 1024,
          includeSubdomains: $('subdomains').checked, respectRobots: $('robots').checked
        }, common));
      const result = await engine.run(url, { signal: controller.signal, onProgress: p => {
        const counts = p.pages + ' পেজ · ' + p.assets + ' ফাইল · ' + fmt(p.bytes) + (p.failed ? ' · ' + p.failed + ' ব্যর্থ' : '');
        if (p.phase === 'pages') show('পেজ খোঁজা হচ্ছে · Finding pages', counts, null);
        else if (p.phase === 'assets') show('ফাইল নামানো হচ্ছে · Downloading files', counts, null);
        else show('জিপ তৈরি হচ্ছে · Building ZIP', counts, 100);
        current.textContent = p.current ? p.current.slice(0, 140) : '';
      } });
      current.textContent = '';
      const blob = await SiteMirror.toZip(JSZip, result, pct => show('জিপ তৈরি হচ্ছে · Building ZIP', Math.round(pct) + '%', pct));
      lastBlob = blob; lastName = SiteMirror.zipName(result.report.source);
      const t = result.report.totals;
      show((mode === 'exact' ? 'সেভ হয়েছে · Saved (Exact Next.js build)' : 'সেভ হয়েছে · Saved'), t.pages + ' পেজ · ' + t.assets + ' ফাইল · ' + fmt(blob.size) + (t.failed ? ' · ' + t.failed + ' ফাইল আনা যায়নি' : ''), 100);
      if (result.report.warnings.length) {
        for (const w of result.report.warnings) { const li = document.createElement('li'); li.textContent = w; notes.appendChild(li); }
        notes.hidden = false;
      }
      again.hidden = false;
      save(blob, lastName);
    } catch (e) {
      statusBox.hidden = true;
      if (e && e.name === 'AbortError') fail('বাতিল করা হয়েছে · Cancelled');
      else fail((e && e.message ? e.message : 'সেভ করা যায়নি') + (/failed to fetch|networkerror|load failed/i.test(String(e && e.message)) ? ' — সাইটটি ব্রাউজার থেকে আনা যায়নি; Chrome এক্সটেনশন ব্যবহার করুন।' : ''));
    } finally {
      busy = false; go.disabled = false; cancel.hidden = true; controller = null; current.textContent = '';
    }
  }

  // 'auto' looks at the first page: Next.js gets the exact build, everything else the offline HTML copy.
  async function chooseMode(url) {
    const selected = form.elements.mode.value;
    if (selected !== 'auto') return selected;
    try {
      const first = await transport(url, { kind: 'page', signal: controller.signal });
      return ExactNext.pickMode('auto', new TextDecoder('utf-8').decode(first.bytes));
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      return 'site';
    }
  }

  function save(blob, name) {
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
  }

  // The extension is packaged from the published extension/ folder on demand (no binary in the repo).
  async function buildExtensionZip() {
    const button = $('getExtension');
    button.disabled = true;
    try {
      const list = await (await fetch('extension/files.json', { cache: 'no-cache' })).json();
      const zip = new JSZip();
      for (const file of list.files) {
        const r = await fetch('extension/' + file, { cache: 'no-cache' });
        if (!r.ok) throw new Error('Missing ' + file);
        zip.file('website-downloader/' + file, await r.arrayBuffer());
      }
      save(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), 'website-downloader-extension.zip');
    } catch (e) {
      fail('এক্সটেনশন জিপ তৈরি করা যায়নি: ' + e.message);
    } finally { button.disabled = false; }
  }
})();
