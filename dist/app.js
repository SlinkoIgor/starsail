'use strict';
// Restore the expedition, bind controls and run the animation loop.
let hasSavedExpedition = false;
try {
  const saved = localStorage.getItem(STORE);
  hasSavedExpedition = saved !== null;
  state = hasSavedExpedition ? restore(JSON.parse(saved)) : initial({deferStarterQuest: true});
} catch {
  state = initial({deferStarterQuest: true});
}
Cosmology.sync(state);
ExpeditionTutorial.openSession(hasSavedExpedition);
GameAnalytics.start();
FlightSetup.sync();
ArrivalStars.primeRoutes();
paused = !!state.paused;
speed = state.timeScale > 0 && TIME_RATES.includes(state.timeScale) ? state.timeScale : 1;
Simulation.restoreClock(state);
if (state.flight && state.phase !== 'flyby') Route.configure();
if (state.flight && !state.flight.markers?.length) FlightMarks.plan();
let lastFrame = performance.now();
const RuntimeLoop = {
  lastInteraction: lastFrame, lastDraw: lastFrame, idleAfter: 30000, idleInterval: 100,
  wake() { this.lastInteraction = performance.now(); },
  advance(now) {
    const realDt = Math.max(0, (now - lastFrame) / 1000);
    lastFrame = now;
    try {
      Cosmology.sync(state);
      Simulation.advance(realDt, 6);
    } catch (error) {
      // A failed physical step must not be replayed automatically every frame.
      paused = true;
      Simulation.clearClock();
      toast('Ошибка расчёта. Полёт на паузе; можно повторить или отменить его.', 10000, 'warning');
      throw error;
    }
    return realDt;
  },
  shouldDraw(now) {
    return !document.hidden && (now - this.lastInteraction < this.idleAfter ||
      cameraGoal || pointer.down || Route.feedbackPending ||
      (!paused && (state.flight || effects.length)) || now - this.lastDraw >= this.idleInterval);
  },
};
// Observers only: normal controls keep their own handlers and scroll behaviour.
for (const name of ['pointerdown', 'pointermove', 'wheel', 'keydown'])
  document.addEventListener(name, () => RuntimeLoop.wake(), {capture:true, passive:true});
for (const name of ['focus', 'resize']) window.addEventListener(name, () => RuntimeLoop.wake());
function frame(now) {
  // Keep the next frame even if streaming, drawing or a UI forecast throws.
  requestAnimationFrame(frame);
  MapPointer.flush();
  const realDt = RuntimeLoop.advance(now);
  MapExpansion.update(MapTouch.pinch?.anchor);
  if (RuntimeLoop.shouldDraw(now)) {
    const drawDt = Math.max(0, (now - RuntimeLoop.lastDraw) / 1000);
    RuntimeLoop.lastDraw = now;
    if (cameraGoal) {
      // The endpoint of a zoom follows the live ship too. A fixed world-space
      // endpoint can never settle once the ship has moved during the zoom.
      if (followShip) Object.assign(cameraGoal, shipCamera(cameraGoal.span));
      const dt = Math.min(realDt, 0.1);
      if (cameraGoal.glide) stepCameraGlide(dt);
      else {
        const duration = state.tutorialStep && cameraGoal.span !== cam.span ? ExpeditionTutorial.zoomDurationFactor() : 1;
        const a = 1 - Math.exp(-dt * 8 / duration);
        if (!cameraGoal.focus || !stepFocusedCamera(a)) {
          cam.x += (cameraGoal.x - cam.x) * a;
          cam.y += (cameraGoal.y - cam.y) * a;
          cam.span = Math.exp(
            Math.log(cam.span) + (Math.log(cameraGoal.span) - Math.log(cam.span)) * a,
          );
        }
      }
      if (
        Math.abs(Math.log(cam.span / cameraGoal.span)) < 0.0005 &&
        Math.hypot(cam.x - cameraGoal.x, cam.y - cameraGoal.y) < cam.span * 0.0001
      ) {
        cam = { x: cameraGoal.x, y: cameraGoal.y, span: cameraGoal.span };
        cameraGoal = null;
      }
    }
    if (followShip) {
      const c = shipCamera(cam.span);
      cam.x = c.x;
      cam.y = c.y;
    }
    SolarView.constrain();
    updateZoomControl();
    MapLayers.update(now);
    ExtendedCatalog.update(now);
    MapDetails.beginFrame();
    try {
      drawGrid();
      MapLabels.begin();
      drawGalaxyBackground();
      RegionMap.draw();
      drawHorizonBoundary();
      drawReachability();
      Route.draw();
      drawRoute();
      drawEffects(Math.min(drawDt, 0.1));
      ExtendedCatalog.drawSystems();
      OrbitalMotion.draw();
      NuclearStars.draw();
      drawObjects();
      ExtendedCatalog.draw();
      Colonies.draw();
      globalThis.Exoplanets?.draw();
      GalacticTraffic.draw();
      drawShip(now);
      MapLabels.draw();
      globalThis.ExoplanetTooltip?.refresh();
      globalThis.Planets?.drawMarks();
      Route.drawEncounter();
      drawHover();
      // Paint the distance backing over objects and their names as well as the grid.
      drawRouteDistance();
      MapVisits.draw();
      Quests.draw();
      const tutorialTarget = ExpeditionTutorial.mapTargetPoint();
      if (tutorialTarget) circle(tutorialTarget.x, tutorialTarget.y, 10, 'tutorial', 1.5);
      ExpeditionTutorial.follow();
    } catch (error) {
      // Discard any canvas save/clip left behind by the interrupted layer.
      canvas.width = canvas.width;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      throw error;
    } finally {
      MapDetails.endFrame();
    }
    if (now - lastUI > 100) {
      if (globalThis.UniverseMap?.active()) updateMapHeading();
      renderUI();
      lastUI = now;
    }
  }
  if (!Route.feedbackPending && now - saveTick > 1500) {
    persist();
    saveTick = now;
  }
}

