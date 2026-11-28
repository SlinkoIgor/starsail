#!/usr/bin/env python3
"""Freeze the curated Sun gallery: NASA Image and Video Library and Commons.

Russian titles and descriptions come from media-sun-curation.json. Publisher
captions, credits, licences, asset URLs and HTTP checks are fetched here and
kept in media-sun.json. Pixels and videos stay on the publishers' servers.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import html
import json
from pathlib import Path
import re
import ssl
import time
from urllib.parse import quote, urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'data-tools/sky-sources'
AGENT = 'ParusAtlas/1.0 (educational astronomy catalogue enrichment)'
NASA_SEARCH = 'https://images-api.nasa.gov/search?nasa_id='
NASA_ASSET = 'https://images-api.nasa.gov/asset/'
NASA_DETAILS = 'https://images.nasa.gov/details/'
NASA_RIGHTS = 'https://www.nasa.gov/nasa-brand-center/images-and-media/'
COMMONS = 'https://commons.wikimedia.org/w/api.php'


def context():
    result = ssl.create_default_context()
    if not result.get_ca_certs() and Path('/etc/ssl/cert.pem').is_file():
        result.load_verify_locations('/etc/ssl/cert.pem')
    return result


SSL = context()


def get(url, method='GET'):
    for attempt in range(6):
        try:
            request = Request(url, method=method, headers={'User-Agent': AGENT})
            with urlopen(request, timeout=60, context=SSL) as response:
                body = b'' if method == 'HEAD' else response.read()
                return response.status, response.headers, body
        except Exception as error:
            if attempt == 5:
                raise
            print('Retry:', url[:90], type(error).__name__, flush=True)
            time.sleep(3 * (attempt + 1))


def get_json(url):
    return json.loads(get(url)[2])


def plain(value):
    text = re.sub(r'<[^>]+>', ' ', value or '')
    return re.sub(r'\s+', ' ', html.unescape(text)).strip()


def strip_query(url):
    u = urlsplit(url)
    return urlunsplit((u.scheme, u.netloc, u.path, '', ''))


def stated_credit(caption):
    match = re.search(r'Credit:\s*\(?([^()\n]+?)\)?(?:\s{2,}|\s+(?:To |NASA image use|For more|$))', caption)
    return match[1].strip(' .') if match else ''


def nasa_record(item):
    meta = get_json(NASA_SEARCH + quote(item['nasa']))['collection']['items'][0]['data'][0]
    assets = [a['href'].replace('http://', 'https://', 1)
              for a in get_json(NASA_ASSET + quote(item['nasa']))['collection']['items']]
    pick = lambda suffix: next(a for a in assets if a.endswith('~' + suffix))
    caption = plain(meta.get('description'))
    people = meta.get('photographer') or meta.get('secondary_creator')
    credit = stated_credit(caption) or 'NASA/' + meta['center'] + (' · ' + people if people else '')
    result = dict(url=pick(item['asset']), source=NASA_DETAILS + quote(item['nasa']),
                  credit=credit, rights='Public domain · NASA',
                  archive=NASA_RIGHTS, archiveLabel='NASA · правила использования',
                  identification=dict(method='NASA Image and Video Library record curated for the Sun',
                                      nasaId=item['nasa'], sourceTitle=meta['title'].strip(),
                                      center=meta['center'], created=meta['date_created'],
                                      caption=caption,
                                      recordSha256=hashlib.sha256(json.dumps(meta, sort_keys=True).encode()).hexdigest()))
    if item.get('poster'):
        result['poster'] = pick(item['poster'])
    return result


def commons_record(item):
    params = dict(action='query', format='json', titles='File:' + item['commons'],
                  prop='imageinfo|videoinfo', iiprop='url|extmetadata|size|mime',
                  iiurlwidth=1280, viprop='derivatives')
    page = next(iter(get_json(COMMONS + '?' + urlencode(params))['query']['pages'].values()))
    info = page['imageinfo'][0]
    meta = info['extmetadata']
    field = lambda name: plain(meta.get(name, {}).get('value', ''))
    assert field('LicenseShortName') and field('Artist'), item['commons']
    if item.get('format') == 'video':
        url = next(d['src'] for d in page['videoinfo'][0]['derivatives'] if d['src'].endswith('.' + item['derivative']))
        poster = strip_query(info['thumburl'])
    else:
        url, poster = strip_query(info.get('thumburl') or info['url']), None
    result = dict(url=url, source=info['descriptionurl'], credit=field('Artist'),
                  rights=field('LicenseShortName'), licenseUrl=meta.get('LicenseUrl', {}).get('value', ''),
                  archive=info['descriptionurl'], archiveLabel='Wikimedia Commons',
                  identification=dict(method='Wikimedia Commons file curated for the Sun',
                                      commonsFile='File:' + item['commons'], sourceTitle=field('ObjectName'),
                                      caption=field('ImageDescription'), credit=field('Credit'),
                                      date=field('DateTimeOriginal'), width=info['width'], height=info['height']))
    if poster:
        result['poster'] = poster
    return result


def check(url):
    status, headers, _ = get(url, 'HEAD')
    return dict(status=status, contentType=headers.get('Content-Type', ''),
                bytes=int(headers.get('Content-Length') or 0))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=SRC / 'media-sun.json')
    args = parser.parse_args()
    curation = json.loads((SRC / 'media-sun-curation.json').read_text())
    records = []
    for item in curation['records']:
        fetched = nasa_record(item) if item.get('nasa') else commons_record(item)
        record = dict(id=item['id'], objects=[curation['object']], title=item['title'],
                      instrument=item['instrument'], band=item['band'], date=item['date'],
                      mediaType=item['mediaType'], description=item['description'])
        if item.get('format') == 'video':
            record['format'] = 'video'
        record.update(fetched)
        checks = dict(asset=check(record['url']))
        if record.get('poster'):
            checks['poster'] = check(record['poster'])
        expected = 'video/' if record.get('format') == 'video' else 'image/'
        assert checks['asset']['status'] == 200 and checks['asset']['contentType'].startswith(expected), (record['id'], checks)
        assert 'poster' not in checks or checks['poster']['contentType'].startswith('image/'), record['id']
        record['availability'] = dict(checked=datetime.now(timezone.utc).date().isoformat(), **checks)
        records.append(record)
        print(record['id'], checks['asset']['contentType'], round(checks['asset']['bytes'] / 1e6, 2), 'MB', flush=True)
    result = dict(version=1, object=curation['object'], curation='media-sun-curation.json', records=records)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(len(records), 'Sun media records')


if __name__ == '__main__':
    main()
