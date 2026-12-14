/* WpTheme: turns a SiteMirror result (the downloaded home page and its files) into a classic WordPress theme:
 * style.css, functions.php (enqueued CSS/JS), header.php, index.php, footer.php and assets/.
 * Scraped markup never runs as PHP: every "<?" in it is escaped before any PHP of ours is added.
 * Pure string work, so it runs in the page and in Node tests alike. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WpTheme = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const THEME_URI = '<?php echo esc_url( get_template_directory_uri() ); ?>/assets/';
  const ASSET = /^(?:css|js|images|fonts|media|data)\/[^\s"'()<>]+$/;
  const OFFLINE = /^js\/(?:offline-shim\.js|offline-map\.js|offline-data\/)/;
  const PAGE = /^(?!\/\/)(?![a-z][a-z0-9+.-]*:)([^?#]*?)\.html?([?#].*)?$/i;

  // --- Fields ---
  const oneLine = v => !/[\r\n]/.test(v) && !v.includes('*/');
  function httpUri(v) {
    if (!v) return true;
    if (!/^https?:\/\/\S+$/i.test(v) || v.includes('*/')) return false;
    try { new URL(v); return true; } catch (e) { return false; }
  }
  function validate(fields) {
    const f = fields || {}, errors = {};
    const s = k => String(f[k] == null ? '' : f[k]).trim();
    const name = s('name'), author = s('author'), description = String(f.description == null ? '' : f.description).trim();
    if (!name || name.length > 60 || !oneLine(name)) errors.name = 'থিমের নাম ১-৬০ অক্ষর · Theme name: 1-60 characters, one line';
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(String(f.slug || ''))) errors.slug = 'স্লাগ: ছোট হাতের অক্ষর, সংখ্যা, ড্যাশ · Slug: a-z, 0-9 and dashes, starting with a letter, max 40';
    if (!/^\d+\.\d+\.\d+$/.test(s('version'))) errors.version = 'ভার্সন যেমন 1.0.0 · Version like 1.0.0';
    if (!author || author.length > 80 || !oneLine(author)) errors.author = 'লেখকের নাম ১-৮০ অক্ষর · Author: 1-80 characters';
    if (!httpUri(s('authorUri'))) errors.authorUri = 'খালি বা http(s) লিংক · Author URI: empty or an http(s) link';
    if (!httpUri(s('themeUri'))) errors.themeUri = 'খালি বা http(s) লিংক · Theme URI: empty or an http(s) link';
    if (description.length > 300 || !oneLine(description)) errors.description = 'বর্ণনা এক লাইনে ৩০০ অক্ষরের মধ্যে · Description: up to 300 characters on one line';
    return { ok: Object.keys(errors).length === 0, errors };
  }

  // --- Helpers ---
  function text(d) {
    if (typeof d === 'string') return d;
    if (!d) return '';
    return new TextDecoder().decode(d instanceof Uint8Array ? d : new Uint8Array(d.buffer || d));
  }
  const phpq = s => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  function attr(tag, name) {
    const m = new RegExp('\\s' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'>]+))', 'i').exec(tag);
    return m ? (m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]) : null;
  }
  function classicScript(attrs) {
    const type = (attr(attrs, 'type') || '').trim().toLowerCase();
    return (!type || /^(?:text|application)\/(?:x-)?(?:java|ecma)script$/.test(type)) && !/\snomodule\b/i.test(attrs);
  }
  function resolve(base, ref) {
    const parts = base.split('/').slice(0, -1);
    for (const seg of ref.split('/')) {
      if (seg === '..') { if (!parts.length) return null; parts.pop(); } else if (seg && seg !== '.') parts.push(seg);
    }
    return parts.join('/');
  }
  // End index of the element that opens at `start`, counting nested tags of the same name; -1 if never closed.
  function elementEnd(s, tag, start) {
    const re = new RegExp('<(/?)' + tag + '(?=[\\s>/])[^>]*>', 'gi');
    re.lastIndex = start;
    let depth = 0, m;
    while ((m = re.exec(s))) {
      if (m[1]) { depth--; if (depth === 0) return m.index + m[0].length; } else depth++;
    }
    return -1;
  }

  function build(result, fields) {
    const check = validate(fields);
    if (!check.ok) throw new Error('Invalid theme fields: ' + Object.keys(check.errors).join(', '));
    const slug = fields.slug, fn = slug.replace(/-/g, '_');
    const files = (result && result.files) || [];
    const byPath = new Map(files.map(f => [f.path, f]));
    const index = byPath.get('index.html');
    if (!index) throw new Error('index.html is missing from the download');
    const used = new Set();
    const known = p => {
      if (byPath.has(p)) return p;
      try { const d = decodeURIComponent(p); return byPath.has(d) ? d : p; } catch (e) { return p; }
    };

    function asset(raw) {
      const v = String(raw).trim(), clean = v.replace(/[?#].*$/, '');
      if (!ASSET.test(clean) || OFFLINE.test(clean)) return null;
      used.add(known(clean));
      return THEME_URI + v;
    }
    function page(raw) {
      const m = PAGE.exec(String(raw).trim());
      if (!m) return null;
      let p = m[1].replace(/^\.\//, '');
      if (p.startsWith('/') || p.includes('..') || /[^\w\-./%~]/.test(p)) return null;
      p = p.replace(/(^|\/)index$/, '$1');
      const path = '/' + (p ? p.replace(/\/?$/, '/') : '');
      return "<?php echo esc_url( home_url( '" + phpq(path) + "' ) ); ?>" + (m[2] || '');
    }
    const cssUrls = s => s.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (m, q, u) => {
      const r = asset(u);
      return r ? 'url(' + q + r + q + ')' : m;
    });
    function rewriteTag(tag) {
      return tag.replace(/(\s)([\w:.-]+)(\s*=\s*)(?:"([^"]*)"|'([^']*)')/g, (m, sp, name, eq, dq, sq) => {
        const q = dq != null ? '"' : "'", v = dq != null ? dq : sq, n = name.toLowerCase();
        if (n.startsWith('data-was-')) return '';
        let out = null;
        if (/srcset$/.test(n)) {
          let hit = false;
          const mapped = v.split(',').map(part => {
            const mm = /^(\s*)(\S+)([\s\S]*)$/.exec(part);
            const r = mm && asset(mm[2]);
            if (!r) return part;
            hit = true;
            return mm[1] + r + mm[3];
          });
          if (hit) out = mapped.join(',');
        } else if (n === 'style') {
          const r = cssUrls(v);
          if (r !== v) out = r;
        } else {
          out = asset(v);
          if (!out && n === 'href') out = page(v);
        }
        return out == null ? m : sp + name + eq + q + out + q;
      });
    }
    const rewriteMarkup = s => s.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)|(<script\b[^>]*>)([\s\S]*?)(<\/script\s*>)|<[a-zA-Z][^>]*>/gi,
      (m, so, sc, se, jo, jc, je) => (so ? rewriteTag(so) + cssUrls(sc) + se : jo ? rewriteTag(jo) + jc + je : rewriteTag(m)));

    // 1. Neutralise scraped PHP, drop the offline-only helpers.
    const html = text(index.data).replace(/<\?/g, '&lt;?')
      .replace(/<script\b[^>]*\ssrc\s*=\s*["']js\/offline-(?:shim\.js|map\.js|data\/[^"']*)["'][^>]*>\s*<\/script\s*>\s*/gi, '');
    const htmlM = /<html\b([^>]*)>/i.exec(html);
    const headM = /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i.exec(html);
    const bodyM = /<body\b([^>]*)>([\s\S]*?)(?:<\/body\s*>[\s\S]*)?$/i.exec(html);

    // 2. Head: stylesheets and classic scripts become enqueued assets; wp_head() takes the place of the first one.
    const styles = [], scripts = [], MARK = '\u0000wp_head\u0000';
    let marked = false;
    const place = () => (marked ? '' : ((marked = true), MARK));
    let head = (headM ? headM[1] : '')
      .replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>\s*/gi, '')
      .replace(/<meta\b[^>]*\scharset\s*=[^>]*>\s*/gi, '')
      .replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-type[^>]*>\s*/gi, '')
      .replace(/<link\b[^>]*>\s*|<script\b([^>]*)>([\s\S]*?)<\/script\s*>\s*/gi, (m, sa) => {
        if (sa === undefined) {
          const rel = (attr(m, 'rel') || '').toLowerCase().split(/\s+/), href = (attr(m, 'href') || '').trim();
          if (!rel.includes('stylesheet') || !ASSET.test(href) || OFFLINE.test(href)) return m;
          if (!styles.some(s => s.path === href)) styles.push({ path: href, media: attr(m, 'media') || 'all' });
          used.add(known(href));
          return place();
        }
        const src = (attr(sa, 'src') || '').trim();
        if (!src || !ASSET.test(src) || !classicScript(sa)) return m;
        if (!scripts.some(s => s.path === src)) scripts.push({ path: src, footer: false });
        used.add(known(src));
        return place();
      });
    head = rewriteMarkup(head).trim();
    head = marked ? head.replace(MARK, '<?php wp_head(); ?>\n') : (head ? head + '\n' : '') + '<?php wp_head(); ?>';

    // 3. Body: classic local scripts go to the footer queue; inline scripts after the first one run after wp_footer().
    const after = [];
    let queued = false;
    let body = (bodyM ? bodyM[2] : '').replace(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>\s*/gi, (m, sa) => {
      const src = (attr(sa, 'src') || '').trim();
      if (src && ASSET.test(src) && classicScript(sa)) {
        if (!scripts.some(s => s.path === src)) scripts.push({ path: src, footer: true });
        used.add(known(src));
        queued = true;
        return '';
      }
      if (!src && queued) { after.push(m.trim()); return ''; }
      return m;
    });
    body = rewriteMarkup(body);

    // 4. Split: header.php ends after the first <header> (else <nav>); footer.php starts at the last top-level <footer>.
    let cut = 0;
    for (const tag of ['header', 'nav']) {
      const m = new RegExp('<' + tag + '(?=[\\s>/])', 'i').exec(body);
      const end = m ? elementEnd(body, tag, m.index) : -1;
      if (end > 0) { cut = end; break; }
    }
    let foot = -1, pos = cut;
    for (;;) {
      const re = /<footer(?=[\s>/])/gi;
      re.lastIndex = pos;
      const m = re.exec(body);
      if (!m) break;
      foot = m.index;
      const end = elementEnd(body, 'footer', m.index);
      if (end < 0) break;
      pos = end;
    }
    if (foot < 0) foot = body.length;

    // 5. Documents.
    const htmlAttrs = (htmlM ? htmlM[1] : '').replace(/\s(?:lang|dir|xml:lang|xmlns)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    const rawBodyAttrs = bodyM ? bodyM[1] : '';
    const bodyClass = attr(rawBodyAttrs, 'class');
    const bodyAttrs = rewriteTag(rawBodyAttrs.replace(/\sclass\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/i, '')).replace(/\s+$/, '');
    const join = parts => parts.filter(Boolean).join('\n') + '\n'; // documents: drop empty parts
    const block = parts => parts.filter(v => v != null).join('\n') + '\n'; // code: keep blank lines
    const header = join([
      '<!DOCTYPE html>',
      '<html <?php language_attributes(); ?>' + htmlAttrs.replace(/\s+$/, '') + '>',
      '<head>',
      '<meta charset="<?php bloginfo( \'charset\' ); ?>">',
      head,
      '</head>',
      '<body <?php body_class(' + (bodyClass && bodyClass.trim() ? " '" + phpq(bodyClass.trim()) + "' " : '') + '); ?>' + bodyAttrs + '>',
      '<?php wp_body_open(); ?>',
      body.slice(0, cut).trim()
    ]);
    const main = join(['<?php get_header(); ?>', body.slice(cut, foot).trim(), '<?php get_footer(); ?>']);
    const footer = join([body.slice(foot).trim(), '<?php wp_footer(); ?>', after.join('\n'), '</body>', '</html>']);

    const enqueue = [];
    styles.forEach((s, i) => enqueue.push('\twp_enqueue_style( \'' + slug + '-style-' + (i + 1) + '\', get_template_directory_uri() . \'/assets/' + phpq(s.path) +
      '\', ' + (i ? 'array( \'' + slug + '-style-' + i + '\' )' : 'array()') + ', $ver, \'' + phpq(s.media) + '\' );'));
    scripts.forEach((s, i) => enqueue.push('\twp_enqueue_script( \'' + slug + '-script-' + (i + 1) + '\', get_template_directory_uri() . \'/assets/' + phpq(s.path) +
      '\', ' + (i ? 'array( \'' + slug + '-script-' + i + '\' )' : 'array()') + ', $ver, ' + (s.footer ? 'true' : 'false') + ' );'));
    const functions = block([
      '<?php',
      '/**',
      ' * Theme setup and assets for the ' + slug + ' theme.',
      ' * Generated by the Website Downloader (save.pincodeit.com).',
      ' *',
      ' * @package ' + slug,
      ' */',
      '',
      "if ( ! defined( 'ABSPATH' ) ) {",
      '\texit;',
      '}',
      '',
      'function ' + fn + '_setup() {',
      "\tadd_theme_support( 'title-tag' );",
      "\tadd_theme_support( 'post-thumbnails' );",
      "\tadd_theme_support( 'html5', array( 'search-form', 'comment-form', 'comment-list', 'gallery', 'caption', 'style', 'script' ) );",
      '}',
      "add_action( 'after_setup_theme', '" + fn + "_setup' );",
      '',
      'function ' + fn + '_assets() {',
      "\t$ver = wp_get_theme()->get( 'Version' );",
      ...enqueue,
      '}',
      "add_action( 'wp_enqueue_scripts', '" + fn + "_assets' );"
    ]);
    const clean = v => String(v == null ? '' : v).trim().replace(/\*\//g, '* /');
    let source = '';
    try { source = new URL(result.report.source).host; } catch (e) { /* no source */ }
    const style = block([
      '/*',
      'Theme Name: ' + clean(fields.name),
      fields.themeUri ? 'Theme URI: ' + clean(fields.themeUri) : null,
      'Author: ' + clean(fields.author),
      fields.authorUri ? 'Author URI: ' + clean(fields.authorUri) : null,
      'Description: ' + (clean(fields.description) || 'Classic theme converted from ' + clean(source || 'a website')),
      'Version: ' + clean(fields.version),
      'Requires at least: 5.2',
      'Requires PHP: 7.4',
      'Text Domain: ' + slug,
      '*/',
      '',
      '/* The site styles live in assets/css and load through functions.php. */'
    ]);

    // 6. Assets: everything the home page references, plus what those stylesheets pull in.
    const queue = [...used], seen = new Set();
    while (queue.length) {
      const p = queue.shift();
      if (seen.has(p)) continue;
      seen.add(p);
      const f = byPath.get(p);
      if (!f || !/\.css$/i.test(p)) continue;
      for (const m of text(f.data).matchAll(/url\(\s*(["']?)([^"')]+)\1\s*\)|@import\s+(["'])([^"']+)\3/gi)) {
        const ref = (m[2] || m[4] || '').trim().replace(/[?#].*$/, '');
        if (!ref || /^(?:[a-z][a-z0-9+.-]*:|\/\/|\/)/i.test(ref)) continue;
        const next = resolve(p, ref);
        if (next) queue.push(known(next));
      }
    }
    const out = [
      { path: slug + '/style.css', data: style },
      { path: slug + '/functions.php', data: functions },
      { path: slug + '/header.php', data: header },
      { path: slug + '/index.php', data: main },
      { path: slug + '/footer.php', data: footer }
    ];
    for (const p of seen) {
      const f = byPath.get(p);
      if (f && !OFFLINE.test(p) && ASSET.test(p)) out.push({ path: slug + '/assets/' + p, data: f.data });
    }
    return out;
  }

  return { validate, build };
});