const MapPointer = {
  hoverX: 0,
  hoverY: 0,
  pending: false,
  heading: false,
  bounds: null,
  rect() {
    return (this.bounds ||= canvas.getBoundingClientRect());
  },
  move(x, y) {
    this.hoverX = x;
    this.hoverY = y;
    this.pending = true;
  },
  leave() {
    this.pending = false;
    hover = null;
    this.title('');
    globalThis.Planets?.hoverAt(null);
  },
  cursor(value) {
    if (canvas.style.cursor !== value) canvas.style.cursor = value;
  },
  title(value) {
    if (canvas.title !== value) canvas.title = value;
  },
  flush() {
    this.bounds = null;
    if (this.heading) {
      this.heading = false;
      updateMapHeading();
    }
    if (!this.pending) return;
    this.pending = false;
    const r = this.rect(),
      x = this.hoverX - r.left,
      y = this.hoverY - r.top,
      planet = !state.tutorialStep && !zenMode && globalThis.Exoplanets?.hit(x, y);
    if (planet) {
      hover = null;
      this.title('');
      Planets.hoverAt(planet, x, y);
      this.cursor('pointer');
      return;
    }
    globalThis.Planets?.hoverAt(null);
    const visits = MapVisits.hit(x, y);
    this.title(MapVisits.title(visits));
    hover =
      (visits && visits.objects.length === 1 ? visits.objects[0] : null) ||
      GalacticTraffic.hit(x,y) ||
      (globalThis.MapAnnotations?.active && MapAnnotations.hit(x, y)) ||
      hitObjects.find(({ p, r = 23 }) => Math.hypot(x - p.x, y - p.y) < r)?.o ||
      RegionMap.hit(x, y) ||
      MapLabels.areaHit(x, y) ||
      globalThis.UniverseMap?.hit(x, y);
    this.cursor(visits?.objects.length > 1 ? 'zoom-in' : hover ? 'pointer' : 'crosshair');
  },
};
function zoomAtPointer(e) {
  e.preventDefault();
  cameraGoal = null;
  const factor = Math.exp(clamp(e.deltaY, -220, 220) * 0.006),
    span = clampCameraSpan(cam.span * factor);
  if (followShip) cam = shipCamera(span);
  else {
    const r = MapPointer.rect(),
      x = e.clientX - r.left,
      y = e.clientY - r.top,
      before = world(x, y);
    cam.span = span;
    const after = world(x, y);
    cam.x += before.x - after.x;
    cam.y += before.y - after.y;
  }
  SolarView.constrain();
  MapPointer.heading = true;
}
canvas.addEventListener('wheel', zoomAtPointer, { passive: false });
let clickedMapTarget = null, doubleClickTarget = null;
const MapTouch = {
  points: new Map(), pinch: null, lastTap: null,
  doubleTap(e, id) {
    const previous = this.lastTap;
    this.lastTap = id ? {id, time:e.timeStamp, x:e.clientX, y:e.clientY} : null;
    if (!id || previous?.id !== id || e.timeStamp-previous.time > 350 ||
        Math.hypot(e.clientX-previous.x,e.clientY-previous.y) > 24) return false;
    this.lastTap = null;
    return true;
  },
  geometry() {
    const [a, b] = [...this.points.values()], r = MapPointer.rect();
    return {x:(a.x+b.x)/2-r.left, y:(a.y+b.y)/2-r.top, distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  },
  start(e) {
    if (e.pointerType !== 'touch') return false;
    this.points.set(e.pointerId, {x:e.clientX, y:e.clientY});
    if (this.points.size < 2) return false;
    canvas.setPointerCapture(e.pointerId);
    const p = this.geometry();
    this.pinch = {distance:p.distance, anchor:world(p.x,p.y)};
    releaseShipCamera();
    cameraGoal = null;
    pointer.down = false;
    pointer.moved = true;
    clickedMapTarget = doubleClickTarget = null;
    this.lastTap = null;
    MapPointer.leave();
    return true;
  },
  move(e) {
    if (!this.points.has(e.pointerId)) return false;
    this.points.set(e.pointerId, {x:e.clientX, y:e.clientY});
    if (!this.pinch) return false;
    const p = this.geometry();
    cam.span = clampCameraSpan(cam.span * (this.pinch.distance / p.distance));
    this.pinch.distance = p.distance;
    const at = world(p.x,p.y);
    cam.x += this.pinch.anchor.x-at.x;
    cam.y += this.pinch.anchor.y-at.y;
    SolarView.constrain();
    MapPointer.heading = true;
    return true;
  },
  end(e) {
    this.points.delete(e.pointerId);
    if (!this.pinch) return false;
    // Neither finger of a pinch may turn into a tap or a double-tap launch.
    if (this.points.size < 2) {
      this.pinch = null;
      const [id, p] = this.points.entries().next().value || [];
      if (p) pointer = {down:true, moved:true, id, x:p.x, y:p.y, startX:p.x, startY:p.y};
      else pointer.down = false;
    } else {
      const p = this.geometry();
      this.pinch = {distance:p.distance, anchor:world(p.x,p.y)};
    }
    return true;
  },
};
function pickMapTarget(e) {
  const r = canvas.getBoundingClientRect(),
    x = e.clientX - r.left,
    y = e.clientY - r.top;
  const tutorialTarget = ExpeditionTutorial.mapTargetPoint();
  if (tutorialTarget && Math.hypot(x - tutorialTarget.x, y - tutorialTarget.y) <= 14) return {id:ExpeditionTutorial.targetId()};
  const planet = !state.tutorialStep && !zenMode && globalThis.Exoplanets?.hit(x, y);
  if (planet) return {planet};
  const visits = MapVisits.hit(x, y);
  if (visits) return visits.objects.length > 1 ? { visits } : { id: visits.objects[0].id };
  const traffic = GalacticTraffic.hit(x, y);
  if (traffic) return { traffic };
  const annotation = globalThis.MapAnnotations?.active && MapAnnotations.hit(x, y);
  const hit = hitObjects
    .map((h) => ({ ...h, d: Math.hypot(x - h.p.x, y - h.p.y) }))
    .filter((h) => h.d < (h.r || 28))
    .sort((a, b) => Number(!!a.background) - Number(!!b.background) || a.d - b.d)[0];
  const target = annotation || hit?.o || RegionMap.hit(x, y) ||
    MapLabels.areaHit(x, y) || globalThis.UniverseMap?.hit(x, y);
  return { id: target?.navigationId || target?.id };
}
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  if (MapTouch.start(e)) return;
  const r = MapPointer.rect();
  pointer = {
    down: true,
    x: e.clientX,
    y: e.clientY,
    startX: e.clientX,
    startY: e.clientY,
    moved: false,
    id: e.pointerId,
    // Read the rendered position at press time so a moving planet keeps
    // the click even if a frame is drawn before release.
    planet: !state.tutorialStep && !zenMode && globalThis.Exoplanets?.hit(e.clientX - r.left, e.clientY - r.top),
  };
  canvas.setPointerCapture(e.pointerId);
  cameraGoal = null;
});
canvas.addEventListener('pointermove', (e) => {
  if (MapTouch.move(e)) return;
  if (pointer.down && e.pointerId === pointer.id) {
    const dx = e.clientX - pointer.x,
      dy = e.clientY - pointer.y;
    if (!pointer.moved && Math.hypot(e.clientX - pointer.startX, e.clientY - pointer.startY) > 5) {
      pointer.moved = true;
      MapTouch.lastTap = null;
      clickedMapTarget = doubleClickTarget = null;
      // Inspecting or dismissing a card is still compatible with ship focus.
      // Only an actual map drag releases the anchor before changing the scale.
      releaseShipCamera();
    }
    if (pointer.moved) {
      cam.x -= (dx * cam.span) / width;
      cam.y -= (dy * cam.span) / width;
      SolarView.constrain();
      MapPointer.cursor('grabbing');
      MapPointer.heading = true;
    }
    pointer.x = e.clientX;
    pointer.y = e.clientY;
  } else if (ExpeditionTutorial.allows('zoom')) MapPointer.move(e.clientX, e.clientY);
});
canvas.addEventListener('pointerup', (e) => {
  if (MapTouch.end(e)) return;
  if (!pointer.down || e.pointerId !== pointer.id) return;
  if (!pointer.moved && ExpeditionTutorial.allows('zoom')) {
    const { id, traffic, visits, planet } = pointer.planet ? {planet:pointer.planet} : pickMapTarget(e);
    if (state.tutorialStep) {
      if (ExpeditionTutorial.target(object(id))) select(id);
      pointer.down = false;
      return;
    }
    if (!id) MapTouch.lastTap = null;
    doubleClickTarget = id && id === clickedMapTarget ? id : null;
    clickedMapTarget = id || null;
    if (planet) Planets.select(planet);
    else if (visits) MapVisits.focus(visits);
    else if (traffic) { if (!zenMode) GalacticTraffic.show(traffic); }
    else if (id) {
      select(id,false,{deferPreview:true,routeAnchor:!e.shiftKey});
      if (e.shiftKey) {
        doubleClickTarget = clickedMapTarget = null;
        planRoutePoint(id,{deferPreview:true});
      }
      if (e.pointerType === 'touch' && MapTouch.doubleTap(e, id)) {
        doubleClickTarget = id;
        launchMapTarget(e);
        clickedMapTarget = doubleClickTarget = null;
      }
    }
    else if (!globalThis.Planets?.dismiss()) FlightQueue.dismiss();
  }
  pointer.down = false;
  MapPointer.cursor('crosshair');
});
canvas.addEventListener('pointercancel', (e) => {
  MapTouch.end(e);
  MapTouch.lastTap = null;
  pointer.down = false;
  clickedMapTarget = doubleClickTarget = null;
  MapPointer.cursor('crosshair');
});
canvas.addEventListener('pointerleave', () => MapPointer.leave());
function launchMapTarget(e) {
  if (state.tutorialStep || e.button !== 0 || e.shiftKey || pointer.moved || !doubleClickTarget) return;
  const { id } = pickMapTarget(e), target = object(id);
  if (id !== doubleClickTarget || !target?.navigable) return;
  e.preventDefault();
  if(state.selected!==id)select(id,false,{deferPreview:true});
  if(state.flight){
    if(Route.add(id,{deferPreview:true}))FlightTips.use('double-click',{persistNow:false});
    return;
  }
  // Finish the draft before starting; a repeated final point only starts it.
  if(state.itinerary.length&&state.itinerary.at(-1).id!==id&&
     !Route.add(id,{mode:'stop',deferPreview:true}))return;
  Route.cancelFeedback();
  launchSelectedTarget();
  if(state.flight)FlightTips.use('double-click');
  else Route.flushFeedback();
}
canvas.addEventListener('dblclick', (e) => {
  if (!e.sourceCapabilities?.firesTouchEvents) launchMapTarget(e);
});

