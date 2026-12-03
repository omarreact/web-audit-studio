// Like webfont.js: inject a stylesheet built from the page protocol at runtime.
(function () {
  var l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = location.protocol.replace('file:', 'http:') + '//127.0.0.1:8772/css/dynamic.css';
  document.head.appendChild(l);
})();
