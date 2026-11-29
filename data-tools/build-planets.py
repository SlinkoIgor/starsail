#!/usr/bin/env python3
"""Build planet card data from the frozen sources in planet-sources/.

Offline and deterministic. Writes dist/planets-data.js with the Solar System
planets and dist/planet-details-N.json with the lazily loaded supplement for
exoplanets: discovery, equilibrium temperature, insolation, density, the
effective temperature of the host star, and the Wikipedia article, lead and
lead image of planets that have their own article. Every exoplanet is also
placed relative to the habitable zone of Kopparapu et al. 2014 by its
insolation and the temperature of its star.
"""
import csv
import gzip
import hashlib
import io
import json
from pathlib import Path
import re

from generated_output import build_parser, write_generated

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'data-tools/planet-sources'
DIST = ROOT / 'dist'
ARCHIVE = 'https://exoplanetarchive.ipac.caltech.edu'
SHARDS = 16
PARAMETERS = dict(temperature='pl_eqt', insolation='pl_insol', density='pl_dens', starTemperature='st_teff')
ZONE = dict(
    source='https://ui.adsabs.harvard.edu/abs/2014ApJ...787L..29K/abstract',
    solarTemperatureK=5780, minTemperatureK=2600, maxTemperatureK=7200,
    limits=dict(recentVenus=[1.776, 2.136e-4, 2.533e-8, -1.332e-11, -3.097e-15],
                runawayGreenhouse=[1.107, 1.332e-4, 1.58e-8, -8.308e-12, -1.931e-15],
                maximumGreenhouse=[0.356, 6.171e-5, 1.698e-9, -3.198e-12, -5.575e-16],
                earlyMars=[0.32, 5.547e-5, 1.526e-9, -2.874e-12, -5.011e-16]))
ZONES = ['zone', 'inner', 'outer', 'hot', 'cold', 'unrated']
PHYSICAL = ['equatorialRadiusKm', 'meanRadiusKm', 'mass1e24Kg', 'densityGCm3', 'rotationDays', 'orbitYears',
            'geometricAlbedo', 'gravityMS2', 'escapeKmS']
MEDIA = ['id', 'title', 'instrument', 'band', 'date', 'mediaType', 'description', 'url', 'source', 'credit',
         'rights', 'archive', 'archiveLabel', 'licenseUrl', 'format', 'poster']
TYPES = {'observation', 'map', 'reconstruction', 'diagram', 'illustration', 'composite'}


def shard(name):
    h = 2166136261
    data = name.encode('utf-16-le')
    for i in range(0, len(data), 2):
        h = ((h ^ int.from_bytes(data[i:i + 2], 'little')) * 16777619) & 0xffffffff
    return h % SHARDS


def secure(url):
    assert url.startswith('https://'), url
    return url


def picture(record):
    result = {key: record[key] for key in MEDIA if record.get(key)}
    assert result['mediaType'] in TYPES and all(result.get(k) for k in ('id', 'title', 'credit', 'rights')), record['id']
    for key in ('url', 'source', 'archive', 'poster'):
        if key in result:
            secure(result[key])
    return result


def solar():
    source = json.loads((SRC / 'solar-system.json').read_text())
    planets = []
    for order, p in enumerate(source['planets'], 1):
        media = [picture(m) for m in source['media'] if m['planet'] == p['id']]
        assert len(media) >= 3 and len({m['id'] for m in media}) == len(media), p['id']
        wiki = p['wikipedia']
        physical = {key: [p['physical'][key]['value'], p['physical'][key].get('uncertainty'),
                          p['physical'][key]['reference']] for key in PHYSICAL}
        sheet = {key: value['value'] for key, value in sorted(p['horizons']['values'].items())}
        planets.append(dict(
            id=p['id'], key=p['key'], name=p['name'], english=p['english'], group=p['group'], order=order,
            physical=physical, sheet=sheet, sheetUrl=secure(p['horizons']['url']), sheetRevised=p['horizons']['revised'],
            moons=dict(count=p['moons']['count'], source=secure(p['moons']['source'])),
            story=dict(title=wiki['title'], revision=wiki['revision'], lead=wiki['lead'],
                       **({'leadTruncated': True} if wiki['leadTruncated'] else {}),
                       sections=[dict(kind=s['kind'], heading=s['heading'], text=s['text'],
                                      **({'truncated': True} if s['truncated'] else {})) for s in wiki['sections']]),
            media=media))
    sources = source['sources']
    meta = dict(fetched=source['fetched'], physical=secure(sources['physical']['url']),
                physicalSha256=sources['physical']['sha256'], satellites=secure(sources['satellites']['url']),
                discovery=secure(sources['discovery']['url']), references=sources['physical']['references'])
    return planets, meta


def number(text):
    if text == '':
        return None
    value = float(text)
    return int(value) if value.is_integer() else value


def reference(markup):
    match = re.search(r'href=["\']?([^\s"\'<>]+)', markup or '')
    if not match:
        return None
    url = match[1] if '://' in match[1] else ARCHIVE + match[1]
    return secure(url.replace('http://', 'https://', 1))


