#!/usr/bin/env python3
"""Freeze short object descriptions from the already matched Wikipedia articles.

Article identity comes from sky-sources/wikipedia.json; nothing is matched by
name here. Russian text is used when the frozen interlanguage title resolves to
the same Wikidata item, otherwise the English article. Leads come from the
CirrusSearch plain text, observing, naming, history and culture sections from
TextExtracts. Discoverers and discovery years come from Wikidata and are kept
only when the Russian or English article text names the same person or year;
dates need at least year precision.
"""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import ssl
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / 'data-tools/sky-sources'
AGENT = 'ParusAtlas/1.0 (educational astronomy atlas; https://github.com/; catalogue enrichment)'
SECTIONS = {
    'ru': [
        ('observing', re.compile(r'^(?:наблюдени[ея]|условия наблюдени|местоположение и условия наблюдени|видимость|'
                                 r'наблюдение в любительск|любительские наблюдени|как найти|поиск на небе|положение на небе)', re.I)),
        ('name', re.compile(r'^(?:название|названия|происхождение названия|имя|наименование|этимология|обозначени[ея])$', re.I)),
        ('history', re.compile(r'^(?:история(?: открытия| изучения| наблюдений| исследования| исследований)?|открытие)$', re.I)),
        ('facts', re.compile(r'^(?:интересные факты|любопытные факты)$', re.I)),
        ('culture', re.compile(r'^(?:в культуре|в массовой культуре|в мифологии|мифология|в астрологии)$', re.I)),
    ],
    'en': [
        ('observing', re.compile(r'^(?:observation|observations|observing|visibility|amateur observation|'
                                 r'amateur astronomy|viewing|finding|location and visibility)$', re.I)),
        ('name', re.compile(r'^(?:name|names|nomenclature|etymology|naming|nomenclature and history)$', re.I)),
        ('history', re.compile(r'^(?:history|discovery|observational history|observation history|'
                               r'history of observation|discovery and naming|discovery and observation)$', re.I)),
        ('culture', re.compile(r'^(?:in culture|in popular culture|cultural significance|mythology|in mythology)$', re.I)),
    ],
}
ABBREVIATIONS = re.compile(
    r'(?:\b(?:г|гг|св|т|е|др|им|см|км|тыс|млн|млрд|ок|прибл|лат|англ|греч|араб|т\.е|т\.к|напр|вв|в|н|э|'
    r'St|Dr|Mr|Mrs|No|Vol|approx|ca|e\.g|i\.e|vs|al|Jr|Sr)|\b[A-ZА-ЯЁ])\.$')
MAINTENANCE = re.compile(
    r'Википедия:К |Пояснение причин|Не удаляйте шаблон|основывайте свои аргументы|Возможно, её необходимо|'
    r'снять этот шаблон|Переименовать в предложенное|'
    r'^(?:Эт[ау] (?:страниц|стать)[уаи]|В этой статье|This (?:article|section) (?:needs|may|has|is)|'
    r'Please help improve|Learn how and when to remove)', re.I)
HATNOTE = re.compile(r'^(?:Не следует путать|Не путать|Запрос «|У этого термина|Not to be confused|For other uses|'
                     r'This article is about)', re.I)
LEAD_LIMIT = 900
SECTION_LIMIT = 1100


def context():
    try:
        return ssl.create_default_context()
    except ssl.SSLError:
        return ssl.create_default_context(cafile='/etc/ssl/cert.pem')


