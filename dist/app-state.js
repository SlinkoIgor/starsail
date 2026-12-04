'use strict';
// Expedition state, legacy save migration, rollback and persistence.
let state,
  paused = false,
  speed = 1,
  filter = 'all', // Legacy single-class hint; MapFilters owns multiple map selections.
  searchFilter = 'all',
  toastTimer,
  hover = null,
  hitObjects = [],
  lastUI = 0,
  saveTick = 0;
const TUTORIAL_STEPS = [
  'welcome', 'time', 'clocks', 'zoom', 'mass', 'acceleration', 'velocity', 'dilation', 'destination', 'propulsion', 'flight',
  'star', 'card', 'blackhole', 'sail', 'collector', 'voyage', 'braking', 'center', 'hole', 'holecard',
  'neighbour', 'supernova', 'burst', 'crossing', 'arrival', 'universe', 'reach', 'objects',
  'search', 'filters', 'follow', 'theme', 'library', 'restart', 'settings', 'zen', 'quests', 'farewell',
];
const initial = ({deferStarterQuest = false} = {}) => ({
  version: 13,
  flightDefaultsVersion: 2,
  reserveDefaultsVersion: 1,
  orbit: null,
  tankCapacityKg: 1,
  flightSetup: OrbitalArrival.enabled ? {...FlightSetup.defaults({tankCapacityKg:1}), sail:false, collector:false} : null,
  flightHistory: [],
  flightTips: FlightTips.normalize({used: FlightTips.known()}),
  quests: deferStarterQuest
    ? {...Quests.blank(), starterPending: true}
    : {...Quests.blank(), active: [Quests.starterId]},
  jettisoned: 0,
  controlG: 10,
  current: 'sol',
  selected: 'sol',
  tutorialStep: null,
  startYear: new Date().getFullYear(),
  sail: 0,
  departureMode: 'engine',
  expansion: true,
  cosmicTime: 0,
  universeElapsed: 0,
  beta: 0,
  acceleration: 0,
  matter: Rocket.initialFuel,
  captured: 0,
  spentEnergy: 0,
  heatRadiated: 0,
  earth: 0,
  proper: 0,
  totalDistance: 0,
  ship: Space.point([0, 0, 0]),
  itinerary: [],
  nextTargets: [],
  multiplayer: false,
  trafficSeed: Math.floor(Math.random() * 100),
  expedition: 1,
  visited: ['sol'],
  parkingOnlyVisits: [],
  destroyed: [],
  colonies: Colonies.blank(),
  phase: 'idle',
  flight: null,
  journal: [
    {
      t: 0,
      text:
        SHIP_NAME +
        '. Сухая масса: 1 кг, включая парус Si₃N₄ 0,785 кг. Топливо: 1 / 1 кг. Фотонный двигатель готов.',
    },
  ],
});
function restore(saved) {
  if (
    !saved ||
    ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].includes(saved.version) ||
    !saved.ship ||
    !Array.isArray(saved.visited)
  )
    return initial();
  saved = JSON.parse(JSON.stringify(saved));
  if (!Array.isArray(saved.nextTargets)) saved.nextTargets = [];
  ExtendedCatalog.restore(saved);
  for (const id of new Set([
    saved.current,
    saved.selected,
    saved.flight?.target,
    saved.flight?.fromId,
    ...(saved.flight?.route || []).map((n) => n.id),
    ...(saved.itinerary || []).map((n) => n.id),
    ...(saved.nextTargets || []).map((n) => n?.id),
  ]))
    if (id && !object(id)) {
      const old = RETIRED_OBJECTS.find((o) => o.id === id);
      if (old) OBJECTS.push({ ...old, index: OBJECTS.length, retired: true });
    }
  const upgraded = {
    ...initial(),
    ...saved,
    quests: saved.quests, // Existing expeditions keep their subscriptions, including none.
    version: 13,
    flightDefaultsVersion: 2,
    reserveDefaultsVersion: 1,
    sail: 0,
    controlG: 10,
  };
  upgraded.startYear = Number.isSafeInteger(saved.startYear) && saved.startYear > 0 ? saved.startYear : new Date().getFullYear();
  upgraded.parkingOnlyVisits = restoreParkingOnlyVisits(saved);
  const tutorialStep = saved.tutorialStep === 'launch' ? 'propulsion' : saved.tutorialStep;
  upgraded.tutorialStep = TUTORIAL_STEPS.includes(tutorialStep) ? tutorialStep : null;
  if (Number.isFinite(saved.prelude) && saved.prelude > 0) upgraded.prelude = saved.prelude;
  else delete upgraded.prelude;
  if (saved.timeScale === 0.5) upgraded.timeScale = 0.1;
  // Missing/null setups used the optical defaults before engine-only starts.
  // Keep that fallback for existing expeditions, including active/queued plans.
  if (!Object.hasOwn(saved, 'flightSetup')) upgraded.flightSetup = null;
  if (!['engine', 'beam', 'burst'].includes(upgraded.departureMode))
    upgraded.departureMode = 'engine';
  if (!Number.isInteger(upgraded.expedition) || upgraded.expedition < 1) upgraded.expedition = 1;
  upgraded.matter = Rocket.usableFuel(upgraded.matter);
  if (upgraded.selected === null)
    upgraded.selected = upgraded.flight?.target || upgraded.itinerary.at(-1)?.id || upgraded.nextTargets.at(-1)?.id || null;
  if (upgraded.selected !== null && !object(upgraded.selected)) upgraded.selected = object(upgraded.current)?.id || 'proxima';
  upgraded.universeElapsed = Number.isFinite(saved.universeElapsed)
    ? saved.universeElapsed
    : Math.max(0, upgraded.earth);
  upgraded.destroyed = (upgraded.destroyed || []).filter((id) => id !== 'sol');
  if (upgraded.flight?.mission?.setup?.burst && upgraded.flight.fromId === 'sol') {
    const f = upgraded.flight;
    delete f.mission;
    f.wind = null;
    f.engine = null;
    f.magnetic = null;
    f.departureMode = 'beam';
    f.boost = false;
    upgraded.phase = 'cruise';
    upgraded.acceleration = 0;
  }
  if (upgraded.current === 'sol' && upgraded.departureMode === 'burst')
    upgraded.departureMode = 'beam';
  if (saved.version < 11) {
    if (saved.version < 10) {
      const oldCapacity =
        saved.version >= 7
          ? 1e-9
          : saved.version === 6
            ? 0.001
            : Math.max(0.001, saved.matter || 0.001);
      upgraded.matter =
        Rocket.fuelCapacity * Math.max(0, Math.min(1, (saved.matter || 0) / oldCapacity));
    }
    const f = upgraded.flight;
    if (f && upgraded.phase !== 'flyby') {
      const goal = object(f.target),
        source = object(f.fromId),
        remaining = f.distance - f.covered;
      f.medium = GasMedium.forLeg(f.from || upgraded.ship, goal, 0);
      f.markers = [];
      delete f.manualCoast;
      if (upgraded.phase === 'launch' && f.fromId === 'sol' && !f.wind?.continuous) {
        upgraded.phase = 'cruise';
        upgraded.acceleration = 0;
        f.departureMode = 'beam';
        f.windFolded = true;
      } else if (upgraded.phase === 'launch' && saved.version < 10) {
        const old = f.wind,
          q = old?.rows ? Stellar.sampleProper(old, old.elapsedProper || 0) : null,
          spent = (old?.sourceOffset || 0) + (q?.source || 0),
          mode = old?.continuous ? 'beam' : 'burst';
        if (f.profile?.actual?.acceleration == null && q) {
          f.profile ??= { actual: {} };
          f.profile.actual.acceleration = {
            distance: q.distance,
            proper: q.proper,
            maxG: FlightProfile.peakWind(old, q.proper),
          };
        }
        f.wind = Stellar.sourcePlan(
          source,
          mode,
          (Rocket.dryMass + upgraded.matter) * 1000,
          Math.max(0, remaining),
          upgraded.beta,
          q?.r || Stellar.r0,
          100,
          mode === 'beam' ? Infinity : Math.max(0, Stellar.pulseYears - spent),
          upgraded.cosmicTime || 0,
          f.cosmic,
          upgraded.expansion !== false,
        );
        Object.assign(f.wind, { sourceOffset: spent, baseCovered: f.covered, elapsedProper: 0 });
        f.maxBeta = f.wind.beta;
        f.departureMode = mode;
      } else if (upgraded.phase === 'thrust' && saved.version < 10) {
        f.engine = Rocket.plan(upgraded.matter, remaining, upgraded.beta);
        f.engine.baseCovered = f.covered;
        f.maxBeta = f.engine.beta;
      } else if (['brake', 'dock'].includes(upgraded.phase)) {
        f.engine = null;
        f.magnetic = HybridBrake.plan(
          (Rocket.dryMass + upgraded.matter) * 1000,
          upgraded.beta,
          Magnetic.rho(f.medium.n) * f.medium.area,
        );
        upgraded.phase = 'brake';
        if (
          remaining * Cosmology.factor(f, upgraded.cosmicTime || 0) >
          f.magnetic.distance * (1 + 1e-9)
        ) {
          upgraded.phase = 'cruise';
          upgraded.acceleration = 0;
          f.magnetic = null;
          f.autoStopping = false;
        }
      }
      if (f.profile) {
        f.profile.phase = null;
        f.profile.replan = true;
        f.profile.braking = null;
      }
    }
    upgraded.journal.push({
      t: upgraded.earth,
      text: 'Модель обновлена: сухая масса 1 кг, бак 1 кг, парус Si₃N₄ Ø 100 м, зеркало Ø 100 км. Доля топлива, скорость, координаты и исторические часы сохранены. Остаток топлива не ограничивает возможность миссии. Вспышка Солнца запрещена.',
    });
  }
  const gasFlight = upgraded.flight;
  if (gasFlight && !gasFlight.mission && gasFlight.medium?.model !== GasMedium.model) {
    gasFlight.medium = GasMedium.forLeg(gasFlight.from || upgraded.ship, object(gasFlight.target));
    gasFlight.markers = [];
    if (upgraded.phase === 'brake') {
      gasFlight.magnetic = HybridBrake.plan(
        (Rocket.dryMass + upgraded.matter) * 1000,
        upgraded.beta,
        Magnetic.rho(gasFlight.medium.n) * gasFlight.medium.area,
      );
      const remaining = gasFlight.distance - gasFlight.covered;
      if (
        remaining * Cosmology.factor(gasFlight, upgraded.cosmicTime || 0) >
        gasFlight.magnetic.distance * (1 + 1e-9)
      ) {
        upgraded.phase = 'cruise';
        upgraded.acceleration = 0;
        gasFlight.magnetic = null;
        gasFlight.autoStopping = false;
      }
    }
    if (gasFlight.profile) {
      gasFlight.profile.phase = null;
      gasFlight.profile.replan = true;
      gasFlight.profile.braking = null;
    }
  }
  if (
    upgraded.orbit &&
    (upgraded.flight ||
      upgraded.current !== upgraded.orbit.targetId ||
      !Number.isFinite(upgraded.orbit.radius) ||
      !(upgraded.orbit.radius > 0) ||
      !Number.isFinite(upgraded.orbit.beta) ||
      !(upgraded.orbit.beta > 0 && upgraded.orbit.beta < 1) ||
      !Array.isArray(upgraded.orbit.radial) ||
      !Array.isArray(upgraded.orbit.tangent))
  )
    upgraded.orbit = null;
  if (upgraded.transferSetup?.setup) {
    upgraded.flightSetup = FlightSetup.normalize(upgraded.transferSetup.setup);
    upgraded.transferSetup = null;
  }
  if ((saved.flightDefaultsVersion || 0) < 2) {
    if (upgraded.flightSetup) {
      const c = upgraded.flightSetup;
      if (c.divergenceDeg === undefined || c.divergenceDeg === 0)
        c.divergenceDeg = ShipPhysics.fields.divergenceDeg[0];
      c.burst = false;
    }
    if (!upgraded.flight && upgraded.departureMode === 'burst') upgraded.departureMode = 'beam';
  }
  // Retire the old quick-menu zero-reserve preset for future starts only.
  // Executing plans, queued stops, fuel and clocks keep their saved values.
  if ((saved.reserveDefaultsVersion || 0) < 1 && upgraded.flightSetup?.arrivalFuelPercent === 0) {
    upgraded.flightSetup.arrivalFuelPercent = 50;
    upgraded.flightSetup.fill = true;
  }
  if (!upgraded.flight) {
    const host = object(upgraded.current),
      star = ExtendedCatalog.syntheticArrivalStar(host, upgraded.destroyed);
    // Old stationary saves already occupy the arrival point. Reveal its star
    // without changing the position, fuel, clocks or an active trajectory.
    if (star && !upgraded.orbit && Space.distance(upgraded.ship, host) < 1e-10) {
      ExtendedCatalog.revealArrival(host, star);
      upgraded.current = star.id;
      if (upgraded.selected === host.id) upgraded.selected = star.id;
      if (!upgraded.visited.includes(host.id)) upgraded.visited.push(host.id);
      if (!upgraded.visited.includes(star.id)) {
        upgraded.visited.push(star.id);
        upgraded.parkingOnlyVisits.push(star.id);
      }
    }
    upgraded.beta = upgraded.orbit?.beta || 0;
  }
  if (upgraded.orbit) {
    const o = upgraded.orbit,
      host = object(o.targetId);
    if (host?.p3) {
      const angle = o.angle || 0,
        radial = V3.add(V3.mul(o.radial, Math.cos(angle)), V3.mul(o.tangent, Math.sin(angle)));
      upgraded.ship = Space.point(V3.add(host.p3, V3.mul(radial, o.radius / LY)));
    }
  }
  if (upgraded.flight && !('cosmic' in upgraded.flight))
    upgraded.flight.cosmic = Cosmology.isCosmic(
      object(upgraded.flight.fromId) || upgraded.flight.from,
      object(upgraded.flight.target),
    );
  upgraded.nextTargets = (Array.isArray(saved.nextTargets) ? saved.nextTargets : [])
    .filter(n => n && object(n.id)?.navigable).slice(0, 10)
    .map(n => ({id: n.id, mode: n.mode === 'flyby' && (object(n.id)?.kind==='blackhole'||Gravity.canFlyby(object(n.id))) ? 'flyby' : 'stop', setup: FlightSetup.normalize(n.setup || upgraded.flightSetup || FlightSetup.defaults(upgraded))}));
  upgraded.multiplayer = saved.multiplayer === true;
  upgraded.trafficSeed = Number.isInteger(saved.trafficSeed) ? ((saved.trafficSeed % 100) + 100) % 100 : upgraded.trafficSeed;
  FlightTips.restoreProgress(upgraded);
  Quests.restore(upgraded);
  Colonies.restore(upgraded, saved);
  return Route.sanitize(upgraded);
}

