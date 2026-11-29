'use strict';

const Planets = {
  AU_KM: 149597870.7,
  solar: new Map(PLANETS_DATA.solar.map(p => [p.key, p])),
  groups: {
    rocky: ['Каменистая планета', 'Каменистые планеты', 'rocky'],
    gas: ['Газовый гигант', 'Газовые гиганты', 'giant'],
    ice: ['Ледяной гигант', 'Ледяные гиганты', 'giant'],
  },
  ordinals: ['Первая', 'Вторая', 'Третья', 'Четвёртая', 'Пятая', 'Шестая', 'Седьмая', 'Восьмая'],
  methods: {
    'Transit': 'транзитный метод',
    'Radial Velocity': 'метод лучевых скоростей',
    'Imaging': 'прямое изображение',
    'Microlensing': 'гравитационное микролинзирование',
    'Transit Timing Variations': 'вариации времени транзитов',
    'Eclipse Timing Variations': 'вариации времени затмений',
    'Pulsar Timing': 'тайминг пульсара',
    'Pulsation Timing Variations': 'вариации времени пульсаций',
    'Orbital Brightness Modulation': 'орбитальная модуляция блеска',
    'Astrometry': 'астрометрия',
    'Disk Kinematics': 'кинематика диска',
  },
  zoneShort: {zone: 'в зоне', inner: 'у внутреннего края', outer: 'у внешнего края', hot: 'слишком близко',
    cold: 'слишком далеко', unrated: 'не оценена'},
  zoneMarks: {zone: 'в зоне обитаемости', inner: 'у края зоны обитаемости', outer: 'у края зоны обитаемости'},
  storyLabels: {observing: 'Наблюдателю', name: 'Название', history: 'История', facts: 'Интересные факты', culture: 'В культуре'},
  cache: new Map(),
  pending: new Map(),
  failed: new Set(),
  hits: [],
  preview: null,
  hover: null,

  number(value, digits = 4) {
    return Number(value).toLocaleString('ru-RU', {maximumSignificantDigits: digits});
  },
  plural(count, one, few, many) {
    const n = Math.abs(count) % 100, last = n % 10;
    return n > 10 && n < 20 ? many : last === 1 ? one : last >= 2 && last <= 4 ? few : many;
  },
  years(value) {
    const whole = Number.isInteger(value);
    return this.number(value) + ' ' + (whole ? this.plural(value, 'год', 'года', 'лет') : 'года');
  },
  hours(value) {
    if (value >= 48) return this.number(value / 24) + ' сут.';
    const minutes = Math.round(value * 60), h = Math.floor(minutes / 60), m = minutes % 60;
    return h + ' ч' + (m ? ' ' + m + ' мин' : '');
  },
  orbit(p) {
    return OrbitalMotion.planets.find(q => q.name === p.key);
  },
  distanceAU(q) {
    return Math.hypot(...OrbitalMotion.vector(q, OrbitalMotion.phase(q))) / OrbitalMotion.AU;
  },
  group(p) {
    return this.groups[p.group];
  },
  icon(p) {
    return {name: p.name, type: this.group(p)[2], typeGroup: this.group(p)[1], solar: p.key};
  },
  zoneLimits(kelvin) {
    const m = PLANETS_DATA.habitableZone,
      t = Math.min(m.maxTemperatureK, Math.max(m.minTemperatureK, kelvin)) - m.solarTemperatureK;
    return Object.fromEntries(Object.entries(m.limits).map(([key, c]) =>
      [key, c.reduce((sum, value, power) => sum + value * t ** power, 0)]));
  },
  zoneClass(flux, limits) {
    return flux > limits.recentVenus ? 'hot' : flux > limits.runawayGreenhouse ? 'inner'
      : flux >= limits.maximumGreenhouse ? 'zone' : flux >= limits.earlyMars ? 'outer' : 'cold';
  },
  solarZone(q) {
    return this.zoneClass(1 / q.a ** 2, this.zoneLimits(PLANETS_DATA.habitableZone.solarTemperatureK));
  },
  exoZone(name) {
    if (!this.zoneIndex) {
      this.zoneIndex = new Map();
      for (const [kind, names] of Object.entries(PLANETS_DATA.habitableZone.planets))
        for (const planet of names) this.zoneIndex.set(planet, kind);
    }
    return this.zoneIndex.get(name) || 'hot';
  },
  zoneKind(p) {
    return p.solar ? this.solarZone(OrbitalMotion.planets.find(q => q.name === p.solar)) : this.exoZone(p.name);
  },
  zoneMark(p) {
    return this.zoneMarks[this.zoneKind(p)] || '';
  },
  zoneSuffix(p) {
    const mark = this.zoneMark(p);
    return mark ? ' · ' + mark : '';
  },
  zoneText(kind, solar) {
    return {
      zone: 'да', inner: 'у внутреннего края — только по оптимистической оценке',
      outer: 'у внешнего края — только по оптимистической оценке',
      hot: 'нет — слишком близко к ' + (solar ? 'Солнцу' : 'звезде'),
      cold: 'нет — слишком далеко от ' + (solar ? 'Солнца' : 'звезды'), unrated: 'не оценена',
    }[kind];
  },
  zoneNotes() {
    return [
      'Оценка по потоку излучения звезды на орбите планеты: модель <a href="' + PLANETS_DATA.habitableZone.source +
        '" target="_blank" rel="noopener">Kopparapu et al. 2014 ↗</a> для планеты массой с Землю.',
      'Зона лежит между пределами «неудержимого парника» и «максимального парника». Край зоны — между ними и оптимистическими пределами «недавней Венеры» и «раннего Марса».',
      'Положение в зоне ничего не говорит о воде, атмосфере и жизни. У планет-гигантов оценка относится только к расстоянию от звезды.',
    ];
  },
  atmospheres(bar) {
    const atm = bar / 1.01325, source = Number(bar.toPrecision(2));
    for (let digits = 1; digits < 6; digits++) {
      const rounded = Number(atm.toPrecision(digits));
      if (Number((rounded * 1.01325).toPrecision(2)) === source) return rounded;
    }
    return atm;
  },
  icons() {
    return PLANETS_DATA.solar.map(p => this.icon(p));
  },
  mark(q, p, sun) {
    if (p.x < -6 || p.x > width + 6 || p.y < -6 || p.y > height + 6) return;
    const radius = Math.min(11, Math.max(4, Math.hypot(p.x - sun.x, p.y - sun.y) / 2));
    this.hits.push({key: 'planet-' + q.name, solar: true, planet: q, host: object('sol'), p, radius});
  },
  hit(x, y) {
    if (!this.hits.length || !(cam.span < 0.01)) return;
    let closest, distance = Infinity;
    for (const hit of this.hits) {
      const d = Math.hypot(x - hit.p.x, y - hit.p.y);
      if (d <= hit.radius && d < distance) {
        closest = hit;
        distance = d;
      }
    }
    if (closest) return closest;
    const label = MapLabels.placed.find(b => b.key.startsWith('planet-') &&
      x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
    return label && this.hits.find(hit => hit.key === label.key);
  },

  located(key) {
    if (!key.startsWith('planet-')) return Exoplanets.hits.find(hit => hit.key === key);
    return cam.span < 0.01 ? this.hits.find(hit => hit.key === key) : undefined;
  },
  active() {
    const p = this.preview;
    if (!p) return null;
    if (p.state === state && p.flying === !!state.flight && !state.tutorialStep && !zenMode &&
        !state.destroyed.includes(p.host.id)) return p;
    this.dismiss(false);
    return null;
  },
  select(hit) {
    const card = $('flightCard');
    if (this.preview?.key !== hit.key) card.scrollTop = card.querySelector('.card-scroll').scrollTop = 0;
    this.preview = {key: hit.key, solar: !!hit.solar, planet: hit.planet, host: hit.host, state, flying: !!state.flight};
    card.dataset.planet = '';
    if (Route.feedbackPending) Route.flushFeedback();
    else renderUI();
  },
  dismiss(render = true) {
    if (!this.preview) return false;
    this.preview = null;
    delete $('flightCard').dataset.planet;
    if (render) renderUI();
    return true;
  },
  hoverAt(hit, x, y) {
    this.hover = hit ? {key: hit.key, x, y} : null;
  },
  drawMarks() {
    const preview = this.active(), chosen = preview && this.located(preview.key), hover = this.hover;
    if (chosen) circle(chosen.p.x, chosen.p.y, chosen.planet.type === 'giant' ? 9 : 7, '#646464', 0.8, [2, 3]);
    if (!hover) return;
    const hit = Exoplanets.hit(hover.x, hover.y);
    if (hit?.key !== hover.key) {
      this.hover = null;
      MapPointer.pending = true;
    } else if (hit.key !== preview?.key) circle(hit.p.x, hit.p.y, hit.planet.type === 'giant' ? 9 : 7, '#969696', 0.6, [2, 4]);
  },
  shipDistance(p) {
    if (p.solar) {
      if (p.planet === OrbitalMotion.earth && OrbitalMotion.onEarth(state)) return 0;
      const sun = Cosmology.physicalDistance(state.ship, p.host);
      return sun < 1
        ? Space.distance(state.ship, Space.point(OrbitalMotion.planetPosition(p.planet, OrbitalMotion.phase(p.planet))))
        : sun;
    }
    return !state.flight && state.current === p.host.id ? 0 : Cosmology.physicalDistance(state.ship, p.host);
  },
  distanceHTML(d) {
    const au = d / OrbitalMotion.AU;
    return d < 0.01
      ? this.number(au, 3) + ' <small>а.е.</small>'
      : compact(d) + ' <small>св. лет</small>';
  },
  summary(p) {
    const d = this.shipDistance(p), fact = ([label, key]) => key.value ? [label, key.value] : null;
    if (p.solar) {
      const planet = this.solar.get(p.planet.name), keys = this.solarKeys(planet, p.planet, this.solar.get(OrbitalMotion.earth.name));
      return {name: planet.name, here: d === 0,
        type: this.group(planet)[0] + ' · ' + this.ordinals[planet.order - 1].toLocaleLowerCase('ru') + ' от Солнца',
        caption: 'РАССТОЯНИЕ ДО ПЛАНЕТЫ', distance: d > 0 ? this.distanceHTML(d) : '',
        facts: [...[keys[0], keys[1], keys[2], keys[3]].map(fact), ['Зона обитаемости', this.zoneShort[this.solarZone(p.planet)]]]};
    }
    const keys = this.exoKeys(p.host, p.planet, null, 'ready'), orbit = keys[4][1].value, near = d < 0.01,
      facts = [keys[1], keys[2], keys[3], keys[4]].map(fact).filter(Boolean),
      zone = ['Зона обитаемости', this.zoneShort[this.exoZone(p.planet.name)]];
    return {name: p.planet.name, here: false,
      type: 'Экзопланета · ' + Exoplanets.types[p.planet.type].toLocaleLowerCase('ru') + ' · система ' + p.host.name,
      caption: d > 0 && near ? 'РАССТОЯНИЕ ДО ЗВЕЗДЫ ПЛАНЕТЫ' : 'РАССТОЯНИЕ ДО ПЛАНЕТЫ',
      distance: d === 0 ? (orbit ? '≈ ' + orbit.replace(' а.е.', ' <small>а.е.</small>') : '')
        : Number.isFinite(d) ? this.distanceHTML(d) : '',
      facts: [...facts.length ? facts : [['Радиус, масса и орбита', 'не измерены']], zone]};
  },
  renderCard() {
    const p = this.active();
    if (!p) return false;
    const info = this.summary(p), esc = SkyGuide.escape;
    UIPatch.set($('flightCard'), 'hidden', false);
    UIPatch.toggle($('flightCard'), 'in-flight', false);
    UIContent.text($('phaseTag'), paused ? 'ПАУЗА' : info.here ? 'ВЫ ЗДЕСЬ' : 'ПЛАНЕТА');
    UIContent.text($('targetName'), info.name);
    UIContent.text($('targetType'), info.type);
    UIPatch.set($('distanceRow'), 'hidden', !info.distance);
    UIContent.text($('distanceCaption'), info.caption);
    UIContent.html($('targetDistance'), info.distance);
    UIContent.html($('planetFacts'), '<span class="eyebrow">О ПЛАНЕТЕ</span>' + info.facts.map(([label, value]) =>
      '<div><span>' + esc(label) + '</span><b>' + esc(value) + '</b></div>').join(''));
    UIPatch.set($('launchBtn'), 'hidden', true);
    UIPatch.set($('objectCardBtn'), 'hidden', false);
    return true;
  },
  locate(p) {
    if (p.solar) return this.focusSolar(this.solar.get(p.planet.name));
    Exoplanets.focus(p.host);
    if (!this.preview) this.select(p);
  },

  shard(name) {
    let h = 2166136261;
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
    return String((h >>> 0) % PLANETS_DATA.details.shardCount);
  },
  details(name) {
    return this.cache.get(this.shard(name))?.planets[name] || null;
  },
  detailsState(name) {
    const s = this.shard(name);
    return this.cache.has(s) ? 'ready' : this.failed.has(s) ? 'failed' : 'pending';
  },
  validPicture(p) {
    try {
      return !!p.id && !!p.title && !!p.credit && !!p.rights && new URL(p.url).protocol === 'https:' &&
        new URL(p.source).protocol === 'https:';
    } catch {
      return false;
    }
  },
  validDetails(d) {
    const text = v => typeof v === 'string' && v.length > 0 && v.length < 4000;
    const measured = v => v === undefined || Array.isArray(v) && Number.isFinite(v[0]);
    return !!d && (d.year === undefined || Number.isInteger(d.year)) && (d.facility === undefined || text(d.facility)) &&
      ['temperature', 'insolation', 'density', 'starTemperature'].every(k => measured(d[k])) &&
      (d.wikipedia === undefined || [d.wikipedia.en, d.wikipedia.ru].some(text)) &&
      (d.story === undefined || text(d.story.title) && text(d.story.lead)) &&
      (d.image === undefined || this.validPicture(d.image));
  },
  async ensure(name) {
    const s = this.shard(name);
    if (this.cache.has(s) || this.failed.has(s)) return false;
    if (!this.pending.has(s)) this.pending.set(s, Promise.resolve().then(async () => {
      try {
        const entry = PLANETS_DATA.details.files[s], embedded = globalThis.PARUS_CATALOG_FILES?.[entry.url.split('?')[0]];
        let data;
        if (embedded) data = JSON.parse(embedded);
        else {
          const response = await fetch(entry.url);
          if (!response.ok) throw Error('Planet details HTTP ' + response.status);
          data = await response.json();
        }
        if (data.version !== 1 || !Array.isArray(data.references) || Object.keys(data.planets).length !== entry.count)
          throw Error('Planet details version');
        for (const [key, value] of Object.entries(data.planets))
          if (this.shard(key) !== s || !this.validDetails(value)) throw Error('Planet details record');
        this.cache.set(s, data);
      } catch {
        this.failed.add(s);
      } finally {
        this.pending.delete(s);
      }
    }));
    await this.pending.get(s);
    return true;
  },

  wikipediaLink(title, language) {
    const esc = SkyGuide.escape, label = 'Википедия: ' + title + (language === 'en' ? ' (на английском)' : ''),
      url = 'https://' + language + '.wikipedia.org/wiki/' + encodeURIComponent(title.replace(/ /g, '_'));
    return ' <a class="object-wikipedia" href="' + esc(url) + '" target="_blank" rel="noopener noreferrer" title="' +
      esc(label) + '" aria-label="' + esc(label) + '"><span aria-hidden="true">W</span></a>';
  },
  storyHTML(story) {
    if (!story?.lead) return '';
    const esc = SkyGuide.escape, more = cut => cut ? ' <span class="object-story-more">…</span>' : '',
      url = 'https://ru.wikipedia.org/wiki/' + encodeURIComponent(story.title.replace(/ /g, '_'));
    return '<section class="object-section object-stories"><h3>Об объекте</h3><p class="object-story-lead">' +
      esc(story.lead) + more(story.leadTruncated) + '</p>' +
      (story.sections || []).map(part => '<details class="object-story-part" data-kind="' + part.kind + '"><summary>' +
        this.storyLabels[part.kind] + '</summary><p>' + esc(part.text) + more(part.truncated) + '</p></details>').join('') +
      '<p class="object-story-source">Текст: <a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">Википедия, «' +
      esc(story.title) + '» ↗</a> · CC BY-SA 4.0</p></section>';
  },
  rowsHTML(rows) {
    return '<dl class="object-facts">' + rows.filter(Boolean).map(([label, value, info]) =>
      '<div class="fact-row"><dt>' + label + (info ? ObjectCard.tip(label, info, value) : '') + '</dt><dd>' + value +
      '</dd></div>').join('') + '</dl>';
  },
  sourcesHTML(links) {
    return '<p class="object-sources">' + links.map(([url, label]) =>
      '<a href="' + SkyGuide.escape(url) + '" target="_blank" rel="noopener">' + label + ' ↗</a>').join('') + '</p>';
  },
  flightNote: '<p class="object-note">Планета — не цель перелёта: «Ковчег» летает к звёздам, а планеты можно рассматривать на карте и в карточках.</p>',

  measured(p, key, unit) {
    const [value, uncertainty] = p.physical[key], decimals = n => (String(n).split('.')[1] || '').length,
      places = uncertainty ? Math.max(decimals(value), decimals(uncertainty)) : 0,
      text = n => Math.abs(n).toLocaleString('ru-RU', {minimumFractionDigits: places, maximumFractionDigits: 8});
    return (text(value) + (uncertainty ? ' ± ' + text(uncertainty) : '') + ' ' + unit).trim();
  },
  cited(p, key) {
    const letter = p.physical[key][2], text = PLANETS_DATA.metadata.solar.references[letter];
    return [letter === '*'
      ? 'В таблице JPL значение выведено из других приведённых в ней величин.'
      : 'Первоисточник по таблице JPL: ' + SkyGuide.escape(text)];
  },
  solarObject(p) {
    return {id: 'planet-' + p.id, kind: 'planet', name: p.name, planetMedia: p.media, planetLead: p.media[0].id,
      galleryHeading: 'Снимки'};
  },
  solarKeys(p, q, earth) {
    const f = p.physical, home = p === earth, distance = this.distanceAU(q), days = f.orbitYears[0] * 365.25,
      moons = p.moons.count, ratio = f.meanRadiusKm[0] / earth.physical.meanRadiusKm[0];
    return [
      ['От Солнца сейчас', {value: this.number(distance, 3) + ' а.е.', note: this.number(distance * this.AU_KM / 1e6, 3) + ' млн км',
        info: ['Положение на кеплеровой орбите с элементами JPL на эпоху J2000 по времени наблюдателя. Взаимные возмущения планет не учитываются.']}],
      ['Радиус', {value: home ? this.number(f.meanRadiusKm[0], 5) + ' км' : this.number(ratio, ratio >= 10 ? 4 : 3) + ' R⊕',
        note: home ? 'средний' : this.number(f.meanRadiusKm[0], 5) + ' км',
        info: ['Средний радиус' + (home ? '.' : ' в радиусах Земли.'), ...this.cited(p, 'meanRadiusKm')]}],
      ['Масса', {value: home ? this.number(f.mass1e24Kg[0], 5) + ' × 10²⁴ кг' : this.number(f.mass1e24Kg[0] / earth.physical.mass1e24Kg[0], 3) + ' M⊕',
        note: home ? '' : this.number(f.mass1e24Kg[0], 5) + ' × 10²⁴ кг', info: this.cited(p, 'mass1e24Kg')}],
      ['Год', {value: days < 800 ? this.number(days, 4) + ' сут.' : this.years(Number(f.orbitYears[0].toPrecision(4))),
        note: home ? 'сидерический' : days < 800 ? this.number(f.orbitYears[0], 3) + ' земного года' : this.number(days, 4) + ' земных сут.', info: ['Сидерический период обращения вокруг Солнца.', ...this.cited(p, 'orbitYears')]}],
      ['Солнечные сутки', {value: this.hours(p.sheet.solarDayHours), note: 'от полудня до полудня',
        info: ['Средние солнечные сутки по данным JPL Horizons.']}],
      ['Спутники', {value: moons ? String(moons) : 'нет', note: moons ? this.plural(moons, 'известный', 'известных', 'известных') : '',
        info: ['Число известных естественных спутников по сводке JPL Solar System Dynamics.']}],
    ];
  },
  solarZoneRow(q) {
    const limits = this.zoneLimits(PLANETS_DATA.habitableZone.solarTemperatureK), au = flux => this.number(1 / Math.sqrt(flux), 3);
    return ['Зона обитаемости', this.zoneText(this.solarZone(q), true) + ' <small>зона у Солнца: ' +
      au(limits.runawayGreenhouse) + '–' + au(limits.maximumGreenhouse) + ' а.е., с оптимистическими краями ' +
      au(limits.recentVenus) + '–' + au(limits.earlyMars) + ' а.е.</small>',
      [...this.zoneNotes(), 'Планета отнесена к зоне по большой полуоси орбиты.']];
  },
  solarOrbitRows(p, q) {
    const f = p.physical, km = au => this.number(au * this.AU_KM / 1e6, 4) + ' млн км';
    return [
      ['Большая полуось', this.number(q.a, 6) + ' а.е. <small>' + km(q.a) + '</small>'],
      ['Эксцентриситет', this.number(q.e, 4)],
      ['Перигелий и афелий', this.number(q.a * (1 - q.e), 4) + ' – ' + this.number(q.a * (1 + q.e), 4) + ' а.е. <small>' +
        km(q.a * (1 - q.e)) + ' – ' + km(q.a * (1 + q.e)) + '</small>', ['Рассчитаны по большой полуоси и эксцентриситету.']],
      ['Наклонение к эклиптике', this.number(Math.abs(q.i) < 0.001 ? 0 : Math.abs(q.i), 4) + '°'],
      ['Период обращения', this.number(f.orbitYears[0], 6) + ' года <small>' + this.number(f.orbitYears[0] * 365.25, 6) + ' сут.</small>',
        ['Сидерический период.', ...this.cited(p, 'orbitYears')]],
      ['Средняя орбитальная скорость', this.number(p.sheet.orbitalSpeedKmS, 4) + ' км/с'],
      this.solarZoneRow(q),
    ];
  },
  solarBodyRows(p, earth) {
    const f = p.physical, s = p.sheet, giant = p.group !== 'rocky', retrograde = f.rotationDays[0] < 0,
      rotation = Math.abs(f.rotationDays[0]), kelvin = s.surfaceTemperatureK ?? s.oneBarTemperatureK,
      level = giant ? ['У планет-гигантов нет твёрдой поверхности: радиус, ускорение и температура отнесены к уровню, где давление равно 1 бар.'] : [];
    return [
      ['Тип', this.group(p)[0]],
      ['Экваториальный радиус', this.measured(p, 'equatorialRadiusKm', 'км'), [...level, ...this.cited(p, 'equatorialRadiusKm')]],
      ['Средний радиус', this.measured(p, 'meanRadiusKm', 'км') +
        (p === earth ? '' : ' <small>' + this.number(f.meanRadiusKm[0] / earth.physical.meanRadiusKm[0], 4) + ' радиуса Земли</small>'),
        this.cited(p, 'meanRadiusKm')],
      ['Масса', this.measured(p, 'mass1e24Kg', '× 10²⁴ кг') +
        (p === earth ? '' : ' <small>' + this.number(f.mass1e24Kg[0] / earth.physical.mass1e24Kg[0], 4) + ' массы Земли</small>'),
        this.cited(p, 'mass1e24Kg')],
      ['Средняя плотность', this.measured(p, 'densityGCm3', 'г/см³'), this.cited(p, 'densityGCm3')],
      ['Ускорение свободного падения', this.measured(p, 'gravityMS2', 'м/с²') +
        (p === earth ? '' : ' <small>' + this.number(f.gravityMS2[0] / earth.physical.gravityMS2[0], 3) + ' земного</small>'),
        ['На экваторе.', ...level, ...this.cited(p, 'gravityMS2')]],
      ['Вторая космическая скорость', this.measured(p, 'escapeKmS', 'км/с'), this.cited(p, 'escapeKmS')],
      ['Период вращения', (rotation >= 2 ? this.number(rotation, 6) + ' сут.' : this.number(rotation * 24, 5) + ' ч') +
        (retrograde ? ' <small>вращение обратное</small>' : ''),
        ['Сидерический период вращения вокруг оси — относительно звёзд.', ...this.cited(p, 'rotationDays')]],
      ['Солнечные сутки', this.hours(s.solarDayHours)],
      ['Наклон оси', this.number(s.obliquityDeg, 4) + '°',
        ['Угол между экватором планеты и плоскостью её орбиты.' + (s.obliquityDeg > 90 ? ' Значение больше 90° означает обратное вращение.' : '')]],
      ['Геометрическое альбедо', this.measured(p, 'geometricAlbedo', ''), this.cited(p, 'geometricAlbedo')],
      kelvin === undefined ? null : [giant ? 'Температура на уровне 1 бар' : 'Средняя температура',
        this.number(kelvin, 4) + ' K <small>' + this.number(kelvin - 273.15, 3).replace('-', '−') + ' °C</small>', level],
      s.pressureBar === undefined ? null : ['Давление у поверхности', '≈ ' + this.number(this.atmospheres(s.pressureBar), 3) +
        ' атм <small>' + this.number(s.pressureBar, 3) + ' бар в листе JPL Horizons</small>',
        ['JPL Horizons приводит давление в барах с двумя значащими цифрами. 1 атм = 1,01325 бар; значение в атмосферах округлено до точности источника.']],
      ['Спутники', p.moons.count ? String(p.moons.count) : 'известных нет'],
    ];
  },
  solarHTML(p) {
    const q = this.orbit(p), earth = this.solar.get(OrbitalMotion.earth.name), meta = PLANETS_DATA.metadata.solar,
      o = this.solarObject(p);
    return '<article class="object-card"><div class="modal-eyebrow">КАТАЛОГ / ПЛАНЕТА</div><h2>' + p.name + '</h2>' +
      this.wikipediaLink(p.story.title, 'ru') +
      '<p class="object-designation">' + this.ordinals[p.order - 1] + ' планета от Солнца · ' +
      this.group(p)[0].toLocaleLowerCase('ru') + this.zoneSuffix(this.icon(p)) + '</p>' + this.storyHTML(p.story) + SkyGuide.gallery(o) +
      ObjectCard.keysHTML(this.solarKeys(p, q, earth)) +
      '<div class="object-actions"><button class="map-size-action" id="viewPlanetOrbit">Показать орбиту ↗</button>' +
      '<button class="map-size-action" id="viewPlanetHost">Карточка Солнца</button></div>' +
      '<section class="object-section"><h3>Орбита</h3>' + this.rowsHTML(this.solarOrbitRows(p, q)) +
      '<p class="object-note">На карте орбита показана эллипсом с элементами JPL на эпоху J2000. Планета движется по нему по времени наблюдателя.</p></section>' +
      '<section class="object-section"><h3>Планета</h3>' + this.rowsHTML(this.solarBodyRows(p, earth)) + '</section>' +
      '<section class="object-section"><h3>Источники</h3>' + this.flightNote +
      this.sourcesHTML([[meta.physical, 'JPL · физические параметры планет'], [p.sheetUrl, 'JPL Horizons · ' + p.english],
        [p.moons.source, 'JPL · спутники планет'], [OrbitalMotion.sources.planets, 'JPL · элементы орбит']]) +
      '</section></article>';
  },
  open(html, o, mount) {
    const dialog = $('infoDialog'), same = dialog.open && dialog.dataset.objectId === o.id,
      reading = same ? dialog.scrollTop : 0;
    GameAnalytics.cardOpened(o);
    showDialog(html);
    dialog.dataset.objectId = o.id;
    dialog.scrollTop = reading;
    SkyGuide.mount(o);
    mount();
  },
  showSolar(key) {
    const p = this.solar.get(key);
    if (!p) return;
    this.open(this.solarHTML(p), this.solarObject(p), () => {
      $('viewPlanetOrbit').onclick = () => this.focusSolar(p);
      $('viewPlanetHost').onclick = () => showObject('sol');
    });
  },
  focusOrbits(orbits) {
    $('infoDialog').close();
    if (!ExtendedCatalog.matchesMap(object('sol'), true)) MapFilters.change('all', 'all', 'all');
    fitMapBox(orbitCurvesBox(orbits.map(q => ({pointAt: E => OrbitalMotion.planetPoint(q, E)}))), routeViewport(true));
  },
  focusSolar(p) {
    this.focusOrbits([this.orbit(p)]);
  },
  sunSectionHTML() {
    const planets = PLANETS_DATA.solar;
    return '<section class="object-section exoplanets"><h3>Планеты <span>' + planets.length + '</span></h3>' +
      '<div class="exoplanet-icons" aria-hidden="true">' + Exoplanets.iconsHTML(this.icons(), object('sol')) + '</div>' +
      '<button class="map-size-action" data-planet-system>Показать орбиты ↗</button>' +
      '<ol class="planet-links">' + planets.map(p => '<li><button class="planet-link" data-planet-card="' + p.key +
        '" data-planet-solar><strong>' + p.name + '</strong><span class="exoplanet-type">' + this.group(p)[0] + ' · ' +
        this.number(this.orbit(p).a, 3) + ' а.е. от Солнца' + this.zoneSuffix(this.icon(p)) + '</span></button></li>').join('') + '</ol>' +
      '<p class="object-note">Орбиты показаны на карте при приближении к Солнцу. Нажмите на планету на карте или в этом списке, чтобы открыть её карточку.</p></section>';
  },

  exoObject(planet, details) {
    return {id: 'exoplanet:' + planet.name, kind: 'planet', name: planet.name,
      planetMedia: details?.image ? [details.image] : [], planetLead: details?.image?.id,
      galleryHeading: 'Изображение из Википедии'};
  },
  detail(p, references, unit, note = '') {
    const [value, plus, minus, limit, ref] = p, n = v => this.number(v, 6),
      prefix = limit === 1 ? '≤ ' : limit === -1 ? '≥ ' : '',
      error = plus > 0 && minus < 0 && plus === -minus ? '± ' + n(plus) :
        [plus > 0 ? '+' + n(plus) : '', minus < 0 ? '−' + n(-minus) : ''].filter(Boolean).join(' / '),
      link = references[ref], calculated = link === Exoplanets.source,
      text = prefix + n(value) + (error ? ' ' + error : '') + (unit ? ' ' + unit : '') +
        [note, calculated ? 'расчёт NASA' : ''].filter(Boolean).map(s => ' · ' + s).join('');
    return link ? '<a href="' + SkyGuide.escape(link) + '" target="_blank" rel="noopener">' + text + '</a>' : text;
  },
  exoExtra(name) {
    const d = this.details(name), references = this.cache.get(this.shard(name))?.references || [];
    if (!d) return [];
    return [
      d.temperature && ['Равновесная температура', this.detail(d.temperature, references, 'K',
        this.number(d.temperature[0] - 273.15, 3).replace('-', '−') + ' °C')],
      d.insolation && ['Освещённость', this.detail(d.insolation, references, '', 'в единицах земной')],
      d.density && ['Средняя плотность', this.detail(d.density, references, 'г/см³')],
      d.starTemperature && ['Температура звезды', this.detail(d.starTemperature, references, 'K')],
    ].filter(Boolean);
  },
  exoZoneRow(planet) {
    const name = planet.name, kind = this.exoZone(name), d = this.details(name), m = PLANETS_DATA.habitableZone,
      flux = d?.insolation, star = d?.starTemperature, n = value => this.number(value, 3), parts = [];
    if (kind === 'unrated') {
      if (this.detailsState(name) === 'ready') parts.push('в NASA Exoplanet Archive ' +
        (!flux ? 'нет потока излучения на орбите планеты' : !star ? 'нет температуры звезды' : 'температура звезды дана только пределом'));
    } else if (star) {
      const limits = this.zoneLimits(star[0]), others = !flux ? [] :
        [...new Set([flux[1], flux[2]].filter(Number.isFinite).map(error => this.zoneClass(flux[0] + error, limits)))]
          .filter(other => other !== kind);
      parts.push(flux ? 'поток ' + n(flux[0]) + ' земного при зоне ' + n(limits.maximumGreenhouse) + '–' + n(limits.runawayGreenhouse)
        : 'поток излучения в таблице NASA округлён до нуля');
      if (others.length) parts.push('в пределах погрешности потока также: ' + others.map(other => this.zoneText(other)).join('; '));
      if (star[0] < m.minTemperatureK || star[0] > m.maxTemperatureK) parts.push('приблизительно: температура звезды ' +
        this.number(star[0]) + ' K вне диапазона модели ' + this.number(m.minTemperatureK) + '–' + this.number(m.maxTemperatureK) +
        ' K, взята его граница');
    }
    return ['Зона обитаемости' + ObjectCard.tip('Зона обитаемости', this.zoneNotes()),
      this.zoneText(kind) + parts.map(part => ' · ' + part).join('')];
  },
  exoKeys(host, planet, details, state) {
    const [, discovery, massKind, period, axis, eccentricity, mass, radius] = planet.raw, best = p => Exoplanets.best(p),
      calculated = p => Exoplanets.calculated(p), days = planet.orbit?.periodYears ? planet.orbit.periodYears * 365.25 : best(period),
      au = planet.orbit?.au ?? (Exoplanets.projectedSeparation(discovery, eccentricity) ? null : best(axis)),
      missing = 'нет в NASA Exoplanet Archive',
      massLabel = {'Msini': 'M sin(i) — нижняя оценка', 'M-R relationship': 'расчёт NASA', 'Msin(i)/sin(i)': 'из M sin(i) и наклонения'}[massKind] || '';
    return [
      ['До системы', Number.isFinite(host.d) ? {value: distanceText(host.d), note: host.name} : {reason: 'расстояние до системы неизвестно'}],
      ['Радиус', best(radius) > 0 ? {value: this.number(best(radius), 4) + ' R⊕', note: calculated(radius) ? 'расчёт NASA' : 'в радиусах Земли'} : {reason: missing}],
      ['Масса', best(mass) > 0 ? {value: this.number(best(mass), 4) + ' M⊕', note: massLabel || 'в массах Земли'} : {reason: missing}],
      ['Год', days > 0 ? {value: days < 800 ? this.number(days, 4) + ' сут.' : this.years(Number((days / 365.25).toPrecision(3))),
        note: planet.orbit?.periodDerived ? 'по полуоси и массе звезды' : 'период обращения'} : {reason: missing}],
      ['От звезды', au > 0 ? {value: this.number(au, 4) + ' а.е.', note: planet.orbit?.derived ? 'по периоду и массе звезды' : 'большая полуось'} : {reason: missing}],
      ['Открытие', details?.year ? {value: details.year + ' г.', note: this.methods[discovery] || discovery}
        : {reason: state === 'pending' ? 'данные загружаются' : state === 'failed' ? 'данные об открытии не загрузились' : missing}],
    ];
  },
  exoHTML(host, planet) {
    const esc = SkyGuide.escape, name = planet.name, details = this.details(name), state = this.detailsState(name),
      system = Exoplanets.system(host), planets = Exoplanets.planets(system), others = planets.filter(p => p !== planet),
      wiki = details?.wikipedia, o = this.exoObject(planet, details), canFocus = Exoplanets.orbits(host).length > 0,
      discovery = planet.raw[1], hostCard = !!object(host.id),
      href = Exoplanets.archive + '/overview/' + encodeURIComponent(name);
    return '<article class="object-card"><div class="modal-eyebrow">КАТАЛОГ / ЭКЗОПЛАНЕТА</div><h2>' + esc(name) + '</h2>' +
      (wiki ? this.wikipediaLink(wiki.ru || wiki.en, wiki.ru ? 'ru' : 'en') : '') +
      '<p class="object-designation">' + Exoplanets.types[planet.type] + ' · система ' + esc(host.name) + this.zoneSuffix(planet) + '</p>' +
      this.storyHTML(details?.story) + SkyGuide.gallery(o) + ObjectCard.keysHTML(this.exoKeys(host, planet, details, state)) +
      '<div class="object-actions">' +
      (canFocus ? '<button class="map-size-action" id="viewPlanetOrbit">Показать орбиты ↗</button>' : '') +
      (hostCard ? '<button class="map-size-action" id="viewPlanetHost">Карточка звезды</button>' : '') + '</div>' +
      '<section class="object-section exoplanets"><h3>Орбита и параметры</h3>' + Exoplanets.factsHTML(planet, [...this.exoExtra(name), this.exoZoneRow(planet)]) +
      (state === 'failed' ? '<p class="object-note">Дополнительные данные сейчас недоступны. <button id="planetDetailsRetry">Повторить загрузку</button></p>' : '') +
      '</section>' +
      '<section class="object-section"><h3>Открытие</h3>' + this.rowsHTML([
        details?.year && ['Год', String(details.year)],
        ['Метод', esc(this.methods[discovery] || discovery)],
        details?.facility && ['Обсерватория или проект', esc(details.facility)],
      ]) + '</section>' +
      '<section class="object-section exoplanets"><h3>Система ' + esc(host.name) + ' <span>' + planets.length + '</span></h3>' +
      (others.length ? '<ol class="planet-links">' + others.map(p => '<li><button class="planet-link" data-planet-card="' + esc(p.name) +
        '" data-planet-host="' + esc(host.id) + '"><strong>' + esc(p.name) + '</strong><span class="exoplanet-type">' +
        Exoplanets.types[p.type] + this.zoneSuffix(p) + '</span></button></li>').join('') + '</ol>'
        : '<p>Других подтверждённых планет в системе нет.</p>') + '</section>' +
      '<section class="object-section"><h3>Источники</h3>' + this.flightNote +
      this.sourcesHTML([[href, 'NASA Exoplanet Archive · ' + esc(name)]]) + '</section></article>';
  },
  mountExo(host, planet) {
    const orbit = $('viewPlanetOrbit'), card = $('viewPlanetHost'), retry = $('planetDetailsRetry');
    if (orbit) orbit.onclick = () => Exoplanets.focus(host);
    if (card) card.onclick = () => showObject(host.id);
    if (retry) retry.onclick = () => {
      this.failed.delete(this.shard(planet.name));
      this.showExo(host, planet);
    };
  },
  async showExo(host, planet) {
    const id = 'exoplanet:' + planet.name, render = () =>
      this.open(this.exoHTML(host, planet), this.exoObject(planet, this.details(planet.name)), () => this.mountExo(host, planet));
    render();
    if (!(await this.ensure(planet.name))) return;
    const dialog = $('infoDialog');
    if (dialog.open && dialog.dataset.objectId === id) render();
  },
  show(hit) {
    if (hit.solar) this.showSolar(hit.planet.name);
    else this.showExo(hit.host, hit.planet);
  },
  openLink(node) {
    if (state.tutorialStep && !node.closest('dialog')) return;
    if (node.dataset.planetSolar !== undefined) return this.showSolar(node.dataset.planetCard);
    const host = object(node.dataset.planetHost), system = Exoplanets.system(host),
      planet = system && Exoplanets.planets(system).find(p => p.name === node.dataset.planetCard);
    if (planet) this.showExo(host, planet);
  },
  setup() {
    document.addEventListener('click', event => {
      const node = event.target?.closest?.('[data-planet-card]');
      if (node) this.openLink(node);
      else if (event.target?.closest?.('[data-planet-system]')) this.focusOrbits(OrbitalMotion.planets);
    });
  },
};
globalThis.Planets = Planets;
if (typeof document !== 'undefined') Planets.setup();