class Client:
    def __init__(self, cache, interval):
        self.cache, self.interval, self.last = cache, interval, 0.0
        self.ssl = context()
        cache.mkdir(parents=True, exist_ok=True)

    def get(self, url, data=None):
        name = hashlib.sha256((url + '\n' + (data or '')).encode()).hexdigest()
        path = self.cache / (name + '.json')
        if path.exists():
            return json.loads(path.read_text())
        for attempt in range(6):
            wait = self.last + self.interval - time.monotonic()
            if wait > 0:
                time.sleep(wait)
            self.last = time.monotonic()
            request = urllib.request.Request(url, data=data.encode() if data else None, headers={
                'User-Agent': AGENT, 'Accept': 'application/json',
                **({'Content-Type': 'application/x-www-form-urlencoded'} if data else {})})
            try:
                with urllib.request.urlopen(request, timeout=90, context=self.ssl) as response:
                    payload = json.loads(response.read())
                break
            except urllib.error.HTTPError as error:
                if error.code not in (429, 500, 502, 503, 504) or attempt == 5:
                    raise
                time.sleep(int(error.headers.get('Retry-After') or 0) or 10 * (attempt + 1))
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
                if attempt == 5:
                    raise
                time.sleep(10 * (attempt + 1))
        path.write_text(json.dumps(payload, ensure_ascii=False))
        return payload

    def query(self, language, **params):
        api = 'https://' + language + '.wikipedia.org/w/api.php'
        body = urllib.parse.urlencode(dict(action='query', format='json', formatversion=2, maxlag=5, **params))
        return self.get(api, body)


def sentences(text):
    parts, start = [], 0
    for match in re.finditer(r'[.!?…](?=\s+[«"(\[]?[A-ZА-ЯЁ0-9])', text):
        piece = text[start:match.end()]
        if ABBREVIATIONS.search(piece.rstrip()):
            continue
        parts.append(piece.strip())
        start = match.end()
    if text[start:].strip():
        parts.append(text[start:].strip())
    return parts


def trim(text, limit):
    text = re.sub(r'\s+', ' ', text).strip()
    if len(text) <= limit:
        return text, False
    kept = ''
    for sentence in sentences(text):
        if len(kept) + len(sentence) + 1 > limit:
            break
        kept = (kept + ' ' + sentence).strip()
    return (kept or text[:limit].rsplit(' ', 1)[0] + '…'), True


def usable(paragraph):
    if len(paragraph) < 40 or paragraph.endswith(':'):
        return False
    return not re.search(r'\\displaystyle|\{\\|\{\{|\}\}|^\W*$', paragraph)


def clean_lead(text):
    text = re.sub(r'\s*\((?:\s*[;,]?\s*)\)', '', text or '')
    text = re.sub(r'\[\d+\]|\[источник не указан[^\]]*\]', '', text)
    text = re.sub(r'\s+([,.;:])', r'\1', re.sub(r'\s+', ' ', text)).strip()
    kept = [s for s in sentences(text) if not MAINTENANCE.search(s)]
    while kept and HATNOTE.search(kept[0]):
        kept.pop(0)
    return ' '.join(kept)


def mentioned(name, text):
    last = re.sub(r',.*$', '', name).split()[-1]
    return len(last) > 2 and last[:max(4, len(last) - 2)] in text


def section_texts(extract, language):
    found = {}
    pieces = re.split(r'^(={2,})\s*(.*?)\s*\1\s*$', extract or '', flags=re.M)
    index = 1
    while index + 2 < len(pieces):
        level, heading, body = len(pieces[index]), pieces[index + 1], pieces[index + 2]
        index += 3
        if level != 2:
            continue
        nested = []
        while index + 2 < len(pieces) and len(pieces[index]) > 2:
            nested.append(pieces[index + 2])
            index += 3
        for kind, pattern in SECTIONS[language]:
            if kind not in found and pattern.search(heading.strip()):
                paragraphs = [clean_lead(p) for p in (body + '\n' + '\n'.join(nested)).split('\n')]
                paragraphs = [p for p in paragraphs if usable(p)]
                if paragraphs:
                    text, cut = trim(' '.join(paragraphs[:4]), SECTION_LIMIT)
                    found[kind] = dict(heading=heading.strip(), text=text, truncated=cut)
    return found


def wanted(headings, language):
    return [h for h in headings or [] if any(p.search(h.strip()) for _, p in SECTIONS[language])]


