#!/usr/bin/env python3
"""Freeze sources for the Solar System planet cards.

Physical parameters come from the JPL Solar System Dynamics table of planetary
physical parameters and from the Horizons object data sheets; satellite counts
from the JPL satellite discovery table. The gallery is listed in
planet-sources/solar-curation.json and resolved against the NASA Image and
Video Library and Wikimedia Commons. Russian article leads come from the
Russian Wikipedia article linked from the English one. Nothing is typed in by
hand: a value missing from a source stays missing.
"""
import argparse
from datetime import datetime, timezone
import hashlib
import html
import importlib.util
import json
from pathlib import Path
import re
import tempfile
from urllib.parse import quote, urlencode

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'data-tools/planet-sources'
PHYSICAL = 'https://ssd.jpl.nasa.gov/planets/phys_par.html'
SATELLITES = 'https://ssd.jpl.nasa.gov/sats/'
DISCOVERY = 'https://ssd.jpl.nasa.gov/sats/discovery.html'
HORIZONS = 'https://ssd.jpl.nasa.gov/api/horizons.api?format=text&COMMAND=%27{}%27&MAKE_EPHEM=NO&OBJ_DATA=YES'
COLUMNS = [
    ('equatorialRadiusKm', 'Equatorial Radius', '(km)'),
    ('meanRadiusKm', 'Mean Radius', '(km)'),
    ('mass1e24Kg', 'Mass', '(×10 24 kg)'),
    ('densityGCm3', 'Bulk Density', '(g cm -3 )'),
    ('rotationDays', 'Sidereal Rotation Period', '(d)'),
    ('orbitYears', 'Sidereal Orbital Period', '(y)'),
    ('magnitudeV10', 'V(1,0)', '(mag)'),
    ('geometricAlbedo', 'Geometric Albedo', ''),
    ('gravityMS2', 'Equatorial Gravity', '(m s -2 )'),
    ('escapeKmS', 'Escape Velocity', '(km s -1 )'),
]
NUMBER = r'([-+]?\d+(?:\.\d+)?)'
SHEET = {
    'obliquityDeg': [(r'Obliquity to orbit, deg\s*=\s*' + NUMBER, 1),
                     (r'Obliquity to orbit(?:\[1\])?\s*=\s*' + NUMBER + r"\s*deg", 1),
                     (r'Obliquity to orbit(?:\[1\])?\s*=\s*' + NUMBER + r"'", 1 / 60)],
    'solarDayHours': [(r'Mean solar day 2000\.0, s\s*=\s*' + NUMBER, 1 / 3600),
                      (r'Mean solar day \(sol\)\s*=\s*' + NUMBER + r'\s*s', 1 / 3600),
                      (r'Mean solar day\s*=\s*' + NUMBER + r'\s*d', 24),
                      (r'Mean solar day, hr?s?\s*=\s*~\s*' + NUMBER, 1)],
    'orbitalSpeedKmS': [(r'(?:Mean )?[Oo]rbit(?:al)? (?:speed|vel\.),?\s*km/s\s*=\s*' + NUMBER, 1),
                        (r'Mean orbit velocity\s*=\s*' + NUMBER + r'\s*km/s', 1)],
    'surfaceTemperatureK': [(r'Mean surface temp \(Ts\), K\s*=\s*' + NUMBER, 1),
                            (r'Mean [Tt]emperature \(K\)\s*=\s*' + NUMBER, 1)],
    'oneBarTemperatureK': [(r'Atmos\. temp\. \(1 bar\)\s*=\s*' + NUMBER, 1)],
    'pressureBar': [(r'Atm(?:os)?\. pressure(?: \(bar\))?\s*=\s*' + NUMBER + r'(?!\s*x)', 1)],
}


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), ROOT / 'data-tools' / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


media = load('fetch-sun-media')
stories = load('fetch-object-stories')


def page(url):
    body = media.get(url)[2]
    return body.decode('utf-8', 'replace'), hashlib.sha256(body).hexdigest()


def text_of(markup):
    stripped = re.sub(r'<script.*?</script>|<style.*?</style>|<[^>]+>', ' ', markup, flags=re.S)
    return re.sub(r'\s+', ' ', html.unescape(stripped)).strip()


