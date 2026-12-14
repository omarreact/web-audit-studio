"""Convert an HTML page into "forexgreylabel/element" block markup, the way the master theme stores it.

Every HTML element becomes one Element block:
  void  <img>, <input> ...            no content
  raw   <svg>, <select>, <textarea>, empty elements: inner HTML kept as it is
  text  elements holding only text and inline elements: inner HTML edited as rich text
  box   everything else: child blocks
Whitespace between elements is kept in "ws" (before an element) and "end" (before a box's closing tag), collapsed
to "\n" or " ". Text runs are collapsed to single spaces.
"""
import json
import re
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit

VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'}
RAW = {'svg', 'select', 'textarea', 'script', 'style', 'math', 'video', 'audio', 'iframe', 'canvas', 'picture', 'template', 'noscript', 'object'}
INLINE = {'a', 'span', 'strong', 'b', 'em', 'i', 'small', 'br', 'sup', 'sub', 'code', 'mark', 'abbr', 'time', 'u', 's',
          'del', 'ins', 'q', 'cite', 'kbd', 'var', 'dfn', 'bdi', 'bdo', 'wbr', 'data'}
WS_RE = re.compile(r'[ \t\n\r\f]+')
URL_ATTRS = ('href', 'src', 'srcset', 'action', 'poster', 'data-src', 'data-srcset', 'data-href', 'data-bg', 'xlink:href')


class Node:
    __slots__ = ('tag', 'attrs', 'children', 's0', 's1', 'e0', 'e1', 'parent')

    def __init__(self, tag, attrs, s0, s1, parent):
        self.tag, self.attrs, self.children, self.parent = tag, attrs, [], parent
        self.s0, self.s1, self.e0, self.e1 = s0, s1, s1, s1


class Text:
    __slots__ = ('s0', 's1', 'parent')

    def __init__(self, s0, s1, parent):
        self.s0, self.s1, self.parent = s0, s1, parent


class _Parser(HTMLParser):
    def __init__(self, src):
        super().__init__(convert_charrefs=False)
        self.src = src
        self.lines = [0]
        for m in re.finditer('\n', src):
            self.lines.append(m.end())
        self.root = Node('#root', [], 0, 0, None)
        self.cur = self.root
        self.raw_depth = 0  # inside <svg>/<math>: keep self-closing children and case

    def off(self):
        ln, col = self.getpos()
        return self.lines[ln - 1] + col

    def fix_case(self, attrs):
        """html.parser lowercases attribute names; SVG needs viewBox etc. as written."""
        import html.parser as hp
        raw = self.get_starttag_text()
        k = hp.tagfind_tolerant.match(raw, 1).end()
        by = {}
        while k < len(raw):
            m = hp.attrfind_tolerant.match(raw, k)
            if not m or m.end() == k:
                break
            n = m.group(1)
            if n:
                by.setdefault(n.lower(), n)
            k = m.end()
        return [(by.get(a, a), v) for a, v in attrs]

    def handle_starttag(self, tag, attrs):
        s0 = self.off()
        s1 = s0 + len(self.get_starttag_text())
        attrs = self.fix_case(attrs)
        n = Node(tag, attrs, s0, s1, self.cur)
        self.cur.children.append(n)
        if tag not in VOID:
            self.cur = n

    def handle_startendtag(self, tag, attrs):
        s0 = self.off()
        s1 = s0 + len(self.get_starttag_text())
        attrs = self.fix_case(attrs)
        n = Node(tag, attrs, s0, s1, self.cur)
        n.e0 = n.e1 = s1
        n.tag = tag
        self.cur.children.append(n)

    def handle_endtag(self, tag):
        s0 = self.off()
        e1 = self.src.index('>', s0) + 1
        n = self.cur
        while n is not self.root and n.tag != tag:
            n = n.parent
        if n is self.root:
            return  # stray end tag
        # close everything up to n
        c = self.cur
        while c is not n:
            c.e0 = c.e1 = s0
            c = c.parent
        n.e0, n.e1 = s0, e1
        self.cur = n.parent

    def _text(self, s0, s1):
        if s1 <= s0:
            return
        kids = self.cur.children
        if kids and isinstance(kids[-1], Text) and kids[-1].s1 == s0:
            kids[-1].s1 = s1
        else:
            kids.append(Text(s0, s1, self.cur))

    def handle_data(self, data):
        s0 = self.off()
        self._text(s0, s0 + len(data))

    def handle_entityref(self, name):
        s0 = self.off()
        self._text(s0, self.src.index(';', s0) + 1 if self.src.startswith('&' + name + ';', s0) else s0 + len(name) + 1)

    def handle_charref(self, name):
        s0 = self.off()
        self._text(s0, self.src.index(';', s0) + 1 if self.src.startswith('&#' + name + ';', s0) else s0 + len(name) + 2)

    def handle_comment(self, data):
        pass  # comments are dropped

    def handle_decl(self, decl):
        pass


def parse(src):
    p = _Parser(src)
    p.feed(src)
    p.close()
    return p.root


def find_all(node, pred):
    out = []
    for c in getattr(node, 'children', []):
        if isinstance(c, Node):
            if pred(c):
                out.append(c)
            out.extend(find_all(c, pred))
    return out


def attr(node, name, default=None):
    for k, v in node.attrs:
        if k == name:
            return v
    return default


