"""Age layer of Milky Way star clusters for the colour of the map.

`--import` rebuilds the frozen `cluster-ages.json` from the raw snapshots in
`raw/`: published isochrone ages of Hunt & Reffert (J/A+A/686/A42, the table
already used by import-cosmic-catalogs.py) and the B-V colour of the standard
Bruzual & Charlot 2003 simple stellar population. `--download` first fetches
the population model. Without keys the script works offline from the frozen
file and writes `dist/cluster-ages-data.js`, `cluster-ages-audit.json` and the
cache key in `dist/index.html`. Catalogue tiles are not touched.
"""
import hashlib
import io
import json
import math
import re
import ssl
import sys
import tarfile
from datetime import date
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / 'data-tools/raw'
FROZEN = ROOT / 'data-tools/cluster-ages.json'
AUDIT = ROOT / 'data-tools/cluster-ages-audit.json'
OUT = ROOT / 'dist/cluster-ages-data.js'
HTML = ROOT / 'dist/index.html'
CLUSTERS = RAW / 'hunt.tsv'
CLUSTERS_SOURCE = RAW / 'hunt-source.json'
MODEL = RAW / 'bc03-m62-chab-ssp.1color'
MODEL_SOURCE = RAW / 'bc03-m62-chab-ssp.source.json'
ARCHIVE = ('https://www.bruzual.org/bc03/Original_version_2003/'
           'bc03.models.padova_1994_chabrier_imf.tar.gz')
MEMBER = './bc03/models/Padova1994/chabrier/bc2003_lr_m62_chab_ssp.1color'
CLUSTER_CATALOG = 'Hunt & Reffert 2024, A&A 686, A42: J/A+A/686/A42/clusters'
CLUSTER_URL = 'https://cdsarc.cds.unistra.fr/viz-bin/cat/J/A+A/686/A42'
MODEL_CATALOG = ('Bruzual & Charlot 2003, MNRAS 344, 1000: standard simple '
                 'stellar population, Padova 1994 tracks, Chabrier IMF, '
                 'Z = 0.02')
MODEL_URL = 'https://www.bruzual.org/bc03/'
AGE_METHOD = ('Возраст по изохронам PARSEC: медиана logAge50 нейросетевой '
              'подгонки диаграммы цвет — величина по звёздам-членам Gaia DR3. '
              'Интервал 16–84 % хранится в data-tools/cluster-ages.json.')
MODEL_METHOD = ('Показатель цвета B−V простого звёздного населения одного '
                'возраста: стандартная модель, треки Padova 1994, начальная '
                'функция масс Chabrier, Z = 0,02. Узлы — среднее по интервалу '
                '0,25 dex возраста.')
RULE = ('Published median logAge50 of every Hunt & Reffert cluster with an '
        'age, keyed by the catalogue ID. Nothing is averaged or '
        'extrapolated; clusters without a published age have no entry.')
AGE_COLUMNS = ('logAge16', 'logAge50', 'logAge84')
SCALE = 100
KNOT_STEP = 0.25
KNOT_RANGE = (6.5, 10.25)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def dump(value, **options):
    return json.dumps(value, ensure_ascii=False, **options)


def download():
    ctx = ssl.create_default_context(cafile='/etc/ssl/cert.pem')
    body = urlopen(ARCHIVE, context=ctx, timeout=900).read()
    with tarfile.open(fileobj=io.BytesIO(body), mode='r:gz') as archive:
        data = archive.extractfile(MEMBER).read()
    MODEL.write_bytes(data)
    meta = {
        'url': ARCHIVE,
        'member': MEMBER,
        'archiveSha256': sha(body),
        'sha256': sha(data),
        'bytes': len(data),
        'retrieved': date.today().isoformat(),
    }
    MODEL_SOURCE.write_text(dump(meta, indent=2) + '\n')


def read_clusters():
    lines = [line for line in CLUSTERS.read_text().splitlines()
             if not line.startswith('#')]
    start = next(i for i, line in enumerate(lines) if line.strip())
    header = [name.strip() for name in lines[start].split('\t')]
    units = [unit.strip() for unit in lines[start + 1].split('\t')]
    units = dict(zip(header, units))
    assert set(lines[start + 2].replace('\t', '')) == {'-'}, lines[start + 2]
    assert all(units[name] == '[yr]' for name in AGE_COLUMNS), units
    rows = []
    skipped = {'noAge': 0}
    types = {}
    for line in lines[start + 3:]:
        if not line.strip():
            continue
        values = [value.strip() for value in line.split('\t')]
        assert len(values) == len(header), line
        q = dict(zip(header, values))
        if not all(q[name] for name in AGE_COLUMNS):
            skipped['noAge'] += 1
            continue
        ages = [round(float(q[name]), 3) for name in AGE_COLUMNS]
        assert 5 < ages[0] <= ages[1] <= ages[2] < 10.5, q
        rows.append([int(q['ID']), *ages])
        types[q['Type']] = types.get(q['Type'], 0) + 1
    rows.sort()
    assert len({row[0] for row in rows}) == len(rows)
    return rows, skipped, types


