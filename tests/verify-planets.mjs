import fs from 'node:fs';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const harness = fs.readFileSync('tests/verify-map.mjs', 'utf8').split('\nrun(`')[0]
  .replace('addEventListener(){}', 'addEventListener(type,handler){(this.listeners??={})[type]=handler;} setPointerCapture(){}') +
  '\nexport {context,run};';
const {context, run} = await import('data:text/javascript,' + encodeURIComponent(harness) + '#planets');
const requests = [];
const disk = async path => {
  requests.push(path);
  return {ok: true, json: async () => JSON.parse(fs.readFileSync('dist/' + path.split('?')[0], 'utf8'))};
};
context.fetch = disk;
context.requests = requests;
context.diskFetch = disk;

const data = run('PLANETS_DATA'), base = run('EXOPLANETS_DATA');
const source = JSON.parse(fs.readFileSync('data-tools/planet-sources/solar-system.json'));
const curation = JSON.parse(fs.readFileSync('data-tools/planet-sources/solar-curation.json'));
const extra = JSON.parse(fs.readFileSync('data-tools/planet-sources/nasa-pscomppars-extra.json'));
const frozen = gunzipSync(fs.readFileSync('data-tools/planet-sources/nasa-pscomppars-extra.csv.gz'));
assert.equal(createHash('sha256').update(frozen).digest('hex'), extra.sha256);
assert.equal(data.metadata.exoplanets.sha256, extra.sha256);
assert.equal(extra.baseSha256, base.metadata.sha256, 'supplement belongs to the frozen NASA snapshot');
assert.equal(extra.rows, base.metadata.planets);

assert.equal(data.solar.length, 8);
assert.deepEqual([...data.solar.map(p => p.key)], source.planets.map(p => p.key));
assert.equal(curation.records.length, source.media.length);
const mediaIds = new Set();
for (const [index, planet] of data.solar.entries()) {
  const origin = source.planets[index];
  assert.equal(planet.order, index + 1);
  for (const [key, [value, uncertainty, letter]] of Object.entries(planet.physical)) {
    assert.equal(Math.abs(value), Math.abs(origin.physical[key].value), planet.id + ' ' + key);
    assert.equal(uncertainty, origin.physical[key].uncertainty ?? null);
    assert.ok(data.metadata.solar.references[letter], 'reference ' + letter);
  }
  assert.equal(planet.moons.count, origin.moons.count);
  assert.ok(planet.story.lead.length > 100 && planet.story.title);
  assert.ok(planet.media.length >= 3, planet.id + ' gallery');
  assert.deepEqual([...planet.media.map(p => p.id)], source.media.filter(p => p.planet === planet.id).map(p => p.id));
  for (const picture of planet.media) {
    assert.ok(!mediaIds.has(picture.id));
    mediaIds.add(picture.id);
    for (const field of ['title', 'instrument', 'date', 'mediaType', 'description', 'credit', 'rights', 'archive', 'archiveLabel'])
      assert.ok(picture[field], picture.id + ' ' + field);
    for (const field of ['url', 'source', 'archive']) assert.equal(new URL(picture[field]).protocol, 'https:');
    assert.ok(!/NC|ND/.test(picture.rights), picture.id + ' licence allows reuse');
  }
}
assert.equal(mediaIds.size, curation.records.length);

