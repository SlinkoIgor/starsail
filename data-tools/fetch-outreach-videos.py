#!/usr/bin/env python3
"""Freeze ESA/Hubble, ESA/Webb and ESO video metadata; MP4s stay on their CDNs.

Only videos whose "About the Object" names a target, shorter than the duration
limit, with a browser-playable MP4 rendition, are kept. Episodes, trailers and
talks are excluded. The offline build-sky-videos.py applies the same
primary-target review as the photo archives; no sky-position joins.
"""
import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import hashlib
import html
import json
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SITES = {
    'esahubble': dict(origin='https://esahubble.org', videos='/videos/', page='/videos/page/{}/',
                      cdn='https://cdn.esahubble.org/archives/videos/', label='ESA/Hubble',
                      rights='https://esahubble.org/copyright/'),
    'esawebb': dict(origin='https://esawebb.org', videos='/videos/', page='/videos/page/{}/',
                    cdn='https://cdn.esawebb.org/archives/videos/', label='ESA/Webb',
                    rights='https://esawebb.org/copyright/'),
    'eso': dict(origin='https://www.eso.org', videos='/public/videos/', page='/public/videos/list/{}/',
                cdn='https://cdn.eso.org/videos/', label='ESO',
                rights='https://www.eso.org/public/outreach/copyright/'),
}
RENDITIONS = ['medium_podcast', 'hd_1080p25_screen', 'hd_and_apple']
MAX_SECONDS = 300
NOT_OBJECT_VIDEO = re.compile(
    r'\b(?:hubblecast|esocast|webbcast|episode|trailer|teaser|interview|press conference|'
    r'behind the scenes|light bites|chile chill|q ?& ?a|webinar|lecture|talk|documentary|'
    r'full ?dome|fulldome|planetarium show|making of|vr|360°?|music video|b-roll|broll|'
    r'launch|rocket|telescope (?:dome|construction)|construction|at work|news|'
    r'timelapse of (?:the )?(?:vlt|alma|elt|observatory|site))\b', re.I)


def clean(value):
    value = re.sub(r'<(?:script|style)\b[^>]*>.*?</(?:script|style)>', '', value, flags=re.S | re.I)
    return re.sub(r'\s+', ' ', html.unescape(re.sub('<[^>]+>', ' ', value))).strip()


def seconds(text):
    parts = dict((unit, int(n)) for n, unit in re.findall(r'(\d+)\s*([hms])\b', text or ''))
    return parts.get('h', 0) * 3600 + parts.get('m', 0) * 60 + parts.get('s', 0) if parts else None


def kind_of(title, caption, categories=()):
    text = title + ' ' + '. '.join(caption.split('. ', 2)[:2])
    tags = ' '.join(categories)
    if re.search(r"artist(?:'s|’s)?\s+(?:impression|animation|illustration|concept|view)", text, re.I):
        return 'diagram', 'artist'
    if re.search(r'\bsimulat|\bmodel(?:led|ling)?\b|\b3d\b|three-dimensional|\bfly(?:ing)?[- ]?(?:through|over|by|around)\b|'
                 r'\bflight\b|visualis|visualiz', text, re.I):
        return 'reconstruction', 'model'
    if re.search(r'\banimation\b|\banimated movie\b|\billustrat', text, re.I):
        return 'diagram', 'artist'
    if re.search(r'\banimations?\b|artist', tags, re.I):
        return 'diagram', 'artist'
    if re.search(r'simulation|visuali[sz]ation|fly-?through', tags, re.I):
        return 'reconstruction', 'model'
    if re.search(r'\bzoom', title, re.I) or re.search(r'\bzooms?\b', tags, re.I):
        return 'observation', 'zoom'
    if re.search(r'\bpan(?:ning|s)?\b|\bpanorama\b|close[- ]up|\bcloser? look\b|\bexploring\b|\bdeep dive\b|\btour of\b|\bhighlights from\b', title, re.I) or \
            re.search(r'\bpans?\b', tags, re.I):
        return 'observation', 'pan'
    if re.search(r'time[- ]?lapse|\bover \d+ years\b|\bchanges?\b|\bmovie\b', title, re.I):
        return 'observation', 'timelapse'
    if re.search(r'cross[- ]?fade|comparison|compared|\bversus\b|\bvs\.?\b|\bfade\b', title, re.I):
        return 'composite', 'compare'
    return None, None


