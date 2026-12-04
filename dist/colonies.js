'use strict';
// Colonies. Every stop leaves a seed; settlement spreads from it to every
// catalogued object as a sphere at the chosen speed (0.1 c by default) on the
// observer's clock. This is
// bookkeeping only: flight physics, catalogue records and coordinates are
// never changed here. Model, assumptions and limits: docs/colonies.md.
const Colonies = {
  // Default probe speed relative to the local Hubble flow, in units of c. The
  // expedition's own setting is state.colonies.speed and applies from the
  // moment it is changed: the clock keeps the speed of every earlier interval.
  speed: 0.1,
  // Star formation ends and the last red dwarfs fade after about 10^14 years
  // (Adams & Laughlin 1997, Rev. Mod. Phys. 69, 337). Nothing is settled later.
  deadline: 1e14,
  // Same boundary as Cosmology.isCosmic: closer pairs do not recede.
  localLimit: 1e6,
  kindNames: {home: 'Солнце', star: 'Звёзды', pulsar: 'Пульсары', blackhole: 'Чёрные дыры', nebula: 'Туманности',
    cluster: 'Скопления', galaxy: 'Галактики', quasar: 'Квазары', structure: 'Нити и сверхскопления'},
  index: null, loading: null, error: '', failedAt: -Infinity, marks: [],
  derived: null, stamp: 0, grid: null, counted: null, scratch: new Float32Array(3),

  blank() {
    return {version: 1, enabled: false, auto: true, speed: this.speed, beams: false, mutation: false, mutationRate: 0.001, aggression: 0.2,
      seeds: [], clock: [[0, 0, true, 0]]};
  },
  settleable(o) {
    return !!o && Object.hasOwn(this.kindNames, o.kind) && !o.atlasOnly && !!o.p3?.every(Number.isFinite);
  },
  normalize(c) {
    const out = this.blank(), number = (v, fallback, lo, hi) => Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : fallback;
    out.enabled = c.enabled === true;
    out.auto = c.auto !== false;
    out.speed = number(c.speed, out.speed, 0, 1);
    out.beams = c.beams === true;
    out.mutation = c.mutation === true;
    out.mutationRate = number(c.mutationRate, out.mutationRate, 0, 0.05);
    out.aggression = number(c.aggression, out.aggression, 0, 1);
    const seen = new Set();
    out.seeds = (Array.isArray(c.seeds) ? c.seeds : [])
      .filter(s => s && typeof s.id === 'string' && Array.isArray(s.p3) && s.p3.length === 3 &&
        s.p3.every(Number.isFinite) && Number.isFinite(s.u) && s.u >= 0)
      .sort((a, b) => a.u - b.u)
      .filter(s => !seen.has(s.id) && seen.add(s.id))
      .map(s => ({id: s.id, p3: [...s.p3], u: s.u, ...(s.assumed ? {assumed: true} : {})}));
    const clock = (Array.isArray(c.clock) ? c.clock : [])
      .filter(q => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]) && q[0] >= 0 && q[1] >= 0)
      .map(q => [q[0], q[1], q[2] !== false, number(q[3], this.speed, 0, 1)]);
    for (let i = clock.length - 1; i > 0; i--) if (clock[i][0] < clock[i - 1][0]) clock.splice(i, 1);
    if (clock.length && clock[0][0] === 0) out.clock = clock;
    else out.clock[0][3] = out.enabled ? out.speed : 0;
    return out;
  },
  restore(upgraded, saved = upgraded) {
    const c = saved.colonies;
    upgraded.colonies = c?.version === 1 && Array.isArray(c.seeds) ? this.normalize(c) : this.blank();
    // Older saves can still have a running wave without an explicit opt-in.
    // Saves that are already paused keep their recorded clock as-is.
    if (!upgraded.colonies.enabled && upgraded.colonies.clock.at(-1)[3] > 0) this.track(upgraded);
  },
  setEnabled(enabled) {
    const c = state.colonies;
    if (c.enabled === enabled) return;
    this.track();
    c.enabled = enabled;
    if (enabled && !c.seeds.length) c.seeds.push({id: 'sol', p3: [0, 0, 0], u: state.universeElapsed || 0});
    this.track();
    this.clearPlans();
  },
  clearPlans() {
    MissionPlanner.cache.clear();
    MissionPlanner.fuelLimitCache.clear();
    FlightQueue.cache = null;
    FlightEstimate.idleKey = null;
  },

  // Comoving distance covered by light since the reference epoch, G(c) = ∫dt/a.
  // Tabulated once: the wave clock and every arrival epoch read this table.
  table() {
    if (this.grid) return this.grid;
    const n = 4096, lo = 1e3, hi = 1e12, time = new Float64Array(n + 1), path = new Float64Array(n + 1), rate = new Float64Array(n + 1),
      x1 = 0.5384693101056831, x2 = 0.906179845938664, w0 = 0.5688888888888889, w1 = 0.47862867049936647, w2 = 0.23692688505618908,
      f = t => Math.exp(-Cosmology.logA(t));
    let sum = 0, previous = 0;
    rate[0] = 1;
    for (let i = 1; i <= n; i++) {
      const next = lo * (hi / lo) ** ((i - 1) / (n - 1)), m = (previous + next) / 2, h = (next - previous) / 2;
      sum += h * (w0 * f(m) + w1 * (f(m - h * x1) + f(m + h * x1)) + w2 * (f(m - h * x2) + f(m + h * x2)));
      time[i] = next; path[i] = sum; rate[i] = f(next); previous = next;
    }
    return (this.grid = {n, time, path, rate, total: sum});
  },
  // Cubic Hermite between nodes: the slope dG/dt = 1/a is known exactly.
  conformal(c) {
    const {n, time, path, rate} = this.table();
    if (!(c > 0)) return 0;
    if (c >= time[n]) return path[n];
    let lo = 0, hi = n;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (time[mid] <= c) lo = mid; else hi = mid; }
    const h = time[hi] - time[lo], t = (c - time[lo]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * path[lo] + (t3 - 2 * t2 + t) * h * rate[lo] + (3 * t2 - 2 * t3) * path[hi] + (t3 - t2) * h * rate[hi];
  },
  conformalInverse(g) {
    const {n, time, path, rate} = this.table();
    if (!(g > 0)) return 0;
    if (g >= path[n]) return Infinity;
    let lo = 0, hi = n;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (path[mid] <= g) lo = mid; else hi = mid; }
    const h = time[hi] - time[lo], g0 = path[lo], g1 = path[hi], m0 = h * rate[lo], m1 = h * rate[hi];
    let t = (g - g0) / (g1 - g0);
    for (let k = 0; k < 6; k++) {
      const t2 = t * t, t3 = t2 * t,
        value = (2 * t3 - 3 * t2 + 1) * g0 + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * g1 + (t3 - t2) * m1,
        slope = (6 * t2 - 6 * t) * (g0 - g1) + (3 * t2 - 4 * t + 1) * m0 + (3 * t2 - 2 * t) * m1,
        next = Math.max(0, Math.min(1, t - (value - g) / slope));
      if (Math.abs(next - t) < 1e-15) { t = next; break; }
      t = next;
    }
    return time[lo] + h * t;
  },
  // Ground a probe launched at the start has covered by the epoch u, along the
  // expedition's own history of speed and expansion settings: light-years
  // between bound neighbours, comoving light-years in the Hubble flow (far),
  // where the probe covers its speed times the comoving light path ∫du/a.
  // The last segment continues unchanged.
  covered(u, far, clock = state.colonies.clock) {
    let sum = 0;
    for (let i = 0; i < clock.length; i++) {
      const [u0, c0, on, v] = clock[i], u1 = i + 1 < clock.length ? clock[i + 1][0] : Infinity;
      if (u <= u0) break;
      const span = Math.min(u, u1) - u0;
      sum += v * (!far ? span : on ? this.conformal(c0 + span) - this.conformal(c0) : span / Math.exp(Cosmology.logA(c0)));
    }
    return sum;
  },
  // The epoch at which that much ground is covered; Infinity if it never is.
  epoch(ground, far, clock = state.colonies.clock) {
    if (!(ground > 0)) return clock[0][0];
    let done = 0;
    for (let i = 0; i < clock.length; i++) {
      const [u0, c0, on, v] = clock[i], last = i + 1 === clock.length, span = last ? Infinity : clock[i + 1][0] - u0;
      if (!(v > 0)) continue;
      const scale = far && !on ? Math.exp(Cosmology.logA(c0)) : 1,
        full = last ? Infinity : v * (!far ? span : on ? this.conformal(c0 + span) - this.conformal(c0) : span / scale);
      if (ground <= done + full) {
        const rest = (ground - done) / v;
        if (!far || !on) return u0 + rest * scale;
        const c = this.conformalInverse(this.conformal(c0) + rest);
        return c === Infinity ? Infinity : u0 + Math.max(0, c - c0);
      }
      done += full;
    }
    return Infinity;
  },
  // Record a change of the expansion setting or of the probe speed, so past
  // epochs keep their scale and speed. The cosmic clock only runs while
  // expansion is on: the two clocks together tell how long each setting lasted
  // since the last recorded segment.
  track(s = state) {
    const c = s.colonies, clock = c.clock, [u0, c0, on, v0] = clock.at(-1), u = Math.max(u0, s.universeElapsed || 0),
      cosmic = Math.max(c0, s.cosmicTime || 0), enabled = s.expansion !== false,
      running = Math.min(u - u0, cosmic - c0), stopped = u - u0 - running, tolerance = 1e-9 * Math.max(1, u, cosmic),
      speed = c.enabled ? c.speed : 0,
      steady = on ? stopped <= tolerance && enabled : running <= tolerance && !enabled,
      push = q => { if (q[0] <= clock.at(-1)[0]) clock[clock.length - 1] = q; else clock.push(q); };
    if (steady && v0 === speed) return false;
    if (!steady && on && stopped > tolerance) push([u0 + running, c0 + running, false, v0]);
    if (!steady && !on && running > tolerance) push([u0 + stopped, c0, true, v0]);
    push([u, cosmic, enabled, speed]);
    // Adjacent segments with one setting and one speed are a single segment.
    for (let i = clock.length - 1; i > 0; i--)
      if (clock[i][2] === clock[i - 1][2] && clock[i][3] === clock[i - 1][3]) clock.splice(i, 1);
    return true;
  },
  // Arrival epoch of probes that left at u0 for a place d light-years away.
  arrive(u0, d, clock = state.colonies.clock) {
    if (!(d > 0)) return u0;
    const far = d >= this.localLimit;
    return Math.max(u0, this.epoch(this.covered(u0, far, clock) + d, far, clock));
  },
  // Without the full index, or for an object outside it, ask the seeds directly.
  timeFor(p3) {
    const d = this.derived;
    let best = Infinity;
    for (const s of d.seeds) {
      const r = Math.hypot(p3[0] - s.p3[0], p3[1] - s.p3[1], p3[2] - s.p3[2]),
        t = r < 1e-6 * (1 + Math.hypot(...s.p3)) ? s.u : this.arrive(s.u, r, d.source.clock);
      if (t < best) best = t;
    }
    return best <= this.deadline ? best : Infinity;
  },
  // The same question about mutants, for an object the index does not hold: it
  // resists with the roll its own coordinates give, exactly like indexed ones.
  mutantTimeFor(p3) {
    const d = this.derived, index = this.index;
    if (!index || !d.M || !d.mutants) return Infinity;
    const f = this.scratch, bits = this.scratchBits ||= new Uint32Array(f.buffer), X = index.positions, c = d.source,
      {origins, start} = d.mutants;
    f[0] = p3[0]; f[1] = p3[1]; f[2] = p3[2];
    const resistance = Math.fround(this.roll((bits[0] ^ Math.imul(bits[1], 0x9e3779b1) ^ Math.imul(bits[2], 0x85ebca77)) >>> 0, 0x03707344));
    let local = Infinity, far = Infinity;
    for (let q = 0; q < origins.length; q++) {
      const k = origins[q];
      if (resistance >= c.aggression * index.luck[k]) continue;
      const r = Math.hypot(p3[0] - X[3 * k], p3[1] - X[3 * k + 1], p3[2] - X[3 * k + 2]);
      if (r < this.localLimit) local = Math.min(local, start[2 * q] + r); else far = Math.min(far, start[2 * q + 1] + r);
    }
    const t = Math.min(local <= d.localReach ? this.epoch(local, false, c.clock) : Infinity,
      far <= d.farReach ? this.epoch(far, true, c.clock) : Infinity);
    return t <= this.deadline ? t : Infinity;
  },

  decode(text) {
    const table = this.base64 ||= (() => { const t = new Uint8Array(128); 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('').forEach((c, i) => t[c.charCodeAt(0)] = i); return t; })();
    const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0, out = new Uint8Array(text.length / 4 * 3 - pad);
    for (let i = 0, j = 0; i < text.length; i += 4) {
      const n = table[text.charCodeAt(i)] << 18 | table[text.charCodeAt(i + 1)] << 12 | table[text.charCodeAt(i + 2) & 127] << 6 | table[text.charCodeAt(i + 3) & 127];
      out[j++] = n >> 16;
      if (j < out.length) out[j++] = n >> 8 & 255;
      if (j < out.length) out[j++] = n & 255;
    }
    return out;
  },
  // Three independent uniform numbers per object, fixed by its coordinates:
  // the mutation roll, the luck of a mutant and the resistance of a defender.
  roll(h, salt) {
    h = (h ^ salt) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  },
  adopt(data) {
    if (data.version !== 1 || !Array.isArray(data.kinds) || !(data.count > 0) ||
        (typeof EXTENDED_BOOT !== 'undefined' && data.catalogRevision !== EXTENDED_BOOT.revision))
      throw Error('Индекс колоний не соответствует каталогу.');
    const bytes = this.decode(data.positions), positions = new Float32Array(bytes.buffer, 0, data.count * 3),
      kind = this.decode(data.kind), n = data.count, bits = new Uint32Array(bytes.buffer, 0, n * 3),
      mutation = new Float32Array(n), luck = new Float32Array(n), resistance = new Float32Array(n),
      order = new Uint32Array(n), horizon = this.table().total;
    if (kind.length !== n) throw Error('Индекс колоний повреждён.');
    let reachable = 0;
    for (let i = 0; i < n; i++) {
      // mutantTimeFor repeats this hash for objects outside the index.
      const h = (bits[3 * i] ^ Math.imul(bits[3 * i + 1], 0x9e3779b1) ^ Math.imul(bits[3 * i + 2], 0x85ebca77)) >>> 0;
      mutation[i] = this.roll(h, 0x243f6a88); luck[i] = this.roll(h, 0x13198a2e); resistance[i] = this.roll(h, 0x03707344);
      order[i] = i;
      // Everything a light signal sent from the Sun at the start could still reach.
      if (Math.hypot(positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]) <= Math.max(this.localLimit, horizon)) reachable++;
    }
    order.sort((a, b) => positions[3 * a] - positions[3 * b]);
    this.index = {n, positions, kind, kinds: data.kinds, counts: data.counts, mutation, luck, resistance, order, reachable};
    this.derived = null;
    this.error = '';
  },
  load() {
    if (!state.colonies.enabled || this.index || this.loading || typeof COLONY_INDEX_BOOT === 'undefined') return;
    // An embedded catalogue is the whole world of a single-file export: read
    // the index from it or stay with the seed count, never from the network.
    const embedded = globalThis.PARUS_CATALOG_FILES;
    if (embedded ? !embedded['colony-index.json'] : typeof fetch !== 'function') return;
    if (performance.now() - this.failedAt < 10000) return;
    this.loading = Promise.resolve()
      .then(() => ExtendedCatalog.readJSON('colony-index.json', undefined, COLONY_INDEX_BOOT.revision))
      .then(data => this.adopt(data))
      .catch(e => { this.error = 'Не удалось загрузить индекс колоний: ' + e.message; this.failedAt = performance.now(); })
      .finally(() => { this.loading = null; });
  },
  lookup(p3) {
    const {positions, order, n} = this.index, f = this.scratch;
    f[0] = p3[0]; f[1] = p3[1]; f[2] = p3[2];
    let lo = 0, hi = n;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (positions[3 * order[mid]] < f[0]) lo = mid + 1; else hi = mid; }
    for (; lo < n && positions[3 * order[lo]] === f[0]; lo++) {
      const i = order[lo];
      if (positions[3 * i + 1] === f[1] && positions[3 * i + 2] === f[2]) return i;
    }
    return -1;
  },

  baseKey(c) { return [c.clock.length, c.clock.at(-1).join(), !!this.index].join('|'); },
  mutationKey(c) { return c.mutation ? c.mutationRate + '|' + c.aggression : ''; },
  touch(d) { d.objects = new WeakMap(); d.stamp = ++this.stamp; this.counted = null; },
  // Derived arrays follow the saved seeds; nothing here is persisted.
  sync() {
    const c = state.colonies;
    this.track();
    const base = this.baseKey(c);
    let d = this.derived;
    if (!d || d.source !== c || d.base !== base || d.applied > c.seeds.length) d = this.rebuild(c, base);
    if (d.applied < c.seeds.length) this.extend(d);
    const mutation = this.mutationKey(c);
    if (d.mutationKey !== mutation) this.seedMutants(d, mutation);
    if (d.destroyed !== state.destroyed.length) this.markDestroyed(d);
    return d;
  },
  // A star blown up for a launch is no longer a colony. Route forecasts swap in
  // their own destroyed list, so this stays apart from the settlement epochs.
  markDestroyed(d) {
    d.destroyed = state.destroyed.length;
    this.counted = null;
    if (!this.index) return;
    d.dead.fill(0);
    for (const id of state.destroyed) {
      const o = object(id), i = o?.p3?.every(Number.isFinite) ? this.lookup(o.p3) : -1;
      if (i >= 0) d.dead[i] = 1;
    }
  },
  rebuild(c, base) {
    // local and far hold, per object, the least ground a probe must have covered to be there.
    const d = this.derived = {source: c, base, seeds: c.seeds, applied: 0, mutationKey: null, destroyed: -1,
      objects: new WeakMap(), stamp: ++this.stamp, T: null, M: null, dead: null, mutants: null, local: null, far: null,
      localReach: this.covered(this.deadline, false, c.clock), farReach: this.covered(this.deadline, true, c.clock)};
    this.counted = null;
    const index = this.index;
    if (!index) return d;
    const n = index.n;
    d.local = new Float64Array(n).fill(Infinity);
    d.far = new Float64Array(n).fill(Infinity);
    d.T = new Float64Array(n).fill(Infinity);
    d.dead = new Uint8Array(n);
    return d;
  },
  // A new seed only lowers arrival epochs: add it without replaying the others.
  extend(d) {
    const c = d.source, seeds = c.seeds, index = this.index, limit = this.localLimit;
    for (let k = d.applied; index && k < seeds.length; k++) {
      const [sx, sy, sz] = seeds[k].p3, u0 = seeds[k].u, l0 = this.covered(u0, false, c.clock), w0 = this.covered(u0, true, c.clock);
      // The index stores float32 coordinates: the seed's own record is at zero distance.
      const n = index.n, X = index.positions, local = d.local, far = d.far, same = 1e-6 * (1 + Math.hypot(sx, sy, sz));
      for (let i = 0, j = 0; i < n; i++, j += 3) {
        const dx = X[j] - sx, dy = X[j + 1] - sy, dz = X[j + 2] - sz, r = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (r < limit) { const g = r < same ? l0 : l0 + r; if (g < local[i]) local[i] = g; }
        else { const g = w0 + r; if (g < far[i]) far[i] = g; }
      }
    }
    d.applied = seeds.length;
    if (index) {
      this.settleTimes(d.T, d.local, d.far, d, c.clock);
      // A seed's own record is settled at the founding instant, to the last bit.
      for (const s of seeds) {
        const i = s.u <= this.deadline ? this.lookup(s.p3) : -1;
        if (i >= 0 && s.u < d.T[i]) d.T[i] = s.u;
      }
    }
    d.mutationKey = null;
    this.touch(d);
  },
  seedMutants(d, key) {
    const c = d.source, index = this.index;
    d.mutationKey = key; d.M = null; d.mutants = null;
    if (index && c.mutation && c.mutationRate > 0 && c.aggression > 0) {
      const origins = [], n = index.n;
      for (let i = 0; i < n; i++)
        if (index.mutation[i] < c.mutationRate && index.kind[i] !== 0 && d.T[i] < Infinity) origins.push(i);
      // start: ground covered by the wave when each origin was settled (local, far).
      d.mutants = {origins, start: new Float64Array(2 * origins.length), next: 0, done: false, local: new Float64Array(n).fill(Infinity), far: new Float64Array(n).fill(Infinity)};
    }
    this.touch(d);
  },
  settleTimes(T, local, far, d, clock) {
    for (let i = 0; i < T.length; i++) {
      let t = local[i] <= d.localReach ? this.epoch(local[i], false, clock) : Infinity;
      if (far[i] <= d.farReach) { const q = this.epoch(far[i], true, clock); if (q < t) t = q; }
      T[i] = t <= this.deadline ? t : Infinity;
    }
  },
  // A mutated colony spreads at the same speed from the moment it was settled,
  // but only takes objects whose resistance is below its own luck.
  mutate(budgetMs = Infinity) {
    const d = this.derived, m = d?.mutants;
    if (!m || m.done) return true;
    const index = this.index, n = index.n, X = index.positions, kind = index.kind, resistance = index.resistance,
      c = d.source, limit = this.localLimit, started = performance.now();
    while (m.next < m.origins.length) {
      const k = m.origins[m.next++], u0 = d.T[k], l0 = this.covered(u0, false, c.clock), w0 = this.covered(u0, true, c.clock),
        strength = c.aggression * index.luck[k], sx = X[3 * k], sy = X[3 * k + 1], sz = X[3 * k + 2];
      m.start[2 * m.next - 2] = l0; m.start[2 * m.next - 1] = w0;
      for (let i = 0, j = 0; i < n; i++, j += 3) {
        if (resistance[i] >= strength || kind[i] === 0) continue;
        const dx = X[j] - sx, dy = X[j + 1] - sy, dz = X[j + 2] - sz, r = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (r < limit) { const g = l0 + r; if (g < m.local[i]) m.local[i] = g; }
        else { const g = w0 + r; if (g < m.far[i]) m.far[i] = g; }
      }
      if (performance.now() - started > budgetMs) return false;
    }
    const M = new Float64Array(n);
    this.settleTimes(M, m.local, m.far, d, c.clock);
    // An origin is a mutant from the instant it was settled.
    for (const k of m.origins) if (d.T[k] < M[k]) M[k] = d.T[k];
    d.M = M;
    m.done = true; m.local = m.far = null;
    this.touch(d);
    return true;
  },
  // Only the structures kept by the index stand for a place of their own in the count.
  countable(o) {
    return this.settleable(o) && (o.kind !== 'structure' || !this.index || this.lookup(o.p3) >= 0);
  },
  // The map marks every settleable object the wave has reached at its own
  // catalogue point. A filament left out of the count is marked like any other;
  // the catalogue does not say which galaxies belong to it.
  times(o, d = this.sync()) {
    let e = d.objects.get(o);
    if (e) return e;
    const i = this.index ? this.lookup(o.p3) : -1;
    e = i >= 0 ? {t: d.T[i], m: d.M ? d.M[i] : Infinity} : {t: this.timeFor(o.p3), m: this.mutantTimeFor(o.p3)};
    d.objects.set(o, e);
    return e;
  },
  // 0 — not settled, 1 — ours, 2 — mutated.
  status(o, u = state.universeElapsed || 0, d) {
    if (!state.colonies.enabled || !this.settleable(o)) return 0;
    const e = this.times(o, d);
    return e.m <= u ? 2 : e.t <= u ? 1 : 0;
  },
  stats() {
    if (!state.colonies.enabled) return null;
    const d = this.sync(), index = this.index;
    if (!index) return null;
    const u = state.universeElapsed || 0, ship = state.ship.p3, c = this.counted;
    if (c && c.stamp === d.stamp && c.u === u && c.x === ship[0] && c.y === ship[1] && c.z === ship[2]) return c;
    const n = index.n, X = index.positions, T = d.T, M = d.M, dead = d.dead, kind = index.kind,
      byKind = new Array(index.kinds.length).fill(0),
      reach = state.expansion !== false ? Math.max(0, this.table().total - this.conformal(state.cosmicTime || 0)) : Infinity,
      [x, y, z] = ship;
    let ours = 0, mutants = 0, lost = 0, linked = 0, final = 0;
    for (let i = 0, j = 0; i < n; i++, j += 3) {
      if (dead[i]) continue;
      const t = T[i], m = M ? M[i] : Infinity;
      if (t < Infinity && m === Infinity) final++;
      if (m <= u) { mutants++; if (t <= u) lost++; continue; }
      if (!(t <= u)) continue;
      ours++; byKind[kind[i]]++;
      const dx = X[j] - x, dy = X[j + 1] - y, dz = X[j + 2] - z, r = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (r < this.localLimit || r <= reach) linked++;
    }
    return (this.counted = {stamp: d.stamp, u, x, y, z, ours, mutants, lost, linked, final, byKind,
      reachable: index.reachable, total: n, pending: !!d.mutants && !d.mutants.done});
  },

  // Called by the real arrival code: the stop and, when it is a body of its
  // own, the requested destination become seeds unless already settled.
  arrived(...objects) {
    const c = state.colonies;
    if (!c.enabled) return [];
    const gained = this.gained(state.lastArrival?.earth), added = c.auto ? this.plant(objects) : [];
    if (gained > 0) log('За время перелёта заселено объектов: ' + fmt(gained, 0) + '.');
    return added;
  },
  // Objects the wave settled, and kept, during the last stretch of observer time.
  gained(years) {
    const d = this.sync();
    if (!this.index || !(years > 0)) return 0;
    const u = state.universeElapsed || 0, from = u - years, T = d.T, M = d.M, dead = d.dead;
    let count = 0;
    for (let i = 0; i < T.length; i++) if (T[i] > from && T[i] <= u && !dead[i] && !(M && M[i] <= u)) count++;
    return count;
  },
  plant(objects) {
    const c = state.colonies, u = Math.max(0, state.universeElapsed || 0), added = [];
    if (!c.enabled) return added;
    for (const o of new Set(objects)) {
      if (!this.settleable(o) || state.destroyed.includes(o.id) || c.seeds.some(s => s.id === o.id) || this.status(o, u)) continue;
      c.seeds.push({id: o.id, p3: [...o.p3], u});
      added.push(o);
    }
    if (added.length) log('Колония основана: ' + added.map(o => o.name).join(', ') + '.');
    return added;
  },
  here() {
    const o = state.flight ? null : object(state.current);
    return o && this.settleable(o) ? o : null;
  },
  // A settled, loyal destination star turns its collector towards the ship.
  beamCandidate(o, destroyed = state.destroyed) {
    return !!state.colonies?.enabled && state.colonies.beams && !!o && ['star', 'home'].includes(o.kind) && this.settleable(o) &&
      !destroyed.includes(o.id) && this.times(o).t < Infinity;
  },
  // Offsets are years on the observer's clock after the planned departure.
  beamReady(o, emitted, arrival, epoch = state.cosmicTime || 0, expansion = state.expansion !== false) {
    const e = this.times(o), u = (state.universeElapsed || 0) + (expansion ? Math.max(0, epoch - (state.cosmicTime || 0)) : 0);
    return e.t <= u + emitted && !(e.m <= u + arrival);
  },
  // Plans are cached: tell the planner when a destination's standing changes.
  planKey(target, destroyed = state.destroyed) {
    if (!state.colonies?.enabled || !state.colonies.beams || !target) return '';
    const o = ExtendedCatalog.arrivalStar(target, destroyed) || target;
    if (!this.beamCandidate(o, destroyed)) return 'none';
    const e = this.times(o), u = state.universeElapsed || 0,
      bucket = t => t === Infinity ? '' : t <= u ? '<' : Math.floor(Math.log2(Math.max(1, t - u)) * 8);
    return this.derived.stamp + ':' + bucket(e.t) + ':' + bucket(e.m);
  },
  beamKey() {
    if (!state.colonies?.enabled || !state.colonies.beams) return '';
    return this.sync().stamp + ':' + Math.floor(Math.log2((state.universeElapsed || 0) + 1) * 8);
  },

  ink(status) {
    const light = themeBase() === 'light';
    return status === 2 ? (light ? 'rgb(204,43,130)' : 'rgb(255,112,184)') : (light ? 'rgb(20,138,74)' : 'rgb(72,222,134)');
  },
  // Point glyphs carry a ring of their own size; objects drawn as a contour
  // (clusters, nebulae, resolved galaxies, filaments) get one at their catalogue point.
  layout() {
    const marks = [];
    if (!state.colonies.enabled || state.tutorialStep) return marks;
    const d = this.sync(), u = state.universeElapsed || 0, destroyed = state.destroyed.length ? new Set(state.destroyed) : null,
      seen = new Set();
    this.mutate(4);
    for (const h of hitObjects) {
      const o = h.o;
      seen.add(o.id);
      if (destroyed?.has(o.id)) continue;
      const status = this.status(o, u, d);
      if (status) marks.push({o, x: h.p.x, y: h.p.y, r: h.r >= 20 ? 12 : h.r >= 7 ? 7 : 4, status, opacity: h.background ? 0.7 : 0.95});
    }
    for (const h of [...RegionMap.hits, ...MapLabels.contours]) {
      const o = h.o || h.object;
      if (!o || seen.has(o.id)) continue;
      seen.add(o.id);
      if (destroyed?.has(o.id)) continue;
      const status = this.status(o, u, d);
      if (!status) continue;
      const p = screen(o);
      if (p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height) marks.push({o, x: p.x, y: p.y, r: 5, status, opacity: 0.95, contour: true});
    }
    return marks;
  },
  draw() {
    const marks = this.marks = this.layout();
    if (!marks.length) return;
    ctx.save();
    ctx.setLineDash([]);
    for (const m of marks) {
      ctx.globalAlpha = m.opacity;
      ctx.strokeStyle = this.ink(m.status);
      ctx.lineWidth = m.contour ? 1.75 : 1.25;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  },
  speedText(v) { return String(+v.toFixed(4)).replace('.', ',') + ' c'; },
  percent(part, whole) {
    if (!(whole > 0)) return '—';
    const v = 100 * part / whole;
    return fmt(v, v >= 10 ? 1 : v >= 0.1 ? 2 : v >= 0.001 ? 3 : 4) + ' %';
  },
  render() {
    const enabled = state.colonies.enabled;
    UIPatch.set($('colonizationToggle'), 'checked', enabled);
    UIPatch.set($('colonyMenu'), 'hidden', !enabled);
    const node = $('colonyReadout'), hidden = !enabled || !!state.tutorialStep;
    UIPatch.set(node, 'hidden', hidden);
    if (!enabled) return;
    this.load();
    if (hidden) return;
    node.style.setProperty?.('--colony', this.ink(1));
    node.style.setProperty?.('--colony-mutant', this.ink(2));
    const s = this.stats();
    UIContent.text($('colonyCount'), s ? fmt(s.ours, 0) : 'семян: ' + state.colonies.seeds.length);
    UIContent.text($('colonyShare'), s ? this.percent(s.ours, s.reachable) : this.loading ? 'считаем…' : '');
    UIContent.text($('colonyLost'), s?.mutants ? 'мутантов ' + fmt(s.mutants, 0) : '');
    UIPatch.set($('colonyLost'), 'hidden', !s?.mutants);
  },
  dialogHTML() {
    const c = state.colonies, s = this.stats(), u = state.universeElapsed || 0, here = this.here(),
      row = (name, value) => '<div><dt>' + name + '</dt><dd>' + value + '</dd></div>',
      canPlant = here && !this.status(here, u) && !c.seeds.some(q => q.id === here.id) && !state.destroyed.includes(here.id);
    let stats = row('Основано семян', fmt(c.seeds.length, 0));
    if (s) {
      stats = row('Заселено объектов', fmt(s.ours, 0) + ' из ' + fmt(s.reachable, 0) + ' · ' + this.percent(s.ours, s.reachable)) +
        row('На связи с кораблём', fmt(s.linked, 0)) +
        row('Прогноз к угасанию звёзд', fmt(s.final, 0) + ' · ' + this.percent(s.final, s.reachable)) + stats +
        (c.mutation ? row('Мутировавших колоний', s.pending ? 'считаем…' : fmt(s.mutants, 0)) +
          row('Потеряно наших', s.pending ? 'считаем…' : fmt(s.lost, 0)) : '');
    } else stats += row('Счётчик', this.error || 'Индекс каталога загружается…');
    const left = this.deadline - u;
    stats += row('До угасания звёзд', left <= 0 ? 'звёзды погасли' : left >= 1e12 ? fmt(left / 1e12, left >= 1e13 ? 0 : 1) + ' трлн лет' : durationText(left));
    const kinds = s ? '<table class="colony-kinds"><thead><tr><th>Класс</th><th>Заселено</th><th>В каталоге</th></tr></thead><tbody>' +
      this.index.kinds.map((k, i) => this.index.counts[k] ? '<tr><td>' + this.kindNames[k] + '</td><td>' + fmt(s.byKind[i], 0) +
        '</td><td>' + fmt(this.index.counts[k], 0) + '</td></tr>' : '').join('') + '</tbody></table>' : '';
    const check = (key, label, note) => '<label class="colony-option"><input type="checkbox" data-colony="' + key + '"' +
      (c[key] ? ' checked' : '') + '><span>' + label + '<small>' + note + '</small></span></label>';
    return '<div class="modal-eyebrow">КОВЧЕГ / КОЛОНИИ</div><h2>Колонии</h2>' +
      '<p>Каждая стоянка оставляет семя цивилизации. От него заселение расходится сферой со скоростью ' + this.speedText(c.speed) + ' ко всем объектам каталога: звёздам, скоплениям, галактикам. Наши колонии обведены зелёным, мутировавшие — розовым.</p>' +
      '<dl class="source-specs">' + stats + '</dl>' + kinds +
      '<div class="colony-settings">' +
      check('auto', 'Оставлять колонию на каждой стоянке', 'семя появляется при прибытии') +
      (canPlant ? '<button type="button" class="secondary-action" data-colony-action="plant">Основать колонию: ' + here.name + '</button>' : '') +
      '<div class="colony-numbers"><label>Скорость волны, доли c<input type="number" data-colony="speed" min="0" max="1" step="0.01" value="' + c.speed + '">' +
      '<small>от 0 до 1; действует с момента изменения</small></label></div>' +
      check('beams', 'Колонии строят коллекторы', 'у нашей колонии корабль тормозит её лучом, без расхода топлива') +
      check('mutation', 'Мутации', 'редкая колония выходит из-под контроля и отбирает соседей') +
      '<div class="colony-numbers"' + (c.mutation ? '' : ' hidden') + '>' +
      '<label>Вероятность мутации, %<input type="number" data-colony="mutationRate" min="0" max="5" step="0.01" value="' + +(c.mutationRate * 100).toFixed(4) + '"></label>' +
      '<label>Удача в войне, до<input type="number" data-colony="aggression" min="0" max="1" step="0.05" value="' + c.aggression + '"></label></div>' +
      '</div>' +
      '<p class="object-note">Счёт идёт по объектам каталога, а не по всем звёздам Вселенной. Доля считается от объектов, до которых на старте экспедиции ещё мог дойти свет Солнца. «На связи» — колонии, которые получат сигнал, отправленный с корабля сейчас. Зонды держат заданную скорость относительно местного потока; далёкие группы уносит расширение, поэтому у волны есть предел. Новая скорость действует с момента изменения: путь, уже пройденный волной, сохраняется. Нить или сверхскопление считается только там, где в каталоге нет скоплений и галактик внутри того же поперечника; на карте отмечается любая нить, до каталожной точки которой дошла волна. Войды, стены и кольца не заселяются. После 10¹⁴ лет звёзды гаснут и заселение прекращается.</p>' +
      (c.mutation ? '<p class="object-note">Мутация: у каждого объекта есть свои случайные числа, заданные его координатами. Мутант расходится с той же скоростью от момента своего заселения и забирает только объекты, чья стойкость ниже его удачи. Солнце не мутирует. Наши колонии не нападают и захваченное не возвращают.</p>' : '');
  },
  show() {
    if (!state.colonies.enabled) return;
    showDialog(this.dialogHTML());
    const root = $('dialogContent');
    root.onchange = e => {
      const key = e.target?.dataset?.colony, c = state.colonies;
      if (!key || !c.enabled) return;
      if (key === 'speed') {
        const v = e.target.value === '' ? NaN : +e.target.value, speed = Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : c.speed;
        if (speed !== c.speed) { this.track(); c.speed = speed; this.sync(); log('Скорость волны колоний: ' + this.speedText(speed) + '.'); }
      } else if (key === 'mutationRate') c.mutationRate = Math.max(0, Math.min(0.05, (+e.target.value || 0) / 100));
      else if (key === 'aggression') c.aggression = Math.max(0, Math.min(1, +e.target.value || 0));
      else c[key] = !!e.target.checked;
      if (key === 'beams' || key === 'speed') this.clearPlans();
      persist(); renderUI(); this.show();
    };
    root.onclick = e => {
      if (e.target?.closest?.('[data-colony-action="plant"]') && this.here()) {
        this.plant([this.here()]);
        persist(); renderUI(); this.show();
      }
    };
  },
};
globalThis.Colonies = Colonies;

