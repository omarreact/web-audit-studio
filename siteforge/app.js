(function () {
  var urlForm = document.getElementById("urlForm");
  var zipForm = document.getElementById("zipForm");
  var errorBox = document.getElementById("error");
  var work = document.getElementById("work");
  var status = document.getElementById("status");
  var bar = document.getElementById("bar");
  var meta = document.getElementById("meta");
  var done = document.getElementById("done");
  var source = null;
  var result = null;
  var themeZip = null;
  var packZip = null;

  if (localStorage.getItem("siteforge-theme") === "light") document.documentElement.classList.add("light");
  document.getElementById("theme").addEventListener("click", function () {
    var light = document.documentElement.classList.toggle("light");
    localStorage.setItem("siteforge-theme", light ? "light" : "dark");
  });

  document.querySelectorAll(".tab").forEach(function (tab) {
    tab.addEventListener("click", function () {
      document.querySelectorAll(".tab").forEach(function (node) { node.classList.remove("on"); });
      tab.classList.add("on");
      var zip = tab.getAttribute("data-tab") === "zip";
      urlForm.hidden = zip;
      zipForm.hidden = !zip;
    });
  });

  urlForm.addEventListener("submit", function (event) {
    event.preventDefault();
    var raw = document.getElementById("url").value.trim();
    var pageUrl;
    try { pageUrl = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw); }
    catch (error) { return fail("Enter a valid website URL."); }
    if (pageUrl.protocol !== "http:" && pageUrl.protocol !== "https:") return fail("Only HTTP and HTTPS URLs are supported.");
    analyzeUrl(pageUrl.href);
  });

  document.getElementById("zip").addEventListener("change", function (event) {
    var file = event.target.files && event.target.files[0];
    if (file) analyzeZip(file);
  });

  document.getElementById("themeName").addEventListener("input", function (event) {
    var slug = document.getElementById("themeSlug");
    if (!slug.dataset.touched) slug.value = SiteForge.slugify(event.target.value);
  });
  document.getElementById("themeSlug").addEventListener("input", function (event) {
    event.target.dataset.touched = "1";
  });

  meta.addEventListener("submit", function (event) {
    event.preventDefault();
    generate();
  });
  document.getElementById("htmlZip").addEventListener("click", saveHtmlZip);
  document.getElementById("downloadTheme").addEventListener("click", function () {
    if (themeZip) download(themeZip, result.filename);
  });
  document.getElementById("downloadPack").addEventListener("click", function () {
    if (packZip) download(packZip, result.slug + "-" + result.version + "-package.zip");
  });

  function fail(message) {
    errorBox.hidden = false;
    errorBox.textContent = message;
  }

  function progress(text, percent) {
    work.hidden = false;
    status.textContent = text;
    bar.style.width = percent + "%";
  }

  var siteConfig = window.SITE_SAVE_CONFIG && typeof window.SITE_SAVE_CONFIG === "object" ? window.SITE_SAVE_CONFIG : {};
  var turnstileBox = document.getElementById("turnstile");
  var turnstileLoad = null, turnstileWidget = null, sessionReady = false, sessionPending = null;
  function needsSession() { return !!(siteConfig.session && siteConfig.turnstileSiteKey); }
  function loadTurnstile() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (!turnstileLoad) turnstileLoad = new Promise(function (resolve, reject) {
      window.siteForgeTurnstileReady = function () { resolve(window.turnstile); };
      var script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=siteForgeTurnstileReady";
      script.async = true;
      script.onerror = function () { turnstileLoad = null; reject(new Error("Human verification could not be loaded.")); };
      document.head.appendChild(script);
    });
    return turnstileLoad;
  }
  function openSession(force) {
    if (!needsSession() || (sessionReady && !force)) return Promise.resolve();
    if (sessionPending) return sessionPending;
    sessionPending = loadTurnstile().then(function (turnstile) {
      turnstileBox.hidden = false;
      return new Promise(function (resolve, reject) {
        var verify = function (token) {
          fetch("/api/session", { method: "POST", credentials: "same-origin",
            headers: { "content-type": "application/json" }, body: JSON.stringify({ token: token }) })
            .then(function (response) {
              return response.json().catch(function () { return null; }).then(function (body) {
                if (!response.ok) throw new Error((body && body.detail) || "Could not start a secure capture session.");
                sessionReady = true; turnstileBox.hidden = true; resolve();
              });
            }).catch(reject);
        };
        var options = { sitekey: siteConfig.turnstileSiteKey, action: "scan", execution: "execute",
          appearance: "interaction-only", callback: verify,
          "before-interactive-callback": function () { turnstileBox.scrollIntoView({ block: "center", behavior: "smooth" }); },
          "error-callback": function () { reject(new Error("Human verification failed.")); } };
        if (turnstileWidget == null) turnstileWidget = turnstile.render(turnstileBox, options);
        else turnstile.reset(turnstileWidget);
        turnstile.execute(turnstileWidget);
      });
    }).finally(function () { sessionPending = null; });
    return sessionPending;
  }
  function proxyRequest(url, kind, retried) {
    return openSession(!!retried).then(function () {
      return fetch("/api/proxy?url=" + encodeURIComponent(url), {
        credentials: "same-origin", headers: { "x-mirror-kind": kind }
      });
    }).then(function (response) {
      if (response.status === 401 && needsSession() && !retried) {
        sessionReady = false; return proxyRequest(url, kind, true);
      }
      return response;
    });
  }
  function fetchProxy(url, kind) {
    return proxyRequest(url, kind, false).then(function (response) {
      if (!response.ok) return response.json().catch(function () { return null; }).then(function (body) {
        throw new Error((body && body.detail) || "The capture proxy rejected this request (HTTP " + response.status + ").");
      });
      var upstreamStatus = Number(response.headers.get("x-upstream-status") || 200);
      var contentType = response.headers.get("x-upstream-type") || "";
      var finalUrl = response.headers.get("x-final-url") || url;
      if (upstreamStatus >= 400) throw new Error("The website returned HTTP " + upstreamStatus + ".");
      return response.arrayBuffer().then(function (buffer) {
        return { status: upstreamStatus, contentType: contentType, finalUrl: finalUrl, buffer: buffer };
      });
    });
  }

  function analyzeUrl(pageUrl) {
    errorBox.hidden = true; done.hidden = true; meta.hidden = false;
    progress("Fetching website page", 15);
    fetchProxy(pageUrl, "page").then(function (payload) {
      if (!/html|xhtml/i.test(payload.contentType)) throw new Error("The URL did not return an HTML page.");
      return collectRemote(new TextDecoder().decode(payload.buffer), payload.finalUrl || pageUrl);
    }).then(showSource).catch(function (error) { fail(error.message || "Could not analyze the website."); });
  }

  function collectRemote(html, pageUrl) {
    var doc = new DOMParser().parseFromString(html, "text/html");
    var urls = [];
    var seen = {};
    function add(raw) {
      if (!raw || urls.length >= 30) return;
      try {
        var abs = new URL(raw, pageUrl).href;
        if (seen[abs] || !/^https?:/i.test(abs)) return;
        seen[abs] = true;
        urls.push(abs);
      } catch (error) { return; }
    }
    doc.querySelectorAll("link[rel='stylesheet'][href], img[src]").forEach(function (node) {
      add(node.getAttribute("href") || node.getAttribute("src"));
    });
    progress("Fetching website assets", 40);
    var css = "";
    var images = [];
    var index = 0;
    function next() {
      var item = urls[index++];
      if (!item) return Promise.resolve({ html: html, pageUrl: pageUrl, css: css, images: images, doc: doc });
      return fetchProxy(item, "asset").then(function (payload) {
        var type = payload.contentType || "", buffer = payload.buffer;
        if (!buffer.byteLength || buffer.byteLength > 1500000) return;
        if (/text\/css/i.test(type)) css += "\n" + new TextDecoder().decode(buffer);
        else if (/^image\//i.test(type) || /svg/i.test(type)) images.push({ url: item, name: payload.finalUrl || item, contentType: type, bytes: buffer });
      })
        .catch(function () {})
        .then(function () {
          progress("Fetching website assets", 40 + Math.round((index / urls.length) * 40));
          return next();
        });
    }
    return next();
  }

  function analyzeZip(file) {
    errorBox.hidden = true;
    done.hidden = true;
    meta.hidden = false;
    progress("Reading ZIP archive", 20);
    if (file.size > 20 * 1024 * 1024) return fail("The ZIP archive exceeds the 20 MB limit.");
    JSZip.loadAsync(file).then(function (zip) {
      var htmlName = Object.keys(zip.files).find(function (name) { return /(^|\/)index\.html?$/i.test(name); });
      if (!htmlName) throw new Error("The archive does not contain index.html.");
      var root = htmlName.split("/").slice(0, -1).join("/");
      return zip.file(htmlName).async("string").then(function (html) {
        var css = "";
        var images = [];
        var names = Object.keys(zip.files).filter(function (name) {
          if (zip.files[name].dir || name.indexOf("..") !== -1 || name.startsWith("/")) return false;
          return name.startsWith(root);
        }).slice(0, 80);
        var pending = names.map(function (name) {
          var lower = name.toLowerCase();
          if (/\.css$/.test(lower)) return zip.file(name).async("string").then(function (text) { css += "\n" + text; });
          if (/\.(png|jpe?g|gif|webp|svg)$/.test(lower)) {
            return zip.file(name).async("arraybuffer").then(function (bytes) {
              images.push({ url: name.slice(root.length + (root ? 1 : 0)), name: name, contentType: lower.endsWith("svg") ? "image/svg+xml" : "image/" + lower.split(".").pop(), bytes: bytes });
            });
          }
          return Promise.resolve();
        });
        return Promise.all(pending).then(function () {
          return { html: html, pageUrl: "", css: css, images: images };
        });
      });
    }).then(showSource).catch(function (error) { fail(error.message || "Could not read the ZIP archive."); });
  }

  function showSource(next) {
    source = next;
    var doc = new DOMParser().parseFromString(next.html, "text/html");
    var title = (doc.querySelector("title") && doc.querySelector("title").textContent.trim()) || "Site Theme";
    document.getElementById("themeName").value = title.slice(0, 60);
    document.getElementById("themeSlug").value = SiteForge.slugify(title);
    delete document.getElementById("themeSlug").dataset.touched;
    document.getElementById("themeAuthor").value = "Site Owner";
    document.getElementById("themeDesc").value = "Block theme converted from " + (next.pageUrl || "an uploaded HTML snapshot") + ".";
    var colors = SiteForge.prefixCss(next.css);
    var swatches = document.getElementById("swatches");
    swatches.innerHTML = "";
    (next.css.match(/#[0-9a-fA-F]{6}\b/g) || []).slice(0, 6).forEach(function (color) {
      var chip = document.createElement("i");
      chip.style.background = color;
      chip.title = color;
      swatches.appendChild(chip);
    });
    progress("Review the details, then generate the theme. CSS rules: " + (colors.css ? "detected" : "limited"), 100);
  }

  function themeInput() {
    return {
      name: document.getElementById("themeName").value,
      slug: document.getElementById("themeSlug").value,
      version: document.getElementById("themeVersion").value,
      author: document.getElementById("themeAuthor").value,
      authorUrl: document.getElementById("authorUrl").value,
      themeUrl: document.getElementById("themeUrl").value,
      description: document.getElementById("themeDesc").value,
      primary: document.getElementById("primary").value,
      secondary: document.getElementById("secondary").value,
      mode: (meta.querySelector("input[name=mode]:checked") || {}).value
    };
  }

  function generate() {
    if (!source) return fail("Load or upload a website first.");
    progress("Compiling WordPress theme", 80);
    var doc = new DOMParser().parseFromString(source.html, "text/html");
    Promise.resolve(SiteForge.compileTheme(doc, {
      pageUrl: source.pageUrl,
      css: source.css,
      images: source.images,
      theme: themeInput()
    })).then(function (compiled) {
      return SiteForge.screenshotPng().then(function (png) {
        if (png) compiled.files.push({ path: compiled.slug + "/screenshot.png", bytes: png });
        result = compiled;
        return zipTheme(compiled);
      });
    }).then(function (zips) {
      themeZip = zips.theme;
      packZip = zips.pack;
      meta.hidden = true;
      done.hidden = false;
      document.getElementById("doneTitle").textContent = result.files[0] ? themeInput().name : "Theme generated";
      var mapped = result.report.mapped;
      document.getElementById("doneDetail").textContent = mapped.heading + " headings · " + mapped.paragraph + " paragraphs · " + mapped.image + " images · " + mapped.customHtml + " custom HTML blocks. Visual fidelity has not been measured.";
      var list = document.getElementById("checks");
      list.innerHTML = "";
      result.report.checks.forEach(function (check) {
        var item = document.createElement("li");
        item.textContent = (check.pass ? "Passed" : "Needs review") + " — " + check.id + (check.note ? " (" + check.note + ")" : "");
        list.appendChild(item);
      });
      progress("Complete", 100);
    }).catch(function (error) { fail(error.message || "Could not generate the theme."); });
  }

  function zipTheme(compiled) {
    var theme = new JSZip();
    compiled.files.forEach(function (file) { theme.file(file.path, file.text != null ? file.text : file.bytes); });
    var pack = new JSZip();
    return theme.generateAsync({ type: "blob" }).then(function (blob) {
      pack.file(compiled.filename, blob);
      pack.file("website-content.json", JSON.stringify(compiled.content, null, 2));
      pack.file("website-content.xml", compiled.wxr);
      pack.file("design-system.json", JSON.stringify(compiled.design, null, 2));
      pack.file("conversion-report.json", JSON.stringify(compiled.report, null, 2));
      pack.file("README.txt", compiled.readme);
      return pack.generateAsync({ type: "blob" }).then(function (packBlob) {
        return { theme: blob, pack: packBlob };
      });
    });
  }

  function saveHtmlZip() {
    if (!source || typeof JSZip !== "function") return;
    var zip = new JSZip();
    zip.file("index.html", source.html);
    zip.file("css/source.css", source.css || "/* no stylesheet captured */\n");
    (source.images || []).forEach(function (image, index) {
      zip.file("images/" + (index + 1) + "-" + String(image.name || "image").split("/").pop(), image.bytes);
    });
    zip.generateAsync({ type: "blob" }).then(function (blob) { download(blob, "website.html.zip"); });
  }

  function download(blob, filename) {
    var href = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(href); }, 15000);
  }
})();
