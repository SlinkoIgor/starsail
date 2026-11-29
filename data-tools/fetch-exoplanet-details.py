#!/usr/bin/env python3
"""Freeze the supplementary sources for exoplanet cards.

1. Discovery year and facility, equilibrium temperature, insolation, density
   and the effective temperature of the host star from the NASA Exoplanet
   Archive PSCompPars table, restricted to the planets of the frozen
   stellar-sources/nasa-pscomppars.csv.gz snapshot.
2. Wikipedia articles of individual planets. Identity comes from the Wikidata
   property P5667 (NASA Exoplanet Archive exoplanet ID) equal to pl_name, never
   from a name search. Russian leads are kept when the Russian article resolves
   to the same Wikidata item and its lead speaks about a planet. The article
   lead image is kept when Wikimedia Commons states a licence and an author.
"""
import argparse
from collections import Counter
import csv
from datetime import datetime, timezone
import gzip
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'data-tools/planet-sources'
BASE = ROOT / 'data-tools/stellar-sources/nasa-pscomppars.csv.gz'
TAP = 'https://exoplanetarchive.ipac.caltech.edu/TAP/sync'
PARAMETERS = ['pl_eqt', 'pl_insol', 'pl_dens', 'st_teff']
QUERY = ('select pl_name,hostname,disc_year,disc_facility,' +
         ','.join(p + suffix for p in PARAMETERS for suffix in ('', 'err1', 'err2', 'lim', '_reflink')) +
         ' from pscomppars order by hostname, pl_name')
WIKIDATA = 'https://query.wikidata.org/sparql'
SPARQL = ('SELECT ?item ?nasa ?ru ?en WHERE { ?item wdt:P5667 ?nasa . '
          'OPTIONAL { ?ruA schema:about ?item ; schema:isPartOf <https://ru.wikipedia.org/> ; schema:name ?ru } '
          'OPTIONAL { ?enA schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?en } '
          'FILTER(BOUND(?ru) || BOUND(?en)) } ORDER BY ?nasa ?item')
COMMONS = 'https://commons.wikimedia.org/w/api.php'


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), ROOT / 'data-tools' / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


stories = load('fetch-object-stories')
wiki_media = load('fetch-wikipedia-media')


def download(url, accept):
    request = urllib.request.Request(url, headers={'User-Agent': stories.AGENT, 'Accept': accept})
    with urllib.request.urlopen(request, timeout=180, context=stories.context()) as response:
        return response.read()


def chunks(values, count):
    for start in range(0, len(values), count):
        yield values[start:start + count]


