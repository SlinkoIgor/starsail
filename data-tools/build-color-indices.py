"""Measured colour indices and heliocentric velocities for the map colours.

`--download` fetches the two sources that are not in `raw/` yet: the Harris
catalogue of Milky Way globular clusters (2010 edition) and the LAMBDA HEALPix
edition of the Schlegel, Finkbeiner & Davis dust map. `--import` rebuilds the
frozen `color-indices.json` from the raw snapshots: integrated B-V and
E(B-V) of globular clusters, B and K magnitudes of galaxies from GLADE+,
OpenNGC and the Updated Nearby Galaxy Catalog with the foreground reddening
at their positions, and heliocentric radial velocities from OpenNGC and UNGC.
Without keys the script works offline from the frozen file and writes
`dist/color-index-data.js`, `color-indices-audit.json` and the cache key in
`dist/index.html`. Catalogue tiles are not touched.
"""
import csv
import hashlib
import json
import math
import re
import ssl
import struct
import sys
from datetime import date
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'data-tools/raw'
FROZEN = ROOT / 'data-tools/color-indices.json'
AUDIT = ROOT / 'data-tools/color-indices-audit.json'
OUT = ROOT / 'dist/color-index-data.js'
HTML = ROOT / 'dist/index.html'
DOWNLOADS = {
    'harris-mwgc.dat': 'https://physics.mcmaster.ca/~harris/mwgc.dat',
    'lambda-sfd-ebv.fits': ('https://lambda.gsfc.nasa.gov/data/foregrounds/'
                            'SFD/lambda_sfd_ebv.fits'),
}
HARRIS_CATALOG = ('Harris 1996, AJ 112, 1487: Catalog of Parameters for '
                  'Milky Way Globular Clusters, 2010 edition')
HARRIS_URL = 'https://physics.mcmaster.ca/~harris/mwgc.dat'
DUST_CATALOG = ('Schlegel, Finkbeiner & Davis 1998, ApJ 500, 525: E(B-V) '
                'map, LAMBDA HEALPix edition, Nside 512, Galactic')
DUST_URL = 'https://lambda.gsfc.nasa.gov/product/foreground/fg_sfd_get.html'
DUST_LAW = ('Schlafly & Finkbeiner 2011, ApJ 737, 103, Table 6, R_V = 3.1: '
            'A_B = 3.626 E(B-V), A_Ks = 0.302 E(B-V)')
GLADE_CATALOG = 'Dalya et al. 2022, MNRAS 514, 1403: GLADE+, VII/291'
GLADE_URL = 'https://cdsarc.cds.unistra.fr/viz-bin/cat/VII/291'
NGC_CATALOG = 'OpenNGC (Verga), NGC.csv: B-Mag, K-Mag, RadVel'
NGC_URL = 'https://github.com/mattiaverga/OpenNGC'
UNGC_CATALOG = ('Karachentsev, Makarov & Kaisina 2013, AJ 145, 101: '
                'Updated Nearby Galaxy Catalog, J/AJ/145/101')
UNGC_URL = 'https://cdsarc.cds.unistra.fr/viz-bin/cat/J/AJ/145/101'
GLOBULAR_METHOD = ('Интегральный показатель цвета B−V скопления за вычетом '
                   'покраснения E(B−V) из того же каталога. Скопления с '
                   'E(B−V) больше предела не окрашиваются: поправка там '
                   'больше различий цвета между скоплениями.')
GALAXY_METHOD = ('Наблюдаемый показатель цвета B−K: полная величина B и '
                 'величина K обзора 2MASS из исходного каталога, за вычетом '
                 'покраснения в Млечном Пути по карте пыли. K-поправка и '
                 'внутреннее поглощение не учитываются. Величины K, '
                 'вычисленные в UNGC по типу галактики, не используются.')
VELOCITY_METHOD = ('Гелиоцентрическая лучевая скорость из исходного '
                   'каталога, км/с; отрицательная — галактика приближается '
                   'к Солнцу.')
