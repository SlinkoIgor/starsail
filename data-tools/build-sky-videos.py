#!/usr/bin/env python3
"""Build the outreach video identity index and lazy publisher metadata, offline.

The same primary-target rules as photographs apply, and a primary name must be
stated in the video title or opening caption. Videos stay out of the photo
index, so animations never count as observatory photographs.
"""
from collections import defaultdict
import hashlib
import importlib.util
import json
from pathlib import Path
import re

from generated_output import build_parser, write_generated
from photo_target_roles import catalogue_aliases, name_position, primary_identifiers

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'data-tools/sky-sources'
spec = importlib.util.spec_from_file_location('sky_photos', ROOT / 'data-tools/build-sky-photos.py')
photos = importlib.util.module_from_spec(spec)
spec.loader.exec_module(photos)
key, namespaces = photos.key, photos.namespaces
STYLES = dict(
    zoom=('Наезд камеры', 'Камера приближается от широкого поля неба к объекту, склеивая обзоры неба и снимки телескопа '
          'с разным увеличением. Плавные переходы между кадрами смонтированы.'),
    pan=('Панорама по снимку', 'Камера движется по неподвижному снимку телескопа и показывает детали крупным планом. '
         'Само движение не означает изменений объекта.'),
    timelapse=('Серия наблюдений', 'Последовательность наблюдений, сделанных в разные даты; промежуточные кадры могут быть '
               'интерполированы издателем.'),
    compare=('Сравнение кадров', 'Изображение плавно переходит между разными наблюдениями одного поля, например в разных '
             'диапазонах или с разных телескопов.'),
    artist=('Анимация художника', 'Иллюстрация по результатам наблюдений, а не съёмка: форма, цвета и масштаб условны.'),
    model=('Визуализация', 'Компьютерная модель или визуализация по данным; трёхмерная форма и пролёт камеры частично '
           'реконструированы.'),
)
HOSTS = dict(esahubble=('https://cdn.esahubble.org/archives/videos/', 'https://esahubble.org/videos/', 'ESA/Hubble'),
             esawebb=('https://cdn.esawebb.org/archives/videos/', 'https://esawebb.org/videos/', 'ESA/Webb'),
             eso=('https://cdn.eso.org/videos/', 'https://www.eso.org/public/videos/', 'ESO'))


def identity(name, aliases):
    return aliases[key(name)][0] if key(name) in aliases else key(name)


def stated_targets(video, primary, aliases):
    names = {n: [n, *(aliases[key(n)][1] if key(n) in aliases else [])] for n in primary}
    titled = [n for n in primary if name_position(video['archiveTitle'], names[n], key) is not None]
    if titled:
        return titled
    opening = '. '.join(video['sourceCaption'].split('. ', 3)[:3])
    found = {n: p for n in primary if (p := name_position(opening, names[n], key)) is not None}
    if not found:
        return []
    first = {identity(n, aliases) for n, p in found.items() if p == min(found.values())}
    return [n for n in primary if identity(n, aliases) in first]


def duration(seconds):
    minutes, rest = divmod(int(seconds), 60)
    return ' '.join(filter(None, [str(minutes) + ' мин' if minutes else '', str(rest) + ' с' if rest or not minutes else '']))


def build(*, check=False):
    source = json.loads((SRC / 'media-videos.json').read_text())
    records = source['records']
    assert len({v['id'] for v in records}) == len(records)
    aliases, catalogue_revision = catalogue_aliases(ROOT, key, records)
    targets, publishers, skipped = defaultdict(set), defaultdict(dict), defaultdict(int)
    clips = {}
    for v in sorted(records, key=lambda v: (v['date'], v['id'])):
        cdn, origin, label = HOSTS[v['publisher']]
        assert v['url'].startswith(cdn) and v['poster'].startswith(cdn + 'videoframe/') and v['source'].startswith(origin)
        assert re.search(r'\.(?:mp4|m4v)$', v['url']) and v['credit'] and v['rights'] and v['style'] in STYLES
        primary, _ = primary_identifiers(v, aliases, key)
        usable = sorted({kind + ':' + key(name) for name in stated_targets(v, primary, aliases) for kind in namespaces(v, name)})
        if not usable:
            skipped['no-stated-primary-target' if primary else 'ambiguous-targets'] += 1
            continue
        clip = (re.sub(r'\W+', ' ', v['archiveTitle'].lower()).strip(), v['durationSeconds'])
        if clip in clips:
            skipped['republished-copy'] += 1
            continue
        clips[clip] = v['id']
        band, description = STYLES[v['style']]
        for target in usable:
            targets[target].add(v['id'])
        publishers[v['publisher']][v['id']] = dict(
            id=v['id'], format='video', title=v['archiveTitle'], url=v['url'], poster=v['poster'], source=v['source'],
            instrument=label, band=band + ' · ' + duration(v['durationSeconds']), date=v['date'],
            description=description, mediaType=v['mediaType'], style=v['style'], durationSeconds=v['durationSeconds'],
            credit=v['credit'], creditUrl=v['creditUrl'], rights=v['rights'], archive=v['archive'],
            archiveLabel=v['archiveLabel'], targets=usable)
    files = {}
    for publisher, videos in sorted(publishers.items()):
        payload = json.dumps(dict(version=1, videos=videos), ensure_ascii=False, separators=(',', ':'), sort_keys=True) + '\n'
        filename = 'sky-videos-' + publisher + '.json'
        write_generated(ROOT / 'dist' / filename, payload, check=check)
        files[publisher] = dict(url=filename + '?v=' + hashlib.sha256(payload.encode()).hexdigest()[:12], count=len(videos))
    index = dict(version=1, files=files, targets={k: sorted(v) for k, v in sorted(targets.items())},
                 catalogueRevision=catalogue_revision, videoCount=sum(len(v) for v in publishers.values()))
    index['revision'] = hashlib.sha256(json.dumps(index, sort_keys=True).encode()).hexdigest()[:12]
    script = ("'use strict';\n// Generated by data-tools/build-sky-videos.py; see docs/sky-guide.md.\n"
              'const SKY_VIDEO_INDEX=' + json.dumps(index, ensure_ascii=False, separators=(',', ':')) + ';\n')
    write_generated(ROOT / 'dist/sky-videos-index.js', script, check=check)
    print(index['videoCount'], 'videos;', len(targets), 'identity keys;', dict(skipped))


if __name__ == '__main__':
    build(check=build_parser().parse_args().check)