def archive(names, today):
    url = TAP + '?' + urllib.parse.urlencode(dict(query=QUERY, format='csv'))
    rows = list(csv.DictReader(io.StringIO(download(url, 'text/csv').decode())))
    known = {row['pl_name']: row for row in rows}
    assert len(known) == len(rows) and names <= set(known), sorted(names - set(known))[:10]
    kept = [row for row in rows if row['pl_name'] in names]
    text = io.StringIO()
    writer = csv.DictWriter(text, fieldnames=list(rows[0]), lineterminator='\n')
    writer.writeheader()
    writer.writerows(kept)
    plain = text.getvalue().encode()
    packed = io.BytesIO()
    with gzip.GzipFile(fileobj=packed, mode='wb', mtime=0) as stream:
        stream.write(plain)
    (SRC / 'nasa-pscomppars-extra.csv.gz').write_bytes(packed.getvalue())
    meta = dict(version=1, source=TAP, table='pscomppars', query=QUERY, retrieved=today, rows=len(kept),
                ignoredNewerPlanets=len(rows) - len(kept), sha256=hashlib.sha256(plain).hexdigest(),
                base='data-tools/stellar-sources/nasa-pscomppars.csv.gz',
                baseSha256=hashlib.sha256(gzip.decompress(BASE.read_bytes())).hexdigest())
    (SRC / 'nasa-pscomppars-extra.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2) + '\n')
    print(len(kept), 'archive rows,', meta['ignoredNewerPlanets'], 'newer planets ignored', flush=True)


def identities(names):
    raw = download(WIKIDATA + '?' + urllib.parse.urlencode(dict(query=SPARQL)), 'application/sparql-results+json')
    found, reasons = {}, Counter()
    for row in json.loads(raw)['results']['bindings']:
        name = row['nasa']['value']
        if name not in names:
            reasons['identifier is not a planet of the snapshot'] += 1
            continue
        entry = dict(planet=name, wikidata=row['item']['value'].rsplit('/', 1)[1],
                     english=row.get('en', {}).get('value'), russian=row.get('ru', {}).get('value'))
        if name in found and found[name] != entry:
            found[name] = None
            continue
        found[name] = entry
    reasons['several Wikidata items share one identifier'] = sum(1 for v in found.values() if v is None)
    return {k: v for k, v in found.items() if v}, reasons, hashlib.sha256(raw).hexdigest()


def pages(client, language, titles, size, **params):
    result = {}
    for batch in chunks(sorted(titles), size):
        data = client.query(language, titles='|'.join(batch), **params)['query']
        renamed = {n['to']: n['from'] for n in data.get('normalized', [])}
        for page in data['pages']:
            if not page.get('missing'):
                result[renamed.get(page['title'], page['title'])] = page
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path(tempfile.gettempdir()) / 'parus-exoplanet-details')
    parser.add_argument('--interval', type=float, default=1.1)
    parser.add_argument('--skip-archive', action='store_true')
    parser.add_argument('--skip-wikipedia', action='store_true')
    args = parser.parse_args()
    today = datetime.now(timezone.utc).date().isoformat()
    names = {row['pl_name'] for row in csv.DictReader(io.StringIO(gzip.decompress(BASE.read_bytes()).decode()))}
    if not args.skip_archive:
        archive(names, today)
    if args.skip_wikipedia:
        return
    client = stories.Client(args.cache, args.interval)
    found, reasons, digest = identities(names)
    russian = pages(client, 'ru', {v['russian'] for v in found.values() if v['russian']}, 20,
                    prop='extracts|revisions|pageprops|pageimages', exintro=1, explaintext=1, exlimit=20,
                    rvprop='ids|timestamp', ppprop='wikibase_item', piprop='name', pilicense='free')
    english = pages(client, 'en', {v['english'] for v in found.values() if v['english']}, 50,
                    prop='pageprops|pageimages', ppprop='wikibase_item', piprop='name', pilicense='free')
    records = []
    for name in sorted(found):
        entry, record = found[name], dict(planet=name, wikidata=found[name]['wikidata'])
        ru, en = russian.get(entry['russian']), english.get(entry['english'])
        same = lambda page: page and page.get('pageprops', {}).get('wikibase_item') == entry['wikidata']
        if entry['english'] and same(en):
            record['english'] = entry['english']
        elif entry['english']:
            reasons['English article is not the Wikidata item'] += 1
        if entry['russian'] and same(ru):
            record['russian'] = entry['russian']
            paragraphs = [p for p in (stories.clean_lead(p) for p in ru.get('extract', '').split('\n'))
                          if stories.usable(p)]
            lead, cut = stories.trim(' '.join(paragraphs), stories.LEAD_LIMIT)
            if lead and 'планет' in lead.lower():
                record.update(revision=ru['revisions'][0]['revid'], timestamp=ru['revisions'][0]['timestamp'],
                              lead=lead, leadTruncated=cut)
            else:
                reasons['Russian lead is empty or does not describe a planet'] += 1
        elif entry['russian']:
            reasons['Russian article is not the Wikidata item'] += 1
        articles = [page for page, key in ((ru, 'russian'), (en, 'english')) if record.get(key)]
        file = next((page['pageimage'] for page in articles if page.get('pageimage')), None)
        if file:
            record['pageimage'] = file
        if record.get('english') or record.get('russian'):
            records.append(record)
    files = sorted({r['pageimage'] for r in records if r.get('pageimage')})
    info = {}
    for batch in chunks(files, 50):
        body = urllib.parse.urlencode(dict(action='query', format='json', formatversion=2,
                                           titles='|'.join('File:' + f for f in batch), prop='imageinfo',
                                           iiprop='url|extmetadata|size', iiurlwidth=1280))
        data = client.get(COMMONS, body)['query']
        renamed = {n['to']: n['from'] for n in data.get('normalized', [])}
        for page in data['pages']:
            if page.get('imageinfo'):
                info[renamed.get(page['title'], page['title']).split(':', 1)[1]] = page['imageinfo'][0]
    for record in records:
        file = record.pop('pageimage', None)
        if not file:
            continue
        if file not in info:
            reasons['lead image is not on Wikimedia Commons'] += 1
            continue
        image = wiki_media.image_record(dict(pageimage=file, title=record.get('russian') or record['english'],
                                             family='star'), info[file])
        if not image:
            reasons['lead image has no licence or author on Commons'] += 1
            continue
        if image['mediaType'] == 'observation':
            image['mediaType'] = image['mediaKind'] = 'illustration'
        record['image'] = image
    audit = dict(planets=len(names), matched=len(records),
                 russian=sum(1 for r in records if r.get('russian')), leads=sum(1 for r in records if r.get('lead')),
                 images=sum(1 for r in records if r.get('image')),
                 imageTypes=dict(Counter(r['image']['mediaType'] for r in records if r.get('image'))),
                 dropped={k: v for k, v in sorted(reasons.items()) if v})
    result = dict(version=1, retrieved=today, identity='Wikidata P5667 (NASA Exoplanet Archive exoplanet ID) = pl_name',
                  wikidata=dict(endpoint=WIKIDATA, query=SPARQL, sha256=digest, license='CC0'),
                  text=dict(source='https://ru.wikipedia.org/', license='CC BY-SA 4.0'),
                  audit=audit, records=records)
    (SRC / 'exoplanet-wikipedia.json').write_text(json.dumps(result, ensure_ascii=False, indent=1) + '\n')
    print(json.dumps(audit, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main()
