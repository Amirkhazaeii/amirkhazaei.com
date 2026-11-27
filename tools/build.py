"""Generate one page per project from data/site.json, and version-stamp every page.

    python tools/build.py

Writes projects/<slug>/index.html for every project (with its own title, description and
preview image for search engines and link previews) and removes pages for projects that
are no longer listed. The page content itself is rendered in the browser by
assets/js/project.js.

It also stamps a short content hash onto the stylesheet and scripts of every page
(site.css?v=1a2b3c4d5e) and writes an import map that sends every module import to the same
stamped URL. GitHub Pages lets browsers reuse any file for 10 minutes. With the stamp, a
changed file gets a new URL, so reloading a page always gets the CSS and JS that match it.
The pages themselves are not stamped: another page opened in the last 10 minutes keeps its
old version until it is reloaded too (or the 10 minutes pass).

Re-run it before pushing whenever you change site.css or any file in assets/js, change a
project's title, tagline, cover or slug (they are written into the project pages for search
engines and link previews), or add or remove a project. Other site.json edits do not need it.
"""
import hashlib
import html
import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE_URL = "https://amirkhazaei.com/"

TEMPLATE = """<!doctype html>
<html lang="en" data-base="../../" data-slug="{slug}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>{title} · Amir Khazaei</title>
  <meta name="description" content="{desc}">
  <meta property="og:title" content="{title}">
  <meta property="og:description" content="{desc}">
  <meta property="og:type" content="article">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{image}">
    <link rel="canonical" href="{url}">
  <link rel="icon" href="../../assets/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Roboto+Flex:opsz,wdth,wght@8..144,25..151,100..1000&family=Roboto+Mono:wght@400;500;700&family=Roboto:wght@700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="../../assets/css/site.css">
  <script type="importmap">{{ "imports": {{ "three": "https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js", "three/addons/": "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/" }} }}</script>
</head>
<body>

<nav class="nav" aria-label="Main">
  <div class="wrap">
    <a class="brand" href="../../">Amir Khazaei</a>
    <ul>
      <li><a href="../../publications.html">Publications</a></li>
      <li><a href="../../about.html">About</a></li>
    </ul>
  </div>
</nav>

<main id="app">
  <noscript><div class="wrap page-head"><h1>{title}</h1><p class="lead">{desc}</p></div></noscript>
</main>

<footer>
  <div class="wrap">
    <span>© <span class="year">2026</span> Amir Khazaei · Texas A&amp;M University</span>
    <span class="links"><a href="../../">Home</a><a href="../../publications.html">Publications</a><a href="mailto:amirkhazaei@tamu.edu">Email</a></span>
  </div>
</footer>

<script type="module" src="../../assets/js/project.js"></script>
</body>
</html>
"""


def versions():
    """Content hash of the stylesheet and of every script, keyed by path from the site root.
    Line endings are normalised so a Windows checkout and GitHub give the same hash."""
    files = ["assets/css/site.css"] + sorted(f"assets/js/{p.name}" for p in (ROOT / "assets" / "js").glob("*.js"))
    return {f: hashlib.sha256((ROOT / f).read_bytes().replace(b"\r\n", b"\n")).hexdigest()[:10] for f in files}


ASSET_REF = re.compile(r'((?:href|src)=")((?:\.\./)*)(assets/(?:css|js)/[\w.-]+\.(?:css|js))(?:\?v=[0-9a-f]*)?"')
IMPORT_MAP = re.compile(r'<script type="importmap">(.*?)</script>', re.S)
STYLESHEET = re.compile(r'[ \t]*<link rel="stylesheet" href="[^"]*assets/css/site\.css[^"]*">\r?\n')


def stamp(page, base, ver, name):
    """Put ?v=<hash> on the page's stylesheet and script tags, and map every import of a site
    module to that same stamped URL, so each module loads once, at its current version."""
    page = ASSET_REF.sub(lambda m: f'{m[1]}{m[2]}{m[3]}?v={ver[m[3]]}"' if m[3] in ver else m[0], page)
    nl = "\r\n" if "\r\n" in page else "\n"
    found = IMPORT_MAP.search(page)
    imports = json.loads(found[1])["imports"] if found else {}
    imports = {k: v for k, v in imports.items() if "assets/js/" not in k}  # drop old stamps
    prefix = base or "./"
    for f, h in ver.items():
        if f.endswith(".js"):
            imports[prefix + f] = f"{prefix}{f}?v={h}"
    lines = ("," + nl).join(f"    {json.dumps(k)}: {json.dumps(v)}" for k, v in imports.items())
    tag = f'<script type="importmap">{{ "imports": {{{nl}{lines}{nl}  }} }}</script>'
    if found:
        return page[:found.start()] + tag + page[found.end():]
    link = STYLESHEET.search(page)  # an import map must come before any module script
    if not link:
        raise SystemExit(f'{name}: no import map, and no <link rel="stylesheet" href=".../site.css"> line to put one after')
    return page[:link.end()] + "  " + tag + nl + page[link.end():]


def main():
    ver = versions()
    for path in sorted(ROOT.glob("*.html")):  # hand-written pages, stamped in place
        name = path.name
        with open(path, encoding="utf-8", newline="") as f:
            old = f.read()
        new = stamp(old, "", ver, name)
        if new != old:
            with open(path, "w", encoding="utf-8", newline="") as f:
                f.write(new)
            print(f"{name} (stamped)")

    site = json.loads((ROOT / "data" / "site.json").read_text(encoding="utf-8"))
    out = ROOT / "projects"
    out.mkdir(exist_ok=True)
    slugs = set()
    for p in site["projects"]:
        slug = p["slug"]
        slugs.add(slug)
        url = f"{SITE_URL}projects/{slug}/"
        page = TEMPLATE.format(
            slug=html.escape(slug),
            title=html.escape(p["title"]),
            desc=html.escape(p.get("tagline", "")),
            url=url,
            image=SITE_URL + p.get("cover", "assets/img/og.jpg"),
        )
        page = stamp(page, "../../", ver, f"projects/{slug}/index.html")
        (out / slug).mkdir(exist_ok=True)
        (out / slug / "index.html").write_text(page, encoding="utf-8")
        print(f"projects/{slug}/index.html")
    for d in out.iterdir():
        if d.is_dir() and d.name not in slugs:
            shutil.rmtree(d)
            print(f"removed projects/{d.name}/")
    for f in out.glob("*.html"):
        f.unlink()
        print(f"removed projects/{f.name}")


if __name__ == "__main__":
    main()
