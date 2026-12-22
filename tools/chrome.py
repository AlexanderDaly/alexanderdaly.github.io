#!/usr/bin/env python3
"""Keep the shared header, footer and status bar identical on every page.

This site has no build step: every page is complete, hand-editable HTML that
GitHub Pages serves as it is. The only repeated parts are the blocks between
the `<!-- chrome:NAME -->` and `<!-- /chrome:NAME -->` comments. To change the
navigation, the footer or the status bar, edit the templates below, then run

    python3 tools/chrome.py

and commit the pages it rewrites. Each page keeps its own status-bar text, and
the highlighted nav item comes from `data-nav` on its <body>.
"""
import html
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
NAV = [('/work.html', 'Work', 'work'), ('/projects.html', 'Experiments', 'lab'),
       ('/blog.html', 'Writing', 'writing'), ('/about.html', 'About', 'about')]


def header(nav, url):
    links = ''
    for i, (href, label, key) in enumerate(NAV):
        current = ''
        if key == nav:
            current = ' aria-current="%s"' % ('page' if url == href else 'true')
        links += '<a href="%s"%s><i>0%d</i>%s</a>' % (href, current, i + 1, label)
    return '''<a class="skip-link" href="#main">Skip to content</a>
<header class="site-head">
<a class="brand" href="/" aria-label="Alexander Daly, home"><span class="brand-mark" aria-hidden="true">ad.</span><span class="brand-name">Alexander Daly</span></a>
<nav class="site-nav" aria-label="Main">%s</nav>
<div class="head-tools"><a class="head-fly" href="/universe.html"%s>Fly the universe</a><a class="head-x" href="https://x.com/0xHondo" target="_blank" rel="noopener noreferrer">@0xHondo</a><button class="menu-btn" type="button" aria-expanded="false" aria-controls="site-menu">Menu</button></div>
</header>
''' % (links, ' aria-current="page"' if nav == 'universe' else '')


FOOTER = '''<footer class="site-foot">
<div class="wrap">
<div class="foot-grid">
<div><p class="foot-lede">Simple rules. Complex <em>possibilities.</em></p><p class="foot-note" style="margin-top:18px">Plain HTML, CSS and JavaScript. No frameworks, no trackers, no build step.</p></div>
<div><h2>Site</h2><ul><li><a href="/work.html">Work</a></li><li><a href="/projects.html">Experiments</a></li><li><a href="/blog.html">Writing</a></li><li><a href="/about.html">About</a></li><li><a href="/universe.html">The universe</a></li><li><a href="/feed.xml">RSS feed</a></li></ul></div>
<div><h2>Elsewhere</h2><ul><li><a href="https://x.com/0xHondo" target="_blank" rel="noopener noreferrer">X / @0xHondo</a></li><li><a href="https://github.com/AlexanderDaly" target="_blank" rel="noopener noreferrer">GitHub</a></li></ul></div>
<div><h2>This universe</h2><button class="foot-seed" type="button" data-reroll title="Reroll the universe"><span data-seed-label>loading</span><span class="ico-roll" aria-hidden="true"></span></button><p class="foot-note">Every drawing on this site grows from that seed. Reroll it, or <button class="text-btn" type="button" data-copy-universe>copy a link</button> that rebuilds this exact one.</p></div>
</div>
<span class="foot-word" aria-hidden="true">Alexander Daly</span>
</div>
<div class="foot-base-wrap"><div class="wrap"><div class="foot-base"><span>&copy; 2026 Alexander Daly</span><span>Systems. Simulations. Worlds.</span><span>Press <kbd>~</kbd> for the console</span></div></div></div>
</footer>
'''


def statusbar(text):
    return '''<div class="statusbar" role="group" aria-label="Site status">
<i class="sb-progress" aria-hidden="true"></i>
<button class="sb-seed" type="button" data-reroll title="Reroll the universe"><span class="dot"></span>Universe <b data-seed-label>loading</b><span class="ico-roll" aria-hidden="true"></span></button>
<span class="sb-info"><span id="sb-info">%s</span></span>
<span class="sb-pos" id="sb-pos" aria-hidden="true">X 0000 · Y 00000</span>
<button class="sb-console" type="button" data-console aria-expanded="false" aria-controls="site-console" title="Open the console"><span class="sb-key" aria-hidden="true">~</span>Console</button>
</div>
''' % text


def block(name, body):
    return '<!-- chrome:%s -->\n%s<!-- /chrome:%s -->\n' % (name, body, name)


def swap(text, name, body):
    pattern = re.compile(r'<!-- chrome:%s -->\n.*?<!-- /chrome:%s -->\n' % (name, name), re.S)
    return pattern.sub(lambda _: block(name, body), text, count=1)


def restamp(text, url):
    nav = re.search(r'<body[^>]*\bdata-nav="([^"]*)"', text)
    status = re.search(r'<span id="sb-info">(.*?)</span>', text, re.S)
    text = swap(text, 'header', header(nav.group(1) if nav else '', url))
    text = swap(text, 'footer', FOOTER)
    text = swap(text, 'statusbar', statusbar(status.group(1) if status else html.escape('Field notes / vol. 2026')))
    return text


def pages():
    found = sorted(ROOT.glob('*.html')) + sorted(ROOT.glob('posts/*.html')) + sorted(ROOT.glob('work/*.html'))
    return [page for page in found if '<!-- chrome:header -->' in page.read_text(encoding='utf-8')]


def main():
    changed = 0
    for page in pages():
        rel = page.relative_to(ROOT).as_posix()
        url = '/' if rel == 'index.html' else '/' + rel
        before = page.read_text(encoding='utf-8')
        after = restamp(before, url)
        if after != before:
            page.write_text(after, encoding='utf-8')
            changed += 1
            print('updated', rel)
    print('%d page(s) checked, %d updated' % (len(pages()), changed))
    return 0


if __name__ == '__main__':
    sys.exit(main())