$('shipBtn').onclick = focusShip;
$('zenBtn').onclick = () => {
  setZenMode(!zenMode);
  if (state.tutorialStep) renderUI();
};
document.querySelectorAll('[data-zoom]').forEach(
  (b) =>
    (b.onclick = () => {
      if (Number(b.dataset.zoom) >= 115e9 && globalThis.UniverseMap) {
        UniverseMap.focus();
        return;
      }
      if (zoomTowardSelection(Number(b.dataset.zoom))) updateMapHeading();
      else goCamera(cam.x, cam.y, Number(b.dataset.zoom), false, true);
    }),
);
$('expansionToggle').addEventListener('change', (e) => {
  state.expansion = e.target.checked;
  Cosmology.sync(state);
  FlightEstimate.idleKey = null;
  FlightEstimate.active = new WeakMap();
  renderUI();
  persist();
});
$('zoomSlider').addEventListener('input', (e) => {
  const span = zoomInterpolate(Number(e.target.value), 'value', 'span');
  if (!zoomTowardSelection(span, true)) {
    cameraGoal = null;
    if (followShip) cam = shipCamera(span);
    else cam.span = span;
  }
  updateMapHeading();
  updateZoomControl();
});
$('catalogBtn').onclick = () => {
  if ($('catalog').hidden) openCatalog();
  else closeCatalog();
};
$('closeCatalog').onclick = closeCatalog;
$('search').oninput = () => {
  ExtendedCatalog.searchLimit = 100;
  clearTimeout(catalogTimer);
  catalogTimer = setTimeout(renderCatalog, 160);
};
$('themeBtn').onclick = () => {
  MapFilters.close();
  closeMenu();
  $('themePicker').hidden = !$('themePicker').hidden;
  $('themeBtn').setAttribute('aria-expanded', String(!$('themePicker').hidden));
};
$('themePicker').onclick = e => {
  const button = e.target.closest('[data-color-theme]');
  if (button) applyTheme(button.dataset.colorTheme);
};
$('multiplayerToggle').onchange = e => {
  state.multiplayer = e.target.checked;
  persist(); renderUI();
};
$('colonizationToggle').onchange = e => {
  syncClock();
  Colonies.setEnabled(e.target.checked);
  persist(); renderUI();
};
$('colonyReadout').onclick = $('colonyMenu').onclick = () => Colonies.show();
$('libraryBtn').onclick = () => toggleMenu('library');
$('settingsBtn').onclick = () => toggleMenu('settings');
$('startTutorial').onclick = () => {
  if (state.tutorialStep) {
    closeMenu();
    ExpeditionTutorial.finish();
  } else showExpeditionReset(true);
};
$('tutorialNext').onclick = () => ExpeditionTutorial.advance();
$('tutorialLibrary').onclick = () => ExpeditionTutorial.openLibrary();
$('tutorialAlt').onclick = () => ExpeditionTutorial.freeFlight();
$('skipTutorial').onclick = () => ExpeditionTutorial.finish();
ExpeditionTutorial.bindSheet();
$('menu').onkeydown = (event) => {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  closeMenu();
};
for (const [id, page] of [['libraryBtn','library'],['settingsBtn','settings']]) {
  $(id).onkeydown = event => {
    if (event.key !== 'ArrowDown') return;
    event.preventDefault();
    if ($('menu').hidden || $(id).getAttribute('aria-expanded') !== 'true') toggleMenu(page);
    showMenuPage(page, true);
  };
}
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#mapFilters,#mapFilterBtn,#catalogBtn,#questBtn,#themeBtn,#libraryBtn,#settingsBtn')) MapFilters.close();
  if (!e.target.closest('.menu-popover,.menu-button')) closeMenu();
  if (!e.target.closest('#themePicker,#themeBtn')) {
    $('themePicker').hidden = true;
    $('themeBtn').setAttribute('aria-expanded', 'false');
  }
});
$('catalogFilter').addEventListener('change', (e) => {
  searchFilter = e.target.value;
  ExtendedCatalog.searchLimit = 100;
  renderCatalog();
});
$('flightDetails').addEventListener('toggle', () => {
  const reading = $('flightCard').querySelector('.card-scroll'),
    details = $('flightDetails');
  reading.scrollTop = details.open
    ? reading.scrollTop + details.getBoundingClientRect().top - reading.getBoundingClientRect().top
    : 0;
});
$('timeSlider').addEventListener('input', (event) =>
  setTimeRate(TIME_RATES[Number(event.target.value)]),
);
document
  .querySelectorAll('[data-time]')
  .forEach((button) => (button.onclick = () => setTimeRate(button.dataset.time)));