def physical_table(markup):
    table = markup[markup.index('<table'):markup.rindex('</table>')]
    rows = [[text_of(cell) for cell in re.findall(r'<t[hd][^>]*>(.*?)</t[hd]>', row, flags=re.S)]
            for row in re.findall(r'<tr[^>]*>(.*?)</tr>', table, flags=re.S)]
    assert rows[0][1:] == [c[1] for c in COLUMNS] and rows[1][1:] == [c[2] for c in COLUMNS], rows[:2]
    planets = {}
    for row in rows[2:]:
        if row[0] == 'Dwarf Planet':
            break
        values = {}
        for (key, _, _), cell in zip(COLUMNS, row[1:]):
            match = re.fullmatch(NUMBER + r' \[ ([A-Z*]) \](?: ±' + NUMBER + ')?', cell)
            assert match, (row[0], key, cell)
            values[key] = dict(value=float(match[1]), text=match[1], reference=match[2],
                               **({'uncertainty': float(match[3]), 'uncertaintyText': match[3]} if match[3] else {}))
        planets[row[0]] = values
    tail = text_of(markup[markup.rindex('</table>'):])
    notes = tail[tail.index('References'):tail.index('Change Log')]
    references = {m[1]: m[2].strip() for m in re.finditer(r'\[([A-Z*])\] (.*?)(?= \[[A-Z*]\] |$)', notes)}
    assert len(references) == len(re.findall(r'\[[A-Z*]\] ', notes)), sorted(references)
    used = {v['reference'] for p in planets.values() for v in p.values()}
    assert used <= set(references), used - set(references)
    return planets, {k: references[k] for k in sorted(used)}


def sheet(code):
    url = HORIZONS.format(code)
    raw, digest = page(url)
    start, end = raw.index('*' * 30), raw.rindex('*' * 30)
    block = raw[start:end]
    values = {}
    for key, patterns in SHEET.items():
        for pattern, factor in patterns:
            match = re.search(pattern, block)
            if match:
                values[key] = dict(value=round(float(match[1]) * factor, 6), text=match[0].strip())
                break
    revised = re.search(r'Revised:\s*([A-Za-z]+ \d+, \d{4})', block)
    return dict(url=url, sha256=digest, revised=revised[1] if revised else '', values=values,
                sheet='\n'.join(line.rstrip() for line in block.splitlines() if line.strip('* ')))


def moons(overview, discovery):
    counts = {name: int(count) for name, count in re.findall(r'Satellites of\s+(\w+):\s*(\d+)', discovery)}
    assert set(counts) == {'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'}, counts
    none = 'Currently, we know of no planetary satellites in orbit around Mercury or Venus.'
    moon = 'The best-known planetary satellite is, of course, Earth’s moon'
    text = text_of(overview)
    assert none in text and moon in text
    result = {name: dict(count=count, source=DISCOVERY) for name, count in counts.items()}
    for name in ('Mercury', 'Venus'):
        result[name] = dict(count=0, source=SATELLITES, statement=none)
    result['Earth'] = dict(count=1, source=SATELLITES, statement=moon + ', … “the Moon”.')
    return result


def article(client, english):
    link = client.query('en', titles=english, redirects=1, prop='langlinks|pageprops', lllang='ru',
                        ppprop='wikibase_item')['query']['pages'][0]
    title, item = link['langlinks'][0]['title'], link['pageprops']['wikibase_item']
    ru = client.query('ru', titles=title, prop='extracts|revisions|pageprops', explaintext=1,
                      rvprop='ids|timestamp', ppprop='wikibase_item')['query']['pages'][0]
    assert ru['pageprops']['wikibase_item'] == item, (english, title)
    extract = ru['extract']
    intro = extract.split('\n==', 1)[0]
    paragraphs = [p for p in (stories.clean_lead(p) for p in intro.split('\n')) if stories.usable(p)]
    lead, cut = stories.trim(' '.join(paragraphs), stories.LEAD_LIMIT)
    assert lead, english
    sections = [dict(kind=kind, **part) for kind, part in stories.section_texts(extract, 'ru').items()]
    return dict(language='ru', title=ru['title'], english=link['title'], wikidata=item,
                revision=ru['revisions'][0]['revid'], timestamp=ru['revisions'][0]['timestamp'],
                lead=lead, leadTruncated=cut, sections=sections)


