"""Check built HTML links, fragments, images and shared assets without a server."""

import argparse
from html.parser import HTMLParser
import json
from pathlib import Path
import shutil
from urllib.parse import unquote, urlsplit
from site_paths import BASE, output_path, source_paths

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = urlsplit(BASE)


class Page(HTMLParser):
    def __init__(self, path):
        super().__init__()
        self.ids = set()
        self.duplicate_ids = set()
        self.links = []
        self.page_links = set()
        self.is_redirect = False
        self.canonical = None
        self.news_dates = []
        self.home_news_image = None
        self.home_news_text = []
        self._in_home_news = False
        self.feed(path.read_text())

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'meta' and attrs.get('http-equiv', '').lower() == 'refresh':
            self.is_redirect = True
        if tag == 'meta' and attrs.get('property') == 'og:image' and attrs.get('content'):
            self.links.append(attrs['content'])
        if tag == 'link' and attrs.get('rel') == 'canonical':
            self.canonical = attrs.get('href')
        if tag == 'a' and attrs.get('href'):
            self.page_links.add(attrs['href'])
        if tag == 'a' and 'gateway-card' in attrs.get('class', '').split() and attrs.get('href') == 'news/':
            self._in_home_news = True
        if self._in_home_news and tag == 'img' and 'gateway-bg' in attrs.get('class', '').split():
            self.home_news_image = attrs.get('data-image-original', attrs.get('src'))
        if tag == 'time' and attrs.get('datetime'):
            self.news_dates.append(attrs['datetime'])
        if attrs.get('id'):
            if attrs['id'] in self.ids:
                self.duplicate_ids.add(attrs['id'])
            self.ids.add(attrs['id'])
        self.links.extend(attrs[key] for key in ('href', 'src', 'poster', 'data-map-src') if attrs.get(key))
        if attrs.get('srcset'):
            self.links.extend(entry.strip().split()[0] for entry in attrs['srcset'].split(','))

    def handle_data(self, text):
        if self._in_home_news:
            self.home_news_text.append(text)

    def handle_endtag(self, tag):
        if tag == 'a':
            self._in_home_news = False


def local_target(root, path, parts):
    """Resolve deployed URLs under the project base, ignoring external sites and sibling projects."""
    value = unquote(parts.path)
    if parts.scheme or parts.netloc:
        if parts.netloc.lower() != PUBLIC.netloc or not value.startswith(PUBLIC.path):
            return None
    if value.startswith(PUBLIC.path):
        return (root / value[len(PUBLIC.path):]).resolve()
    return (path.parent / value).resolve() if value else path


def checked_files(root):
    sources = source_paths()
    outputs = {output_path(src) for src in sources}
    expected = outputs | set(sources) | {'404.html', 'demos/world-weather/index.html', 'demos/world-weather/embed/index.html'}
    missing = sorted(name for name in expected if not (root / name).is_file())
    if missing:
        raise SystemExit('\n'.join(f'Missing built page: {name}' for name in missing))
    pages = {root / name: Page(root / name) for name in sorted(expected)}
    files = set(pages)
    errors = []
    references = 0
    # Runtime downloads must be available even when their HTML links change.
    for name in ('.nojekyll', 'assets/stats/busuanzi-daily.json', 'demos/world-weather/land.geojson',
                 'assets/lab-publications.bib', 'assets/all-publications.bib', 'assets/selected-publications.bib'):
        if (root / name).is_file():
            files.add(root / name)
        else:
            errors.append(f'Missing runtime file: {name}')
    for path, page in pages.items():
        name = path.relative_to(root).as_posix()
        if name in outputs or name in sources:
            if page.is_redirect != (name not in outputs):
                errors.append(f'{name}: unexpected or missing legacy redirect')
            if page.canonical != BASE + output_path(name).removesuffix('index.html'):
                errors.append(f'{name}: canonical URL must use its clean directory path')
        for anchor in sorted(page.duplicate_ids):
            errors.append(f'{name}: duplicate id: {anchor}')
        for link in page.links:
            parts = urlsplit(link)
            target = local_target(root, path, parts)
            if target is None:
                continue
            references += 1
            if not target.is_relative_to(root):
                errors.append(f'{name}: path outside site: {link}')
                continue
            directory = target.is_dir()
            if link in page.page_links and (parts.path.endswith('.html') or (directory and not parts.path.endswith('/'))):
                errors.append(f'{name}: navigation must use clean URLs: {link}')
            if directory:
                target /= 'index.html'
            files.add(target)
            if not target.is_file():
                errors.append(f'{name}: missing file: {link}')
            elif parts.fragment and target in pages and unquote(parts.fragment) not in pages[target].ids:
                errors.append(f'{name}: missing anchor: {link}')
    posts = json.loads((ROOT / 'assets/blog.json').read_text())['posts']
    expected_dates = sorted((post['date'] for post in posts), reverse=True)
    if pages[root / output_path('news/index.html')].news_dates != expected_dates:
        errors.append('news/index.html: news must appear newest first by date')
    if posts:
        newest = max(posts, key=lambda post: post['date'])
        home = pages[root / 'index.html']
        home_text = ' '.join(''.join(home.home_news_text).split())
        if home.home_news_image != newest.get('image') or ' '.join(newest['title'].split()) not in home_text:
            errors.append('index.html: homepage News must show the newest dated news, including its title and cover')
    if errors:
        raise SystemExit('\n'.join(errors))
    print(f'Checked {len(pages)} pages and {references} local references; all links, anchors and assets exist.')
    return files


def stage_site(root, files, destination):
    """Publish only the validated pages and dependencies into a fresh directory."""
    destination.mkdir(parents=True, exist_ok=False)
    for source in files:
        target = destination / source.relative_to(root)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
    size = sum(path.stat().st_size for path in files)
    print(f'Staged {len(files)} files ({size / 1_000_000:.1f} MB) for GitHub Pages.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', nargs='?', type=Path, default=ROOT, help='Built site or staged Pages directory')
    parser.add_argument('--stage', type=Path, help='Copy the verified site to a new directory for deployment')
    args = parser.parse_args()
    root = args.directory.resolve()
    files = checked_files(root)
    if args.stage:
        stage_site(root, files, args.stage)