function launchSelectedTarget(event) {
  syncClock();
  if (FlightQueue.browsing()) {
    Route.add(state.selected,{deferPreview:!!event});
  } else if (state.itinerary.length) {
    if (state.itinerary.at(-1).mode === 'flyby') {
      if(Route.canSelectNext()&&Route.add(state.selected,{deferPreview:!!event}))fitRoute(object(state.selected),{wholeRoute:true});
    }
    else Route.start();
  } else if (state.current === state.selected) {
    openCatalog();
  } else launch();
}
$('launchBtn').onclick = event => {
  if (state.tutorialStep === 'sail' || state.tutorialStep === 'supernova') return;
  const next = Quests.nextTarget();
  if (next) Quests.fly(next.step.id, next.quest.id);
  else launchSelectedTarget(event);
};
$('routeBtn').onclick = () => Route.show();
$('journalBtn').onclick = showJournal;
const objectCardOpeners = ['objectInfo', 'objectCardBtn'];
let objectCardByPointer = false;
for (const id of objectCardOpeners) {
  $(id).addEventListener('pointerdown', () => { objectCardByPointer = true; });
  $(id).addEventListener('keydown', () => { objectCardByPointer = false; });
  $(id).onclick = () => globalThis.Planets?.active()
    ? Planets.show(Planets.preview)
    : showObject(FlightQueue.browsing() ? state.selected : state.flight?.target || state.selected);
}
$('objectFocus').onclick = () => globalThis.Planets?.active()
  ? Planets.locate(Planets.preview)
  : focusObject(object(FlightQueue.browsing() ? state.selected : state.flight?.target || state.selected));
