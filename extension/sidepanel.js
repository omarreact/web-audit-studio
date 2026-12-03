/* Side panel: runs SiteMirror with direct fetches (host permissions), then saves via chrome.downloads. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  let controller = null, shim = '';
  const SETTINGS = ['maxPages', 'maxMb', 'subdomains', 'robots'];

  fetch(chrome.runtime.getURL('lib/offline-shim.js')).then(r => r.text()).then(t => { shim = t; });
  chrome.storage.local.get(SETTINGS, saved => {
    for (const k of SETTINGS) if (saved[k] !== undefined) { const el = $(k); if (el.type === 'checkbox') el.checked = saved[k]; else el.value = saved[k]; }
  });
  for (const k of SETTINGS) $(k).addEventListener('change', e => chrome.storage.local.set({ [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  function useActiveTab() {
    chrome.tabs.query({ active: true, currentWindow: true }, tabs => {
      const url = tabs && tabs[0] && tabs[0].url;
      if (url && /^https?:/i.test(url) && !$('go').disabled) $('url').value = url;
    });
  }
  useActiveTab();
  chrome.tabs.onActivated.addListener(useActiveTab);
  chrome.tabs.onUpdated.addListener((id, info) => { if (info.url) useActiveTab(); });

  function fmt(b) { if (!b) return '0 B'; const u = ['B', 'KB', 'MB', 'GB'], i = Math.min(3, Math.floor(Math.log(b) / Math.log(1024))); const v = b / Math.pow(1024, i); return (v >= 10 || !i ? v.toFixed(0) : v.toFixed(1)) + ' ' + u[i]; }
  function status(title, detail, pct) {
    $('status').hidden = false; $('title').textContent = title; $('detail').textContent = detail;
    const bar = $('bar').parentElement;
    if (pct == null) bar.classList.add('busy'); else { bar.classList.remove('busy'); $('bar').style.width = pct + '%'; }
  }

  $('cancel').addEventListener('click', () => controller && controller.abort());
  $('go').addEventListener('click', async () => {
    $('error').hidden = true; $('notes').textContent = '';
    let url;
    try { url = new URL(/^https?:\/\//i.test($('url').value.trim()) ? $('url').value.trim() : 'https://' + $('url').value.trim()).href; }
    catch (e) { $('error').textContent = 'Enter a website address.'; $('error').hidden = false; return; }
    const single = document.querySelector('input[name=mode]:checked').value === 'page';
    const pages = +$('maxPages').value, mb = +$('maxMb').value;
    controller = new AbortController();
    $('go').disabled = true; $('cancel').hidden = false;
    status('Starting', url, null);
    try {
      const mirror = SiteMirror.create({
        fetch: SiteMirror.directTransport(fetch.bind(self), mb ? mb * 1048576 : 0), shimSource: shim, singlePage: single,
        maxPages: single ? 1 : (pages > 0 ? pages : Infinity), maxBytes: mb > 0 ? mb * 1048576 : Infinity,
        maxAssetBytes: mb > 0 ? mb * 1048576 : Infinity, includeSubdomains: $('subdomains').checked, respectRobots: $('robots').checked
      });
      const result = await mirror.run(url, { signal: controller.signal, onProgress: p => {
        const counts = p.pages + ' pages · ' + p.assets + ' files · ' + fmt(p.bytes) + (p.failed ? ' · ' + p.failed + ' failed' : '');
        status(p.phase === 'pages' ? 'Finding pages' : p.phase === 'assets' ? 'Downloading files' : 'Building ZIP', counts, p.phase === 'packing' ? 100 : null);
        $('current').textContent = (p.current || '').slice(0, 160);
      } });
      $('current').textContent = '';
      const blob = await SiteMirror.toZip(JSZip, result, pct => status('Building ZIP', Math.round(pct) + '%', pct));
      const href = URL.createObjectURL(blob);
      chrome.downloads.download({ url: href, filename: SiteMirror.zipName(result.report.source), saveAs: false }, () => setTimeout(() => URL.revokeObjectURL(href), 120000));
      const t = result.report.totals;
      status('Saved to Downloads', t.pages + ' pages · ' + t.assets + ' files · ' + fmt(blob.size) + (t.failed ? ' · ' + t.failed + ' not downloaded' : ''), 100);
      for (const w of result.report.warnings) { const li = document.createElement('li'); li.textContent = w; $('notes').appendChild(li); }
    } catch (e) {
      $('status').hidden = true;
      $('error').textContent = e && e.name === 'AbortError' ? 'Cancelled.' : (e && e.message) || 'Download failed.';
      $('error').hidden = false;
    } finally {
      controller = null; $('go').disabled = false; $('cancel').hidden = true;
    }
  });
})();