def year_of(value, precision):
    match = re.match(r'^([+-]?)(\d{1,})-', value or '')
    if not match or int(precision) < 9 or match[1] == '-':
        return None
    return int(match[2])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path(tempfile.gettempdir()) / 'parus-object-stories')
    parser.add_argument('--output', type=Path, default=SOURCES / 'object-stories.json')
    parser.add_argument('--interval', type=float, default=1.1)
    parser.add_argument('--limit', type=int, default=0)
    args = parser.parse_args()
    client = Client(args.cache, args.interval)
    source = json.loads((SOURCES / 'wikipedia.json').read_text())
    records = [r for r in source['records'] if r.get('matches')]
    if args.limit:
        records = records[:args.limit]
    docs, reasons = {}, Counter()

    def cirrus(language, key, values):
        for start in range(0, len(values), 50):
            chunk = values[start:start + 50]
            params = dict(prop='cirrusdoc', cdincludes='opening_text|heading|wikibase_item|text_bytes')
            params['titles' if key == 'title' else 'pageids'] = '|'.join(chunk)
            data = client.query(language, **params)
            normalized = {n['from']: n['to'] for n in data['query'].get('normalized', [])}
            pages = {p.get('title'): p for p in data['query'].get('pages', [])}
            for value in chunk:
                page = pages.get(normalized.get(value, value)) if key == 'title' else next(
                    (p for p in data['query'].get('pages', []) if str(p.get('pageid')) == value), None)
                doc = ((page or {}).get('cirrusdoc') or [{}])[0].get('source')
                yield value, page, doc
            if start // 50 % 20 == 0:
                print(language, 'cirrusdoc', start + len(chunk), 'of', len(values), flush=True)

    russian = [r for r in records if r.get('russianTitle')]
    by_title = {r['russianTitle']: r for r in russian}
    for title, page, doc in cirrus('ru', 'title', list(by_title)):
        record = by_title[title]
        if not doc or not page or page.get('missing'):
            reasons['ru-missing'] += 1
        elif record.get('wikidata') and doc.get('wikibase_item') != record['wikidata']:
            reasons['ru-other-wikidata-item'] += 1
        else:
            docs[record['pageId']] = dict(language='ru', title=page['title'], pageId=page['pageid'], doc=doc)
    english = [r for r in records if r['pageId'] not in docs]
    by_id = {r['pageId']: r for r in english}
    for pageid, page, doc in cirrus('en', 'pageid', list(by_id)):
        if not doc or not page or page.get('missing'):
            reasons['en-missing'] += 1
        else:
            docs[pageid] = dict(language='en', title=page['title'], pageId=page['pageid'], doc=doc)
    witnesses = {}
    crossed = [a for a, d in docs.items() if d['language'] == 'ru' and a.isdigit()]
    for pageid, page, doc in cirrus('en', 'pageid', crossed):
        if doc and doc.get('wikibase_item') == docs[pageid]['doc'].get('wikibase_item'):
            witnesses[pageid] = clean_lead(doc.get('opening_text'))

    stories = {}
    for article, entry in docs.items():
        lead, cut = trim(clean_lead(entry['doc'].get('opening_text')), LEAD_LIMIT)
        if len(lead) < 60:
            reasons[entry['language'] + '-no-lead'] += 1
            lead = ''
        stories[article] = dict(language=entry['language'], title=entry['title'], pageId=entry['pageId'],
                                wikidata=entry['doc'].get('wikibase_item'), lead=lead, leadTruncated=cut,
                                sections={}, headings=wanted(entry['doc'].get('heading'), entry['language']))
    queue = [a for a, s in stories.items() if s['headings']]
    print('sections to read', len(queue), flush=True)
    for number, article in enumerate(queue, 1):
        story = stories[article]
        data = client.query(story['language'], prop='extracts', explaintext=1, exsectionformat='wiki',
                            pageids=story['pageId'])
        page = (data['query'].get('pages') or [{}])[0]
        story['sections'] = section_texts(page.get('extract'), story['language'])
        if number % 200 == 0:
            print('sections', number, 'of', len(queue), flush=True)

    items = sorted({s['wikidata'] for s in stories.values() if s.get('wikidata')})
    discovery = {}
    for start in range(0, len(items), 150):
        chunk = items[start:start + 150]
        query = ('SELECT ?item ?who ?ru ?en ?time ?precision WHERE { VALUES ?item { ' +
                 ' '.join('wd:' + q for q in chunk) + ' } '
                 'OPTIONAL { ?item wdt:P61 ?who. '
                 'OPTIONAL { ?who rdfs:label ?ru. FILTER(LANG(?ru) = "ru") } '
                 'OPTIONAL { ?who rdfs:label ?en. FILTER(LANG(?en) = "en") } } '
                 'OPTIONAL { ?item p:P575/psv:P575 [ wikibase:timeValue ?time; wikibase:timePrecision ?precision ]. } '
                 'FILTER(BOUND(?who) || BOUND(?time)) }')
        data = client.get('https://query.wikidata.org/sparql', urllib.parse.urlencode(dict(query=query, format='json')))
        for row in data['results']['bindings']:
            item = row['item']['value'].rsplit('/', 1)[1]
            entry = discovery.setdefault(item, dict(by={}, years=set()))
            if 'who' in row and ('ru' in row or 'en' in row):
                entry['by'].setdefault(row['who']['value'], dict(ru=row.get('ru', {}).get('value'),
                                                                 en=row.get('en', {}).get('value')))
            if 'time' in row:
                year = year_of(row['time']['value'], row['precision']['value'])
                if year:
                    entry['years'].add(year)
        print('wikidata', start + len(chunk), 'of', len(items), flush=True)
    for article, story in stories.items():
        found = discovery.get(story.get('wikidata'))
        story.pop('headings')
        if not found:
            continue
        year = min(found['years']) if len(found['years']) == 1 else None
        own = ' '.join([story['lead'], *(s['text'] for s in story['sections'].values())])
        texts = {story['language']: own}
        if article in witnesses:
            texts['en'] = witnesses[article]
        everything = ' '.join(texts.values())
        confirmed = year if year and re.search(r'(?<!\d)' + str(year) + r'(?!\d)', everything) else None
        if year and not confirmed:
            reasons['discovery-year-unconfirmed'] += 1
        by = [names.get('ru') or names['en'] for names in found['by'].values()
              if any(names.get(language) and mentioned(names[language], text) for language, text in texts.items())][:3]
        if found['by'] and not by:
            reasons['discoverer-unconfirmed'] += 1
        if by or confirmed:
            story['discovery'] = dict(by=by, year=confirmed, wikidataYears=sorted(found['years']),
                                      wikidataDiscoverers=[n.get('ru') or n['en'] for n in found['by'].values()],
                                      confirmedBy='wikipedia-' + '+'.join(sorted(texts)))
    for story in stories.values():
        reasons['with-lead'] += bool(story['lead'])
        reasons['with-sections'] += bool(story['sections'])
        reasons['with-discovery'] += 'discovery' in story
        for kind in story['sections']:
            reasons['section-' + kind] += 1
    result = dict(version=1, generatedAt=datetime.now(timezone.utc).isoformat(timespec='seconds'),
                  method='Frozen Wikipedia article identities; CirrusSearch opening_text, TextExtracts sections, '
                         'Wikidata P61/P575 with year precision',
                  licence=dict(wikipedia='CC BY-SA 4.0', wikidata='CC0 1.0'),
                  summary=dict(sorted(reasons.items())),
                  stories=dict(sorted(stories.items())))
    temporary = args.output.with_suffix('.tmp')
    temporary.write_text(json.dumps(result, ensure_ascii=False, indent=1) + '\n')
    temporary.replace(args.output)
    print(json.dumps(result['summary'], ensure_ascii=False))


if __name__ == '__main__':
    main()