globalThis.ExoplanetTooltip?.setup();
$('closeDialog').onclick = () => $('infoDialog').close();
$('infoDialog').addEventListener('close', () => {
  const opener = document.activeElement;
  if (objectCardByPointer && objectCardOpeners.includes(opener?.id)) opener.blur();
  objectCardByPointer = false;
  ExpeditionTutorial.dialogClosed();
});
$('infoDialog').addEventListener('click', (e) => {
  if (e.target === $('infoDialog')) {
    const r = $('infoDialog').getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
      $('infoDialog').close();
  }
});
function showExpeditionReset(tutorial = false) {
  const message = tutorial
    ? '<h2>Начать обучение?</h2><p>Текущий прогресс будет сброшен.</p>'
    : '<h2>Снова от Солнца?</h2><p>Текущий прогресс будет сброшен.</p>';
  const action = tutorial ? 'Начать обучение' : 'Начать экспедицию';
  showDialog(
    '<div class="modal-eyebrow">НОВАЯ ЭКСПЕДИЦИЯ</div>' + message +
    '<button class="modal-start" id="confirmReset">' + action + ' →</button>',
  );
  $('confirmReset').onclick = () => {
    GameAnalytics.endExpedition();
    const expedition = (Number.isInteger(state.expedition) ? state.expedition : 1) + 1;
    state = initial({deferStarterQuest: tutorial});
    state.expedition = expedition;
    GameAnalytics.beginExpedition('reset');
    FlightQueue.reset();
    Quests.reset();
    paused = false;
    speed = tutorial ? ExpeditionTutorial.rate() : 1;
    Simulation.clearClock();
    Route.cancelFeedback();
    lastFrame = performance.now();
    effects = [];
    clearTimeout(toastTimer);
    $('toast').hidden = true;
    if (tutorial) OrbitalMotion.parkOnEarth();
    ExpeditionTutorial.setStep(tutorial ? 'welcome' : null);
    centerOnSun();
    renderUI();
    resetScrolls();
    persist();
    $('infoDialog').close();
    if (tutorial) $('tutorialNext').focus();
  };
}
$('resetBtn').onclick = () => showExpeditionReset();
window.addEventListener('keydown', (e) => {
  if ($('infoDialog').open || $('flightBuilder').open) return;
  if (state.tutorialStep) {
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') { e.preventDefault(); return; }
    if (e.key === 'Escape' && $('menu').hidden) return;
    if (e.code === 'Space') {
      const next = $('tutorialNext');
      if (!next.ariaKeyShortcuts || !$('menu').hidden || e.defaultPrevented || e.isComposing ||
          e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const control = e.target.closest('button,input,textarea,select,summary,a[href],[contenteditable]');
      if (control && control !== next && !control.closest('.map-rails') && !(state.tutorialStep === 'zen' && control.id === 'zenBtn')) return;
      e.preventDefault();
      if (!e.repeat) ExpeditionTutorial.advance();
      return;
    }
  }
  if (
    (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey &&
    (e.code === 'KeyF' || e.key.toLowerCase() === 'f')
  ) {
    e.preventDefault();
    setZenMode(false);
    openCatalog();
    $('search').select();
    return;
  }
  if (e.key === 'Escape') {
    if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (!$('mapFilters').hidden) MapFilters.close();
    else if (!$('catalog').hidden) {
      if (CSS.supports('selector(:open)') && $('catalogFilter').matches(':open')) return;
      closeCatalog();
    } else if (!$('menu').hidden) closeMenu();
    else if (Quests.isOpen) Quests.close();
    else if (!$('themePicker').hidden) {
      $('themePicker').hidden = true;
      $('themeBtn').setAttribute('aria-expanded', 'false');
      $('themeBtn').focus();
    } else if (e.target.closest?.('input:not([type="range"]),textarea,select,[contenteditable]')) return;
    else if (globalThis.Planets?.dismiss()) MapPointer.leave();
    else if (state.flight) FlightHistory.cancel();
    else if (state.itinerary.length) Route.undo();
    else if (state.selected != null) {
      clickedMapTarget = doubleClickTarget = MapTouch.lastTap = null;
      MapPointer.leave();
      if (cameraGoal?.focus === state.selected) cameraGoal = null;
      select(null);
    } else if (zenMode) setZenMode(false);
    else return;
    e.preventDefault();
    return;
  }
  if (e.target.closest('input,textarea,select,button,summary,[contenteditable]')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    syncClock();
    paused = !paused;
    renderUI();
    persist();
  }
  if (e.key === '+' || e.key === '=') goCamera(cam.x, cam.y, cam.span / 2, false, true);
  if (e.key === '-') goCamera(cam.x, cam.y, cam.span * 2, false, true);
});
function syncClock() {
  RuntimeLoop.advance(performance.now());
}
document.addEventListener('visibilitychange', () => {
  RuntimeLoop.wake();
  syncClock();
  persist();
});
window.addEventListener('pagehide', persist);
resize();
globalThis.MapSlice?.setup();
if (state.flight) fitRoute(object(state.flight.target));
else if (state.current && state.current !== 'sol')
  goCamera(
    FlightView.ship().x,
    FlightView.ship().y,
    Math.max(object(state.current).d * 2, 24),
    true,
  );
MapExpansion.setup();
MapFilters.setup();
Quests.setup();
FlightBuilder.setup();
Library.setup();
QuickFlight.setup();
Notices.setup();
applyTheme(theme);
updateShipButton();
resize();
Route.recoverCompleted();
renderUI();
ExpeditionTutorial.showMap();
globalThis.SkyGuide?.preload(object(state.selected));
updateMapHeading();
renderCatalog();
MapLayers.start();
ExtendedCatalog.start();
requestAnimationFrame(frame);
