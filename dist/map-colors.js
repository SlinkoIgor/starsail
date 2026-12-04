'use strict';
const MapColors = {
  temperatureRange: [2400, 35000],
  // Each stop has a color for dark and light backgrounds.
  temperatureStops: [
    [2400, '#ff6a3d', '#b33e25'],
    [3200, '#ff8f4d', '#b34917'],
    [4000, '#ffb066', '#a95511'],
    [5000, '#ffd08a', '#a05d0b'],
    [5800, '#ffe9b8', '#8b6e10'],
    [6600, '#fff6e0', '#78716b'],
    [7500, '#f4f6ff', '#626f8a'],
    [9500, '#d6e2ff', '#496bab'],
    [14000, '#b3c8ff', '#395fb2'],
    [22000, '#98b4ff', '#3452a8'],
    [35000, '#86a4ff', '#304798'],
  ],
  redshiftRange: [0.0003, 15],
  redshiftStops: [
    [0.0003, '#fff7e0', '#896f2e'],
    [0.001, '#fff1bd', '#916b1a'],
    [0.003, '#ffe88c', '#9b6805'],
    [0.008, '#ffdc5c', '#a46106'],
    [0.02, '#ffc23d', '#a9560e'],
    [0.045, '#ff9a2e', '#b54a12'],
    [0.09, '#ff6f2a', '#bd3e24'],
    [0.2, '#ff4530', '#bd3032'],
    [0.6, '#e62a4a', '#ab2c49'],
    [2.5, '#c9274f', '#922550'],
    [15, '#9c2148', '#77204b'],
  ],
  blueshiftRange: [0.0003, 15],
  blueshiftStops: [
    [0.0003, '#e3edff', '#576f98'],
    [0.001, '#b4ccff', '#4766aa'],
    [0.003, '#86a8ff', '#355ab5'],
  ],
  dwarfScale: [50000, 41400, 31400, 15700, 9700, 8080, 7220, 6510, 5920, 5660, 5270, 4440, 3850, 3060, 2300],
  steps: 64,
  fadeSteps: 4,
  glyphStrength: 0.73,
  lightGlyphStrength: 0.5,
  localRange: 4e6,
  lightSpeed: 299792.458,
  apexSpeed: 371,
  apexDirection: [264.14, 48.26],
  galaxyZero: 3.4,
  warmStep: 0.2,
  warmReach: 4,
  coolSpan: 1.2,
  coolLevels: 4,
  coolReach: 0.85,
  coolInk: '#cfddff',
  lightCoolInk: '#4a649d',
  clusterCatalog: 'Gaia-Clusters',
  ramps: new Map(),
  rows: null,
  records: new WeakMap(),
  limits: null,
  lookup: undefined,
  apexVector: null,
  mode() {
    return COLOR_THEMES[theme]?.objects || '';
  },
  row(gray) {
    if (this.rows?.theme !== theme) this.rows = {theme, grays: new Map()};
    let row = this.rows.grays.get(gray);
    if (!row) this.rows.grays.set(gray, (row = []));
    return row;
  },
  ink(o, gray) {
    if (!o || COLOR_THEMES[theme]?.objects !== 'physical') return gray;
    if (typeof ExpeditionTutorial !== 'undefined' &&
        (ExpeditionTutorial.targetId() || (o.id === 'proxima' && state.tutorialStep))) return gray;
    const record = this.facts(o), tone = record.tone;
    if (tone || record.cool) {
      const row = this.row(gray);
      return (row[2 * this.steps + tone + record.cool * (2 * this.steps + 1)] ??= this.tint(tone, record.cool, gray));
    }
    if (record.step < 0) return gray;
    const row = this.row(gray);
    return (row[record.step] ??= this.shade(this.ramp('temperature')[record.step], gray));
  },
  channels(color) {
    const h = String(color).slice(1), hex = h.length === 3 ? h[0] + h[0] + h[1] + h[1] + h[2] + h[2] : h;
    return /^[0-9a-f]{6}$/i.test(hex) ? [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)) : null;
  },
  shade(color, gray, weight = 1) {
    const p = COLOR_THEMES[theme], light = theme === 'light-spectrum';
    const tone = this.channels(gray), target = this.channels(color);
    if (!tone || !target) return gray;
    const ink = this.channels(p.ink), paper = this.channels(p.bg),
      neutral = this.channels(paint(gray)) || target,
      glyph = light ? this.lightGlyphStrength : this.glyphStrength,
      strength = clamp(1 - (0.2126 * tone[0] + 0.7152 * tone[1] + 0.0722 * tone[2]) / 248, 0, 1),
      emphasis = clamp((strength - glyph) / (1 - glyph), 0, 1) * (light ? 0.25 : 0.4),
      relativeStrength = Math.min(1, strength / glyph),
      presence = light ? 0.8 + 0.2 * relativeStrength : relativeStrength ** 0.6;
    return 'rgb(' + target.map((v, i) => {
      const tinted = strength >= glyph ? v + (ink[i] - v) * emphasis : paper[i] + (v - paper[i]) * presence;
      return Math.round(neutral[i] + (tinted - neutral[i]) * weight);
    }).join(',') + ')';
  },
  tint(tone, cool, gray) {
    const size = Math.abs(tone), share = cool / this.coolLevels * this.coolReach,
      coolInk = theme === 'light-spectrum' ? this.lightCoolInk : this.coolInk;
    if (!size) return this.shade(coolInk, gray, share);
    const base = this.ramp(tone > 0 ? 'redshift' : 'blueshift')[size - 1];
    return this.shade(cool ? blendInk(base, coolInk, share) : base, gray, Math.max(Math.min(1, size / this.fadeSteps), share));
  },
  value(name, index) {
    const [low, high] = this[name + 'Range'];
    return low * (high / low) ** (index / (this.steps - 1));
  },
  ramp(name) {
    const light = theme === 'light-spectrum', key = light ? name + '-light' : name,
      channel = light ? 2 : 1;
    let colors = this.ramps.get(key);
    if (colors) return colors;
    const stops = this[name + 'Stops'];
    colors = [];
    for (let i = 0; i < this.steps; i++) {
      const value = this.value(name, i);
      let n = 1;
      while (n < stops.length - 1 && stops[n][0] < value) n++;
      const a = stops[n - 1], b = stops[n];
      colors.push(blendInk(a[channel], b[channel], clamp(Math.log(value / a[0]) / Math.log(b[0] / a[0]), 0, 1)));
    }
    this.ramps.set(key, colors);
    return colors;
  },
  step(name, value) {
    const [low, high] = this[name + 'Range'];
    return Math.round(clamp(Math.log(value / low) / Math.log(high / low), 0, 1) * (this.steps - 1));
  },
  facts(o) {
    const known = this.records.get(o), curated = o.facts?.class;
    if (known && known.data === o.catalogData && known.measurements === o.catalogMeasurements && known.spectral === o.spectral &&
      known.curated === curated && known.measured === o.temperatureK && known.catalogued === o.redshift && known.p3 === o.p3)
      return known;
    const kind = o.kind, galaxy = kind === 'galaxy' && !o.synthetic ? this.galaxy(o) : null, observed = this.observed(o, galaxy),
      record = {data: o.catalogData, measurements: o.catalogMeasurements, spectral: o.spectral, curated, measured: o.temperatureK,
        catalogued: o.redshift, p3: o.p3, shift: observed ?? this.cosmological(o), observed: observed !== null,
        colour: galaxy ? galaxy.value : null, age: 0, temperature: 0, step: -1, tone: 0, cool: 0};
    const shift = this.shiftStep(record.shift), cool = this.coolness(record.colour);
    record.tone = clamp(shift + this.warmth(record.colour) - (shift < 0 ? cool : 0), -this.steps, this.steps);
    record.cool = shift < 0 ? 0 : cool;
    if (kind === 'star' || kind === 'home')
      record.temperature = o.temperatureK > 0 && !o.synthetic ? o.temperatureK : this.spectralTemperature(MapDetails.spectralClass(o));
    else if (kind === 'cluster' && !o.synthetic) {
      record.colour = this.globular(o);
      if (record.colour !== null) record.temperature = this.colorTemperature(record.colour);
      else if ((record.age = this.clusterAge(o))) record.temperature = this.populationTemperature(record.age);
    }
    if (record.temperature > 0) record.step = this.step('temperature', record.temperature);
    this.records.set(o, record);
    return record;
  },
  tables() {
    if (this.lookup !== undefined) return this.lookup;
    if (typeof COLOR_INDICES === 'undefined') return (this.lookup = null);
    const galaxies = COLOR_INDICES.galaxies, clusters = COLOR_INDICES.globulars, glade = new Map(),
      index = part => new Map(part.names.map((name, i) => [name, i]));
    let id = 0;
    galaxies.glade.steps.forEach((step, i) => glade.set((id += step), galaxies.glade.values[i]));
    return (this.lookup = {glade, ngc: index(galaxies.ngc), ungc: index(galaxies.ungc),
      globulars: new Map(clusters.names.map((name, i) => [this.alias(name), clusters.values[i]]))});
  },
  alias(name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^(ngc|ic)0+/, '$1');
  },
  source(o, catalog) {
    return o.catalogKey === catalog && o.catalogData || o.catalogMeasurements?.find(q => q.catalog === catalog)?.data || null;
  },
  galaxy(o) {
    const tables = this.tables();
    if (!tables) return null;
    const data = COLOR_INDICES.galaxies, nearby = tables.ungc.get(this.source(o, 'Nearby-Galaxies')?.name), named = tables.ngc.get(o.ngc),
      value = data.ungc.values[nearby] ?? data.ngc.values[named] ?? tables.glade.get(this.source(o, 'GLADE+')?.['GLADE+']) ?? null,
      velocity = data.ungc.velocities[nearby] ?? data.ngc.velocities[named] ?? null;
    return {value: value === null ? null : value / COLOR_INDICES.scale, velocity};
  },
  warmth(value) {
    return value === null ? 0 : Math.round(clamp((value - this.galaxyZero) / this.warmStep, 0, this.warmReach));
  },
  coolness(value) {
    return value === null ? 0 : Math.round(clamp((this.galaxyZero - value) / this.coolSpan, 0, 1) * this.coolLevels);
  },
  globular(o) {
    const tables = this.tables();
    if (!tables || MapDetails.group(o) !== 'stellar-cluster') return null;
    for (const name of [o.ngc, o.name, ...(o.aliases || [])]) {
      const value = tables.globulars.get(this.alias(name));
      if (value !== undefined) return value / COLOR_INDICES.scale;
    }
    return null;
  },
  apex() {
    if (this.apexVector) return this.apexVector;
    const [l, b] = this.apexDirection.map(v => v * Math.PI / 180);
    return (this.apexVector = [Math.cos(b) * Math.cos(l), Math.cos(b) * Math.sin(l), Math.sin(b)]);
  },
  observed(o, galaxy) {
    if (o.synthetic) return null;
    if (galaxy && galaxy.velocity !== null) return galaxy.velocity / this.lightSpeed;
    const glade = this.source(o, 'GLADE+');
    if (typeof glade?.zhelio === 'number') return glade.zhelio;
    if (typeof o.redshift === 'number') return o.redshift;
    const flows = this.source(o, 'Cosmicflows-4'), p = o.p3;
    if (typeof flows?.VcmbKmS !== 'number' || !p) return null;
    const distance = Math.hypot(p[0], p[1], p[2]), apex = this.apex(),
      toward = distance ? (p[0] * apex[0] + p[1] * apex[1] + p[2] * apex[2]) / distance : 0;
    return (flows.VcmbKmS - this.apexSpeed * toward) / this.lightSpeed;
  },
  cosmological(o) {
    const p = o.p3;
    if (!p) return 0;
    const distance = Math.hypot(p[0], p[1], p[2]);
    if (!o.synthetic && distance < this.localRange) return 0;
    const group = Cosmology.group(o);
    return !group || group.id === 'local-group' ? 0 : this.distanceShift(distance);
  },
  distanceLimits() {
    if (this.limits) return this.limits;
    const values = [], rate = u => Math.exp(u) / Math.sqrt(Cosmology.omegaM * Math.exp(3 * u) + Cosmology.omegaL);
    let from = 0, distance = 0;
    for (let i = 0; i < this.steps; i++) {
      const to = Math.log1p(this.value('redshift', i)), h = (to - from) / 8;
      let sum = rate(from) + rate(to);
      for (let n = 1; n < 8; n++) sum += rate(from + n * h) * (n % 2 ? 4 : 2);
      distance += sum * h / 3;
      values.push(distance / Cosmology.H0);
      from = to;
    }
    return (this.limits = values);
  },
  distanceShift(distance) {
    const limits = this.distanceLimits(), last = limits.length - 1;
    if (!(distance > 0)) return 0;
    if (distance <= limits[0]) return this.redshiftRange[0] * distance / limits[0];
    if (distance >= limits[last]) return this.redshiftRange[1];
    let lo = 0, hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (limits[mid] <= distance) lo = mid;
      else hi = mid;
    }
    return this.value('redshift', lo + Math.log(distance / limits[lo]) / Math.log(limits[hi] / limits[lo]));
  },
  shiftStep(z) {
    const [low, high] = this.redshiftRange, size = Math.abs(z);
    if (!(size >= low)) return 0;
    const n = 1 + Math.min(this.steps - 1, Math.floor(Math.log(size / low) / Math.log(high / low) * (this.steps - 1) + 1e-9));
    return z < 0 ? -n : n;
  },
  shift(o) {
    return this.facts(o).shift;
  },
  tone(o) {
    return this.facts(o).tone;
  },
  temperature(o) {
    return this.facts(o).temperature;
  },
  temperatureStep(o) {
    return this.facts(o).step;
  },
  clusterAge(o) {
    if (typeof CLUSTER_AGES === 'undefined') return 0;
    return (CLUSTER_AGES.ages[this.source(o, this.clusterCatalog)?.ID] || 0) / CLUSTER_AGES.scale;
  },
  populationColor(age) {
    const knots = CLUSTER_AGES.model.knots, last = knots.length - 1;
    if (age <= knots[0][0]) return knots[0][1];
    if (age >= knots[last][0]) return knots[last][1];
    let n = 1;
    while (knots[n][0] < age) n++;
    const a = knots[n - 1], b = knots[n];
    return a[1] + (b[1] - a[1]) * (age - a[0]) / (b[0] - a[0]);
  },
  colorTemperature(index) {
    return 4600 * (1 / (0.92 * index + 1.7) + 1 / (0.92 * index + 0.62));
  },
  populationTemperature(age) {
    return this.colorTemperature(this.populationColor(age));
  },
  spectralTemperature(text) {
    const s = String(text || '').split(/\s*\+\s*(?=\S)/)[0].replace(/^[^A-Za-z]+/, '').trim();
    if (!s) return 0;
    let m = /^D[A-Z]*\s*(\d+(?:\.\d+)?)/.exec(s);
    if (m) return Number(m[1]) > 0 ? 50400 / Number(m[1]) : 0;
    if (/^(?:D[A-Z]|WD)/.test(s)) return 0;
    if (/^W[NCOR]/.test(s)) return 40000;
    if ((m = /^([LTY])\s*(\d+(?:\.\d+)?)?/.exec(s)))
      return m[1] === 'Y' ? 400 : m[1] === 'L' ? 2250 - 100 * Number(m[2] || 5) : 1300 - 80 * Number(m[2] || 5);
    if ((m = /^([CRNS])(?:-[RNJH])?\s*(\d)/.exec(s)))
      return Math.max(2400, {C: 4500 - 230 * m[2], R: 4800 - 200 * m[2], N: 3100 - 60 * m[2], S: 3600 - 120 * m[2]}[m[1]]);
    m = /^(?:sd|sg|esd|usd|d|g|c|k)?\s*([OBAFGKMobafgkm])\s*(\d+(?:\.\d+)?)?/.exec(s);
    if (!m) return 0;
    const x = 'OBAFGKM'.indexOf(m[1].toUpperCase()) * 2 + Math.min(9.9, Number(m[2] ?? 5)) / 5,
      i = Math.floor(x), scale = this.dwarfScale;
    return scale[i] * (scale[i + 1] / scale[i]) ** (x - i);
  },
};
globalThis.MapColors = MapColors;