const names = new Set(base.systems.flatMap(row => row[8].map(p => p[0])));
let records = 0, stories = 0, images = 0;
assert.equal(Object.keys(data.details.files).length, data.details.shardCount);
for (const [shard, entry] of Object.entries(data.details.files)) {
  const file = entry.url.split('?')[0], bytes = fs.readFileSync('dist/' + file), part = JSON.parse(bytes);
  assert.equal(entry.url, file + '?v=' + createHash('sha256').update(bytes).digest('hex').slice(0, 12));
  assert.equal(Object.keys(part.planets).length, entry.count);
  for (const [name, record] of Object.entries(part.planets)) {
    assert.ok(names.has(name), name + ' is a planet of the frozen snapshot');
    for (const key of ['temperature', 'insolation', 'density']) {
      if (!record[key]) continue;
      assert.ok(Number.isFinite(record[key][0]) && record[key][0] !== 0, name + ' ' + key);
      assert.ok(record[key][4] === null || part.references[record[key][4]].startsWith('https://'));
    }
    if (record.story) assert.ok(record.wikipedia.ru === record.story.title && /планет/i.test(record.story.lead), name);
    records++;
    stories += Number(!!record.story);
    images += Number(!!record.image);
  }
}
assert.equal(records, data.metadata.exoplanets.planets);
assert.equal(stories, data.metadata.exoplanets.leads);
assert.equal(images, data.metadata.exoplanets.images);
for (const name of ['planets-data.js', 'planets.js', 'orbital-motion.js', 'exoplanets.js', 'sky-guide.js']) {
  const stamp = createHash('sha256').update(fs.readFileSync('dist/' + name)).digest('hex').slice(0, 12);
  assert.ok(fs.readFileSync('dist/index.html', 'utf8').includes('"' + name + '?v=' + stamp + '"'), name + ' cache stamp');
}
assert.match(fs.readFileSync('data-tools/build-standalone.py', 'utf8'), /planet-details-\*\.json/);

