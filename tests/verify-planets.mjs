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
const rows = JSON.parse(execFileSync('python3', ['-c', 'import csv,json,sys; json.dump(list(csv.DictReader(sys.stdin)),sys.stdout)'],
  {input: frozen, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024}));
const archived = new Map(rows.map(row => [row.pl_name, row]));
assert.deepEqual(new Set(archived.keys()), names);
let records = 0, stories = 0, images = 0;
assert.equal(Object.keys(data.details.files).length, data.details.shardCount);
for (const [shard, entry] of Object.entries(data.details.files)) {
  const file = entry.url.split('?')[0], bytes = fs.readFileSync('dist/' + file), part = JSON.parse(bytes);
  assert.equal(entry.url, file + '?v=' + createHash('sha256').update(bytes).digest('hex').slice(0, 12));
  assert.equal(Object.keys(part.planets).length, entry.count);
  for (const [name, record] of Object.entries(part.planets)) {
    assert.ok(names.has(name), name + ' is a planet of the frozen snapshot');
    assert.equal(record.starTemperature?.[0], archived.get(name).st_teff === '' ? undefined : Number(archived.get(name).st_teff), name);
    for (const key of ['temperature', 'insolation', 'density', 'starTemperature']) {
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
const zone = JSON.parse(JSON.stringify(data.habitableZone));
assert.equal(zone.source, 'https://ui.adsabs.harvard.edu/abs/2014ApJ...787L..29K/abstract');
assert.deepEqual([zone.solarTemperatureK, zone.minTemperatureK, zone.maxTemperatureK], [5780, 2600, 7200]);
assert.deepEqual(zone.limits, {
  recentVenus: [1.776, 2.136e-4, 2.533e-8, -1.332e-11, -3.097e-15],
  runawayGreenhouse: [1.107, 1.332e-4, 1.58e-8, -8.308e-12, -1.931e-15],
  maximumGreenhouse: [0.356, 6.171e-5, 1.698e-9, -3.198e-12, -5.575e-16],
  earlyMars: [0.32, 5.547e-5, 1.526e-9, -2.874e-12, -5.011e-16],
}, 'coefficients of Kopparapu et al. 2014, table 1, for one Earth mass');
context.zoneRows = rows.map(row => [row.pl_name, row.pl_insol, row.st_teff, row.pl_insollim, row.st_tefflim]);
const zones = JSON.parse(run(`JSON.stringify(zoneRows.map(([name, flux, kelvin, fluxLimit, kelvinLimit]) => [name,
  flux === '' || kelvin === '' || Number(fluxLimit) || Number(kelvinLimit) ? 'unrated'
    : Planets.zoneClass(Number(flux), Planets.zoneLimits(Number(kelvin))), Planets.exoZone(name)]))`));
const counted = Object.fromEntries(Object.keys(zone.counts).map(key => [key, 0]));
for (const [name, fresh, built] of zones) {
  assert.equal(built, fresh, name + ' is placed by the insolation and the star temperature of the frozen snapshot');
  counted[fresh]++;
}
counted.outsideModel = rows.filter(row => row.pl_insol !== '' && row.st_teff !== '' && !Number(row.st_tefflim) &&
  (Number(row.st_teff) < zone.minTemperatureK || Number(row.st_teff) > zone.maxTemperatureK)).length;
assert.deepEqual(counted, zone.counts);
assert.ok(!('hot' in zone.planets) && Object.values(zone.planets).flat().length + zone.counts.hot === rows.length);
for (const [name, kind] of [['Proxima Cen b', 'zone'], ['Proxima Cen d', 'hot'], ['TRAPPIST-1 b', 'hot'], ['TRAPPIST-1 d', 'inner'],
  ['TRAPPIST-1 e', 'zone'], ['TRAPPIST-1 f', 'zone'], ['TRAPPIST-1 g', 'zone'], ['TRAPPIST-1 h', 'cold'], ['Kepler-186 f', 'zone'],
  ['Kepler-452 b', 'zone'], ['K2-18 b', 'inner'], ['51 Peg b', 'hot'], ['HR 8799 b', 'cold'], ['Oph 11 b', 'cold'],
  ['PSR B1257+12 b', 'unrated']]) assert.equal(zones.find(row => row[0] === name)[2], kind, name);
for (const planet of source.planets) {
  const text = planet.horizons.values.pressureBar?.text;
  if (text) assert.equal(text.split('=')[1].replace(/\D/g, '').replace(/^0+/, '').length, 2, planet.id + ' pressure is printed with two significant digits');
}
for (const name of ['planets-data.js', 'planets.js', 'orbital-motion.js', 'exoplanets.js', 'sky-guide.js']) {
  const stamp = createHash('sha256').update(fs.readFileSync('dist/' + name)).digest('hex').slice(0, 12);
  assert.ok(fs.readFileSync('dist/index.html', 'utf8').includes('"' + name + '?v=' + stamp + '"'), name + ' cache stamp');
}
assert.match(fs.readFileSync('data-tools/build-standalone.py', 'utf8'), /planet-details-\*\.json/);
const css = fs.readFileSync('dist/style.css', 'utf8');
assert.ok(css.includes('.flight-card[data-planet] .launch-actions>:not(#objectCardBtn)') &&
  css.includes('.flight-card:not([data-planet]) #planetFacts') &&
  css.includes('.flight-card[data-planet] .card-content>:not(#planetFacts)'), 'flight controls are hidden on the planet card');
assert.ok(fs.readFileSync('dist/index.html', 'utf8').includes('<div id="planetFacts" class="arrival-estimate planet-facts"></div>'));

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
  const label = MapLabels.placed.find(b => b.key === uranus.key);
  assert.ok(label, 'planet label is placed');
  assert.equal(Exoplanets.hit(label.x + label.w - 2, label.y + 2), uranus, 'the label opens the same planet');

  const event = {clientX: neptune.p.x, clientY: neptune.p.y, button: 0, pointerId: 1, pointerType: 'mouse'};
  assert.equal(pickMapTarget(event).planet, neptune);
  MapPointer.move(event.clientX, event.clientY);
  MapPointer.flush();
  assert.equal(canvas.style.cursor, 'pointer');
  assert.equal(Planets.hover.key, neptune.key, 'a hovered planet is marked on the map like a star');
  assert.ok(!ExoplanetTooltip.active, 'the map shows no hover tooltip for a planet');
  assert.ok(!('showMap' in ExoplanetTooltip) && !('hoverTitle' in Exoplanets) && !('hoverTitle' in Planets));
  MapPointer.leave();
  assert.equal(Planets.hover, null);
  const mini = $('flightCard'), panel = () => ({name: $('targetName').textContent, type: $('targetType').textContent,
    tag: $('phaseTag').textContent, caption: $('distanceCaption').textContent, distance: $('targetDistance').innerHTML,
    facts: $('planetFacts').innerHTML});
  select('alpha');
  const before = JSON.stringify(state), view = JSON.stringify(cam), fetched = requests.length;
  canvas.listeners.pointerdown(event);
  canvas.listeners.pointerup(event);
  assert.ok(!dialog.open, 'a click opens the small card, not the dialog');
  assert.ok('planet' in mini.dataset && Planets.preview.key === neptune.key && !mini.hidden);
  assert.equal(JSON.stringify(state), before, 'planet inspection preserves the selection and navigation');
  assert.equal(JSON.stringify(cam), view);
  let shown = panel();
  assert.equal(shown.name, 'Нептун');
  assert.equal(shown.type, 'Ледяной гигант · восьмая от Солнца');
  assert.equal(shown.tag, 'ПАУЗА');
  assert.equal(shown.caption, 'РАССТОЯНИЕ ДО ПЛАНЕТЫ');
  const planetAt = OrbitalMotion.planetPosition(neptune.planet, OrbitalMotion.phase(neptune.planet)),
    shipAu = Math.hypot(...planetAt.map((v, i) => v - state.ship.p3[i])) / OrbitalMotion.AU;
  assert.ok(shipAu > 28 && shipAu < 32, 'the ship on Earth is about 30 au from Neptune');
  assert.equal(shown.distance, Planets.number(shipAu, 3) + ' <small>а.е.</small>', 'distance runs from the ship to the planet itself');
  for (const text of ['О ПЛАНЕТЕ', 'От Солнца сейчас', '<span>Радиус</span><b>3,86 R⊕</b>', 'Масса', '17,1 M⊕', 'Год', '164,8 года',
    '<span>Зона обитаемости</span><b>слишком далеко</b>'])
    assert.ok(shown.facts.includes(text), text);
  assert.ok(!shown.facts.includes(' км'), 'the radius of a planet is counted in Earth radii');
  assert.ok(!/undefined|NaN|null|Infinity/.test(JSON.stringify(shown)));
  assert.ok($('launchBtn').hidden && !$('objectCardBtn').hidden, 'the planet card offers the object card and no launch');
  paused = false;
  renderUI();
  assert.equal(panel().tag, 'ПЛАНЕТА');
  paused = true;
  $('objectCardBtn').onclick();
  assert.ok(dialog.open && html().includes('<h2>Нептун</h2>'), 'the small card opens the full planet card');
  assert.equal(dialog.dataset.objectId, 'planet-neptune');
  assert.equal(requests.length, fetched, 'bundled planet card needs no archive request');
  dialog.close();
  $('objectInfo').onclick();
  assert.equal(dialog.dataset.objectId, 'planet-neptune', 'the info button opens the same card');
  dialog.close();
  $('objectFocus').onclick();
  const framed = cameraGoal || cam;
  assert.ok(framed.span > 2 * neptune.planet.a * OrbitalMotion.AU && framed.span < 12 * neptune.planet.a * OrbitalMotion.AU,
    'the focus button frames the orbit of the planet');
  assert.equal(Planets.preview.key, neptune.key);
  cameraGoal = null;
  cam = JSON.parse(view);
  frame();
  Planets.drawMarks();
  assert.equal(Planets.located(neptune.key).planet, neptune.planet, 'the chosen planet is found again on every frame');
  assert.equal(JSON.stringify(state), before);

  const earthHit = Planets.hits[2], docked = state.ship;
  OrbitalMotion.parkOnEarth();
  assert.ok(OrbitalMotion.onEarth(state));
  Planets.select(earthHit);
  shown = panel();
  assert.equal(shown.name, 'Земля');
  assert.ok($('distanceRow').hidden, 'the ship is parked on Earth');
  assert.ok(shown.facts.includes('5,9722 × 10²⁴ кг'));
  assert.match(shown.facts, /<span>Радиус<\\/span><b>6\\s371 км<\\/b>/);
  assert.ok(shown.facts.includes('<span>Зона обитаемости</span><b>в зоне</b>'));
  paused = false;
  renderUI();
  assert.equal(panel().tag, 'ВЫ ЗДЕСЬ');
  paused = true;
  Planets.select(uranus);
  assert.equal(panel().name, 'Уран');
  assert.ok(!$('distanceRow').hidden);
  state.ship = Space.point([0, 3, 0]);
  renderUI();
  assert.equal(panel().distance, '3,00 <small>св. лет</small>', 'far from the Sun the distance is shown in light years');
  state.ship = docked;
  state = {...state};
  renderUI();
  assert.equal(Planets.preview, null, 'a restored save drops the transient planet card');
  assert.ok(!('planet' in mini.dataset));
  assert.equal(panel().name, object('alpha').name);

  frame();
  const point = Planets.hits[7], tapPlanet = {...event, clientX: point.p.x, clientY: point.p.y};
  const tap = at => {
    canvas.listeners.pointerdown(at);
    canvas.listeners.pointerup(at);
  };
  tap(tapPlanet);
  assert.equal(Planets.preview.key, neptune.key);
  tap({...event, clientX: point.p.x + 60, clientY: point.p.y - 60});
  assert.equal(Planets.preview, null, 'a click on the empty map closes the planet card');
  assert.equal(panel().name, object('alpha').name, 'and returns the selected star');
  assert.ok(!$('launchBtn').hidden && !('planet' in mini.dataset));
  tap(tapPlanet);
  select('sirius');
  assert.equal(Planets.preview, null, 'selecting a star replaces the planet card');
  assert.equal(panel().name, object('sirius').name);
  tap(tapPlanet);
  select('alpha', false, {deferPreview: true});
  assert.ok(!Route.feedbackPending, 'a star picked on the map replaces the planet card without a deferred frame');
  assert.equal(Planets.preview, null);
  assert.equal(panel().name, object('alpha').name);
  select('sirius');
  tap(tapPlanet);
  assert.ok(Planets.dismiss() && !Planets.dismiss(), 'Escape path closes the card once');
  assert.equal(state.selected, 'sirius');
  tap(tapPlanet);
  state.flight = {};
  assert.equal(Planets.active(), null, 'a started flight replaces the planet card');
  state.flight = null;
  tap(tapPlanet);
  zenMode = true;
  assert.equal(Planets.active(), null, 'zen mode closes the planet card');
  zenMode = false;
  tap(tapPlanet);
  state.destroyed = ['sol'];
  assert.equal(Planets.active(), null, 'a destroyed star takes its planet card away');
  state.destroyed = [];
  select(null);
  renderUI();
  assert.ok(mini.hidden);
  tap(tapPlanet);
  assert.ok(!mini.hidden && panel().name === 'Нептун', 'a planet card needs no selected star');
  assert.equal(state.selected, null);
  Planets.dismiss();
  assert.ok(mini.hidden);
  const drag = {...event, clientX: uranus.p.x, clientY: uranus.p.y};
  canvas.listeners.pointerdown(drag);
  canvas.listeners.pointermove({...drag, clientX: drag.clientX + 25});
  canvas.listeners.pointerup({...drag, clientX: drag.clientX + 25});
  assert.ok(!dialog.open && !Planets.preview, 'dragging from a planet pans without opening a card');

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
  assert.deepEqual(OrbitalMotion.planets.map(q => Planets.solarZone(q)), ['hot', 'hot', 'zone', 'zone', 'cold', 'cold', 'cold', 'cold']);
  assert.deepEqual([90, 1, 0.0056].map(bar => Planets.atmospheres(bar)), [89, 1, 0.0055], 'bars become atmospheres at the precision of the source');
  Planets.showSolar('ЗЕМЛЯ');
  assert.match(html(), /6\\s371,0084 ± 0,0001 км/, 'published precision and uncertainty are kept');
  assert.match(html(), /5,97217 ± 0,00028 × 10²⁴ кг/);
  assert.match(html(), /Давление у поверхности.*<\\/dt><dd>≈ 1 атм <small>1 бар в листе JPL Horizons<\\/small>/);
  assert.ok(html().includes('Третья планета от Солнца · каменистая планета · в зоне обитаемости</p>'));
  assert.match(html(), /<dt>Радиус.*<\\/dt><dd>6\\s371 км<small>средний<\\/small>/);
  assert.match(html(), /Зона обитаемости.*<\\/dt><dd>да <small>зона у Солнца: 0,95–1,68 а.е., с оптимистическими краями 0,75–1,77 а.е.<\\/small>/);
  Planets.showSolar('ВЕНЕРА');
  assert.match(html(), /<dt>Радиус.*<\\/dt><dd>0,95 R⊕<small>6\\s051,8 км<\\/small>/);
  assert.match(html(), /6\\s051,8 ± 1,0 км <small>0,9499 радиуса Земли<\\/small>/);
  assert.match(html(), /Давление у поверхности.*<\\/dt><dd>≈ 89 атм <small>90 бар в листе JPL Horizons<\\/small>/);
  assert.match(html(), /Зона обитаемости.*<\\/dt><dd>нет — слишком близко к Солнцу <small>/);
  assert.ok(html().includes('Вторая планета от Солнца · каменистая планета</p>'));
  Planets.showSolar('МАРС');
  assert.match(html(), /Давление у поверхности.*<\\/dt><dd>≈ 0,0055 атм <small>0,0056 бар в листе JPL Horizons<\\/small>/);
  Planets.showSolar('ЮПИТЕР');
  assert.match(html(), /Зона обитаемости.*<\\/dt><dd>нет — слишком далеко от Солнца <small>/);
  assert.ok(!html().includes('Давление у поверхности'));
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
  assert.equal((sunCard.match(/а.е. от Солнца · в зоне обитаемости</g) || []).length, 2, 'Earth and Mars are marked in the list of the Sun');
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
  const exoFetched = requests.length;
  tap({clientX: pick.p.x, clientY: pick.p.y, button: 0, pointerId: 1, pointerType: 'mouse'});
  assert.ok(!dialog.open && Planets.preview.key === 'exoplanet-TRAPPIST-1 e');
  assert.equal(JSON.stringify(state), exoBefore, 'the host star stays selected');
  shown = panel();
  assert.equal(shown.name, 'TRAPPIST-1 e');
  assert.equal(shown.type, 'Экзопланета · вероятно каменистая · система ' + trappist.host.name);
  assert.equal(shown.caption, 'РАССТОЯНИЕ ДО ПЛАНЕТЫ');
  assert.equal(shown.distance, compact(Cosmology.physicalDistance(state.ship, trappist.host)) + ' <small>св. лет</small>');
  for (const text of ['Радиус', 'R⊕', 'Масса', 'M⊕', 'Год', 'сут.', 'От звезды', 'а.е.', '<span>Зона обитаемости</span><b>в зоне</b>'])
    assert.ok(shown.facts.includes(text), text);
  assert.ok(!/undefined|NaN|null|Infinity/.test(JSON.stringify(shown)));
  assert.ok($('launchBtn').hidden && !$('objectCardBtn').hidden);
  assert.equal(requests.length, exoFetched, 'the small card needs no supplement');
  const parked = {current: state.current, ship: state.ship};
  state.current = trappist.host.id;
  state.ship = Space.point(trappist.host.p3);
  renderUI();
  assert.match(panel().distance, /^≈ 0,0\\d+ <small>а\\.е\\.<\\/small>$/, 'at the host star the distance is the orbit of the planet');
  Object.assign(state, parked);
  renderUI();
  $('objectFocus').onclick();
  assert.equal(Planets.preview.key, 'exoplanet-TRAPPIST-1 e', 'showing the orbits keeps the planet card');
  assert.equal(state.selected, trappist.host.id);
  $('objectCardBtn').onclick();
  assert.ok(dialog.open && html().includes('КАТАЛОГ / ЭКЗОПЛАНЕТА') && html().includes('<h2>TRAPPIST-1 e</h2>'));
  assert.match(html(), /Большая полуось.*NASA Exoplanet Archive/);
  assert.ok(!html().includes('Равновесная температура'), 'the card opens before the supplement arrives');
  assert.match(html(), /<dt>Зона обитаемости.*<\\/dt><dd>да<\\/dd>/, 'the verdict needs no supplement');
  assert.ok(html().includes('система TRAPPIST-1 · в зоне обитаемости</p>'));
  assert.ok(html().includes('данные загружаются'));
  await Planets.pending.get(Planets.shard('TRAPPIST-1 e'));
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(JSON.stringify(state), exoBefore);
  let card = html();
  assert.ok(!/undefined|NaN|null|Infinity/.test(card));
  assert.match(Planets.exoZoneRow(trappist.planet)[1], /^да · поток 0,646 земного при зоне 0,223–0,913 · приблизительно: температура звезды 2\\s566 K вне диапазона модели 2\\s600–7\\s200 K, взята его граница$/);
  assert.ok(html().includes('<dd>' + Planets.exoZoneRow(trappist.planet)[1] + '</dd>'));
  assert.match(html(), /Kopparapu et al. 2014 ↗<\\/a> для планеты массой с Землю/);
  assert.equal((html().match(/<span class="exoplanet-type">Вероятно каменистая · в зоне обитаемости<\\/span>/g) || []).length, 2, 'TRAPPIST-1 f and g');
  assert.equal((html().match(/<span class="exoplanet-type">Вероятно каменистая · у края зоны обитаемости<\\/span>/g) || []).length, 1, 'TRAPPIST-1 d');
  const verdict = async name => {
    await Planets.ensure(name);
    return Planets.exoZoneRow({name})[1];
  };
  assert.match(await verdict('K2-18 b'), /^у внутреннего края — только по оптимистической оценке · поток [\\d,]+ земного при зоне [\\d,]+–[\\d,]+ · в пределах погрешности потока также: да$/);
  assert.match(await verdict('HR 8799 b'), /^нет — слишком далеко от звезды · поток [\\d,]+ земного при зоне [\\d,]+–[\\d,]+ · приблизительно: температура звезды 7\\s205 K вне диапазона модели/);
  assert.match(await verdict('Oph 11 b'), /^нет — слишком далеко от звезды · поток излучения в таблице NASA округлён до нуля · приблизительно: температура звезды 2\\s375 K/);
  assert.equal(await verdict('PSR B1257+12 b'), 'не оценена · в NASA Exoplanet Archive нет потока излучения на орбите планеты');
  assert.equal(await verdict('G 268-110 b'), 'не оценена · в NASA Exoplanet Archive нет температуры звезды');
  for (const text of ['Равновесная температура', 'Освещённость', 'Средняя плотность', 'Температура звезды', '2017 г.', 'транзитный метод',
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
  assert.match(card, /<dd>нет — слишком близко к звезде · поток 506 земного при зоне [\\d,]+–[\\d,]+<\\/dd>/);
  assert.ok(card.includes('система ' + pegasi.host.name + '</p>'), 'a planet outside the zone gets no mark in the heading');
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
  ' exoplanet supplements, ' + zone.counts.zone + ' planets in habitable zones checked against the frozen snapshot, map hit zones,' +
  ' small planet cards without launch, tutorial and zen gating, lazy shards, failure/retry,' +
  ' standalone and deterministic rebuild');
