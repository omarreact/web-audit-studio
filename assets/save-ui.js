/* Motion for the downloader page: dock-style navbar, slimming bar, lit mode tabs. Pointer/scroll only, no timers. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.SaveUI = api; if (root.document) root.document.addEventListener('DOMContentLoaded', api.init); }
})(typeof globalThis === 'object' ? globalThis : this, function (root) {
  'use strict';

  // Cosine falloff: full size under the pointer, back to 1 at `radius` pixels away.
  function dockScale(distance, radius, maxScale) {
    if (distance >= radius) return 1;
    return 1 + (maxScale - 1) * (0.5 + 0.5 * Math.cos(Math.PI * distance / radius));
  }

  function init() {
    const doc = root.document;
    if (!doc) return;
    const calm = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hoverable = root.matchMedia && root.matchMedia('(hover: hover)').matches;

    // (a) Navbar items swell toward the pointer like the macOS Dock.
    const dock = doc.querySelector('.dock');
    const items = dock ? [].slice.call(dock.querySelectorAll('.dock-item')) : [];
    if (items.length && hoverable && !calm) {
      const strip = dock.querySelector('.dock-items');
      strip.addEventListener('pointermove', e => {
        for (const el of items) {
          const box = el.getBoundingClientRect();
          el.style.setProperty('--swell', dockScale(Math.abs(e.clientX - (box.left + box.width / 2)), 120, 1.35).toFixed(3));
        }
      });
      strip.addEventListener('pointerleave', () => items.forEach(el => el.style.removeProperty('--swell')));
    }

    // (b) The bar slims down once the page scrolls.
    if (dock) {
      const sync = () => dock.classList.toggle('slim', (root.scrollY || 0) > 24);
      root.addEventListener('scroll', sync, { passive: true });
      sync();
    }

    // (c) A lit pane slides under the chosen mode.
    const tabs = doc.querySelector('.modes');
    if (tabs) {
      const glow = doc.createElement('span');
      glow.className = 'tab-glow';
      glow.setAttribute('aria-hidden', 'true');
      tabs.insertBefore(glow, tabs.firstChild);
      const place = () => {
        const on = tabs.querySelector('input:checked');
        const label = on && on.closest('.mode');
        if (!label) return;
        glow.style.transform = 'translate(' + label.offsetLeft + 'px,' + label.offsetTop + 'px)';
        glow.style.width = label.offsetWidth + 'px';
        glow.style.height = label.offsetHeight + 'px';
        glow.classList.add('on');
      };
      tabs.addEventListener('change', place);
      root.addEventListener('resize', place);
      if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(place);
      place();
    }

    // (d) One page-load reveal; later state changes are answered by the controls themselves.
    if (!calm) doc.documentElement.classList.add('reveal');
  }

  return { dockScale, init };
});