function restoreParkingOnlyVisits(saved) {
  const visited = new Set(saved.visited), canonical = id => CatalogIdentities.redirects[id] || id;
  if (Array.isArray(saved.parkingOnlyVisits))
    return [...new Set(saved.parkingOnlyVisits.map(canonical).filter(id => visited.has(id)))];

  // Older saves kept the requested object and its parking star as two visits.
  const destinations = new Set(['sol']), parking = new Set();
  for (const leg of saved.flightHistory || []) {
    if (!(leg?.fraction >= 1 - 1e-8)) continue;
    const target = canonical(leg.target), requested = canonical(leg.requestedTarget);
    destinations.add(requested || target);
    if (requested && requested !== target) parking.add(target);
  }
  for (const id of visited) {
    const host = object(id)?.arrivalHost;
    if (host && visited.has(canonical(host))) parking.add(id);
  }
  return [...parking].filter(id => visited.has(id) && !destinations.has(id));
}

function recordVisit(destinationId, ...parkingIds) {
  for (const id of parkingIds) {
    if (id === destinationId || state.visited.includes(id)) continue;
    state.visited.push(id);
    state.parkingOnlyVisits.push(id);
  }
  if (!state.visited.includes(destinationId)) state.visited.push(destinationId);
  const index = state.parkingOnlyVisits.indexOf(destinationId);
  if (index !== -1) state.parkingOnlyVisits.splice(index, 1);
}