RULE = ('Published values only. Globular clusters: Harris B-V minus Harris '
        'E(B-V). Galaxies: B minus K minus 3.324 E(B-V) of the dust map at '
        'the catalogue position (UNGC: its published A_B / 4.315); UNGC K '
        'magnitudes flagged as computed from the morphological type are '
        'skipped. Objects above the reddening '
        'limit have no colour. Nothing is averaged or extrapolated.')
GALACTIC = ((-.0548755604162154, -.873437090234885, -.4838350155487132),
            (.4941094278755837, -.4448296299600112, .7469822444972189),
            (-.8676661490190047, -.1980763734312015, .4559837761750669))
SCHLEGEL_B = 4.315
BAND_B = 3.626
BAND_K = 0.302
GLOBULAR_LIMIT = 1.5
DUST_LIMIT = 0.5
SCALE = 100
NSIDE = 512


def sha(data):
    return hashlib.sha256(data).hexdigest()


def dump(value, **options):
    return json.dumps(value, ensure_ascii=False, **options)


def number(text):
    try:
        value = float(text)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def download():
    ctx = ssl.create_default_context(cafile='/etc/ssl/cert.pem')
    for name, url in DOWNLOADS.items():
        body = urlopen(url, context=ctx, timeout=900).read()
        (RAW / name).write_bytes(body)
        meta = {
            'url': url,
            'sha256': sha(body),
            'bytes': len(body),
            'retrieved': date.today().isoformat(),
        }
        source = RAW / (name.rsplit('.', 1)[0] + '.source.json')
        source.write_text(dump(meta, indent=2) + '\n')


def source(name):
    stem = name.rsplit('.', 1)[0]
    path = next(p for p in (RAW / (stem + '.source.json'),
                            RAW / (stem + '-source.json')) if p.exists())
    meta = json.loads(path.read_text())
    assert meta['sha256'] == sha((RAW / name).read_bytes()), name
    return meta


def table(name):
    lines = [line for line in (RAW / name).read_text().splitlines()
             if line.strip() and not line.startswith('#')]
    assert set(lines[2].replace('\t', '')) == {'-'}, name
    reader = csv.DictReader([lines[0]] + lines[3:], delimiter='\t')
    return [{k: v.strip() for k, v in row.items()} for row in reader]


def sexagesimal(text, separator=None):
    parts = text.strip().split(separator)
    sign = -1 if parts[0].startswith('-') else 1
    return sign * sum(abs(float(v)) / 60 ** i for i, v in enumerate(parts))


def spread(value):
    result = 0
    for bit in range(16):
        result |= (value >> bit & 1) << 2 * bit
    return result


def pixel(longitude, latitude):
    z = math.sin(math.radians(latitude))
    za = abs(z)
    tt = (longitude % 360) / 90
    if za <= 2 / 3:
        rising = int(NSIDE * (0.5 + tt) - NSIDE * z * 0.75)
        falling = int(NSIDE * (0.5 + tt) + NSIDE * z * 0.75)
        a = rising // NSIDE
        b = falling // NSIDE
        face = a | 4 if a == b else a if a < b else b + 8
        x = falling & (NSIDE - 1)
        y = NSIDE - (rising & (NSIDE - 1)) - 1
    else:
        quadrant = min(3, int(tt))
        along = tt - quadrant
        width = NSIDE * math.sqrt(3 * (1 - za))
        rising = min(NSIDE - 1, int(along * width))
        falling = min(NSIDE - 1, int((1 - along) * width))
        if z >= 0:
            face = quadrant
            x = NSIDE - falling - 1
            y = NSIDE - rising - 1
        else:
            face = quadrant + 8
            x = rising
            y = falling
    return face * NSIDE * NSIDE + spread(x) + 2 * spread(y)


