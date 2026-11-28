import fs from 'node:fs';
const harness=fs.readFileSync('tests/verify-map.mjs','utf8').split('\nrun(`')[0]
 .replace('addEventListener(){}getBoundingClientRect()', 'addEventListener(type,handler){(this.listeners??={})[type]=handler;}setPointerCapture(){}getBoundingClientRect()')
 .replace('devicePixelRatio:1,addEventListener(){}','devicePixelRatio:1,addEventListener(type,handler){(this.listeners??={})[type]=handler;}')+'\nexport {run};';
const {run}=await import('data:text/javascript,'+encodeURIComponent(harness));
run(`
function space(options={}){
 let consumed=false;
 window.listeners.keydown({key:' ',code:'Space',target:{closest:()=>null},preventDefault(){consumed=true;},...options});
 return consumed;
}
function assertSolarView(){
 const sun=screen(object('sol'));
 assert.equal(cam.span,SOLAR_CAMERA_SPAN);
 assert.ok(Math.abs(sun.x-width/2)<1e-6);
 assert.ok(Math.abs(sun.y-cameraViewportHeight()/2)<1e-6);
}
assertSolarView();
assert.equal($('infoDialog').open,false,'the first visit needs no reset confirmation');
assert.equal(state.selected,'sol');
assert.deepEqual(state.quests.active,[]);
assert.equal(Quests.nextTarget(),null);
assert.equal($('questCount').hidden,true);
const firstTutorial=FlightHistory.snapshot();
const earthOrbit=OrbitalMotion.planets.find(q=>q.name==='ЗЕМЛЯ');
const physicalEarth=()=>OrbitalMotion.vector(earthOrbit,OrbitalMotion.phase(earthOrbit));
function assertOnEarth(){
 assert.equal(Space.distance(state.ship,{p3:physicalEarth()}),0);
 assert.deepEqual(FlightView.ship(),OrbitalMotion.planetPoint(earthOrbit,OrbitalMotion.phase(earthOrbit)));
}
assert.equal(object('planet-ЗЕМЛЯ')?.navigable,undefined);
const flat=s=>String(s).split(String.fromCharCode(160)).join(' ').replace(/<span class="tutorial-nowrap">([^<]*)<[/]span>/g,'$1');
const lesson=()=>flat($('tutorialText').innerHTML);
assert.ok(lesson().includes('</p><p>Экспедиция стартует с Земли. '));
assert.equal($('shipLocationFrom').textContent,'Стоянка · Земля');
const turns=[];ctx.rotate=angle=>turns.push(angle);
for(const years of [0,.25,.5]){
 Simulation.tick(years);assertOnEarth();
 MapLabels.begin();OrbitalMotion.draw();drawShip(0);MapLabels.draw();
 const pair=['ship','planet-ЗЕМЛЯ'].map(key=>MapLabels.placed.filter(q=>q.key===key));
 assert.ok(pair.every(q=>q.length===1),'both labels appear exactly once');
 assert.equal(MapLabels.overlaps(pair[0][0],pair[1][0]),false);
 assert.ok(pair.every(([q])=>Math.hypot(q.x-screen(state.ship).x,q.y-screen(state.ship).y)<90));
}
assert.deepEqual(turns,[0,0,0],'a ship parked on Earth keeps its resting heading while the planet moves');
state.selected='planet-МАРС';drawShip(0);assert.equal(turns.pop(),0,'a planet is not a heading target');
state.selected='proxima';drawShip(0);assert.notEqual(turns.pop(),0,'a flight target still turns the ship');
state.selected='sol';delete ctx.rotate;
assert.notDeepEqual(state.ship.p3,firstTutorial.ship.p3);
// Advance one full Earth orbit with a card covering the expected label anchor.
const tutorialCard=$('tutorialCard'), originalRect=tutorialCard.getBoundingClientRect;
const expectedOffsets=[['ship',14,12],['planet-ЗЕМЛЯ',14,27]];
for(let phase=0;phase<=64;phase++){
 const p=screen(state.ship);
 tutorialCard.getBoundingClientRect=()=>({left:p.x,top:p.y,width:300,height:120});
 tutorialCard.hidden=phase%2===0;
 MapLabels.begin();OrbitalMotion.draw();drawObjects();drawShip(0);MapLabels.draw();
 for(const [key,dx,dy] of expectedOffsets){
  const box=MapLabels.placed.find(q=>q.key===key);
  assert.ok(box&&Math.abs(box.x-p.x-dx)<1e-8&&Math.abs(box.y-p.y-dy)<1e-8,key+' stays fixed to Earth');
 }
 if(phase<64)Simulation.tick(earthOrbit.period/64);
}
tutorialCard.getBoundingClientRect=originalRect;tutorialCard.hidden=false;
state=restore(firstTutorial);assertOnEarth();
assert.equal(speed,.1);assert.equal(paused,false);
assert.equal($('timeSlider').value,'2');
assert.equal(state.startYear,new Date().getFullYear());
assert.equal($('shipClock').textContent,String(state.startYear));
assert.equal($('earthClock').textContent,String(state.startYear));
assert.equal($('app').dataset.tutorial,'welcome');assert.equal($('tutorialCard').hidden,false);
assert.equal($('tutorialTitle').textContent,'Добро пожаловать на «Ковчег»');assert.equal($('tutorialNext').textContent,'Начать обучение [Пробел]');
assert.equal($('skipTutorial').hidden,false);
Notices.render('Проверка связи.');renderUI();
assert.equal($('toast').textContent,'Проверка связи.');assert.equal($('tutorialCard').hidden,false);
const storage = () => {
 const data = new Map();
 return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};
};
globalThis.sessionStorage=storage();
globalThis.localStorage=storage();
ExpeditionTutorial.openSession(false);
assert.equal(state.tutorialStep,'welcome');
assert.equal(ExpeditionTutorial.allows('zoom'),false);
const solarLimit=SolarView.limit(),solarFrame=()=>{
 const sun=screen(object('sol'));
 assert.ok(Math.abs(sun.x-width/2)<1e-6&&Math.abs(sun.y-cameraViewportHeight()/2)<1e-6,'the Sun stays centred at the limit');
 for(const q of OrbitalMotion.planets)for(let n=0;n<72;n++){
  const p=screen(OrbitalMotion.planetPoint(q,n/72*2*Math.PI));
  assert.ok(p.x>0&&p.x<width&&p.y>0&&p.y<cameraViewportHeight(),q.name+' orbit fits in the widest tutorial view');
 }
};
function drag(dx,dy){
 const e={button:0,pointerId:1,pointerType:'mouse',clientX:width/2,clientY:height/2};
 canvas.listeners.pointerdown(e);
 const end={...e,clientX:e.clientX+dx,clientY:e.clientY+dy};
 canvas.listeners.pointermove(end);
 canvas.listeners.pointerup(end);
 assert.equal(pointer.down,false);
}
const solarCenter={...cam};
drag(80,60);
assert.ok(Math.abs(screen(object('sol')).x-width/2-80)<1e-6);
assert.ok(Math.abs(screen(object('sol')).y-cameraViewportHeight()/2-60)<1e-6);
drag(width*100,-height*100);
assert.equal(cam.span,solarCenter.span);
const slack=(solarLimit-cam.span)/2;
assert.ok(Math.abs(cam.x-(solarCenter.x-slack))<1e-12);
assert.ok(Math.abs(cam.y-(solarCenter.y+slack*cameraViewportHeight()/width))<1e-12);
assert.equal(state.selected,'sol','dragging does not select an object');
cam=solarCenter;
assert.ok(solarLimit>SOLAR_CAMERA_SPAN&&solarLimit<zoomStops.at(-1).span);
assert.equal(clampCameraSpan(1e9),solarLimit);
zoomAtPointer({preventDefault(){},deltaY:220,clientX:40,clientY:60});
assert.ok(cam.span>SOLAR_CAMERA_SPAN&&cam.span<solarLimit,'the first tutorial steps allow zooming out');
{const sun=screen(object('sol'));assert.ok(sun.x>0&&sun.x<width&&sun.y>0&&sun.y<cameraViewportHeight());}
for(let i=0;i<40;i++)zoomAtPointer({preventDefault(){},deltaY:220,clientX:40,clientY:60});
assert.equal(cam.span,solarLimit);drag(80,60);solarFrame();
goCamera(cam.x+1,cam.y+1,1e6);assert.equal(cameraGoal.span,solarLimit);cam={...cameraGoal};cameraGoal=null;solarFrame();
for(let i=0;i<60;i++)zoomAtPointer({preventDefault(){},deltaY:-220,clientX:width/2,clientY:cameraViewportHeight()/2});
assert.equal(cam.span,minimumCameraSpan());
goCamera(...Object.values(centeredCamera(MapLayout.project(object('sol')),SOLAR_CAMERA_SPAN)));cam={...cameraGoal};cameraGoal=null;assertSolarView();
$('menu').hidden=false;assert.equal(space(),false);assert.equal(state.tutorialStep,'welcome');
$('menu').hidden=true;assert.equal(space(),true);
assert.equal($('tutorialNext').textContent,'Далее [Пробел]');assert.equal(paused,false);
assert.equal(space({repeat:true}),true);assert.equal(space({shiftKey:true}),false);
assert.equal(state.tutorialStep,'time');assert.equal($('skipTutorial').hidden,true);
setTimeRate(10);ExpeditionTutorial.openSession(true);
assert.equal(state.timeScale,10,'resuming the first step keeps the selected rate');
const preludeStart=state.prelude||0;
{const earth=OrbitalMotion.planetPosition(OrbitalMotion.earth,OrbitalMotion.phase(OrbitalMotion.earth)).join();
 assert.equal(paused,false);assert.equal(speed,10);Simulation.advance(.25);
 assert.ok(Math.abs(state.prelude-preludeStart-2.5)<1e-9,'time before the clocks appear moves the planets only: '+state.prelude+' after '+preludeStart);
 assert.equal(state.proper,0);assert.equal(state.earth,0);assert.equal(state.universeElapsed,0);assert.equal(state.cosmicTime,0);
 assert.equal(OrbitalMotion.elapsed(),state.prelude);assert.notEqual(OrbitalMotion.planetPosition(OrbitalMotion.earth,OrbitalMotion.phase(OrbitalMotion.earth)).join(),earth);
 assert.ok(OrbitalMotion.onEarth(state));}
assert.equal(space(),true);
assert.equal(state.tutorialStep,'clocks');assert.equal($('app').dataset.tutorial,'clocks');
{const earth=OrbitalMotion.planetPosition(OrbitalMotion.earth,OrbitalMotion.phase(OrbitalMotion.earth)).join();
 renderUI();assert.equal($('shipClock').textContent,String(state.startYear),'the clocks appear showing the starting year');
 assert.equal($('earthClock').textContent,String(state.startYear));assert.equal($('universeClock').textContent,fmt(INITIAL_UNIVERSE_AGE,0));
 assert.equal(OrbitalMotion.planetPosition(OrbitalMotion.earth,OrbitalMotion.phase(OrbitalMotion.earth)).join(),earth,'the planets do not jump when the clocks start');
 Simulation.advance(.3);
 assert.ok(Math.abs(state.proper-3)<1e-9&&Math.abs(state.earth-3)<1e-9&&Math.abs(state.universeElapsed-3)<1e-9);
 assert.ok(Math.abs(state.prelude-preludeStart-2.5)<1e-9);assert.ok(Math.abs(OrbitalMotion.elapsed()-preludeStart-5.5)<1e-9);
 renderUI();assert.equal($('shipClock').textContent,String(state.startYear+3));
 assert.equal(restore(FlightHistory.snapshot()).prelude,state.prelude,'the save keeps the orbital lead');
 assert.equal(Object.hasOwn(restore({...FlightHistory.snapshot(),prelude:-1}),'prelude'),false);
 assert.equal(Object.hasOwn(initial(),'prelude'),false);}
assert.match(lesson(),/13,8 млрд лет/);assert.equal(lesson().split('<p>').length,4);
assert.equal(SolarView.limit(),solarLimit,'the limit holds until the scale step');
state=restore(FlightHistory.snapshot());ExpeditionTutorial.openSession(true);
assert.equal(state.tutorialStep,'clocks');assert.equal(state.timeScale,10);assert.deepEqual(state.quests.active,[]);
for(const step of ['zoom','mass','acceleration','velocity','dilation','destination']){
 $('tutorialNext').onclick();
 assert.equal(state.tutorialStep,step);assert.equal($('skipTutorial').hidden,true);
 assert.ok($('app').dataset.tutorialParts.split(' ').includes('clocks'));
 assert.ok(ExpeditionTutorial.allows('zoom'));
 assert.equal(SolarView.limit(),null);assert.ok(clampCameraSpan(1e99)>=zoomStops.at(-1).span);
}
ExpeditionTutorial.openSession(true);
assert.equal(state.tutorialStep,'destination','refresh in the same session resumes the current step');
renderUI();
assert.ok(lesson().endsWith('ближайшей к Солнцу звёздной системы. Нажмите на неё.</p>'));
assert.ok(cameraGoal && ExpeditionTutorial.target(object('alpha')));
assert.equal(ExpeditionTutorial.target(object('proxima')),false);assert.equal(ExpeditionTutorial.mapTarget().name,'Альфа Центавра A');
cam = {...cameraGoal};
for (const id of ['sol','alpha']) {
 const p=screen(object(id));assert.ok(p.x>0&&p.x<width&&p.y>0&&p.y<height,id+' fits in the tutorial overview');
}
assert.equal($('tutorialNext').textContent,'Показать на карте [Пробел]');assert.equal(space(),true);assert.equal(state.tutorialStep,'destination');
cam = {...cameraGoal};cameraGoal=null;
state=restore(FlightHistory.snapshot());renderUI();
assert.equal($('tutorialNext').hidden,true);assert.equal(space(),false);assert.equal(state.tutorialStep,'destination');
state.flightSetup={...FlightSetup.defaults(),engine:false,sail:true,collector:true};
const savedOptions=JSON.stringify(state.flightSetup);
assert.equal(ExpeditionTutorial.choose(object('proxima')),false,'only the guided star continues the tutorial');
select('alpha');assert.equal($('app').dataset.tutorial,'propulsion');assert.equal(ExpeditionTutorial.marksDistance(),true);
assert.equal(ExpeditionTutorial.target(object('alpha')),false);assert.equal(ExpeditionTutorial.mapTarget(),null);
for(const id of ['arrivalProper','arrivalEarth']){
 const duration=$(id).textContent;assert.ok(duration && duration!=='—');assert.ok(lesson().includes(duration));
}
assert.ok($('quickSpeed').textContent.endsWith('% c'));
assert.ok(lesson().endsWith(flat(' по часам на Земле. Бортовые часы отстают из-за высокой скорости: «Ковчег» разгонится до '+$('quickSpeed').textContent+'.</p>')),'the lesson names the speed that slows the ship clock');
assert.equal($('tutorialTitle').textContent,'Расстояние и время в пути');
assert.ok(lesson().includes(flat('До Альфы Центавра '+$('targetDistance').textContent+'.')));
assert.deepEqual(state.quests.active,[],'selecting the star is still part of the tutorial');
const guided=FlightSetup.read();
assert.ok(guided.engine && !guided.sail && !guided.collector && !guided.burst && guided.brakeEngine && guided.brakeSail);
assert.equal(space(),true);assert.equal(state.tutorialStep,'launch');assert.equal(space(),false);
assert.match(lesson(),/Выберите темп 1× — тогда перелёт займёт около [0-9]+ секунд/);
assert.equal(lesson().split('<p>').length,2,'the launch hint is one paragraph');assert.equal(state.flight,null);
assertOnEarth();
$('launchBtn').onclick();assert.equal($('tutorialCard').hidden,true);
const departure=physicalEarth(),departureOnMap=OrbitalMotion.planetPoint(earthOrbit,OrbitalMotion.phase(earthOrbit));
assert.deepEqual(state.flight.from.p3,departure);
assert.deepEqual(FlightView.at(state.flight,0),departureOnMap);
assert.equal($('shipLocationFrom').textContent,'Земля');
assert.equal(state.flight.distance,Space.distance(state.flight.from,object('alpha')));
assert.ok(state.flight.mission.setup.engine && !state.flight.mission.setup.sail);
assert.equal(JSON.stringify(state.flightSetup),savedOptions);
assert.equal(state.flight.target,'alpha');assert.equal(state.tutorialStep,'flight');
assert.deepEqual(Quests.activeIds,[]);assert.equal(Quests.flightStory(),null);assert.equal(state.quests.starterPending,true);
const guidedFlight=FlightHistory.snapshot();
globalThis.sessionStorage=storage();state=restore(guidedFlight);ExpeditionTutorial.openSession(true);renderUI();
assert.equal(state.tutorialStep,'flight');assert.equal(Quests.flightStory(),null);
Simulation.tick(.2);assert.notDeepEqual(physicalEarth(),departure);
assert.deepEqual(FlightView.at(state.flight,0),departureOnMap,'the departure point stays fixed');
FlightHistory.cancel();assertOnEarth();assert.equal(state.tutorialStep,'launch');assert.equal(Quests.suspended,true);
const arriveGuided=()=>{Simulation.tick(state.flight.mission.proper*1.00001);renderUI();};
$('launchBtn').onclick();arriveGuided();
assert.equal(state.current,'alpha');assert.equal(state.tutorialStep,'star','arrival continues the tutorial at the star card');
assert.equal(Quests.pending,null);assert.equal(state.pendingQuestArrivals,undefined,'a guided arrival queues no quest story');
assert.deepEqual(state.quests.active,[]);assert.equal($('tutorialNext').hidden,true);assert.equal(space(),false);
assert.ok(lesson().startsWith('<p>Первый межзвёздный перелёт завершён: «Ковчег» на орбите Альфы Центавра A.</p>'));assert.ok(state.orbit,'the lesson names a real orbit');
assert.ok(lesson().includes('«Звезда · жёлтый карлик · в тройной системе»')&&lesson().includes('В системе три звезды: Альфа Центавра A — главная'));
assert.ok(lesson().endsWith('<p>Кнопка «Карточка объекта» открывает полную карточку звезды. Нажмите её.</p>'));assert.equal($('objectCardBtn').hidden,false);
assert.ok($('app').dataset.tutorialParts.split(' ').includes('star'));
globalThis.sessionStorage=storage();state=restore(FlightHistory.snapshot());ExpeditionTutorial.openSession(true);renderUI();
assert.equal(state.tutorialStep,'star','the arrival step survives a new session');
showObject('sirius');assert.equal(state.tutorialStep,'star');assert.ok(!$('dialogContent').innerHTML.includes('tutorial-hint'));$('infoDialog').close();
$('objectCardBtn').onclick();
assert.equal(state.tutorialStep,'card');assert.equal($('infoDialog').open,true);assert.equal($('infoDialog').dataset.objectId,'alpha');
assert.equal($('tutorialCard').hidden,true);
const bigCard=$('dialogContent').innerHTML;
const hintOrder=['class="quest-story"','id="stellarMedia"','data-photo="hubble-alpha"','data-photo="chart-wide"','class="object-key-facts"'].map(part=>bigCard.indexOf(part));
assert.ok(hintOrder.every((at,i)=>at>=0&&(!i||at>hintOrder[i-1])),'the Hubble photo opens the gallery');
assert.ok(!bigCard.includes('tutorial-hint'),'the big card carries no tutorial notes');
assert.ok(bigCard.includes('Двойник Солнца по соседству')&&bigCard.includes('<h3>Состав системы</h3>'));
assert.ok(!bigCard.includes('quest-membership')&&!bigCard.includes('КВЕСТ ·'),'quest membership is hidden during the tutorial');
assert.deepEqual(state.quests.seen,{});
globalThis.sessionStorage=storage();const reading=restore(FlightHistory.snapshot());
assert.equal(reading.tutorialStep,'card');
$('infoDialog').close();ExpeditionTutorial.dialogClosed();
assert.equal(state.tutorialStep,'blackhole');assert.equal($('tutorialCard').hidden,false);
assert.equal(cameraGoal.span,zoomStops[2].span,'the next flight is introduced at the Galaxy scale');
assert.equal($('tutorialTitle').textContent,'Выберите цель');
assert.equal(lesson(),'<p>Следующая цель намного дальше — Стрелец A*, сверхмассивная чёрная дыра в центре Млечного Пути, нашей Галактики.</p><p>Выберите её на карте.</p>');
assert.ok(!TUTORIAL_STEPS.includes('galaxy'));
showObject('alpha');assert.equal(state.tutorialStep,'blackhole');
$('infoDialog').close();ExpeditionTutorial.dialogClosed();assert.equal(state.tutorialStep,'blackhole');
assert.equal(ExpeditionTutorial.mapTarget().name,'Стрелец A*');assert.ok(ExpeditionTutorial.target(object('sgr')));
assert.ok(ExtendedCatalog.computeMatchesMap(object('sgr'),false));
assert.equal($('tutorialNext').textContent,'Показать на карте [Пробел]');
cam={...cameraGoal};cameraGoal=null;renderUI();
{const held=ExpeditionTutorial.tracked,before=held.x;assert.equal(held.spot,object('sgr'));assert.ok(Math.abs(before-screen(object('sgr')).x)<1e-9);
 cam.x+=cam.span*.03;ExpeditionTutorial.follow();
 assert.ok(Math.abs(held.x-screen(object('sgr')).x)<1e-9&&Math.abs(held.x-before)>10,'the card follows its map object between interface updates');
 cam.x-=cam.span*.03;ExpeditionTutorial.follow();assert.ok(Math.abs(held.x-before)<1e-6);}
for(const id of ['sgr','alpha']){const p=screen(object(id));assert.ok(p.x>0&&p.x<width&&p.y>0&&p.y<cameraViewportHeight(),id+' fits in the Galaxy view');}
assert.equal($('tutorialNext').hidden,true);assert.equal(space(),false);
assert.equal(ExpeditionTutorial.choose(object('sirius')),false);assert.equal(state.tutorialStep,'blackhole');
ArrivalStars.index={rows:[]};
select('sgr');assert.equal(state.tutorialStep,'sail');assert.equal(ExpeditionTutorial.mapTarget(),null);
assert.ok(!state.flightSetup.sail&&!state.flightSetup.collector&&!state.flightSetup.burst&&state.flightSetup.engine,'the far flight starts from the engine-only plan');
assert.equal($('distanceCaption').textContent,'РАССТОЯНИЕ ДО ЦЕЛИ');
assert.equal($('tutorialTitle').textContent,'Расстояние до цели');
assert.ok(lesson().includes(flat('До Стрельца A* '+ExpeditionTutorial.shown('targetDistance')+'. Только на тяге двигателя перелёт займёт '+ExpeditionTutorial.shown('arrivalProper')+' по бортовым часам')));
assert.ok($('targetDistance').innerHTML.includes(' тыс. ')&&$('arrivalProper').textContent.includes(' тыс. ')&&!lesson().includes('тыс.'),'the card spells thousands out');
assert.deepEqual(['64,8 тыс. лет','7 тыс. лет','26,7 тыс. св. лет','2,54 млн лет','5,93 года'].map(q=>ExpeditionTutorial.plain(q)),[fmt(64800,0)+' лет',fmt(7000,0)+' лет',fmt(26700,0)+' св. лет','2,54 млн лет','5,93 года']);
assert.match(ExpeditionTutorial.plain('64,8 тыс. лет'),/^64\\s800 лет$/);
assert.deepEqual(['33,04 года','20,5 года','1,2 года','33 года','101 год','64,8 тыс. лет'].map(q=>ExpeditionTutorial.about(q)),['≈ 33 года','≈ 21 год','≈ 1 год','33 года','101 год',fmt(64800,0)+' лет']);
assert.ok(lesson().endsWith('<p>С фотонным парусом «Ковчег» долетит намного быстрее. Солнечные паруса уже летали: японский IKAROS в 2010 году, LightSail 2 в 2019-м. Парус «Ковчега» идеализированный: диаметр 100 м, масса меньше килограмма, он отражает весь свет и не нагревается.</p><p>Включите «Парус» и «Коллектор» в карточке цели.</p>'),'the sail lesson names flown sails and the idealised sail of the game');
assert.equal(lesson().split('<p>').length,4);
assert.equal(ExpeditionTutorial.marksDistance(),true,'the distance on the map shares the accent of the distance row');assert.equal($('tutorialNext').hidden,true);
assert.equal($('launchBtn').disabled,true,'the launch button waits for the sail and the collector');
{const flown=state.flight;$('launchBtn').onclick();assert.equal(state.flight,flown);assert.equal(state.tutorialStep,'sail');}
const engineOnly=FlightSetup.read();assert.ok(engineOnly.engine&&!engineOnly.sail&&!engineOnly.collector&&!engineOnly.burst);
const slowTrip=FlightEstimate.get().proper;assert.ok(slowTrip>50000);
const deskRate=speed;window.matchMedia=()=>({matches:true});renderUI();speed=deskRate;
assert.ok(!FlightSetup.read().sail&&!FlightSetup.read().burst,'the mobile preset does not replace the guided setup');
assert.equal($('tutorialNext').hidden,true,'a phone switches the drives with the buttons of the card');
assert.ok(lesson().endsWith(' в карточке цели.</p>')&&lesson().includes('href="#sail-icon"')&&lesson().includes('href="#collector-icon"')&&!lesson().includes('Включите «Парус»'));
QuickFlight.toggle('sail');assert.equal(state.tutorialStep,'sail');assert.ok(lesson().includes('href="#collector-icon"')&&!lesson().includes('Включите «Коллектор»'));
QuickFlight.toggle('collector');assert.equal(state.tutorialStep,'collector');
assert.ok(FlightSetup.read().sail&&FlightSetup.read().collector&&!FlightSetup.read().burst);
assert.equal(state.manualSetup,undefined,'guided switches leave the automatic phone preset in place');
assert.ok(lesson().includes('href="#launch-icon"')&&!lesson().includes('Подробный план')&&!lesson().includes('Нажмите «Лететь»'));
delete window.matchMedia;
QuickFlight.toggle('sail');assert.equal(state.tutorialStep,'sail');assert.ok(!FlightSetup.read().collector);
QuickFlight.toggle('sail');assert.equal(state.tutorialStep,'sail');
assert.equal(lesson(),'<p>Парус раскрыт, но рассеянного света звезды для разгона мало. Включите «Коллектор»: он соберёт свет в луч.</p>');
QuickFlight.toggle('collector');assert.equal(state.tutorialStep,'collector');assert.equal($('launchBtn').disabled,false);assert.equal(ExpeditionTutorial.marksDistance(),false);
assert.ok(lesson().includes('<p>Разгонять парус собранным светом звезды пока никто не пробовал — это допущение игры. Ближе всего нереализованный проект Роберта Форварда 1984 года: лазеры на солнечной энергии и линза диаметром 1000 км, которая фокусирует их луч на парусе за световые годы от Солнца.</p><p>С лучом «Ковчег» разгонится до '),'the collector lesson says that nobody has pushed a sail with gathered starlight and names the nearest proposal');
assert.ok(lesson().includes(flat('пройдёт всего '+ExpeditionTutorial.about($('arrivalProper').textContent)+'.')));assert.match(lesson(),/пройдёт всего ≈ \\d+ (?:год|года|лет)\\./);assert.ok(lesson().includes(flat(' — за '+ExpeditionTutorial.shown('arrivalEarth')+' по часам наблюдателя'))&&!lesson().includes('тыс.'));
assert.equal($('tutorialLibrary').hidden,false);assert.equal($('tutorialNext').hidden,true);assert.equal(space(),false);
for(const id of ['quickSpeed','arrivalEarth','arrivalProper'])assert.ok($(id).textContent&&lesson().includes(flat(id==='quickSpeed'?$(id).textContent:id==='arrivalProper'?ExpeditionTutorial.about($(id).textContent):ExpeditionTutorial.shown(id))),id+' is quoted in the collector lesson');
assert.ok(lesson().includes('в библиотеке — кнопка <span class="tutorial-icon" role="img" aria-label="кнопка «Бортовая библиотека»"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#library-icon"/></svg></span>.'),'the collector lesson draws the library button instead of describing its place');
assert.ok(lesson().includes('У фотонов нет массы, но есть импульс')&&lesson().includes('«Подробный план»'));
assert.ok(FlightEstimate.get().proper<100&&FlightEstimate.get().proper<slowTrip/1000);
$('tutorialLibrary').onclick();assert.equal($('infoDialog').open,true);assert.equal(Library.current,'flight');
$('infoDialog').close();ExpeditionTutorial.dialogClosed();assert.equal(state.tutorialStep,'collector');
$('launchBtn').onclick();assert.equal(state.tutorialStep,'voyage');assert.equal($('tutorialCard').hidden,true);
assert.equal(state.flight.target,'s55','the flight brakes at the fastest star next to the black hole');assert.equal(state.flight.requestedTarget,'sgr');
assert.ok(state.flight.mission.setup.sail&&state.flight.mission.setup.collector&&!state.flight.mission.setup.burst);
assert.deepEqual(Quests.activeIds,[]);assert.equal(Quests.flightStory(),null);
const voyage=FlightHistory.snapshot();
FlightHistory.cancel();renderUI();
assert.equal(state.current,'alpha');assert.equal(state.tutorialStep,'collector','a cancelled guided flight returns to its plan');
globalThis.sessionStorage=storage();state=restore(voyage);ExpeditionTutorial.openSession(true);renderUI();
assert.equal(state.tutorialStep,'voyage','the guided flight survives a new session');arriveGuided();
assert.equal(state.tutorialStep,'braking');assert.equal(state.current,'s55');assert.ok(state.visited.includes('sgr'));
assert.equal(state.pendingQuestArrivals,undefined);assert.deepEqual(state.quests.active,[],'no quest starts during the tutorial');
assert.ok(lesson().startsWith('<p>«Ковчег» в центре Млечного Пути: он остановился у S55, одной из звёзд возле Стрельца A*.'));
assert.ok(lesson().includes('class="tutorial-figure"')&&lesson().includes('tutorial-brake-gas')&&lesson().includes('1 атом на кубический сантиметр')&&lesson().includes('E = mc²'));
assert.ok(lesson().endsWith('<p>Собранное вещество попадает в бак. Остаток скорости гасит фотонный двигатель. Он работает так же, как при разгоне на старте: целиком превращает вещество в свет по формуле E = mc². Только тяга теперь направлена против хода.</p>'));
assert.equal(lesson().split('<rect ').length,16);assert.ok(!lesson().includes('figcaption'),'the figure repeats no text of the lesson');
const arrivalView=JSON.stringify(cameraGoal||cam);
globalThis.sessionStorage=storage();state=restore(FlightHistory.snapshot());ExpeditionTutorial.openSession(true);renderUI();
assert.equal(state.tutorialStep,'braking');assert.equal(JSON.stringify(cameraGoal||cam),arrivalView,'the scale stays until the button');
assert.equal($('tutorialNext').textContent,'Перейти к изучению чёрной дыры [Пробел]');
assert.equal(space(),true,'Space presses every lesson button');
assert.equal(state.tutorialStep,'center');
assert.equal($('tutorialCard').style.visibility,'hidden','the next lesson is hidden in the same frame the camera starts to move');
const centred=()=>{const hole=screen(object('sgr'));return Math.abs(hole.x-width/2)<1e-6&&Math.abs(hole.y-cameraViewportHeight()/2)<1e-6;};
{const wide=cameraGoal,near=.02*width/GRID_TARGET_PIXELS;
 assert.ok(wide.span>near*2&&!wide.glide&&wide.focus==='sgr','the first stage is the usual fast zoom to all orbits');
 {const start=screen(object('sgr')),dx=width/2-start.x,dy=cameraViewportHeight()/2-start.y;
  for(let i=1;i<=60;i++){stepFocusedCamera(.12);const p=screen(object('sgr')),t=Math.abs(dx)>Math.abs(dy)?(p.x-start.x)/dx:(p.y-start.y)/dy;
   assert.ok(t>0&&t<1&&Math.abs(p.x-start.x-dx*t)<1e-3&&Math.abs(p.y-start.y-dy*t)<1e-3,'the black hole moves straight to the centre and stays in view');}}
 cam={x:wide.x,y:wide.y,span:wide.span};assert.ok(centred());
 for(const q of NuclearStars.rows.filter(q=>q.e<1))for(let n=0;n<90;n++){const p=screen(NuclearStars.map(q,n/90*2*Math.PI)),v=routeViewport();assert.ok(p.x>v.left&&p.x<v.right&&p.y>v.top&&p.y<v.bottom,q.name+' orbit fits');}
 renderUI();assert.equal(cameraGoal,wide);assert.equal($('tutorialCard').style.visibility,'hidden','the lesson waits for the approach');
 space();assert.equal(state.tutorialStep,'center','Space does not skip the approach');
 cameraGoal=null;renderUI();
 assert.equal(cameraGoal.glide.seconds,6);assert.equal(cameraGoal.span,near);assert.equal(gridMetrics(cameraGoal).unit,.02,'the ruler ends at 0,02 light years');
 stepCameraGlide(.1);const early=cam.span;stepCameraGlide(2.9);
 assert.ok(early>wide.span*.99&&cam.span<Math.sqrt(wide.span*near)*1.001&&cam.span>Math.sqrt(wide.span*near)*.999&&centred(),'the slow stage eases in and keeps the black hole centred');
 assert.equal($('tutorialCard').style.visibility,'hidden');
 stepCameraGlide(3);assert.equal(cam.span,near);assert.equal(cam.x,cameraGoal.x);assert.equal(cam.y,cameraGoal.y);
 cameraGoal=null;renderUI();assert.equal(ExpeditionTutorial.approach,null);assert.equal($('tutorialCard').style.visibility,'');assert.ok(centred());
 ExpeditionTutorial.showCenter(true);cam={x:cam.x+1,y:cam.y,span:cam.span*3};cameraGoal=null;renderUI();
 assert.equal(cameraGoal,null,'a manual camera move cancels the approach');assert.equal(ExpeditionTutorial.approach,null);
 const reduced=window.matchMedia;window.matchMedia=()=>({matches:true});ExpeditionTutorial.showCenter(true);window.matchMedia=reduced;
 assert.equal(cameraGoal.span,near);assert.equal(ExpeditionTutorial.approach,null);cam={...cameraGoal};cameraGoal=null;renderUI();}
assert.equal(MapDetails.mapLabelName(object('s111')),'S111');assert.equal(MapDetails.mapLabelName(object('s2')),'S2');
assert.equal($('tutorialTitle').textContent,'Звёзды у чёрной дыры');
assert.ok(lesson().startsWith(flat('<p>Пунктирные линии — пути звёзд вокруг Стрельца A*. На карте '+NuclearStars.rows.length+' звёзд с измеренными траекториями. «Ковчег» стоит у S55: она обходит чёрную дыру за 12 лет — быстрее остальных.</p>')));
assert.equal(ExpeditionTutorial.fastestStar().id,'s55');assert.ok(NuclearStars.rows.filter(q=>q.e<1).every(q=>NuclearStars.period(q)>=NuclearStars.period(ExpeditionTutorial.fastestStar())));
assert.equal(NuclearStars.rows.length,40);assert.deepEqual(NuclearStars.rows.map(q=>q.id),NUCLEAR_ORBIT_DATA.rows.map(q=>q.id),'every catalogued trajectory is on the map');
for(const q of NuclearStars.rows)assert.ok(object(q.id)?.orbit===q&&object(q.id).navigable,q.name+' is a map object with its trajectory');
assert.ok(!lesson().includes('S111')&&!lesson().includes('вместе с часами')&&lesson().split('<p>').length===3,'the lesson names one star and stays short');
assert.ok(lesson().endsWith('<p>Рядом с чёрной дырой время идёт чуть медленнее из-за её гравитации. Когда звезда S2 проходит ближайшую к чёрной дыре точку орбиты, её часы отстают примерно на минуту в сутки: сказываются гравитация чёрной дыры и скорость самой звезды. Это измерили по покраснению света звезды.</p>'));
{const p=screen(object('sgr')),held=ExpeditionTutorial.tracked;assert.equal(held.spot,object('sgr'),'the lesson is tied to the black hole, not to a moving star');assert.ok(Math.abs(held.x-p.x)<1e-9);}
assert.deepEqual([1,2,5,12,21,22,37,111].map(n=>ExpeditionTutorial.yearsText(n)),['1 год','2 года','5 лет','12 лет','21 год','22 года','37 лет','111 лет']);
globalThis.sessionStorage=storage();state=restore(FlightHistory.snapshot());cam={x:0,y:0,span:50};cameraGoal=null;ExpeditionTutorial.openSession(true);ExpeditionTutorial.showMap();renderUI();
assert.equal(state.tutorialStep,'center');assert.equal(gridMetrics(cameraGoal).unit,.02,'a new session returns to the black hole');
cam={...cameraGoal};cameraGoal=null;
assert.equal(space(),true);assert.equal(state.tutorialStep,'hole');
assert.equal($('tutorialTitle').textContent,'Стрелец A*');assert.ok(lesson().includes('4,3 млн масс Солнца, определили по движению этих звёзд'));
assert.ok(!lesson().includes('не видно')&&!lesson().includes('ускоренная съёмка'));
assert.equal(state.selected,'sgr','the lesson selects the black hole');assert.equal(state.current,'s55');
{const marks=[],caption=drawSegmentDistance,segment=drawPhysicalSegment;
 drawSegmentDistance=(from,to)=>marks.push(to.id);drawPhysicalSegment=(from,to)=>marks.push(to.id);
 drawRouteDistance();drawRoute();drawSegmentDistance=caption;drawPhysicalSegment=segment;
 assert.deepEqual(marks,[],'a card-only target draws no course from the orbiting ship');}
assert.equal($('objectCardBtn').hidden,false);assert.equal($('launchBtn').hidden,true);assert.equal($('flightCard').dataset.cardOnly,'');
assert.ok(lesson().endsWith('<p>Кнопка «Карточка объекта» открывает полную карточку чёрной дыры. Нажмите её.</p>')&&!lesson().includes('выбрана на карте'));
assert.equal($('tutorialNext').hidden,true);assert.equal(ExpeditionTutorial.tracked,null);
select('s2');assert.equal(state.tutorialStep,'hole');assert.equal($('flightCard').dataset.cardOnly,undefined);assert.equal($('launchBtn').hidden,false);
assert.equal($('tutorialNext').textContent,'Открыть карточку чёрной дыры [Пробел]');assert.ok(!lesson().includes('Карточка объекта'));
showObject('s21');assert.equal(state.tutorialStep,'hole');$('infoDialog').close();ExpeditionTutorial.dialogClosed();
select('sgr');assert.equal($('tutorialNext').hidden,true);
$('objectCardBtn').onclick();
assert.equal(state.tutorialStep,'holecard');assert.equal($('infoDialog').open,true);assert.equal($('infoDialog').dataset.objectId,'sgr');assert.equal($('tutorialCard').hidden,true);
assert.equal($('flightCard').dataset.cardOnly,'','the small card stays the same behind the open one');
{const holeCard=$('dialogContent').innerHTML,order=['class="quest-story"','id="stellarMedia"','data-photo="eso-eso1825e-orbits"','data-photo="eht-eso2208-eht-mwa"'].map(part=>holeCard.indexOf(part));
 assert.ok(order.every((at,i)=>at>=0&&(!i||at>order[i-1])),'the time-lapse opens the black hole gallery');
 assert.ok(!holeCard.includes('tutorial-hint'));assert.ok(!holeCard.includes('quest-membership'));}
globalThis.sessionStorage=storage();assert.equal(restore(FlightHistory.snapshot()).tutorialStep,'holecard');
{const kept=state;state=restore(FlightHistory.snapshot());assert.equal(ExpeditionTutorial.resume('holecard'),'hole','a new session reopens the last lesson');state=kept;}
$('infoDialog').close();ExpeditionTutorial.dialogClosed();
assert.equal(state.tutorialStep,'neighbour','the lesson continues with the nearest large galaxy');assert.equal($('flightCard').dataset.cardOnly,undefined);
assert.equal(state.selected,'s55','the parked ship keeps no course to the black hole');
{const captions=[],caption=drawSegmentDistance;drawSegmentDistance=(from,to)=>captions.push(to.id);drawRouteDistance();drawSegmentDistance=caption;
 assert.deepEqual(captions,[],'no distance label turns with the orbiting ship');}
assert.equal(ExpeditionTutorial.targetId(),'andromeda');assert.deepEqual(Quests.activeIds,[]);assert.equal(Quests.suspended,true);
ExpeditionTutorial.finish();
assert.equal(state.tutorialStep,null);assert.equal($('flightCard').dataset.cardOnly,undefined);assert.equal($('launchBtn').hidden,false);
assert.ok(SkyGuide.gallery(object('alpha')).indexOf('data-photo="chart-wide"')<SkyGuide.gallery(object('alpha')).indexOf('data-photo="hubble-alpha"'),'the usual gallery order returns after the tutorial');
assert.deepEqual(state.quests.active,['neighbours']);assert.equal(state.quests.credited['neighbours/alpha'],true);
assert.equal(Quests.pending,null);assert.equal(Quests.present(),false);
assert.equal(state.quests.starterPending,undefined);
ArrivalStars.index=null;ArrivalStars.results.clear();
state=restore({...reading,tutorialStep:'blackhole'});ExpeditionTutorial.setStep('blackhole');ExpeditionTutorial.launched({target:'sirius'});
assert.equal(state.tutorialStep,null,'an own flight after the first arrival ends the tutorial');
state=restore({...reading,tutorialStep:'voyage'});ExpeditionTutorial.setStep('voyage');renderUI();
assert.equal(state.tutorialStep,'voyage','a guided flight that ended elsewhere offers to finish');assert.equal($('tutorialNext').textContent,'Завершить обучение [Пробел]');
assert.equal(lesson(),'<p>Теперь можно завершить обучение и продолжить экспедицию.</p>');
$('tutorialNext').onclick();assert.equal(state.tutorialStep,null);assert.deepEqual(state.quests.active,['neighbours']);
// An already airborne tutorial from the old launch behaviour can resume on update.
state=restore({...guidedFlight,tutorialStep:null,quests:{...Quests.blank(),active:['neighbours']}});
globalThis.sessionStorage=storage();ExpeditionTutorial.openSession(true);renderUI();
assert.equal(state.tutorialStep,'flight');assert.equal(Quests.flightStory(),null);
ExpeditionTutorial.finish();state=restore(FlightHistory.snapshot());ExpeditionTutorial.openSession(true);
assert.equal(state.tutorialStep,null,'explicitly leaving during the flight survives reload');
setTimeRate(0);
const oldExpedition=state,oldFlight=state.flight,number=state.expedition;
$('startTutorial').onclick();assert.equal($('infoDialog').open,true);
assert.ok($('dialogContent').innerHTML.includes('<h2>Начать обучение?</h2><p>Текущий прогресс будет сброшен.</p>'));
$('closeDialog').onclick();
assert.equal(state,oldExpedition);assert.equal(state.flight,oldFlight);assert.equal(state.tutorialStep,null);
$('startTutorial').onclick();$('confirmReset').onclick();
assert.equal($('infoDialog').open,false);assertSolarView();assertOnEarth();
assert.equal(state.expedition,number+1);assert.equal(state.flight,null);assert.equal(state.phase,'idle');
assert.equal(state.proper,0);assert.equal(state.earth,0);assert.equal(state.matter,Rocket.initialFuel);
assert.deepEqual(state.flightHistory,[]);assert.deepEqual(state.visited,['sol']);assert.deepEqual(state.itinerary,[]);
assert.equal(speed,.1);assert.equal(paused,false);assert.equal(state.timeScale,.1);assert.equal(state.tutorialStep,'welcome');
assert.equal($('mapTitle').textContent,'Солнечная система');assert.equal($('expeditionNumber').textContent,String(number+1).padStart(2,'0'));
state=restore(FlightHistory.snapshot());ExpeditionTutorial.openSession(true);assert.equal(state.expedition,number+1);assertOnEarth();
$('skipTutorial').onclick();assert.equal(state.tutorialStep,null);assert.equal($('tutorialCard').hidden,true);
assert.deepEqual(state.quests.active,['neighbours']);
ExpeditionTutorial.openSession(false);assert.equal(state.tutorialStep,null,'the profile has already seen the introduction');
$('startTutorial').onclick();$('confirmReset').onclick();globalThis.sessionStorage=storage();
ExpeditionTutorial.openSession(true);assert.equal(state.tutorialStep,null,'a new session ignores an unfinished old step');
$('resetBtn').onclick();$('confirmReset').onclick();
assert.equal(state.expedition,number+3);assert.equal(state.tutorialStep,null);assert.deepEqual(state.ship.p3,object('sol').p3);assertSolarView();assert.equal(speed,1);
assert.deepEqual(state.quests.active,['neighbours']);
ExpeditionTutorial.openSession(true);assert.equal(state.tutorialStep,null);
$('startTutorial').onclick();$('confirmReset').onclick();assert.equal(state.tutorialStep,'welcome');assert.equal(state.expedition,number+4);assertOnEarth();
assert.equal($('startTutorial').textContent,'Отключить обучение');$('startTutorial').onclick();
assert.equal(state.tutorialStep,null);assert.equal($('infoDialog').open,false);assert.equal(state.expedition,number+4);
assert.equal($('startTutorial').textContent,'Начать обучение');
state=restore(firstTutorial);
$('skipTutorial').onclick();
assert.equal(state.flight,null);assert.deepEqual(state.quests.active,['neighbours']);
assert.equal(Quests.nextTarget().step.id,'proxima');assert.equal($('questCount').hidden,false);
state=restore(firstTutorial);globalThis.sessionStorage=storage();
ExpeditionTutorial.openSession(true);
assert.equal(state.tutorialStep,null);assert.deepEqual(state.quests.active,['neighbours'],'returning after closing the tutorial tab activates the deferred quest');
state=restore(firstTutorial);assert.equal(Quests.start('neighbours'),false);$('skipTutorial').onclick();
assert.deepEqual(state.quests.active,['neighbours'],'the deferred starter quest activates when the tutorial ends');
state=restore({...initial(),quests:Quests.blank()});
$('startTutorial').onclick();$('confirmReset').onclick();$('skipTutorial').onclick();assert.deepEqual(state.quests.active,['neighbours']);
{window.matchMedia=()=>({matches:true});state=restore(firstTutorial);globalThis.sessionStorage=storage();speed=.1;renderUI();
 assert.equal(state.tutorialStep,'welcome');assert.equal(speed,1,'a phone has no tempo rail, so the tutorial runs at 1×');
 assert.equal($('tutorialNext').textContent,'Начать обучение','a phone gets no keyboard hint');assert.equal($('tutorialNext').ariaKeyShortcuts,'Space');
 ExpeditionTutorial.advance();assert.equal(state.tutorialStep,'zoom','the tempo rail and the clocks are not introduced');
 assert.ok(lesson().startsWith('<p>Карту можно приближать и отдалять двумя пальцами.')&&lesson().includes('Линейка слева внизу'));
 assert.equal($('tutorialNext').textContent,'Далее');
 ExpeditionTutorial.advance();assert.equal(state.tutorialStep,'destination','mass, acceleration, speed and dilation readouts are not introduced');
 for(const step of ExpeditionTutorial.desktopSteps){
  ExpeditionTutorial.setStep(step);renderUI();
  assert.equal(state.tutorialStep,step==='time'||step==='clocks'?'zoom':'destination',step+' moves on when the screen becomes a phone');
 }
 select('alpha');assert.equal(state.tutorialStep,'propulsion');ExpeditionTutorial.advance();assert.equal(state.tutorialStep,'launch');
 assert.ok(lesson().includes('href="#launch-icon"')&&!lesson().includes('Нажмите «Лететь»'),'the launch button is named by its icon');
 assert.ok(lesson().includes('над карточкой появятся два прибора')&&!lesson().includes('масса')&&!lesson().includes('темп'));
 delete window.matchMedia;speed=.1;
 ExpeditionTutorial.setStep('mass');renderUI();assert.equal(state.tutorialStep,'mass','a wide screen keeps every lesson');assert.equal(speed,.1);
 assert.equal($('tutorialNext').textContent,'Далее [Пробел]');
}
const legacy=initial();delete legacy.tutorialStep;delete legacy.startYear;legacy.timeScale=.5;
const migrated=restore(legacy);
assert.equal(migrated.tutorialStep,null);assert.equal(migrated.timeScale,.1);
assert.equal(migrated.startYear,new Date().getFullYear());
state=restore({...initial(),startYear:1999,proper:3.4,earth:5.8,universeElapsed:5.8});renderUI();
assert.equal($('shipClock').textContent,'2002');assert.equal($('earthClock').textContent,'2004');
assert.equal($('universeClock').textContent,fmt(INITIAL_UNIVERSE_AGE+5,0));
state=initial();paused=true;speed=100;Simulation.debt=0;Simulation.wallDebt=0;
for(const rate of [.01,.1,1,10,100,1000]){
 setTimeRate(rate);assert.equal(speed,rate);assert.equal(paused,false);assert.equal($('timeSlider').value,String(TIME_RATES.indexOf(rate)));
 const start=state.proper;Simulation.advance(.1);assert.ok(Math.abs(state.proper-start-rate*.1)<1e-8);
 setTimeRate(0);assert.equal(paused,true);assert.equal(speed,rate);assert.equal($('timeSlider').value,'0');
 const stopped=state.proper;Simulation.advance(10);assert.equal(state.proper,stopped);assert.equal(state.paused,true);assert.equal(state.timeScale,rate);
}
const saved=JSON.parse(JSON.stringify(state));state=restore(saved);paused=!!state.paused;speed=state.timeScale;updateTimeControl();assert.equal(paused,true);assert.equal(speed,1000);assert.equal($('timeSlider').value,'0');
setTimeRate(10);assert.equal(paused,false);assert.equal(speed,10);assert.equal($('timeSlider').value,'4');
setTimeRate(123);assert.equal(speed,10);assert.equal(paused,false);
setTimeRate(0);assert.equal(paused,true);assert.equal(speed,10);
setTimeRate(.1);assert.equal($('timeSlider').value,'2');assert.equal($('timeRate').textContent,'1 с = 0,1 года на борту');assert.equal(state.timeScale,.1);
setTimeRate(.01);assert.equal($('timeSlider').value,'1');assert.equal($('timeRate').textContent,'1 с = 0,01 года на борту');assert.equal(state.timeScale,.01);
setTimeRate(.1);
setTimeRate(0);assert.equal(speed,.1);assert.equal(state.timeScale,.1);assert.equal(state.paused,true);
console.log('PASS time rail: 0 pauses, positive rates resume, clocks follow selected tempo, previous rate persists and invalid rates are ignored');
`);