def subjects_of(type_text, categories):
    text = ' '.join([type_text, *categories])
    result = []
    if re.search(r'Solar System|Planet\b|Comet|Asteroid|Moon\b|Earth\b|Exoplanet', type_text):
        return None
    if re.search(r'Black Hole', text):
        result.append('B.3.1.10')
    if re.search(r'Neutron Star|Pulsar|Magnetar', text):
        result.append('B.3.1.9')
    if re.search(r'Nebula|Supernova Remnant|Interstellar Medium', text):
        result.append('B.4')
    if re.search(r'Cluster : Galaxy|Galaxy cluster|Galaxy Clusters', text, re.I):
        result.append('B.5.5.3')
    if re.search(r'Galax|Quasar|Cosmology', text):
        result.append('B.5')
    if re.search(r'Star : Grouping|Star Cluster|Cluster : (?:Open|Globular)|Star Clusters', text, re.I):
        result.append('B.3.6.4')
    if re.search(r'Milky Way : Star|Star\b|Stars\b', text) and 'B.3.6.4' not in result:
        result.append('B.3')
    return list(dict.fromkeys(result))


def release_names(paths):
    names = {}
    for path in paths:
        for photo in json.loads(Path(path).read_text())['records']:
            if photo['publisher'] in SITES and photo['identifiers'] and re.fullmatch(r'[a-z]+\d{4}a', photo['imageId']):
                names[photo['imageId'][:-1]] = photo
    return names