await run(`(async () => {
  resize();
  state = initial();
  paused = true;
  state.tutorialStep = null;
  const html = () => $('dialogContent').innerHTML, dialog = $('infoDialog');
  const sun = MapLayout.project(object('sol'));
  const frame = () => {
    MapLabels.begin();
    drawObjects();
    OrbitalMotion.draw();
    Exoplanets.draw();
    MapLabels.draw();
  };
  cam = {x: sun.x, y: sun.y, span: 80 * OrbitalMotion.AU};
  frame();
  assert.deepEqual(Planets.hits.map(hit => hit.planet), OrbitalMotion.planets);
  for (const hit of Planets.hits) assert.ok(hit.radius >= 4 && hit.radius <= 11 && hit.solar && hit.host.id === 'sol');
  const neptune = Planets.hits[7], uranus = Planets.hits[6];
  assert.equal(Exoplanets.hit(neptune.p.x + 9, neptune.p.y - 4), neptune);
  assert.equal(Exoplanets.hit(neptune.p.x + 30, neptune.p.y - 30), undefined);
  assert.equal(Exoplanets.hoverTitle(neptune), 'Нептун\\nЛедяные гиганты · 2');
  assert.equal(Exoplanets.hoverTitle(Planets.hits[2]), 'Земля\\nКаменистые планеты · 4');
  const label = MapLabels.placed.find(b => b.key === uranus.key);
  assert.ok(label, 'planet label is placed');
  assert.equal(Exoplanets.hit(label.x + label.w - 2, label.y + 2), uranus, 'the label opens the same planet');

  const event = {clientX: neptune.p.x, clientY: neptune.p.y, button: 0, pointerId: 1, pointerType: 'mouse'};
  assert.equal(pickMapTarget(event).planet, neptune);
  MapPointer.move(event.clientX, event.clientY);
  MapPointer.flush();
  assert.equal(canvas.style.cursor, 'pointer');
  assert.equal($('planetTooltip').textContent, 'Нептун\\nЛедяные гиганты · 2');
  const before = JSON.stringify(state), view = JSON.stringify(cam), fetched = requests.length;
  canvas.listeners.pointerdown(event);
  canvas.listeners.pointerup(event);
  assert.ok(dialog.open && html().includes('<h2>Нептун</h2>'), 'a click opens the planet card');
  assert.equal(dialog.dataset.objectId, 'planet-neptune');
  assert.equal(JSON.stringify(state), before, 'planet inspection preserves navigation');
  assert.equal(JSON.stringify(cam), view);
  assert.equal(requests.length, fetched, 'bundled planet card needs no archive request');
  dialog.close();
  const drag = {...event, clientX: uranus.p.x, clientY: uranus.p.y};
  canvas.listeners.pointerdown(drag);
  canvas.listeners.pointermove({...drag, clientX: drag.clientX + 25});
  canvas.listeners.pointerup({...drag, clientX: drag.clientX + 25});
  assert.ok(!dialog.open, 'dragging from a planet pans without opening a card');

  cam = {x: sun.x, y: sun.y, span: 80 * OrbitalMotion.AU};
  frame();
  state.tutorialStep = 'target';
  assert.equal(pickMapTarget(event).planet, undefined, 'planets stay inert during the tutorial');
  state.tutorialStep = null;
  zenMode = true;
  assert.equal(pickMapTarget(event).planet, undefined, 'planets stay inert in zen mode');
  zenMode = false;
  cam.span = 0.02;
  frame();
  assert.equal(Planets.hits.length, 0, 'zooming out clears Solar hit zones');
  assert.equal(Exoplanets.hit(neptune.p.x, neptune.p.y), undefined);
  cam.span = 80 * OrbitalMotion.AU;
  state.destroyed = ['sol'];
  frame();
  assert.equal(Planets.hits.length, 0, 'a destroyed Sun has no planets to open');
  assert.ok(!Exoplanets.cardHTML(object('sol')));
  state.destroyed = [];
  frame();
  assert.equal(Planets.hits.length, 8);

  const earth = PLANETS_DATA.solar[2];
  for (const p of PLANETS_DATA.solar) {
    Planets.showSolar(p.key);
    const card = html();
    assert.ok(!/undefined|NaN|null|Infinity/.test(card), p.name + ' card has no broken value');
    assert.ok(card.includes('КАТАЛОГ / ПЛАНЕТА') && card.includes('<h2>' + p.name + '</h2>'));
    assert.equal((card.match(/<figure /g) || []).length, p.media.length, p.name + ' gallery');
    assert.ok(card.indexOf('data-photo="' + p.media[0].id + '"') < card.indexOf('data-photo="' + p.media[1].id + '"'));
    assert.ok(card.includes('ru.wikipedia.org/wiki/' + encodeURIComponent(p.story.title.replace(/ /g, '_'))));
    assert.ok(card.includes(SkyGuide.escape(p.story.lead.slice(0, 60))) && card.includes('CC BY-SA 4.0'));
    assert.ok(card.includes(p.sheetUrl.replace(/&/g, '&amp;')) && card.includes(PLANETS_DATA.metadata.solar.physical));
    assert.ok(card.includes('не цель перелёта'));
    assert.ok(card.includes('<h3 id="stellarGalleryTitle">Снимки</h3>'));
    assert.ok(card.indexOf('</h2>') < card.indexOf('Об объекте') && card.indexOf('Об объекте') < card.indexOf('id="stellarMedia"'),
      'the description sits between the title and the gallery: ' + p.key);
    assert.equal(card.includes('вращение обратное'), p.physical.rotationDays[0] < 0, p.name + ' rotation sense');
    assert.equal(card.includes('Температура на уровне 1 бар'), p.group !== 'rocky');
    assert.equal(card.includes('радиуса Земли'), p !== earth);
    assert.ok(card.includes('<dt>Спутники</dt><dd>' + (p.moons.count || 'известных нет') + '</dd>'));
  }
  assert.deepEqual(PLANETS_DATA.solar.filter(p => p.physical.rotationDays[0] < 0).map(p => p.id), ['venus', 'uranus']);
  Planets.showSolar('ЗЕМЛЯ');
  assert.match(html(), /6\\s371,0084 ± 0,0001 км/, 'published precision and uncertainty are kept');
  assert.match(html(), /5,97217 ± 0,00028 × 10²⁴ кг/);
  assert.match(html(), /Давление у поверхности/);
  Planets.showSolar('САТУРН');
  assert.match(html(), /95,16 массы Земли/);
  Planets.showSolar('ЮПИТЕР');
  assert.ok(html().includes('<video '), 'Jupiter rotation video');
  assert.ok(html().includes('CC BY'), 'processed Juno frame keeps its licence');
  const stateBefore = JSON.stringify(state);
  $('viewPlanetOrbit').onclick();
  assert.ok(!dialog.open);
  assert.equal(JSON.stringify(state), stateBefore, 'showing an orbit does not select or fly');
  const goal = cameraGoal || cam, jupiter = OrbitalMotion.planets[4];
  assert.ok(goal.span > 2 * jupiter.a * OrbitalMotion.AU && goal.span < 12 * jupiter.a * OrbitalMotion.AU, 'camera frames the orbit');
  Planets.showSolar('МАРС');
  $('viewPlanetHost').onclick();
  assert.equal(dialog.dataset.objectId, 'sol');
  const sunCard = html();
  assert.equal((sunCard.match(/<button class="planet-link" data-planet-card="[^"]+" data-planet-solar>/g) || []).length, 8);
  assert.ok(sunCard.includes('Планеты <span>8</span>'));
  const link = (dataset, inDialog = true) => ({dataset, closest: selector => inDialog && selector === 'dialog' ? dialog : null});
  Planets.openLink(link({planetCard: 'МЕРКУРИЙ', planetSolar: ''}));
  assert.equal(dialog.dataset.objectId, 'planet-mercury');
  dialog.close();
  state.tutorialStep = 'target';
  Planets.openLink(link({planetCard: 'МАРС', planetSolar: ''}, false));
  assert.ok(!dialog.open, 'target-panel icons stay inert during the tutorial');
  state.tutorialStep = null;
  Exoplanets.renderTargetIcons(object('sol'));
  assert.equal(($('targetPlanets').innerHTML.match(/data-planet-solar/g) || []).length, 8);

  const find = async name => {
    const host = await ExtendedCatalog.resolve(Exoplanets.search(MapDetails.searchKey(name), 'all')[0]);
    return {host, planet: Exoplanets.planets(Exoplanets.system(host)).find(p => p.name === name)};
  };
  const trappist = await find('TRAPPIST-1 e');
  select(trappist.host.id);
  cam.x = MapLayout.project(trappist.host).x;
  cam.y = MapLayout.project(trappist.host).y;
  cam.span = 0.0000025;
  frame();
  const pick = Exoplanets.hits.find(hit => hit.planet === trappist.planet);
  assert.ok(pick && Exoplanets.hit(pick.p.x, pick.p.y) === pick);
  const exoBefore = JSON.stringify(state);
  Planets.cache.clear();
  const tap = {clientX: pick.p.x, clientY: pick.p.y, button: 0, pointerId: 1, pointerType: 'mouse'};
  canvas.listeners.pointerdown(tap);
  canvas.listeners.pointerup(tap);
  assert.ok(dialog.open && html().includes('КАТАЛОГ / ЭКЗОПЛАНЕТА') && html().includes('<h2>TRAPPIST-1 e</h2>'));
  assert.match(html(), /Большая полуось.*NASA Exoplanet Archive/);
  assert.ok(!html().includes('Равновесная температура'), 'the card opens before the supplement arrives');
  assert.ok(html().includes('данные загружаются'));
  await Planets.pending.get(Planets.shard('TRAPPIST-1 e'));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(JSON.stringify(state), exoBefore);
  let card = html();
  assert.ok(!/undefined|NaN|null|Infinity/.test(card));
  for (const text of ['Равновесная температура', 'Освещённость', 'Средняя плотность', '2017 г.', 'транзитный метод',
    'Об объекте', 'CC BY-SA 4.0', 'Система TRAPPIST-1 <span>7</span>', 'data-planet-card="TRAPPIST-1 f"', 'не цель перелёта'])
    assert.ok(card.includes(text), text);
  assert.ok(card.indexOf('</h2>') < card.indexOf('Об объекте') && card.indexOf('Об объекте') < card.indexOf('object-key-facts'),
    'the description sits right under the title');
  if (card.includes('id="stellarMedia"')) assert.ok(card.indexOf('Об объекте') < card.indexOf('id="stellarMedia"'));
  assert.equal((card.match(/<button class="planet-link"/g) || []).length, 6, 'sibling planets are linked');
  Planets.openLink(link({planetCard: 'TRAPPIST-1 f', planetHost: trappist.host.id}));
  assert.ok(html().includes('<h2>TRAPPIST-1 f</h2>'));
  assert.equal(dialog.dataset.objectId, 'exoplanet:TRAPPIST-1 f');
  $('viewPlanetHost').onclick();
  assert.equal(dialog.dataset.objectId, trappist.host.id);
  assert.equal((html().match(/<button class="planet-link" data-planet-card="TRAPPIST-1 /g) || []).length, 7, 'star card links its planets');
  assert.match(html(), /Параметры планет/);

  const pegasi = await find('51 Peg b');
  await Planets.showExo(pegasi.host, pegasi.planet);
  card = html();
  assert.match(card, /Равновесная температура[^<]*<\\/dt><dd><a href="https:\\/\\/exoplanetarchive\\.ipac\\.caltech\\.edu\\/docs\\/pscp_calc\\.html"[^>]*>[^<]*расчёт NASA/);
  assert.ok(card.includes('1995 г.') && card.includes('метод лучевых скоростей') && card.includes('Haute-Provence Observatory'));
  assert.ok(card.includes('Других подтверждённых планет в системе нет.'));
  assert.equal((card.match(/<figure /g) || []).length, 1, 'article image');
  assert.ok(card.includes('Изображение из Википедии'));

  let plain;
  for (const row of EXOPLANETS_DATA.systems) {
    for (const p of row[8]) {
      await Planets.ensure(p[0]);
      const d = Planets.details(p[0]);
      if (d && !d.story && !d.image && !d.wikipedia && d.year && row[6]) plain = p[0];
    }
    if (plain) break;
  }
  const bare = await find(plain);
  await Planets.showExo(bare.host, bare.planet);
  card = html();
  assert.ok(!card.includes('Об объекте') && !card.includes('object-wikipedia') && !card.includes('stellar-gallery'),
    'no description is invented for a planet without an article');
  assert.ok(!/undefined|NaN|null|Infinity/.test(card));

  Planets.cache.clear();
  globalThis.fetch = async () => ({ok: false, status: 503});
  await Planets.showExo(pegasi.host, pegasi.planet);
  assert.ok(html().includes('Дополнительные данные сейчас недоступны') && html().includes('<h2>51 Peg b</h2>'));
  assert.match(html(), /Большая полуось/);
  globalThis.fetch = diskFetch;
  $('planetDetailsRetry').onclick();
  await Planets.pending.get(Planets.shard('51 Peg b'));
  await Promise.resolve();
  await Promise.resolve();
  assert.ok(html().includes('1995 г.') && !html().includes('Дополнительные данные сейчас недоступны'), 'retry loads the supplement');

  Planets.cache.clear();
  globalThis.fetch = async () => ({ok: true, json: async () => ({version: 1, references: [], planets: {}})});
  await Planets.showExo(pegasi.host, pegasi.planet);
  assert.ok(Planets.failed.size === 1 && Planets.cache.size === 0, 'an invalid shard fails closed');
  Planets.failed.clear();
  globalThis.fetch = diskFetch;

  Planets.cache.clear();
  const slow = Planets.showExo(trappist.host, trappist.planet);
  showObject('sol');
  await slow;
  assert.equal(dialog.dataset.objectId, 'sol', 'a late supplement never reopens a closed planet card');
  dialog.close();
})()`);

const embedded = {};
for (const entry of Object.values(data.details.files)) {
  const file = entry.url.split('?')[0];
  embedded[file] = fs.readFileSync('dist/' + file, 'utf8');
}
context.PARUS_CATALOG_FILES = embedded;
context.fetch = async () => {
  throw Error('standalone build must not fetch');
};
await run(`(async () => {
  Planets.cache.clear();
  assert.ok(await Planets.ensure('Proxima Cen b'));
  assert.equal(Planets.details('Proxima Cen b').year, 2016);
})()`);
execFileSync('python3', ['-B', 'data-tools/build-planets.py', '--check']);
console.log('PASS planets: ' + data.solar.length + ' Solar System cards with ' + mediaIds.size + ' curated frames, ' + records +
  ' exoplanet supplements, map hit zones, tutorial and zen gating, lazy shards, failure/retry, standalone and deterministic rebuild');
