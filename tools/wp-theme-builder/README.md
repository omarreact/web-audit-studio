# WordPress theme builder (ForexGreyLabel master pattern)

Builds a WordPress block theme from a website's HTML that looks exactly like the site, edge to edge, following the
pattern of the master theme `forexgreylabel` (v2.1.0):

- Every HTML element becomes one `<slug>/element` block (void / raw / text / box), so each element can be selected and
  edited in the editor.
- The theme writes **no CSS of its own**: it loads the site's own stylesheets, and `inc/no-wp-css.php` switches off
  WordPress's front-end CSS. `inc/structure.php` removes the wrapper elements WordPress adds around template parts
  and post content, so the DOM is the site's DOM.
- `inc/setup.php` is a one-click importer that creates every page from `inc/pages.json` (with the `%%HOME%%`,
  `%%THEME%%` and `%%YEAR%%` placeholders).
- The header, footer and 404 page are patterns. Menu "current page" states are applied per page by `assets/js/wp.js`.
- The editor gets copies of the stylesheets in `assets/editor/`, with CSS layers removed and positioning made
  `!important` so the editor's own styles cannot break the layout. These copies are never loaded on the site.

## Use

```
python3 -I build_theme.py sites/<site>.py <master theme dir> <out dir>
```

`<master theme dir>` is the unzipped master theme (`forexgreylabel/`). Each `sites/*.py` file describes one site:
where its HTML is, its pages and titles, the main element, the header/footer regions, its scripts and stylesheets.
The source paths can be overridden with environment variables (`SITE_ROOT`, `KICK_REPO`/`KICK_OUT`,
`FTT_REPO`/`FTT_OUT`).

| Site | Repository | Config | Theme slug | Pages |
|---|---|---|---|---|
| mt4-six.vercel.app | omarreact/mt4 | `sites/mt4.py` (+ `mt4_forms.php`) | `mt4greylabel` | 58 |
| mt5wl.vercel.app | omarreact/mt5whitelabel.net | `sites/mt5wl.py` | `mt5wl` | 48 |
| grey-label-forex-net.vercel.app | omarreact/Fexiva | `sites/fexiva.py` | `greylabelforex` | 58 |
| mt4-grey-label-kickgent-next.vercel.app | omarreact/mt4-grey-label-kickgent-next | `sites/kick.py` (+ `kick_site.js`) | `mt4greylabel-kickgent` | 13 |
| forex-trade-technology-omar.vercel.app | omarreact/Forex-Trade-Technology-Omar | `sites/ftt.py` (+ `ftt_site.js`, `ftt_forms.php`) | `forex-trade-technology` | 14 |

The two Next.js sites are built from their static export (`next build` with `output: 'export'`): the theme uses the
HTML Next.js renders on the server, and `*_site.js` does in plain JavaScript what the React components do in the
browser (menus, sliders, carousels, filters, forms).

## Test

`test/deploy.sh <name> <theme dir> <port> <slug>` makes a fresh WordPress (SQLite, `php -S`), activates the theme
and runs the importer (`WP_TEST_DIR` must hold a WordPress checkout in `core/` and the sqlite-database-integration
plugin in `sqlite/`). Then, with the HTML site served on another port:

- `node test/compare.js <html base> <wp base> <routes.json> <out>`: DOM snapshot and full-page screenshot per page;
  `python3 test/domdiff.py <out>` and `python3 test/compare_px.py <out>` report the differences.
- `node test/interact_*.js`: the same clicks and keys on both sites, compared.
- `node test/editor.js <wp base> <path> <png>`: opens the page in the block editor; reports invalid blocks.