def wp_json(obj):
    """serialize_block_attributes() of WordPress."""
    s = json.dumps(obj, ensure_ascii=False, separators=(',', ':'))
    s = s.replace('\u2028', '\\u2028').replace('\u2029', '\\u2029')
    s = s.replace('--', '\\u002d\\u002d').replace('<', '\\u003c').replace('>', '\\u003e').replace('&', '\\u0026')
    s = s.replace('\\"', '\\u0022')
    return s


def collapse_ws(s):
    return '\n' if '\n' in s or '\r' in s else ' '


class Converter:
    """page_url: absolute URL of the page on the HTML site, e.g. https://site.test/about-us/.
    url_fn(abs_url) -> replacement string or None (leave as written)."""

    def __init__(self, src, page_url, url_fn, inline=INLINE, raw=RAW, text_fn=None):
        self.src, self.page_url, self.url_fn = src, page_url, url_fn
        self.inline, self.raw = inline, raw
        self.text_fn = text_fn or (lambda s: s)

    # --- URLs -------------------------------------------------------------------------------------------------
    def url(self, value):
        v = value.strip() if value else value
        if not v or v.startswith('#') or re.match(r'^(mailto|tel|javascript|data|sms|whatsapp):', v, re.I):
            return value
        r = self.url_fn(urljoin(self.page_url, v), v)
        return value if r is None else r

    def srcset(self, value):
        parts = []
        for item in value.split(','):
            item = item.strip()
            if not item:
                continue
            bits = item.split(None, 1)
            bits[0] = self.url(bits[0])
            parts.append(' '.join(bits))
        return ', '.join(parts)

    def attr_value(self, name, value):
        if value is None:
            return ''
        n = name.lower()
        if n in ('srcset', 'data-srcset', 'imagesrcset'):
            return self.srcset(value)
        if n in URL_ATTRS:
            return self.url(value)
        if n == 'style' and 'url(' in value:
            return re.sub(r'url\((["\']?)([^)"\']+)\1\)', lambda m: 'url(' + m.group(1) + self.url(m.group(2)) + m.group(1) + ')', value)
        return value

    def rewrite_markup(self, html):
        """Rewrite URLs inside a piece of raw HTML source."""
        def fix(m):
            name, q, val = m.group(1), m.group(2), m.group(3)
            n = name.lower()
            if n in ('srcset', 'data-srcset'):
                new = self.srcset(val)
            elif n == 'style':
                new = self.attr_value('style', val)
            else:
                new = self.url(val)
            return m.group(0)[:m.start(3) - m.start(0)] + new + q
        return re.sub(r'(?<=\s)(href|src|srcset|action|poster|data-src|data-srcset|data-href|data-bg|xlink:href|style)\s*=\s*(["\'])(.*?)\2',
                      fix, html, flags=re.I | re.S)

    # --- classification ---------------------------------------------------------------------------------------
    def is_inline_only(self, node):
        for c in node.children:
            if isinstance(c, Node):
                if c.tag not in self.inline:
                    return False
                if not self.is_inline_only(c):
                    return False
        return True

    def kind(self, node):
        if node.tag in VOID:
            return 'void'
        if node.tag in self.raw:
            return 'raw'
        if not node.children:
            return 'raw'
        if all(isinstance(c, Text) for c in node.children) and not self.src[node.s1:node.e0].strip():
            return 'raw'
        if self.is_inline_only(node):
            return 'text'
        return 'box'

    def inner(self, node):
        return self.src[node.s1:node.e0]

    # --- output ------------------------------------------------------------------------------------------------
    def attrs_obj(self, node):
        out = {}
        for k, v in node.attrs:
            out[k] = self.attr_value(k, v)
        return out

    def block(self, node, ws=''):
        kind = self.kind(node)
        a = {}
        if node.tag != 'p':
            a['tag'] = node.tag
        if kind != 'text':
            a['kind'] = kind
        attrs = self.attrs_obj(node)
        if attrs:
            a['attrs'] = attrs
        if kind == 'box':
            children, end = self.children(node)
            if ws:
                a['ws'] = ws
            if end:
                a['end'] = end
            return '<!-- wp:forexgreylabel/element ' + wp_json(a) + ' -->' + ''.join(children) + '<!-- /wp:forexgreylabel/element -->'
        if kind in ('text', 'raw'):
            html = self.inner(node)
            if kind == 'text' or node.tag not in ('textarea', 'pre', 'script', 'style'):
                html = WS_RE.sub(' ', html)
            html = self.text_fn(self.rewrite_markup(html))
            if html:
                a['html'] = html
        if ws:
            a['ws'] = ws
        return '<!-- wp:forexgreylabel/element ' + wp_json(a) + ' /-->'

    def text_block(self, s, ws=''):
        a = {'tag': '', 'html': self.text_fn(self.rewrite_markup(WS_RE.sub(' ', s)))}
        return '<!-- wp:forexgreylabel/element ' + wp_json(a) + ' /-->'

    def children(self, node, sep=''):
        """Blocks for the children of a box, and the whitespace before its closing tag."""
        out, ws = [], ''
        for c in node.children:
            if isinstance(c, Text):
                s = self.src[c.s0:c.s1]
                if not s.strip():
                    ws = collapse_ws(s)
                    continue
                out.append(self.text_block(s))
                ws = ''
                continue
            out.append(self.block(c, ws))
            ws = ''
        return out, ws

    def top(self, nodes):
        """Top-level blocks (e.g. the children of <main>), separated by blank lines like the editor does."""
        out = []
        for c in nodes:
            if isinstance(c, Text):
                s = self.src[c.s0:c.s1]
                if s.strip():
                    out.append(self.text_block(s))
                continue
            out.append(self.block(c))
        return '\n\n'.join(out)