def credit_line(credit):
    parts = [re.sub(r'\s+', ' ', media.plain(part)).replace(' /', '/').strip(' .') for part in credit.split(' · ')]
    if len(parts) == 2 and parts[1].startswith('NASA'):
        parts = parts[1:]
    return ' · '.join(parts)


def caption_of(item, record, client):
    if not item.get('captionSource'):
        return record['identification']['caption']
    cached = client.cache / (hashlib.sha256(item['captionSource'].encode()).hexdigest() + '.html')
    if not cached.exists():
        cached.write_text(page(item['captionSource'])[0])
    text = text_of(cached.read_text())
    start = text.index('Description')
    return text[start + len('Description'):text.index('Keep Exploring', start)].strip()


def gallery(curation, client):
    records = []
    for item in curation['records']:
        planet = next(p for p in curation['planets'] if p['id'] == item['planet'])
        fetched = media.nasa_record(item) if item.get('nasa') else media.commons_record(item)
        fetched['identification']['method'] = fetched['identification']['method'].replace(
            'the Sun', 'the planet ' + planet['english'])
        caption = caption_of(item, fetched, client)
        assert item['captionCheck'] in caption, (item['id'], caption[:200])
        if item.get('captionSource'):
            fetched['identification'].update(captionSource=item['captionSource'], caption=caption)
        record = dict(id=item['id'], planet=item['planet'], title=item['title'], instrument=item['instrument'],
                      band=item['band'], date=item['date'], mediaType=item['mediaType'],
                      description=item['description'])
        if item.get('format') == 'video':
            record['format'] = 'video'
        record.update(fetched)
        record['credit'] = credit_line(record['credit'])
        for field in ('credit', 'rights'):
            if item.get(field):
                record['identification']['publisher' + field.capitalize()] = record[field]
                record[field] = item[field]
        checks = dict(asset=media.check(record['url']))
        if record.get('poster'):
            checks['poster'] = media.check(record['poster'])
        expected = 'video/' if record.get('format') == 'video' else 'image/'
        assert checks['asset']['status'] == 200 and checks['asset']['contentType'].startswith(expected), (record['id'], checks)
        assert 'poster' not in checks or checks['poster']['contentType'].startswith('image/'), record['id']
        record['availability'] = dict(checked=datetime.now(timezone.utc).date().isoformat(), **checks)
        records.append(record)
        print(record['id'], checks['asset']['contentType'], round(checks['asset']['bytes'] / 1e6, 2), 'MB', flush=True)
    return records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=SRC / 'solar-system.json')
    parser.add_argument('--cache', type=Path, default=Path(tempfile.gettempdir()) / 'parus-planets-cache')
    parser.add_argument('--interval', type=float, default=1.1)
    args = parser.parse_args()
    curation = json.loads((SRC / 'solar-curation.json').read_text())
    client = stories.Client(args.cache, args.interval)
    physical_html, physical_hash = page(PHYSICAL)
    physical, references = physical_table(physical_html)
    overview, overview_hash = page(SATELLITES)
    discovery, discovery_hash = page(DISCOVERY)
    satellites = moons(overview, discovery)
    planets = []
    for item in curation['planets']:
        data = sheet(item['horizons'])
        assert {'obliquityDeg', 'solarDayHours', 'orbitalSpeedKmS'} <= set(data['values']), (item['id'], data['values'])
        assert ('surfaceTemperatureK' in data['values']) != ('oneBarTemperatureK' in data['values']), item['id']
        planets.append(dict(id=item['id'], key=item['key'], name=item['name'], english=item['english'],
                            group=item['group'], physical=physical[item['english']], horizons=data,
                            moons=satellites[item['english']], wikipedia=article(client, item['wikipedia'])))
        print(item['id'], sorted(data['values']), planets[-1]['wikipedia']['title'], flush=True)
    result = dict(
        version=1, fetched=datetime.now(timezone.utc).date().isoformat(), curation='solar-curation.json',
        sources=dict(physical=dict(url=PHYSICAL, sha256=physical_hash, references=references),
                     satellites=dict(url=SATELLITES, sha256=overview_hash),
                     discovery=dict(url=DISCOVERY, sha256=discovery_hash),
                     wikipedia=dict(license='CC BY-SA 4.0', url='https://ru.wikipedia.org/')),
        planets=planets, media=gallery(curation, client))
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n')
    print(len(planets), 'planets,', len(result['media']), 'media records')


if __name__ == '__main__':
    main()