class Dust:
    def __init__(self):
        self.body = (RAW / 'lambda-sfd-ebv.fits').read_bytes()
        header = self.body[2880:5760].decode('ascii')
        cards = [header[i:i + 80] for i in range(0, 2880, 80)]
        keys = {card[:8].strip(): card[10:].split('/')[0].strip(" '")
                for card in cards if card[8] == '='}
        assert keys['ORDERING'] == 'NESTED' and int(keys['NSIDE']) == NSIDE
        assert keys['TFORM1'] == 'E' and int(keys['NAXIS1']) == 8
        assert int(keys['NAXIS2']) == 12 * NSIDE * NSIDE
        assert any('E(B-V) in magnitudes' in card for card in cards)

    def reddening(self, ra, dec):
        a = math.radians(ra)
        d = math.radians(dec)
        v = (math.cos(d) * math.cos(a), math.cos(d) * math.sin(a),
             math.sin(d))
        x, y, z = (sum(m * c for m, c in zip(row, v)) for row in GALACTIC)
        index = pixel(math.degrees(math.atan2(y, x)),
                      math.degrees(math.asin(max(-1, min(1, z)))))
        value = struct.unpack_from('>f', self.body, 5760 + 8 * index)[0]
        assert 0 <= value < 200, (ra, dec, value)
        return round(value, 3)


def read_globulars():
    lines = (RAW / 'harris-mwgc.dat').read_text().splitlines()
    start = next(i for i, line in enumerate(lines)
                 if line.startswith('   ID       [Fe/H] wt  E(B-V)'))
    assert lines[start][55:66].split() == ['U-B', 'B-V'], lines[start]
    rows = []
    skipped = {'noColor': 0}
    for line in lines[start + 1:]:
        if 'Part III' in line:
            break
        if not line.strip() or line.strip().startswith('_'):
            continue
        colour = number(line[60:66])
        excess = number(line[22:28])
        assert excess is not None, line
        if colour is None:
            skipped['noColor'] += 1
            continue
        assert 0.3 < colour < 3.5 and 0 <= excess < 4, line
        rows.append([line[:12].strip(), colour, excess])
    assert len(rows) + skipped['noColor'] == 157, len(rows)
    return rows, skipped


def read_glade(dust):
    rows = []
    skipped = {'noB': 0, 'noK': 0}
    for q in table('glade-bright.tsv'):
        blue = number(q['Bmag'])
        infrared = number(q['Kmag'])
        if blue is None or infrared is None:
            skipped['noB' if blue is None else 'noK'] += 1
            continue
        excess = dust.reddening(float(q['RAJ2000']), float(q['DEJ2000']))
        rows.append([int(q['GLADE+']), round(blue, 3), round(infrared, 3),
                     excess])
    rows.sort()
    assert len({row[0] for row in rows}) == len(rows)
    return rows, skipped


def read_ngc(dust):
    rows = []
    skipped = {'noColorNoVelocity': 0}
    with (RAW / 'NGC.csv').open() as stream:
        for q in csv.DictReader(stream, delimiter=';'):
            if q['Type'] not in ('G', 'GPair', 'GTrpl', 'GGroup'):
                continue
            blue = number(q['B-Mag'])
            infrared = number(q['K-Mag'])
            velocity = number(q['RadVel'])
            paired = blue is not None and infrared is not None
            if not paired and velocity is None:
                skipped['noColorNoVelocity'] += 1
                continue
            excess = dust.reddening(15 * sexagesimal(q['RA'], ':'),
                                    sexagesimal(q['Dec'], ':'))
            rows.append([q['Name'], blue if paired else None,
                         infrared if paired else None, excess,
                         None if velocity is None else round(velocity)])
    assert len({row[0] for row in rows}) == len(rows)
    return rows, skipped


