/* Website Downloader page: scans a site with SiteMirror, shows what it is built with, then saves the ZIP. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const form = $('form'), go = $('go'), urlInput = $('url'), errorBox = $('error');
  const statusBox = $('status'), statusTitle = $('statusTitle'), statusDetail = $('statusDetail');
  const bar = $('bar'), current = $('current'), cancel = $('cancel'), again = $('again'), notes = $('notes');
  const report = $('report'), download = $('download'), weightsBox = $('weights'), turnstileBox = $('turnstile'), wpBox = $('wpTheme');
  let busy = false, controller = null, lastBlob = null, lastName = 'website.zip', proceed = null, lastResult = null;
  let transport = null, transportLimit = 0, shimSource = null, config = {};

  // Dark glass is the default; the toggle switches to the light variant (class "light").
  try {
    if (localStorage.getItem('site-save-theme-v3') === 'light') document.documentElement.classList.add('light');
  } catch (e) {}
  $('theme').addEventListener('click', () => {
    const light = document.documentElement.classList.toggle('light');
    try { localStorage.setItem('site-save-theme-v3', light ? 'light' : 'dark'); } catch (e) {}
  });

  // save.pincodeit.com ships its proxy settings in assets/site-config.js, so a page load costs no Worker call.
  // Elsewhere ask the same-origin proxy (Vercel/Docker), else fall back to direct CORS fetches (GitHub Pages).
  const preset = window.SITE_SAVE_CONFIG && typeof window.SITE_SAVE_CONFIG === 'object' ? window.SITE_SAVE_CONFIG : null;
  const ready = (preset ? Promise.resolve(preset) : fetch('api/proxy/status', { credentials: 'same-origin' })
    .then(r => (r.ok ? r.json() : null)).catch(() => null))
    .then(s => {
      config = s || {};
      if (s && s.enabled) {
        // Files above the per-response size are fetched in parts, up to maxTotalBytes.
        transportLimit = Math.max(s.maxBytes, s.parts ? s.maxTotalBytes || 0 : 0);
        transport = SiteMirror.proxyTransport('api/proxy', s.maxBytes, transportLimit, { onUnauthorized: () => openSession(true) });
        $('transportNote').textContent = 'সার্ভার মোড: যে কোনো পাবলিক সাইট। প্রতি ফাইলের সীমা ' + Math.round(transportLimit / 1048576) + ' MB; আরও বড় ভিডিওর জন্য Chrome এক্সটেনশন ব্যবহার করুন।';
      } else {
        transport = SiteMirror.directTransport(fetch.bind(window), 100 * 1024 * 1024);
        $('transportNote').textContent = 'ব্রাউজার মোড: শুধু যে সাইট CORS অনুমতি দেয়। সব সাইটের জন্য Chrome এক্সটেনশন নিন।';
      }
      turnstileBox.hidden = !needsSession();
    });
  const shimReady = fetch('assets/offline-shim.js').then(r => r.text()).then(t => { shimSource = t; }).catch(() => {});

  form.addEventListener('submit', e => { e.preventDefault(); start(); });
  cancel.addEventListener('click', stop);
  $('reportCancel').addEventListener('click', stop);
  download.addEventListener('click', () => { if (proceed) proceed(); });
  again.addEventListener('click', () => { if (lastBlob) save(lastBlob, lastName); });
  $('wpBuild').addEventListener('click', buildTheme);
  $('getExtension').addEventListener('click', buildExtensionZip);
  const prefill = new URLSearchParams(location.search).get('url');
  if (prefill) urlInput.value = prefill;

  function stop() { if (controller) controller.abort(); }
  function abortError() {
    try { return new DOMException('Cancelled', 'AbortError'); } catch (e) { return Object.assign(new Error('Cancelled'), { name: 'AbortError' }); }
  }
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

  // --- Session: a Turnstile check buys a short HttpOnly cookie, only when the Worker asks for one. ---
  let sessionOpen = false, turnstileLoad = null, widgetId = null, tokenWaiter = null;
  function needsSession() { return !!(config.session && config.turnstileSiteKey); }
  function loadTurnstile() {
    if (!turnstileLoad) turnstileLoad = new Promise((resolve, reject) => {
      window.siteSaveTurnstileReady = () => resolve(window.turnstile);
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=siteSaveTurnstileReady';
      s.async = true;
      s.onerror = () => { turnstileLoad = null; reject(new Error('মানুষ যাচাই লোড হয়নি · The human check could not load')); };
      document.head.appendChild(s);
    });
    return turnstileLoad;
  }
  async function turnstileToken(signal) {
    const ts = await loadTurnstile();
    return new Promise((resolve, reject) => {
      const onAbort = () => { tokenWaiter = null; reject(abortError()); };
      if (signal && signal.aborted) { onAbort(); return; }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      const done = fn => v => { if (signal) signal.removeEventListener('abort', onAbort); tokenWaiter = null; fn(v); };
      tokenWaiter = { resolve: done(resolve), reject: done(reject) };
      if (widgetId == null) {
        widgetId = ts.render(turnstileBox, {
          sitekey: config.turnstileSiteKey, action: 'scan', execution: 'execute', appearance: 'interaction-only',
          callback: t => tokenWaiter && tokenWaiter.resolve(t),
          // The check needs a click: bring the widget into view (the visitor may be scrolled down to the report).
          'before-interactive-callback': () => turnstileBox.scrollIntoView({ block: 'center', behavior: 'smooth' }),
          'error-callback': () => tokenWaiter && tokenWaiter.reject(new Error('মানুষ যাচাই ব্যর্থ · The human check failed'))
        });
      } else ts.reset(widgetId);
      ts.execute(widgetId);
    });
  }
  // Up to six requests can hit 401 together (e.g. Download after the report sat open past the cookie's 15 minutes):
  // they all wait for one shared Turnstile check and session request.
  let sessionPending = null;
  function openSession(renew) {
    if (!needsSession() || (sessionOpen && !renew)) return Promise.resolve();
    if (!sessionPending) {
      sessionPending = (async () => {
        const signal = controller ? controller.signal : undefined;
        const token = await turnstileToken(signal);
        const r = await fetch('api/session', { method: 'POST', credentials: 'same-origin', signal,
          headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
        const body = await r.json().catch(() => null);
        if (!r.ok) throw new Error((body && body.detail) || 'সেশন খোলা যায়নি · Could not start a session');
        sessionOpen = true;
      })().finally(() => { sessionPending = null; });
    }
    return sessionPending;
  }

  // --- Report ---
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function fill(id, parts) {
    const el = typeof id === 'string' ? $(id) : id;
    el.textContent = '';
    for (const p of [].concat(parts)) el.append(p);
    return el;
  }
  const names = list => (list.length ? list.map(f => f.name).join(', ') : '—');
  const CONFIDENCE = { high: 'নিশ্চিত · high', medium: 'সম্ভবত · medium', low: 'অল্প প্রমাণ · low' };
  function homePage(pages) { return pages.find(p => p.depth === 0) || pages[0] || null; }
  function lines(pairs) {
    const ul = node('ul', null, 'kv');
    for (const [k, v] of pairs) if (v) { const li = node('li'); li.append(node('span', k + ': ', 'k'), node('span', v)); ul.append(li); }
    return ul.children.length ? ul : '—';
  }

  function renderReport(scan, single) {
    const pages = scan.pages || [];
    const found = SiteDetect.detect(pages.map(p => ({ url: p.finalUrl || p.url, doc: p.doc, meta: p.meta })));
    const p = found.platform;
    $('reportSummary').textContent = pages.length + ' পেজ পড়া হয়েছে · ' + fmt(scan.bytes) + ' · ' +
      (scan.assetsQueued || 0) + ' ফাইল ডাউনলোডের অপেক্ষায় · pages read, files waiting';
    fill('reportPlatform', [node('b', p.name), ' ', node('span', CONFIDENCE[p.confidence] || p.confidence, 'badge ' + p.confidence),
      node('small', p.evidence.join(' · '), 'evidence')]);
    $('reportFrameworks').textContent = names(found.frameworks);
    $('reportLibraries').textContent = names(found.libraries);
    $('reportAnalytics').textContent = names(found.analytics);
    $('reportHosting').textContent = names(found.hosting);
    const wp = found.wordpress;
    $('reportWordpressRow').hidden = !(wp.themes.length || wp.plugins.length);
    fill('reportWordpress', lines([['থিম · Theme', wp.themes.join(', ')], ['প্লাগইন · Plugins', wp.plugins.join(', ')]]));

    const list = $('reportPages');
    list.querySelector('summary').textContent = pages.length + ' পেজ · তালিকা দেখুন · show list';
    const ul = fill(list.querySelector('ul'), []);
    for (const page of pages) {
      const li = node('li');
      li.append(node('span', page.title || page.finalUrl || page.url), node('small', page.finalUrl || page.url, 'mono'));
      ul.append(li);
    }

    const home = homePage(pages);
    const head = home && home.doc ? SiteDetect.headMeta(home.doc, home.finalUrl || home.url) : null;
    fill('reportHead', head ? lines([['Title', head.title], ['Description', head.description], ['Canonical', head.canonical],
      ['OG title', head.og.title], ['OG image', head.og.image], ['Twitter card', head.twitter.card], ['Favicon', head.favicon]]) : '—');

    const robots = scan.robots && scan.robots.status, sm = scan.sitemap || { files: 0, urls: 0 };
    fill('reportCrawl', lines([
      ['robots.txt', robots == null ? 'পড়া হয়নি · not read' : robots === 200 ? '200 · পাওয়া গেছে' : robots + ' · পাওয়া যায়নি'],
      ['sitemap', sm.files ? sm.urls + ' URL · ' + sm.files + ' ফাইল' : 'পাওয়া যায়নি · none']]));

    const meta = (home && home.meta) || null;
    const hops = meta && meta.redirects ? [].concat(meta.redirects) : [];
    const csp = meta && meta['content-security-policy'];
    fill('reportResponse', home ? lines([
      ['Status', String(home.status || '')],
      ['Redirects', hops.length ? hops.concat(home.finalUrl || home.url).join(' → ') : ''],
      ['server', meta && meta.server], ['x-powered-by', meta && meta['x-powered-by']],
      ['cf-cache-status', meta && meta['cf-cache-status']],
      ['CSP', meta ? (csp ? 'আছে · present: ' + csp.slice(0, 120) + (csp.length > 120 ? '…' : '') : 'নেই · none') : ''],
      ['Headers', meta ? '' : 'ব্রাউজার মোডে দেখা যায় না · not visible in browser mode']]) : '—');

    const noteList = fill('reportNotes', []);
    const add = text => noteList.append(node('li', text));
    if (scan.moduleScripts) add(scan.moduleScripts + 'টি module script: জিপের open-offline-server দিয়ে খুলুন · needs the included local-server script');
    if (scan.forms) add(scan.forms + 'টি ফর্ম অফলাইনে পাঠানো যাবে না · forms will not submit offline');
    if (scan.iframes && scan.iframes.length) add(scan.iframes.length + 'টি এম্বেড (iframe) অনলাইনেই থাকবে · embeds stay online');
    if (scan.skipped && scan.skipped.length) add(scan.skipped.length + 'টি পেজ সীমার কারণে বাদ · pages skipped by limits');
    if (scan.failed && scan.failed.length) add(scan.failed.length + 'টি পেজ আনা যায়নি · pages could not be read');
    if (!noteList.children.length) add('বিশেষ কিছু নেই · Nothing to flag');

    download.textContent = single ? 'এই পেজ ডাউনলোড · Download this page' : 'পুরো সাইট ডাউনলোড · Download the whole site';
    download.hidden = false;
    $('reportCancel').hidden = false;
    report.hidden = false;
  }

  function waitForChoice(signal) {
    return new Promise((resolve, reject) => {
      const onAbort = () => { proceed = null; reject(abortError()); };
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener('abort', onAbort, { once: true });
      proceed = () => { signal.removeEventListener('abort', onAbort); proceed = null; resolve(); };
    });
  }

  const KINDS = [['html', 'HTML'], ['css', 'CSS'], ['js', 'JavaScript'], ['images', 'ছবি · Images'], ['fonts', 'ফন্ট · Fonts'], ['media', 'মিডিয়া · Media'], ['other', 'অন্যান্য · Other']];
  function renderWeights(files) {
    const w = SiteDetect.weights(files);
    const ul = fill('weightList', []);
    for (const [key, label] of KINDS) {
      if (!w[key]) continue;
      const li = node('li');
      const meter = node('span', null, 'meter'), fillBar = node('span');
      fillBar.style.width = (w.total ? Math.max(1, Math.round(w[key] / w.total * 100)) : 0) + '%';
      meter.append(fillBar);
      li.append(node('span', label, 'k'), meter, node('span', fmt(w[key]), 'v'));
      ul.append(li);
    }
    const total = node('li', null, 'total');
    total.append(node('span', 'মোট · Total', 'k'), node('span', null, 'meter blank'), node('span', fmt(w.total), 'v'));
    ul.append(total);
    weightsBox.hidden = false;
  }

  // --- WordPress theme from the finished download (no refetch) ---
  const WP_FIELDS = { name: 'wpName', slug: 'wpSlug', author: 'wpAuthor', authorUri: 'wpAuthorUri', version: 'wpVersion', description: 'wpDescription' };
  function showThemePanel(result) {
    let host = '';
    try { host = new URL(result.report.source).hostname.replace(/^www\./, ''); } catch (e) { /* keep empty */ }
    const index = result.files.find(f => f.path === 'index.html');
    const title = index && typeof index.data === 'string' ? SiteDetect.headMeta(index.data, result.report.source).title : '';
    const slug = host.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^[^a-z]+/, '').replace(/-+$/, '').slice(0, 40).replace(/-+$/, '');
    $('wpName').value = (title || host || 'Site theme').slice(0, 60).trim();
    $('wpSlug').value = slug || 'site-theme';
    $('wpDescription').value = host ? 'Classic theme converted from ' + host : '';
    if (!$('wpVersion').value) $('wpVersion').value = '1.0.0';
    for (const el of document.querySelectorAll('[data-error-for]')) el.textContent = '';
    wpBox.hidden = false;
  }
  async function buildTheme() {
    if (!lastResult) return;
    const fields = {};
    for (const [key, id] of Object.entries(WP_FIELDS)) fields[key] = $(id).value.trim();
    const check = WpTheme.validate(fields);
    for (const el of document.querySelectorAll('[data-error-for]')) el.textContent = check.errors[el.getAttribute('data-error-for')] || '';
    if (!check.ok) return;
    const button = $('wpBuild');
    button.disabled = true;
    try {
      const zip = new JSZip();
      for (const f of WpTheme.build(lastResult, fields)) zip.file(f.path, f.data);
      save(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), fields.slug + '.zip');
    } catch (e) {
      fail('থিম তৈরি করা যায়নি · Could not build the theme: ' + (e && e.message));
    } finally { button.disabled = false; }
  }

  async function start() {
    if (busy) return;
    let url;
    try { url = normalize(urlInput.value); } catch (e) { fail(e.message); return; }
    urlInput.value = url;
    errorBox.hidden = true; notes.hidden = true; notes.textContent = ''; again.hidden = true;
    report.hidden = true; weightsBox.hidden = true; wpBox.hidden = true; lastResult = null;
    busy = true; go.disabled = true; cancel.hidden = false;
    controller = new AbortController();
    const signal = controller.signal;
    show('শুরু হচ্ছে · Starting', url, null);
    try {
      await Promise.all([ready, shimReady]);
      await openSession(false);
      const mode = await chooseMode(url);
      const single = mode === 'page';
      const common = { fetch: transport, maxPages: single ? 1 : Math.max(1, +$('maxPages').value || 500), maxBytes: Math.max(10, +$('maxMb').value || 500) * 1024 * 1024 };
      const engine = mode === 'exact'
        ? ExactNext.create(Object.assign({ includeSources: $('sources').checked }, common))
        : SiteMirror.create(Object.assign({
          shimSource: shimSource || '', singlePage: single, maxAssetBytes: transportLimit || 100 * 1024 * 1024,
          includeSubdomains: $('subdomains').checked, respectRobots: $('robots').checked
        }, common));
      const result = await engine.run(url, {
        signal,
        onProgress: p => {
          const counts = p.pages + ' পেজ · ' + p.assets + ' ফাইল · ' + fmt(p.bytes) + (p.failed ? ' · ' + p.failed + ' ব্যর্থ' : '');
          if (p.phase === 'scanned') return;
          if (p.phase === 'pages') show('পেজ খোঁজা হচ্ছে · Finding pages', counts, null);
          else if (p.phase === 'assets') show('ফাইল নামানো হচ্ছে · Downloading files', counts, null);
          else show('জিপ তৈরি হচ্ছে · Building ZIP', counts, 100);
          current.textContent = p.current ? p.current.slice(0, 140) : '';
        },
        // Only the offline-HTML engine scans first; the exact build goes straight to download.
        onScanned: async scan => {
          renderReport(scan, single);
          show('স্ক্যান শেষ · Scan finished', scan.pages.length + ' পেজ · ' + fmt(scan.bytes) + ' — রিপোর্ট দেখে ডাউনলোড করুন', 100);
          current.textContent = '';
          await waitForChoice(signal);
          download.hidden = true; $('reportCancel').hidden = true;
          show('ফাইল নামানো হচ্ছে · Downloading files', '', null);
        }
      });
      current.textContent = '';
      const blob = await SiteMirror.toZip(JSZip, result, pct => show('জিপ তৈরি হচ্ছে · Building ZIP', Math.round(pct) + '%', pct));
      lastBlob = blob; lastName = SiteMirror.zipName(result.report.source);
      const t = result.report.totals;
      show((mode === 'exact' ? 'সেভ হয়েছে · Saved (Exact Next.js build)' : 'সেভ হয়েছে · Saved'), t.pages + ' পেজ · ' + t.assets + ' ফাইল · ' + fmt(blob.size) + (t.failed ? ' · ' + t.failed + ' ফাইল আনা যায়নি' : ''), 100);
      if (result.report.warnings.length) {
        for (const w of result.report.warnings) notes.appendChild(node('li', w));
        notes.hidden = false;
      }
      if (mode !== 'exact') renderWeights(result.files);
      again.hidden = false;
      save(blob, lastName);
      lastResult = result;
      if (mode !== 'exact') showThemePanel(result);
    } catch (e) {
      statusBox.hidden = true;
      if (e && e.name === 'AbortError') fail('বাতিল করা হয়েছে · Cancelled');
      else fail((e && e.message ? e.message : 'সেভ করা যায়নি') + (/failed to fetch|networkerror|load failed/i.test(String(e && e.message)) ? ' — সাইটটি ব্রাউজার থেকে আনা যায়নি; Chrome এক্সটেনশন ব্যবহার করুন।' : ''));
    } finally {
      busy = false; go.disabled = false; cancel.hidden = true; controller = null; proceed = null; current.textContent = '';
      download.hidden = true; $('reportCancel').hidden = true;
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