def read_model():
    lines = MODEL.read_text().splitlines()
    names = next(line for line in lines if line.startswith('#log-age-yr'))
    names = names.lstrip('#').split()
    assert names[0] == 'log-age-yr' and names[14] == 'B-V', names
    header = '\n'.join(line for line in lines if line.startswith('#'))
    assert 'Z=0.02' in header
    assert 'SSP = Zero Length Burst' in header
    assert 'Lognormal + power law' in header
    rows = []
    for line in lines:
        if line.startswith('#') or not line.strip():
            continue
        values = line.split()
        assert len(values) == len(names), line
        rows.append([round(float(values[0]), 4), round(float(values[14]), 4)])
    assert rows == sorted(rows) and len(rows) > 200
    return rows


def freeze():
    clusters, skipped, types = read_clusters()
    source = json.loads(CLUSTERS_SOURCE.read_text())
    assert source['sha256'] == sha(CLUSTERS.read_bytes())
    model_source = json.loads(MODEL_SOURCE.read_text())
    assert model_source['sha256'] == sha(MODEL.read_bytes())
    body = {
        'clusters': {
            'catalog': CLUSTER_CATALOG,
            'url': CLUSTER_URL,
            'query': source['url'],
            'sha256': source['sha256'],
            'retrieved': source['retrieved'],
            'units': 'log10(yr)',
            'columns': ['ID', *AGE_COLUMNS],
            'types': types,
            'skipped': skipped,
            'rows': clusters,
        },
        'model': {
            'catalog': MODEL_CATALOG,
            'url': MODEL_URL,
            'archive': model_source['url'],
            'member': model_source['member'],
            'archiveSha256': model_source['archiveSha256'],
            'sha256': model_source['sha256'],
            'retrieved': model_source['retrieved'],
            'columns': ['logAge', 'B-V'],
            'rows': read_model(),
        },
    }
    FROZEN.write_text(dump(body, separators=(',', ':')) + '\n')


def knots(rows):
    result = []
    span = KNOT_RANGE[1] - KNOT_RANGE[0]
    for i in range(int(round(span / KNOT_STEP)) + 1):
        centre = KNOT_RANGE[0] + i * KNOT_STEP
        window = [colour for age, colour in rows
                  if abs(age - centre) <= KNOT_STEP / 2]
        assert len(window) >= 2, centre
        mean = sum(window) / len(window)
        result.append([round(centre, 2), round(mean, 3)])
    return result


def main():
    if '--download' in sys.argv:
        download()
    if '--download' in sys.argv or '--import' in sys.argv:
        freeze()
    frozen = json.loads(FROZEN.read_text())
    clusters = frozen['clusters']
    rows = clusters['rows']
    ages = [0] * (max(row[0] for row in rows) + 1)
    for cluster, _, median, _ in rows:
        ages[cluster] = math.floor(median * SCALE + 0.5)
    body = {
        'units': 'log10(yr)',
        'scale': SCALE,
        'key': 'Hunt–Reffert ID',
        'source': {
            'label': 'Hunt и Reffert, 2024',
            'method': AGE_METHOD,
            'url': clusters['url'],
            'catalog': clusters['catalog'],
        },
        'model': {
            'label': 'Bruzual и Charlot, 2003',
            'method': MODEL_METHOD,
            'url': frozen['model']['url'],
            'catalog': frozen['model']['catalog'],
            'columns': ['logAge', 'B-V'],
            'knots': knots(frozen['model']['rows']),
        },
        'ages': ages,
    }
    text = dump(body, separators=(',', ':'))
    revision = sha(text.encode())[:12]
    layer = dump({'revision': revision, **body}, separators=(',', ':'))
    js = "'use strict';\nconst CLUSTER_AGES=" + layer + ';\n'
    OUT.write_text(js)
    key = sha(js.encode())[:12]
    pattern = r'(cluster-ages-data\.js\?v=)[0-9a-f]+'
    updated, count = re.subn(pattern, lambda m: m[1] + key, HTML.read_text())
    assert count == 1, count
    HTML.write_text(updated)
    medians = sorted(row[2] for row in rows)
    audit = {
        'revision': revision,
        'rule': RULE,
        'clusters': len(rows),
        'types': clusters['types'],
        'skipped': clusters['skipped'],
        'logAge': {
            'min': medians[0],
            'median': medians[len(medians) // 2],
            'max': medians[-1],
        },
        'knots': body['model']['knots'],
        'frozenSha256': sha(FROZEN.read_bytes()),
    }
    AUDIT.write_text(dump(audit, indent=2) + '\n')
    size = len(js.encode())
    print(json.dumps({'revision': revision, 'clusters': len(rows),
                      'bytes': size}))


main()