// Braking on a colony's beam. The destination's collector sends the same
// idealised, perfectly aimed light as a departure collector; the approaching
// sail meets it blueshifted. The colony throttles the beam to the chosen
// braking limit, so the stage is a constant proper deceleration with no fuel,
// gas or heat. Whether the beam can really be scheduled ahead of a ship that
// arrives just behind its own signal is not modelled.
const ColonyBeam = {
  source(star, c) {
    const light = Stellar.stellarLight(star),
      power = light.watts * c.opticalEfficiencyPercent / 100 * Math.min(1, Stellar.collectorDiameterM ** 2 / (16 * light.collectorR ** 2));
    return power > 0 ? {starId: star.id, power, spectrum: BeamOptics.spectrum({burst: false}, light)} : null;
  },
  path(plan, eta, epoch, cosmic, expansion) {
    const distance = plan.scale * (Math.cosh(plan.eta0) - Math.cosh(eta));
    if (!cosmic) return distance;
    if (!expansion) return distance / Cosmology.scale(epoch);
    return HybridBrake.integral(x => Math.sinh(x) * plan.scale /
      Cosmology.scale(epoch + plan.scale * (Math.sinh(plan.eta0) - Math.sinh(x))), eta, plan.eta0);
  },
  stopping(beam, c, mass, beta, reserveKg, epoch, cosmic, expansion) {
    const a = c.maxBrakingG * 9.80665, eta0 = Math.atanh(beta), scale = Rocket.c / (a * Rocket.year),
      plan = {eta0, a, scale, massKg: mass, power: beam.power, starId: beam.starId,
        proper: scale * eta0, earth: scale * Math.sinh(eta0), distance: scale * (Math.cosh(eta0) - 1)};
    let valid = Number.isFinite(plan.distance) && mass >= MissionPlanner.dry + reserveKg - 1e-10;
    // The beam must supply the whole braking force at every range, including
    // the diffraction loss at the far start of the stage.
    for (let k = 1; valid && k <= 8; k++) {
      const eta = eta0 * k / 8, range = scale * (Math.cosh(eta) - 1) * LY,
        force = ShipPhysics.reflection * beam.power * BeamOptics.fraction(range, 0, beam.spectrum, Stellar.collectorDiameterM,
          SHIP.sailDiameterM / 2, c.divergenceDeg, c.diffraction) / Rocket.c * Math.exp(2 * eta);
      if (!(force >= mass * a)) valid = false;
    }
    return {valid, kind: 'beam', plan, proper: plan.proper, earth: plan.earth, distance: plan.distance,
      comoving: valid ? this.path(plan, 0, epoch, cosmic, expansion) : Infinity, finalMass: mass, captured: 0, burned: 0, epoch};
  },
  sample(plan, proper, epoch, cosmic, expansion) {
    const t = Math.max(0, Math.min(plan.proper, proper)), eta = t >= plan.proper ? 0 : Math.max(0, plan.eta0 - t / plan.scale);
    return {proper: t, earth: plan.scale * (Math.sinh(plan.eta0) - Math.sinh(eta)), distance: plan.scale * (Math.cosh(plan.eta0) - Math.cosh(eta)),
      eta, beta: Math.tanh(eta), mass: plan.massKg, captured: 0, burned: 0, heat: 0,
      comoving: this.path(plan, eta, epoch, cosmic, expansion), a: t >= plan.proper ? 0 : -plan.a};
  },
};
globalThis.ColonyBeam = ColonyBeam;
