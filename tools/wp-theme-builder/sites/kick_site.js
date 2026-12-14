/*
 * MT4 Grey Label theme: what the HTML site's React components do in the browser, without React.
 * The pages are the HTML that Next.js renders on the server; on the Next.js site, React then runs the effects and
 * event handlers of these components. This file does the same, in the same way, on the same markup:
 *   SharedSiteHeader / MenuGroup  (components/SharedSiteChrome.tsx): mobile menu, Solutions and Guides menus
 *   ScrollToTopButton             (components/SharedSiteChrome.tsx)
 *   SiteMotion                    (components/SiteMotion.tsx): sections fade in as they scroll into view
 *   HomePageTailwind              (components/HomePageTailwind.tsx): hero slides, client journey tabs, solution carousel
 *   SitemapDirectory              (components/SitemapDirectory.tsx): the sitemap filter
 *   KickgentExperience            (components/KickgentExperience.tsx): inner page hero image, contents list, styling
 * No styles of its own: it only switches the same classes and attributes that React switches.
 */
(() => {
  'use strict';

  const swap = (el, on, onClasses, offClasses) => {
    if (!el) return;
    (on ? offClasses : onClasses).forEach(c => el.classList.remove(c));
    (on ? onClasses : offClasses).forEach(c => el.classList.add(c));
  };
  const split = s => s.split(' ');

  /* ---------- Header (SharedSiteHeader, MenuGroup) ---------- */
  const header = document.querySelector('[data-site-header]');
  if (header) {
    const menuButton = header.querySelector('.kg-global-menu');
    const nav = document.getElementById('kg-primary-navigation');
    const groups = Array.from(header.querySelectorAll('button[aria-controls="kg-solutions-menu"],button[aria-controls="kg-guides-menu"]'));
    const desktop = () => window.innerWidth > 880;
    const ICON_OPEN = 'M5 7h14M5 12h14M5 17h14';
    const ICON_CLOSE = 'm6 6 12 12M18 6 6 18';
    let mobileOpen = false;
    let expanded = null;

    const render = () => {
      if (menuButton) {
        menuButton.setAttribute('aria-label', mobileOpen ? 'Close navigation' : 'Open navigation');
        menuButton.setAttribute('aria-expanded', String(mobileOpen));
        const path = menuButton.querySelector('svg path');
        if (path) path.setAttribute('d', mobileOpen ? ICON_CLOSE : ICON_OPEN);
      }
      swap(nav, mobileOpen, ['max-[880px]:flex'], ['max-[880px]:hidden']);
      groups.forEach(button => {
        const id = button.getAttribute('aria-controls');
        const open = expanded === id;
        button.setAttribute('aria-expanded', String(open));
        swap(button.querySelector('svg'), open, ['rotate-180'], []);
        swap(document.getElementById(id), open, split('visible pointer-events-auto opacity-100'),
          split('invisible pointer-events-none opacity-0 max-[880px]:hidden'));
      });
    };
    const close = () => { mobileOpen = false; expanded = null; render(); };

    menuButton && menuButton.addEventListener('click', () => { mobileOpen = !mobileOpen; expanded = null; render(); });
    groups.forEach(button => {
      const id = button.getAttribute('aria-controls');
      const wrap = button.parentElement;
      let timer = null;
      const cancelClose = () => { if (timer !== null) { clearTimeout(timer); timer = null; } };
      const setOpen = open => { expanded = open ? id : null; render(); };
      wrap.addEventListener('mouseenter', () => { if (!desktop()) return; cancelClose(); setOpen(true); });
      wrap.addEventListener('mouseleave', () => { if (!desktop()) return; cancelClose(); timer = setTimeout(() => setOpen(false), 180); });
      wrap.addEventListener('focusin', () => { if (desktop()) setOpen(true); });
      wrap.addEventListener('focusout', e => { if (desktop() && !wrap.contains(e.relatedTarget)) setOpen(false); });
      button.addEventListener('click', () => { if (!desktop()) setOpen(expanded !== id); });
    });
    nav && nav.querySelectorAll('a').forEach(a => a.addEventListener('click', close));
    window.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  }

  /* ---------- SiteMotion ---------- */
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const routeShell = document.getElementById('main-content');
  if (routeShell) {
    routeShell.classList.remove('route-entered');
    routeShell.classList.add('route-entering');
    const entered = () => { routeShell.classList.remove('route-entering'); routeShell.classList.add('route-entered'); };
    if (reduceMotion) entered(); else requestAnimationFrame(() => requestAnimationFrame(entered));
  }
  const targets = Array.from(document.querySelectorAll('#main-content section, #main-content .content-section, #main-content .related-card, #main-content .page-sidebar, [data-global-how-it-works], [data-global-cta], footer > div'));
  if (reduceMotion) {
    targets.forEach(el => el.classList.add('opacity-100', 'translate-y-0'));
  } else {
    targets.forEach((el, index) => {
      el.classList.add(...split('opacity-0 translate-y-6 transition-all duration-700 ease-out motion-reduce:opacity-100 motion-reduce:translate-y-0 motion-reduce:transition-none'));
      el.style.transitionDelay = (Math.min(index % 4, 3) * 70) + 'ms';
    });
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.remove('opacity-0', 'translate-y-6');
        entry.target.classList.add('opacity-100', 'translate-y-0');
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -6% 0px' });
    targets.forEach(el => observer.observe(el));
  }
  /* ---------- KickgentExperience (inner pages) ---------- */
  const BACKGROUNDS = __BACKGROUNDS__;
  const root = document.getElementById('kg-page-content');
  if (root) {
    const slug = (location.pathname.replace(/\/+$/, '').split('/').pop()) || '';
    const add = (el, list) => el && el.classList.add(...list);
    root.querySelectorAll('.art-bubble,.float,.runtime,.hero-ui .progress,.hero-ui .files,.related-card')
      .forEach(el => add(el, ['!border-white/20', '!bg-white/10', '!shadow-[0_20px_60px_rgba(10,3,20,.22)]', '!backdrop-blur-2xl', 'supports-[backdrop-filter]:!bg-white/8']));
    const pageHero = root.querySelector('.page-hero');
    const background = BACKGROUNDS[slug];
    if (pageHero && background) {
      add(pageHero, ['!relative', '!isolate', '!overflow-hidden', '!bg-transparent', '!bg-none', '!text-white']);
      pageHero.dataset.tone = 'dark';
      root.querySelectorAll('.page-main, .related, .contact-main').forEach(el => { el.dataset.tone = 'light'; });
      root.querySelectorAll('.bottom-cta').forEach(el => { el.dataset.tone = 'dark'; });
      const image = document.createElement('img');
      image.src = background;
      image.alt = '';
      image.setAttribute('aria-hidden', 'true');
      image.dataset.pinthemeInnerHero = slug;
      image.className = 'pointer-events-none absolute inset-0 -z-30 h-full w-full object-cover object-center';
      pageHero.prepend(image);
      const scrim = document.createElement('div');
      scrim.setAttribute('aria-hidden', 'true');
      scrim.className = 'pointer-events-none absolute inset-0 -z-20 bg-slate-950/48 backdrop-blur-[1.5px]';
      pageHero.prepend(scrim);
      add(pageHero, ['!h-fit', '!pt-[104px]', '!pb-7', 'sm:!pt-[116px]', 'sm:!pb-8']);
      add(pageHero.querySelector('.hero-grid'), ['!grid-cols-1', '!gap-0', '!max-w-[980px]']);
      add(pageHero.querySelector('.hero-copy'), ['!flex', '!max-w-[900px]', '!flex-col', '!items-start']);
      ['.overline', '.hero-actions', '.hero-art'].forEach(s => add(pageHero.querySelector(s), ['!hidden']));
      add(pageHero.querySelector('h1'), ['!order-2', '!m-0', '!max-w-[900px]', '!text-white', '!text-[clamp(1.95rem,4vw,3.55rem)]',
        '!leading-[.98]', 'max-[640px]:!text-[clamp(1.55rem,6.5vw,1.95rem)]', 'max-[640px]:!leading-[1.02]', 'drop-shadow-[0_3px_18px_rgba(15,23,42,.5)]']);
      add(pageHero.querySelector('.lead-paragraph'), ['!order-3', '!mt-2', '!mb-0', '!max-w-[760px]', '!text-[.95rem]', '!leading-5',
        '!text-white/86', 'sm:!text-[.95rem]', 'max-[640px]:!text-[.82rem]', 'max-[640px]:!leading-[1.4]', 'drop-shadow-[0_3px_18px_rgba(15,23,42,.45)]']);
      const breadcrumbs = pageHero.querySelector('.breadcrumbs');
      if (breadcrumbs) {
        add(breadcrumbs, ['!order-1', '!mb-3', '!mt-0', '!inline-flex', '!w-fit', '!items-center', '!gap-2', '!rounded-full', '!border',
          '!border-white/25', '!bg-white/12', '!px-3', '!py-1.5', '!text-[.66rem]', '!font-extrabold', '!uppercase', '!tracking-[.1em]',
          '!text-white', '!shadow-[0_12px_34px_rgba(15,23,42,.18)]', '!backdrop-blur-xl']);
        add(breadcrumbs.querySelector('a'), ['!text-white/78', 'hover:!text-white']);
        const parts = breadcrumbs.querySelectorAll('span');
        if (parts[0]) { parts[0].textContent = '→'; add(parts[0], ['!text-white/45']); }
        if (parts[1]) add(parts[1], ['!rounded-full', '!bg-white/14', '!px-2.5', '!py-1', '!text-white']);
      }
    }
    const pageSidebar = root.querySelector('.page-sidebar');
    add(pageSidebar, ['max-[880px]:!hidden']);
    const tocLinks = Array.from(root.querySelectorAll(".toc-links a[href^='#']"));
    const tocTargets = tocLinks.map(link => {
      const id = decodeURIComponent((link.getAttribute('href') || '').slice(1));
      const section = id ? root.querySelector('#' + CSS.escape(id)) : null;
      return section ? { link, section } : null;
    }).filter(Boolean);
    let activeTocLink = null;
    const setActiveToc = link => {
      if (activeTocLink === link) return;
      if (activeTocLink) { activeTocLink.classList.remove('active'); activeTocLink.removeAttribute('aria-current'); }
      activeTocLink = link;
      link.classList.add('active');
      link.setAttribute('aria-current', 'location');
      if (pageSidebar) {
        const sidebarRect = pageSidebar.getBoundingClientRect();
        const linkRect = link.getBoundingClientRect();
        if (linkRect.top < sidebarRect.top + 52 || linkRect.bottom > sidebarRect.bottom - 24) {
          const targetTop = pageSidebar.scrollTop + (linkRect.top - sidebarRect.top) - (pageSidebar.clientHeight - linkRect.height) / 2;
          pageSidebar.scrollTo({ top: Math.max(0, targetTop), behavior: 'auto' });
        }
      }
    };
    const tocObserver = new IntersectionObserver(entries => {
      const visible = entries.filter(e => e.isIntersecting)
        .sort((a, b) => Math.abs(a.boundingClientRect.top - 150) - Math.abs(b.boundingClientRect.top - 150));
      if (!visible.length) return;
      const match = tocTargets.find(item => item.section === visible[0].target);
      if (match) setActiveToc(match.link);
    }, { rootMargin: '-110px 0px -58% 0px', threshold: [0, 0.01, 0.25] });
    tocTargets.forEach(({ section }) => tocObserver.observe(section));
    tocLinks.forEach(link => link.addEventListener('click', () => setActiveToc(link), { passive: true }));
    if (tocTargets[0]) setActiveToc(tocTargets[0].link);
    root.querySelectorAll('.chapter-tag').forEach(el => add(el, ['!hidden']));
    const sidebarHelp = root.querySelector('.sidebar-help');
    if (sidebarHelp) {
      add(sidebarHelp, ['!bg-[#321543]', '!text-white', '!shadow-[0_16px_42px_rgba(50,21,67,.22)]', '!backdrop-blur-xl']);
      add(sidebarHelp.querySelector('p'), ['!text-violet-100/80']);
      add(sidebarHelp.querySelector('a'), ['!text-white', '!font-extrabold']);
      add(sidebarHelp.querySelector('b'), ['!text-white']);
    }
    root.querySelectorAll('.bottom-cta').forEach(el => add(el, ['!hidden']));
  }

  /* ---------- HomePageTailwind ---------- */
  const hero = document.querySelector('[data-hero-banner]');
  if (hero) {
    const copies = Array.from(hero.querySelectorAll('[data-hero-copy]'));
    const backgrounds = Array.from(hero.querySelectorAll('[data-hero-background]'));
    const dots = Array.from(hero.querySelectorAll('[data-hero-indicators] button'));
    const scene = hero.querySelector('[data-hero-scene]');
    let heroSlide = 0;
    let heroVisible = true;
    let transition = null;
    const render = () => {
      const id = copies[heroSlide].dataset.heroCopy;
      if (hero.dataset.activeSlide !== id) hero.dataset.activeSlide = id;
      if (scene && scene.dataset.heroScene !== id) scene.dataset.heroScene = id;
      backgrounds.forEach((el, i) => swap(el, i === heroSlide, ['opacity-100'], ['opacity-0']));
      copies.forEach((el, i) => {
        const active = i === heroSlide;
        el.setAttribute('aria-hidden', String(!active));
        el.classList.remove(...split('visible invisible pointer-events-none translate-y-0 translate-y-2 opacity-100 opacity-0'));
        el.classList.add(...split(active ? (heroVisible ? 'visible translate-y-0 opacity-100' : 'visible translate-y-2 opacity-0')
          : 'invisible pointer-events-none translate-y-2 opacity-0'));
        el.querySelectorAll('[data-hero-actions] a').forEach(a => { if (active) a.removeAttribute('tabindex'); else a.setAttribute('tabindex', '-1'); });
      });
      dots.forEach((el, i) => {
        el.setAttribute('aria-selected', String(i === heroSlide));
        swap(el, i === heroSlide, split('w-8 bg-violet-700'), split('w-2.5 bg-white/70 hover:bg-violet-300'));
      });
    };
    const go = next => {
      heroVisible = false;
      render();
      if (transition !== null) clearTimeout(transition);
      transition = setTimeout(() => { heroSlide = next(heroSlide); heroVisible = true; transition = null; render(); }, 220);
    };
    dots.forEach((el, i) => el.addEventListener('click', () => { if (i !== heroSlide && heroVisible) go(() => i); }));
    if (copies.length) setInterval(() => go(current => (current + 1) % copies.length), 6500);
  }
  const tabs = Array.from(document.querySelectorAll('[data-journey-tab]'));
  const panels = Array.from(document.querySelectorAll('[data-journey-panel]'));
  tabs.forEach((tab, index) => tab.addEventListener('click', () => {
    tabs.forEach((t, i) => {
      const selected = i === index;
      t.setAttribute('aria-selected', String(selected));
      swap(t, selected, split('border-fuchsia-300/55 bg-white/14 shadow-[0_14px_38px_rgba(81,25,115,.3)] backdrop-blur-2xl'),
        split('border-white/10 bg-white/[.045] hover:border-white/20 hover:bg-white/[.075]'));
      swap(t.querySelector('span'), selected, split('bg-fuchsia-200 text-violet-950'), split('bg-white/8 text-violet-100/70'));
    });
    panels.forEach((p, i) => {
      const selected = i === index;
      p.setAttribute('aria-hidden', String(!selected));
      swap(p, selected, split('visible translate-y-0 opacity-100'), split('invisible pointer-events-none translate-y-1 opacity-0'));
    });
  }));
  const slider = document.querySelector('[aria-label="GreyLabel solution carousel"]');
  const scrollSolutions = direction => slider && slider.scrollBy({ left: direction * Math.max(280, slider.clientWidth * 0.78), behavior: 'smooth' });
  const prev = document.querySelector('button[aria-label="Previous solutions"]');
  const next = document.querySelector('button[aria-label="Next solutions"]');
  prev && prev.addEventListener('click', () => scrollSolutions(-1));
  next && next.addEventListener('click', () => scrollSolutions(1));

  /* ---------- SitemapDirectory ---------- */
  const filter = document.querySelector('[data-sm-filter]');
  if (filter) {
    const cols = Array.from(document.querySelectorAll('[data-sm-col]'));
    const status = document.querySelector('[data-sm-status]');
    const empty = document.querySelector('[data-sm-empty]');
    const total = cols.reduce((n, col) => n + col.querySelectorAll('li').length, 0);
    filter.addEventListener('input', () => {
      const q = filter.value.trim().toLowerCase();
      let shown = 0;
      cols.forEach(col => {
        let n = 0;
        col.querySelectorAll('li').forEach(li => {
          const label = li.querySelector('span'), href = li.querySelector('code');
          const ok = !q || ((label ? label.textContent : '') + ' ' + (href ? href.textContent : '')).toLowerCase().includes(q);
          li.hidden = !ok;
          if (ok) n++;
        });
        col.hidden = !n;
        shown += n;
      });
      if (status) status.textContent = q ? shown + ' of ' + total + ' pages' : '';
      if (empty) empty.hidden = !(q && !shown);
    });
  }

  /* ---------- ScrollToTopButton ---------- */
  const topButton = document.querySelector('[data-scroll-top]');
  if (topButton) {
    const update = () => swap(topButton, window.scrollY > 520, split('visible translate-y-0 opacity-100'), split('invisible translate-y-3 opacity-0'));
    update();
    window.addEventListener('scroll', update, { passive: true });
    topButton.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

})();