def parameter(row, key, references):
    value = number(row[key])
    if value is None:
        return None
    url = reference(row[key + '_reflink'])
    if url is not None and url not in references:
        references.append(url)
    return [value, number(row[key + 'err1']), number(row[key + 'err2']), number(row[key + 'lim']),
            None if url is None else references.index(url)]


def zone(row):
    flux, kelvin = number(row['pl_insol']), number(row['st_teff'])
    if flux is None or kelvin is None or number(row['pl_insollim']) or number(row['st_tefflim']):
        return 'unrated', False
    inside = ZONE['minTemperatureK'] <= kelvin <= ZONE['maxTemperatureK']
    t = min(ZONE['maxTemperatureK'], max(ZONE['minTemperatureK'], kelvin)) - ZONE['solarTemperatureK']
    venus, runaway, maximum, mars = (sum(c * t ** power for power, c in enumerate(ZONE['limits'][key]))
                                     for key in ('recentVenus', 'runawayGreenhouse', 'maximumGreenhouse', 'earlyMars'))
    return ('hot' if flux > venus else 'inner' if flux > runaway else 'zone' if flux >= maximum
            else 'outer' if flux >= mars else 'cold'), not inside


def exoplanets():
    meta = json.loads((SRC / 'nasa-pscomppars-extra.json').read_text())
    plain = gzip.decompress((SRC / 'nasa-pscomppars-extra.csv.gz').read_bytes())
    assert hashlib.sha256(plain).hexdigest() == meta['sha256']
    rows = list(csv.DictReader(io.StringIO(plain.decode())))
    assert len(rows) == meta['rows'] and len({r['pl_name'] for r in rows}) == len(rows)
    wiki = json.loads((SRC / 'exoplanet-wikipedia.json').read_text())
    articles = {r['planet']: r for r in wiki['records']}
    assert set(articles) <= {r['pl_name'] for r in rows}
    shards = [dict(references=[], planets={}) for _ in range(SHARDS)]
    rounded, outside, zones = 0, 0, {key: [] for key in ZONES}
    for row in rows:
        kind, clamped = zone(row)
        zones[kind].append(row['pl_name'])
        outside += clamped
        entry, target = {}, shards[shard(row['pl_name'])]
        if row['disc_year']:
            entry['year'] = int(row['disc_year'])
        if row['disc_facility']:
            entry['facility'] = row['disc_facility']
        for name, key in PARAMETERS.items():
            value = parameter(row, key, target['references'])
            if value and name == 'insolation' and value[0] == 0:
                rounded += 1
            elif value:
                entry[name] = value
        article = articles.get(row['pl_name'])
        if article:
            entry['wikipedia'] = {k: article[v] for k, v in (('en', 'english'), ('ru', 'russian')) if article.get(v)}
            if article.get('lead'):
                entry['story'] = dict(title=article['russian'], revision=article['revision'], lead=article['lead'],
                                      **({'leadTruncated': True} if article['leadTruncated'] else {}))
            if article.get('image'):
                entry['image'] = picture(article['image'])
        if entry:
            target['planets'][row['pl_name']] = entry
    summary = dict(retrieved=meta['retrieved'], sha256=meta['sha256'], planets=len(rows), zeroInsolationOmitted=rounded,
                   wikidataRetrieved=wiki['retrieved'], articles=wiki['audit']['matched'],
                   leads=wiki['audit']['leads'], images=wiki['audit']['images'])
    habitable = dict(**ZONE, counts=dict({key: len(zones[key]) for key in ZONES}, outsideModel=outside),
                     planets={key: sorted(zones[key]) for key in ZONES if key != 'hot'})
    return shards, summary, habitable


def main():
    args = build_parser().parse_args()
    planets, solar_meta = solar()
    shards, exo_meta, habitable = exoplanets()
    files = {}
    for index, part in enumerate(shards):
        planets_in_shard = part['planets']
        text = json.dumps(dict(version=1, **part), ensure_ascii=False, separators=(',', ':'), sort_keys=True) + '\n'
        name = 'planet-details-%d.json' % index
        write_generated(DIST / name, text, check=args.check)
        files[str(index)] = dict(url=name + '?v=' + hashlib.sha256(text.encode()).hexdigest()[:12],
                                 count=len(planets_in_shard))
    data = dict(version=1, metadata=dict(solar=solar_meta, exoplanets=exo_meta), solar=planets,
                details=dict(shardCount=SHARDS, files=files))
    script = ('// Generated by data-tools/build-planets.py\nconst PLANETS_DATA = ' +
              json.dumps(data, ensure_ascii=False, indent=1)[:-2] + ',\n "habitableZone": ' +
              json.dumps(habitable, ensure_ascii=False, separators=(',', ':')) + '\n};\n')
    write_generated(DIST / 'planets-data.js', script, check=args.check)
    print(len(planets), 'Solar System planets,', sum(f['count'] for f in files.values()), 'exoplanet detail records,',
          exo_meta['articles'], 'articles')


if __name__ == '__main__':
    main()