def read_ungc(dust):
    rows = []
    skipped = {'computedK': 0, 'noColorNoVelocity': 0}
    offsets = []
    for q in table('ungc.tsv'):
        blue = number(q['Bmag'])
        infrared = number(q['Kmag'])
        velocity = number(q['HRV'])
        assert q['f_Kmag'] in ('', '*'), q
        if infrared is not None and q['f_Kmag']:
            skipped['computedK'] += 1
            infrared = None
        paired = blue is not None and infrared is not None
        if not paired and velocity is None:
            skipped['noColorNoVelocity'] += 1
            continue
        excess = dust.reddening(15 * sexagesimal(q['RAJ2000']),
                                sexagesimal(q['DEJ2000']))
        published = number(q['AB'])
        if published is not None:
            offsets.append(abs(SCHLEGEL_B * excess - published))
            excess = round(published / SCHLEGEL_B, 3)
        rows.append([q['Name'], blue if paired else None,
                     infrared if paired else None, excess,
                     None if velocity is None else round(velocity)])
    offsets.sort()
    assert len(offsets) > 700 and offsets[len(offsets) // 2] < 0.02, offsets
    assert offsets[len(offsets) * 9 // 10] < 0.1, offsets
    assert len({row[0] for row in rows}) == len(rows)
    return rows, skipped, offsets[len(offsets) // 2]


def freeze():
    dust = Dust()
    harris = source('harris-mwgc.dat')
    lambda_map = source('lambda-sfd-ebv.fits')
    glade_source = source('glade-bright.tsv')
    ungc_source = source('ungc.tsv')
    globulars, globular_skipped = read_globulars()
    glade, glade_skipped = read_glade(dust)
    ngc, ngc_skipped = read_ngc(dust)
    ungc, ungc_skipped, agreement = read_ungc(dust)
    body = {
        'dust': {
            'catalog': DUST_CATALOG,
            'url': DUST_URL,
            'file': lambda_map['url'],
            'sha256': lambda_map['sha256'],
            'retrieved': lambda_map['retrieved'],
            'law': DUST_LAW,
            'units': 'mag',
            'check': {
                'rule': ('median |4.315 E(B-V) - AB| of the map against the '
                         'Schlegel A_B column published in UNGC; UNGC rows '
                         'keep the published value, E(B-V) = AB / 4.315'),
                'median': round(agreement, 4),
            },
        },
        'globulars': {
            'catalog': HARRIS_CATALOG,
            'url': harris['url'],
            'sha256': harris['sha256'],
            'retrieved': harris['retrieved'],
            'units': 'mag',
            'columns': ['ID', 'B-V', 'E(B-V)'],
            'skipped': globular_skipped,
            'rows': globulars,
        },
        'glade': {
            'catalog': GLADE_CATALOG,
            'url': GLADE_URL,
            'query': glade_source['url'],
            'sha256': glade_source['sha256'],
            'retrieved': glade_source['retrieved'],
            'units': 'mag',
            'columns': ['GLADE+', 'Bmag', 'Kmag', 'E(B-V)'],
            'skipped': glade_skipped,
            'rows': glade,
        },
        'ngc': {
            'catalog': NGC_CATALOG,
            'url': NGC_URL,
            'sha256': sha((RAW / 'NGC.csv').read_bytes()),
            'units': {'magnitudes': 'mag', 'RadVel': 'km/s, heliocentric'},
            'columns': ['Name', 'B-Mag', 'K-Mag', 'E(B-V)', 'RadVel'],
            'skipped': ngc_skipped,
            'rows': ngc,
        },
        'ungc': {
            'catalog': UNGC_CATALOG,
            'url': UNGC_URL,
            'query': ungc_source['url'],
            'sha256': ungc_source['sha256'],
            'retrieved': ungc_source['retrieved'],
            'units': {'magnitudes': 'mag', 'HRV': 'km/s, heliocentric'},
            'columns': ['Name', 'Bmag', 'Kmag', 'E(B-V)', 'HRV'],
            'skipped': ungc_skipped,
            'rows': ungc,
        },
    }
    FROZEN.write_text(dump(body, separators=(',', ':')) + '\n')


def scaled(value):
    return math.floor(value * SCALE + 0.5)


def colour(blue, infrared, excess):
    if blue is None or infrared is None or excess > DUST_LIMIT:
        return None
    return scaled(blue - infrared - (BAND_B - BAND_K) * excess)


def named(rows):
    return {
        'names': [row[0] for row in rows],
        'values': [colour(*row[1:4]) for row in rows],
        'velocities': [row[4] for row in rows],
    }


def quantiles(values):
    ordered = sorted(values)
    return {str(p): ordered[len(ordered) * p // 100] / SCALE
            for p in (5, 25, 50, 75, 95)}


def main():
    if '--download' in sys.argv:
        download()
    if '--download' in sys.argv or '--import' in sys.argv:
        freeze()
    frozen = json.loads(FROZEN.read_text())
    globulars = [row for row in frozen['globulars']['rows']
                 if row[2] <= GLOBULAR_LIMIT]
    glade = [[row[0], colour(*row[1:])] for row in frozen['glade']['rows']]
    glade = [row for row in glade if row[1] is not None]
    ngc = named(frozen['ngc']['rows'])
    ungc = named(frozen['ungc']['rows'])
    identifiers = [row[0] for row in glade]
    body = {
        'scale': SCALE,
        'units': 'mag',
        'globulars': {
            'label': 'Harris, 2010',
            'method': GLOBULAR_METHOD,
            'url': frozen['globulars']['url'],
            'catalog': frozen['globulars']['catalog'],
            'index': 'B−V',
            'limit': GLOBULAR_LIMIT,
            'names': [row[0] for row in globulars],
            'values': [scaled(row[1] - row[2]) for row in globulars],
        },
        'galaxies': {
            'index': 'B−K',
            'method': GALAXY_METHOD,
            'velocity': VELOCITY_METHOD,
            'dust': {
                'label': 'Schlegel, Finkbeiner и Davis, 1998',
                'url': frozen['dust']['url'],
                'catalog': frozen['dust']['catalog'],
                'law': frozen['dust']['law'],
                'limit': DUST_LIMIT,
            },
            'glade': {
                'label': 'GLADE+',
                'url': frozen['glade']['url'],
                'catalog': frozen['glade']['catalog'],
                'key': 'GLADE+',
                'steps': [b - a for a, b in zip([0] + identifiers,
                                                identifiers)],
                'values': [row[1] for row in glade],
            },
            'ngc': {
                'label': 'OpenNGC',
                'url': frozen['ngc']['url'],
                'catalog': frozen['ngc']['catalog'],
                'key': 'Name',
                **ngc,
            },
            'ungc': {
                'label': 'Updated Nearby Galaxy Catalog',
                'url': frozen['ungc']['url'],
                'catalog': frozen['ungc']['catalog'],
                'key': 'Name',
                **ungc,
            },
        },
    }
    text = dump(body, separators=(',', ':'))
    revision = sha(text.encode())[:12]
    layer = dump({'revision': revision, **body}, separators=(',', ':'))
    js = "'use strict';\nconst COLOR_INDICES=" + layer + ';\n'
    OUT.write_text(js)
    key = sha(js.encode())[:12]
    pattern = r'(color-index-data\.js\?v=)[0-9a-f]+'
    updated, count = re.subn(pattern, lambda m: m[1] + key, HTML.read_text())
    assert count == 1, count
    HTML.write_text(updated)
    galaxies = body['galaxies']
    coloured = [v for part in ('glade', 'ngc', 'ungc')
                for v in galaxies[part]['values'] if v is not None]
    audit = {
        'revision': revision,
        'rule': RULE,
        'globulars': {
            'catalogue': 157,
            'measured': len(frozen['globulars']['rows']),
            'used': len(globulars),
            'limit': GLOBULAR_LIMIT,
            'colour': quantiles(body['globulars']['values']),
        },
        'galaxies': {
            'dustLimit': DUST_LIMIT,
            'dustCheck': frozen['dust']['check'],
            'colour': quantiles(coloured),
            **{part: {
                'rows': len(frozen[part]['rows']),
                'skipped': frozen[part]['skipped'],
                'coloured': sum(1 for v in galaxies[part]['values']
                                if v is not None),
                'aboveDustLimit': sum(1 for row in frozen[part]['rows']
                                      if row[1] is not None
                                      and row[3] > DUST_LIMIT),
            } for part in ('glade', 'ngc', 'ungc')},
            'velocities': {part: {
                'rows': sum(1 for v in galaxies[part]['velocities']
                            if v is not None),
                'approaching': sum(1 for v in galaxies[part]['velocities']
                                   if v is not None and v < 0),
            } for part in ('ngc', 'ungc')},
        },
        'frozenSha256': sha(FROZEN.read_bytes()),
    }
    AUDIT.write_text(dump(audit, indent=2) + '\n')
    size = len(js.encode())
    print(json.dumps({'revision': revision, 'bytes': size,
                      'globulars': len(globulars),
                      'galaxies': len(coloured)}))


main()