def extract(markup, site, ident, releases=None):
    info = SITES[site]
    fields, cells = {}, {}
    for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>', markup, re.S | re.I):
        parts = re.findall(r'<(th|td)\b([^>]*)>(.*?)</\1>', row, re.S | re.I)
        if len(parts) >= 2 and (parts[0][0].lower() == 'th' or 'class="title"' in parts[0][1]):
            name = clean(parts[0][2]).rstrip(':')
            fields[name], cells[name] = clean(parts[1][2]), parts[1][2]
    title_match = re.search(r'<h1\b[^>]*>(.*?)</h1>', markup, re.S | re.I)
    credit_match = re.search(r'<div\b[^>]*class="credit"[^>]*>(.*?)</div>', markup, re.S | re.I)
    if not title_match or fields.get('Id') != ident:
        return None, 'incomplete-metadata'
    title = clean(title_match[1])
    credit = clean(credit_match[1]) if credit_match else ''
    end = credit_match.start() if credit_match else len(markup)
    section = re.split(r'</script\s*>', markup[title_match.end():end], flags=re.I)[-1]
    caption = clean(re.split(r'<strong>\s*Credit:', section, flags=re.I)[0])
    caption = re.sub(r'\s*More information\b.*$', '', caption)
    if NOT_OBJECT_VIDEO.search(title):
        return None, 'not-object-video'
    duration = seconds(fields.get('Duration'))
    if duration is None:
        return None, 'unknown-duration'
    if duration > MAX_SECONDS:
        return None, 'too-long'
    names = [clean(n) for n in re.findall(r'<a\b[^>]*>(.*?)</a>', cells.get('Name', ''), re.S | re.I)]
    names = list(dict.fromkeys(names or [n.strip() for n in fields.get('Name', '').split(',') if n.strip()]))
    categories = [clean(n) for n in re.findall(r'<a\b[^>]*>(.*?)</a>', cells.get('Category', ''), re.S | re.I)]
    subjects = subjects_of(fields.get('Type', ''), categories)
    related = [clean(n) for n in re.findall(r'<a\b[^>]*>(.*?)</a>', cells.get('Related releases', ''), re.S | re.I)]
    borrowed = None
    if not names:
        photos = [releases[r] for r in related if releases and r in releases]
        if len(photos) != 1:
            return None, 'no-object-name'
        borrowed = photos[0]
        names, subjects = list(borrowed['identifiers']), list(borrowed['subjects']) or subjects
    if subjects is None:
        return None, 'solar-system-outside-target-catalogue'
    if not subjects:
        return None, 'unclassified-target'
    media_type, style = kind_of(title, caption, categories)
    if not media_type:
        return None, 'unclassified-video'
    if not credit or not caption:
        return None, 'missing-credit-caption'
    urls = dict.fromkeys(re.findall(re.escape(info['cdn']) + r'([a-z0-9_]+)/' + re.escape(ident) + r'\.(mp4|m4v)', markup))
    rendition = next(((r, ext) for r in RENDITIONS for (name, ext) in urls if name == r), None)
    poster = info['cdn'] + 'videoframe/' + ident + '.jpg'
    if not rendition or poster not in markup:
        return None, 'no-browser-rendition'
    url = info['cdn'] + rendition[0] + '/' + ident + '.' + rendition[1]
    released = fields.get('Release date', '')
    try:
        date = datetime.strptime(released, '%d %B %Y, %H:%M').date().isoformat()
    except ValueError:
        date = released or 'дата не указана'
    source = info['origin'] + info['videos'] + ident + '/'
    return dict(id='video-' + site + '-' + ident, publisher=site, videoId=ident, identifiers=names,
                subjects=subjects, title=title, archiveTitle=title, style=style, mediaType=media_type,
                durationSeconds=duration, date=date, url=url, poster=poster, source=source,
                credit=credit, rights='CC BY 4.0', creditUrl=info['rights'], archive=source,
                archiveLabel=info['label'], sourceCaption=caption, sourceType=fields.get('Type', ''),
                sourceCategories=categories,
                relatedReleases=related,
                identification=dict(method=(info['label'] + ' About the Object names and type' if not borrowed else
                                            'AVM names of related release photograph ' + borrowed['id']) +
                                    '; primary-target review, no sky-proximity join',
                                    pageSha256=hashlib.sha256(markup.encode()).hexdigest())), None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path(tempfile.gettempdir()) / 'parus-video-metadata')
    parser.add_argument('--output', type=Path, default=ROOT / 'data-tools/sky-sources/media-videos.json')
    args = parser.parse_args()

    def fetch(url, path):
        if not path.exists():
            data = subprocess.run(['curl', '-fLsS', '--connect-timeout', '10', '--max-time', '60',
                                   '--retry', '2', '-A', 'ParusAtlas/1.0 (educational astronomy)', url],
                                  capture_output=True, check=True).stdout
            path.write_bytes(data)
        return path.read_text(errors='replace')

    releases = release_names([ROOT / 'data-tools/sky-sources/media-astropix.json', ROOT / 'data-tools/sky-sources/media-webb.json'])
    records, rejected, pages = [], [], []
    for site, info in SITES.items():
        directory = args.cache / site
        (directory / 'pages').mkdir(parents=True, exist_ok=True)
        (directory / 'details').mkdir(parents=True, exist_ok=True)
        first = fetch(info['origin'] + info['videos'], directory / 'pages/001.html')
        total = int(re.search(r'Showing 1 to \d+ of (\d+)', first)[1])
        last = -(-total // 50)
        pattern = re.escape(info['videos']) + r'([a-z0-9_-]+)/"'
        listing = []
        for page in range(1, last + 1):
            relative = info['videos'] if page == 1 else info['page'].format(page)
            markup = fetch(info['origin'] + relative, directory / 'pages' / f'{page:03}.html')
            ids = [i for i in dict.fromkeys(re.findall(r'href="' + pattern, markup))
                   if i not in ('page', 'list', 'feed', 'search', 'viewall', 'archive')]
            pages.append(dict(site=site, url=info['origin'] + relative, count=len(ids),
                              sha256=hashlib.sha256(markup.encode()).hexdigest()))
            listing.extend(ids)
        listing = list(dict.fromkeys(listing))
        print(site, 'listing', len(listing), 'of', total, flush=True)

        def one(ident):
            try:
                markup = fetch(info['origin'] + info['videos'] + ident + '/', directory / 'details' / (ident + '.html'))
            except subprocess.CalledProcessError:
                return ident, None, 'fetch-failed'
            record, reason = extract(markup, site, ident, releases)
            return ident, record, reason

        with ThreadPoolExecutor(max_workers=10) as pool:
            for ident, record, reason in pool.map(one, listing):
                if record:
                    records.append(record)
                else:
                    rejected.append(dict(site=site, videoId=ident, reason=reason))
        print(site, 'accepted', sum(r['publisher'] == site for r in records), flush=True)
    checks_path = args.cache / 'availability.json'
    checks = json.loads(checks_path.read_text()) if checks_path.exists() else {}

    def head(url):
        if url in checks:
            return url, checks[url]
        result = subprocess.run(['curl', '-fLsSI', '--connect-timeout', '8', '--max-time', '30', '--retry', '1', url],
                                capture_output=True)
        headers = result.stdout.decode(errors='replace')
        statuses = re.findall(r'^HTTP/\S+\s+(\d+)', headers, re.M)
        types = re.findall(r'^content-type:\s*([^\r\n]+)', headers, re.I | re.M)
        sizes = re.findall(r'^content-length:\s*(\d+)', headers, re.I | re.M)
        return url, dict(status=int(statuses[-1]) if statuses else 0, contentType=types[-1] if types else '',
                         bytes=int(sizes[-1]) if sizes else 0, checkedAt=datetime.now(timezone.utc).isoformat())

    def sniff(url):
        result = subprocess.run(['curl', '-fLsS', '--connect-timeout', '8', '--max-time', '30', '-r', '0-31', url],
                                capture_output=True)
        return url, result.stdout[4:8] == b'ftyp'

    with ThreadPoolExecutor(max_workers=8) as pool:
        checks.update(pool.map(head, [u for r in records for u in (r['url'], r['poster'])]))
        untyped = [u for u, c in checks.items() if c['status'] == 200 and c['contentType'].startswith('application/octet-stream')
                   and 'mp4Signature' not in c and re.search(r'\.(?:mp4|m4v)$', u)]
        for url, signed in pool.map(sniff, untyped):
            checks[url]['mp4Signature'] = signed
    checks_path.write_text(json.dumps(checks, indent=2) + '\n')
    available = []
    for r in records:
        video, poster = checks[r['url']], checks[r['poster']]
        playable = re.match(r'video/(?:mp4|x-m4v)', video['contentType']) or video.get('mp4Signature')
        if video['status'] == 200 and playable and poster['status'] == 200 and poster['contentType'].startswith('image/'):
            r['availability'] = dict(status=200, contentType=video['contentType'], bytes=video['bytes'], checkedAt=video['checkedAt'], posterStatus=200)
            available.append(r)
        else:
            rejected.append(dict(site=r['publisher'], videoId=r['videoId'], reason='unavailable-asset'))
    result = dict(version=1, sources={k: v['origin'] + v['videos'] for k, v in SITES.items()},
                  maxSeconds=MAX_SECONDS, pages=pages,
                  filterSummary=dict(accepted=len(available), rejected=dict(sorted(Counter(r['reason'] for r in rejected).items()))),
                  rejected=sorted(rejected, key=lambda r: (r['site'], r['videoId'])),
                  records=sorted(available, key=lambda r: r['id']))
    temporary = args.output.with_suffix('.tmp')
    temporary.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    temporary.replace(args.output)
    print(len(available), 'videos;', dict(Counter(r['reason'] for r in rejected)))


if __name__ == '__main__':
    main()
