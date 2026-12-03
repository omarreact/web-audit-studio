// Mimics the Turbopack/webpack runtime: chunks are identified by the original script src attribute,
// existing scripts are looked up by selector, and lazy chunks are loaded from a relative chunk list.
(function () {
  // Like a framework re-render: links get their original root-relative paths back.
  document.getElementById('spa-link').setAttribute('href', '/about');
  var base = '/_next/', me = document.currentScript, out = document.getElementById('bundler');
  var raw = me.getAttribute('src');
  if (raw.indexOf(base) !== 0 || me.src.indexOf('/_next/') < 0) { out.textContent = 'bundler: wrong src ' + raw; return; }
  if (document.querySelectorAll('script[src="' + raw + '"]').length !== 1) { out.textContent = 'bundler: selector miss'; return; }
  var chunks = ["static/chunks/lazy.js"];
  window.__chunkLoaded = function (src) { out.textContent = src === base + chunks[0] ? 'bundler: ok' : 'bundler: lazy src ' + src; };
  var s = document.createElement('script');
  s.src = base + chunks[0];
  document.head.appendChild(s);
})();
