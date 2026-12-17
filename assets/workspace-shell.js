/* Shared PINCODE IT workspace navigation. Existing tool handlers and form IDs stay intact. */
(function () {
  'use strict';

  function safeStorageGet(key) {
    try { return window.localStorage.getItem(key); } catch (error) { return null; }
  }
  function safeStorageSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch (error) {}
  }
  function icon(name) {
    var paths = {
      grid: '<rect x="3" y="3" width="7" height="7" rx="1.4"></rect><rect x="14" y="3" width="7" height="7" rx="1.4"></rect><rect x="3" y="14" width="7" height="7" rx="1.4"></rect><rect x="14" y="14" width="7" height="7" rx="1.4"></rect>',
      download: '<path d="M12 3v12"></path><path d="m7 10 5 5 5-5"></path><path d="M4 20h16"></path>',
      audit: '<circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path><path d="M8 10.8h5.5"></path><path d="M10.8 8v5.5"></path>',
      api: '<path d="m8 7-5 5 5 5"></path><path d="m16 7 5 5-5 5"></path><path d="m14 4-4 16"></path>',
      spark: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"></path><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"></path>',
      edit: '<path d="m4 16.5-.8 4.3 4.3-.8L19 8.5 15.5 5 4 16.5Z"></path><path d="m13.8 6.7 3.5 3.5"></path>',
      code: '<path d="m8 8-4 4 4 4"></path><path d="m16 8 4 4-4 4"></path><path d="m14 5-4 14"></path>',
      wordpress: '<path d="M4 8.5A8.5 8.5 0 0 1 20 8"></path><path d="M3.5 12a8.5 8.5 0 0 0 17 0"></path><path d="m8 8 3.5 10 3-7 2.3 7"></path>',
      layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"></path><path d="m3 12 9 5 9-5"></path><path d="m3 16 9 5 9-5"></path>',
      export: '<path d="M12 15V3"></path><path d="m7 8 5-5 5 5"></path><path d="M4 14v6h16v-6"></path>',
      tools: '<path d="M4 5h16"></path><path d="M4 12h16"></path><path d="M4 19h16"></path><circle cx="8" cy="5" r="1.5"></circle><circle cx="15" cy="12" r="1.5"></circle><circle cx="10" cy="19" r="1.5"></circle>'
    };
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (paths[name] || paths.grid) + '</svg>';
  }

  var groups = [
    { title: 'Workspace', items: [
      { label: 'Dashboard', path: 'dashboard.html', icon: 'grid' }
    ]},
    { title: 'Inspect', items: [
      { label: 'Website Downloader', path: 'index.html', icon: 'download' },
      { label: 'Website Audit', path: 'website-audit.html', icon: 'audit' },
      { label: 'API Intelligence', path: 'api-intelligence.html', icon: 'api' },
      { label: 'AI Intelligence', path: 'ai-analysis.html', icon: 'spark' }
    ]},
    { title: 'Build & convert', items: [
      { label: 'Website Editor', path: 'website-editor.html', icon: 'edit' },
      { label: 'HTML / CSS Converter', path: 'html-converter.html', icon: 'code' },
      { label: 'WordPress FSE', path: 'wordpress-converter.html', icon: 'wordpress' },
      { label: 'Next.js Converter', path: 'nextjs-converter.html', icon: 'code' },
      { label: 'SiteForge', path: 'siteforge/', icon: 'layers' }
    ]},
    { title: 'Manage', items: [
      { label: 'Website Export', path: 'website-export.html', icon: 'export' },
      { label: 'All Tools', path: 'tools.html', icon: 'tools' }
    ]}
  ];

  function init() {
    if (!document.body || document.getElementById('was-shell')) return;

    var isSiteForge = /\/siteforge(?:\/index\.html)?\/?$/i.test(window.location.pathname);
    var prefix = isSiteForge ? '../' : './';
    var pagePath = window.location.pathname.replace(/\/+$/, '').split('/').pop() || 'index.html';
    var pageTitle = document.title.replace(/\s*[|—-]\s*Web Audit Studio\s*$/i, '').replace(/^Web Audit Studio\s*[—-]\s*/i, '').trim();
    var pageDescription = (document.querySelector('meta[name="description"]') || {}).content || '';
    var pageHeading = document.querySelector('.page-heading h1, .hub-intro h1, .kicker + h1, main h1');
    if (pageHeading && pageHeading.textContent.trim()) pageTitle = pageHeading.textContent.trim();
    var sourceHeader = document.querySelector('header.bar');
    if (sourceHeader) {
      var titleNode = sourceHeader.querySelector('h1');
      if (titleNode) {
        var titleText = titleNode.textContent.trim();
        var slash = titleText.lastIndexOf('/');
        if (slash >= 0) pageTitle = titleText.slice(slash + 1).trim();
      }
      var descriptionNode = sourceHeader.querySelector('p.subtle');
      if (descriptionNode && descriptionNode.textContent.trim()) pageDescription = descriptionNode.textContent.trim();
    }

    var bodyNodes = Array.prototype.slice.call(document.body.children).filter(function (node) {
      return node.tagName !== 'SCRIPT' && node.id !== 'was-shell';
    });

    var shell = document.createElement('div');
    shell.id = 'was-shell';
    shell.innerHTML = '<aside id="was-sidebar" aria-label="Workspace navigation">' +
      '<div class="was-brand-row"><a class="was-brand" href="' + prefix + 'dashboard.html">' +
      '<img src="' + prefix + 'favicon.svg" alt=""><span class="was-brand-copy"><strong>PINCODE IT</strong><small>Web Audit Studio</small></span></a>' +
      '<button type="button" id="was-sidebar-collapse" class="was-sidebar-toggle" aria-label="Collapse sidebar" aria-pressed="false">' + icon('tools') + '</button></div>' +
      '<nav class="was-nav-scroll" aria-label="Workspace sections">' +
      groups.map(function (group) {
        return '<section class="was-nav-group"><p class="was-nav-heading">' + group.title + '</p>' +
          group.items.map(function (item) {
            return '<a class="was-nav-link" href="' + prefix + item.path + '" data-was-path="' + item.path + '" data-was-label="' + item.label.toLowerCase() + '">' +
              '<span class="was-nav-icon">' + icon(item.icon) + '</span><span>' + item.label + '</span></a>';
          }).join('') + '</section>';
      }).join('') +
      '</nav><div class="was-sidebar-footer"><strong>PINCODE IT Workspace</strong>Tools for inspect, edit and export.</div></aside>' +
      '<div id="was-sidebar-overlay" aria-hidden="true"></div>' +
      '<div id="was-main"><header class="was-topbar"><div class="was-topbar-left">' +
      '<button type="button" id="was-mobile-menu" class="was-menu-toggle" aria-label="Open navigation" aria-expanded="false">' + icon('tools') + '</button>' +
      '<div class="was-breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong id="was-page-name"></strong></div></div>' +
      '<div class="was-topbar-right"><div class="was-search-wrap"><span class="was-search-icon">' + icon('audit') + '</span>' +
      '<input id="was-search" class="was-search" type="search" autocomplete="off" placeholder="Search tools and pages" aria-label="Search tools and pages">' +
      '<span class="was-search-hint">Ctrl K</span><div id="was-search-results" class="was-search-results" hidden role="listbox" aria-label="Search results"></div></div>' +
      '<div id="was-top-actions" class="was-topbar-left"></div>' +
      '<a class="was-new-scan" href="' + prefix + 'index.html">New scan</a>' +
      '<div class="was-profile"><span class="was-profile-mark">PI</span><span class="was-profile-copy"><strong>PINCODE IT</strong><small>Workspace</small></span></div></div></header>' +
      '<div id="was-content" class="was-content"></div></div>';

    document.body.insertBefore(shell, document.body.firstChild);
    var content = document.getElementById('was-content');
    bodyNodes.forEach(function (node) { content.appendChild(node); });

    document.body.classList.add('was-shell-body');
    var currentTitle = pageTitle || 'Workspace';
    document.getElementById('was-page-name').textContent = currentTitle;

    var sourceTheme = document.getElementById('themeToggle') || document.getElementById('theme');
    var topActions = document.getElementById('was-top-actions');
    ['globalState', 'helpBtn'].forEach(function (id) {
      var control = document.getElementById(id);
      if (control) topActions.appendChild(control);
    });
    if (sourceTheme) {
      sourceTheme.setAttribute('aria-label', 'Toggle appearance');
      sourceTheme.setAttribute('title', 'Toggle appearance');
      topActions.appendChild(sourceTheme);
    } else {
      var themeButton = document.createElement('button');
      themeButton.type = 'button';
      themeButton.id = 'was-theme-toggle';
      themeButton.className = 'was-top-action';
      themeButton.setAttribute('aria-label', 'Toggle appearance');
      themeButton.setAttribute('title', 'Toggle appearance');
      themeButton.textContent = '◐';
      topActions.appendChild(themeButton);
    }

    if (sourceHeader) sourceHeader.classList.add('was-legacy-header');
    ['.topbar', '.hub-header', '.tool-nav', '.site-nav', 'header.top'].forEach(function (selector) {
      content.querySelectorAll(selector).forEach(function (node) { node.classList.add('was-legacy-hidden'); });
    });

    if (sourceHeader && !content.querySelector('.page-heading h1, .hub-intro h1, .kicker + h1')) {
      var intro = document.createElement('header');
      intro.className = 'was-page-intro';
      intro.innerHTML = '<p class="was-page-kicker">PINCODE IT WORKSPACE</p><h1></h1><p></p>';
      intro.querySelector('h1').textContent = currentTitle;
      intro.querySelector('p:last-child').textContent = pageDescription;
      content.insertBefore(intro, content.firstChild);
    }

    var pathToMatch = pagePath.toLowerCase();
    content.querySelectorAll('a[href]').forEach(function (link) {
      if (link.classList.contains('was-nav-link')) return;
      var href = link.getAttribute('href') || '';
      if (href === 'index.html' || href === './' || href === '/') {
        if (pathToMatch === 'index.html' || pathToMatch === '') link.setAttribute('aria-current', 'page');
      }
    });
    groups.forEach(function (group) {
      group.items.forEach(function (item) {
        var link = shell.querySelector('.was-nav-link[data-was-path="' + item.path + '"]');
        if (!link) return;
        var isCurrent = item.path === 'siteforge/' ? isSiteForge : item.path.toLowerCase() === pathToMatch;
        if (isCurrent) link.setAttribute('aria-current', 'page');
      });
    });

    var searchInput = document.getElementById('was-search');
    var results = document.getElementById('was-search-results');
    var allItems = groups.reduce(function (list, group) { return list.concat(group.items); }, []);
    function renderResults() {
      var query = searchInput.value.trim().toLowerCase();
      results.innerHTML = '';
      if (!query) { results.hidden = true; return; }
      var matches = allItems.filter(function (item) { return item.label.toLowerCase().indexOf(query) >= 0; }).slice(0, 8);
      if (!matches.length) {
        var empty = document.createElement('div');
        empty.className = 'was-search-empty';
        empty.textContent = 'No matching tools';
        results.appendChild(empty);
      } else {
        matches.forEach(function (item) {
          var result = document.createElement('a');
          result.href = prefix + item.path;
          result.setAttribute('role', 'option');
          result.textContent = item.label;
          results.appendChild(result);
        });
      }
      results.hidden = false;
    }
    searchInput.addEventListener('input', renderResults);
    searchInput.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        var first = results.querySelector('a');
        if (first) window.location.href = first.href;
      }
      if (event.key === 'Escape') results.hidden = true;
    });
    document.addEventListener('click', function (event) {
      if (!event.target.closest('.was-search-wrap')) results.hidden = true;
    });
    document.addEventListener('keydown', function (event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInput.focus();
        searchInput.select();
      }
      if (event.key === 'Escape') {
        document.body.classList.remove('was-sidebar-open');
        document.getElementById('was-mobile-menu').setAttribute('aria-expanded', 'false');
      }
    });

    var collapseButton = document.getElementById('was-sidebar-collapse');
    var collapsed = safeStorageGet('was-sidebar-collapsed') === 'true';
    if (collapsed) document.body.classList.add('was-sidebar-collapsed');
    collapseButton.setAttribute('aria-pressed', collapsed ? 'true' : 'false');
    collapseButton.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
    collapseButton.addEventListener('click', function () {
      var next = document.body.classList.toggle('was-sidebar-collapsed');
      collapseButton.setAttribute('aria-pressed', next ? 'true' : 'false');
      collapseButton.setAttribute('aria-label', next ? 'Expand sidebar' : 'Collapse sidebar');
      safeStorageSet('was-sidebar-collapsed', next ? 'true' : 'false');
    });

    var menuButton = document.getElementById('was-mobile-menu');
    var overlay = document.getElementById('was-sidebar-overlay');
    function closeMenu() {
      document.body.classList.remove('was-sidebar-open');
      menuButton.setAttribute('aria-expanded', 'false');
    }
    menuButton.addEventListener('click', function () {
      var open = document.body.classList.toggle('was-sidebar-open');
      menuButton.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    overlay.addEventListener('click', closeMenu);
    shell.querySelectorAll('.was-nav-link').forEach(function (link) { link.addEventListener('click', closeMenu); });

    var savedTheme = safeStorageGet('was-workspace-theme') || safeStorageGet('site-save-theme-v3') || 'light';
    function applyTheme(mode) {
      document.documentElement.classList.toggle('light', mode === 'light');
      document.documentElement.classList.toggle('dark', mode === 'dark');
      safeStorageSet('was-workspace-theme', mode);
    }
    applyTheme(savedTheme);
    var legacyTheme = sourceTheme;
    if (legacyTheme) {
      legacyTheme.addEventListener('click', function () {
        window.setTimeout(function () {
          var mode = document.documentElement.classList.contains('light') ? 'light' : 'dark';
          applyTheme(mode);
        }, 0);
      });
    } else {
      document.getElementById('was-theme-toggle').addEventListener('click', function () {
        applyTheme(document.documentElement.classList.contains('dark') ? 'light' : 'dark');
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();