const FlightHistory = {
  fadeDuration: 3000,
  limit: 64,
  routeStart(f = state.flight) {
    const count = state.flightHistory?.length || 0;
    return f ? Math.max(0, count - (f.legIndex || 0) - Number(!!f.historyRecorded && f.covered > 0)) : count;
  },
  finish(f) {
    const mapFadeAt = Date.now();
    for (const h of (state.flightHistory || []).slice(this.routeStart(f))) h.mapFadeAt = mapFadeAt;
  },
  nextDeparture(flight) {
    // Capture the boundary without nesting the completed flight and its rollback.
    return this.snapshot({...state, flight: null, phase: 'idle', acceleration: 0,
      itinerary: flight.route.slice(flight.legIndex + 1)});
  },
  snapshot(source = state) {
    ExtendedCatalog.capture(source);
    const saved = JSON.parse(JSON.stringify(source));
    saved.paused = paused;
    saved.timeScale = speed;
    return saved;
  },
  complete(f) {
    if (!f || f.historyRecorded) return;
    GameAnalytics.flightFinished(f);
    FlightView.at(f, 0);
    const fraction = Math.max(0, Math.min(1, f.covered / f.distance));
    if (fraction > 0) {
      state.flightHistory ??= [];
      state.flightHistory.push({
        fromId: f.fromId,
        target: f.target,
        ...(f.requestedTarget ? {requestedTarget: f.requestedTarget} : {}),
        from: JSON.parse(JSON.stringify(f.from)),
        end: Space.point(state.ship.p3),
        view: JSON.parse(JSON.stringify(f.view)),
        fraction,
        ...(f.detachedSource ? { detachedSource: true } : {}),
      });
      const extra = state.flightHistory.length - this.limit;
      if (extra > 0) state.flightHistory.splice(0, extra);
    }
    f.historyRecorded = true;
  },
  draw() {
    const history = state.flightHistory || [], start = this.routeStart(), now = Date.now();
    for (let i = 0; i < history.length; i++) {
      const h = history[i], opacity = Number.isFinite(h.mapFadeAt)
        ? Math.max(0, 1 - Math.max(0, now - h.mapFadeAt) / this.fadeDuration)
        : i >= start ? 1 : 0;
      if (!opacity) continue;
      const a = FlightView.at(h, 0),
        b = FlightView.at(h, h.fraction),
        segment = routeScreenSegment({ x: a.x, y: a.y }, { x: b.x, y: b.y });
      if (segment) {
        ctx.save();
        ctx.globalAlpha *= opacity;
        line(segment.a.x, segment.a.y, segment.b.x, segment.b.y, '#858585', 1, []);
        ctx.restore();
      }
    }
  },
  cancel() {
    const f = state.flight;
    if (!f) return;
    GameAnalytics.flightCancelled();
    // Older later legs can carry the departure of the entire route.
    const departure = !f.legIndex || f.rollbackLeg === f.legIndex ? f.rollback : null;
    const saved = departure || {...state, flight: null, current: null, orbit: null, phase: 'idle', acceleration: 0, paused};
    const routed = !!f.route?.length || f.legIndex != null;
    const itinerary = routed ? Route.future() : saved.itinerary;
    const selected = routed ? itinerary[0]?.id || saved.current || f.requestedTarget || f.target : saved.selected;
    const tipProgress = state.flightTips, questProgress = state.quests;
    Route.cancelFeedback();
    state = restore({...saved, itinerary, selected, startYear: state.startYear, tutorialStep: state.tutorialStep,
      pendingQuestArrivals: state.pendingQuestArrivals});
    if (f.legIndex) this.finish({legIndex: f.legIndex});
    state.flightTips = FlightTips.mergeProgress(state.flightTips, tipProgress);
    state.quests = Quests.normalize(questProgress);
    ExpeditionTutorial.cancelled();
    FlightQueue.reset();
    paused = !!saved.paused;
    speed = state.timeScale || 1;
    Simulation.clearClock();
    effects = [];
    Route.picking = false;
    Cosmology.sync(state);
    FlightEstimate.idleKey = null;
    FlightProfile.idleKey = null;
    FlightSetup.sync();
    lastFrame = performance.now();
    persist();
    renderUI();
    renderCatalog();
    const p = FlightView.ship();
    goCamera(p.x, p.y, cam.span, true);
    toast(departure ? 'Перелёт отменён. Корабль вернулся к началу участка.'
      : 'Перелёт отменён. Корабль остановлен в текущей точке.',4200,'reset');
  },
};

let persistedState = null,
  persistWarned = false;
function persist() {
  GameAnalytics.observeFlight();
  let json;
  try {
    Simulation.captureClock(state);
    ExtendedCatalog.capture(state);
    state.paused = paused;
    state.timeScale = speed;
    json = JSON.stringify(state);
  } catch {
    return;
  }
  if (json === persistedState) return;
  try {
    localStorage.setItem(STORE, json);
    persistedState = json;
    persistWarned = false;
  } catch {
    if (persistWarned) return;
    persistWarned = true;
    try {
      toast('Не удалось сохранить экспедицию: хранилище браузера переполнено или недоступно.', 9000, 'warning');
    } catch {}
  }
}
function log(text) {
  state.journal.push({ t: state.earth, text });
  if (state.journal.length > 100) state.journal.shift();
  persist();
}
