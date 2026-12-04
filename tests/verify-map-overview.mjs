import fs from 'node:fs';
import assert from 'node:assert/strict';
const harness=fs.readFileSync('tests/verify-map.mjs','utf8').split('\nrun(`')[0]+'\nexport {context,run};';
const {context,run}=await import('data:text/javascript,'+encodeURIComponent(harness)+'#map-overview');
run(['map-visibility-data','map-visibility','map-label-data','map-annotations'].map(n=>fs.readFileSync('dist/'+n+'.js','utf8')).join('\n'));
run(`state=initial();paused=true;Cosmology.sync(state);cameraGoal=null;releaseShipCamera();filter='all';MapLayers.active=false;width=1440;height=1000;`);
const science=run('JSON.stringify(OBJECTS.map(o=>[o.id,o.p3,o.mapPosition,o.redshift,o.cosmology,o.source,o.navigable,o.region]))');
assert.deepEqual(JSON.parse(run('JSON.stringify(OBJECTS.filter(o=>MapVisibility.overviewPoint(o)).map(o=>o.id).sort())')),['jades-z14','mom-z14']);
for(const mode of ['full','radial']){
 context.mode=mode;
 run(`MapSlice.mode=mode;cam={x:0,y:0,span:1.15e11};
  for(const o of OBJECTS.filter(o=>MapVisibility.overviewPoint(o))){
   assert.ok(o.cosmicLandmark&&o.source&&o.cosmology.distanceLy>Cosmology.horizon(0));
   assert.equal(MapVisibility.limit(o),MAP_VISIBILITY_BOOT.pixels[o.id][mode==='radial'?1:0],'preserve the fixed density threshold');
   assert.equal(MapDetails.opacity(o,cam.span),1);assert.equal(RegionMap.asPoint(o),true);
   assert.equal(MapDetails.mapLabelName(o),null,'a published catalogue designation is not a proper name');
  }
  for(const id of ['andromeda','triangulum','3c273']){
   state.selected=id;assert.equal(MapVisibility.overviewPoint(object(id)),false);assert.equal(MapDetails.opacity(object(id),cam.span),0,'ordinary galaxies and quasars keep their class cutoff');
  }
  for(const [kind,end] of [['galaxy-cluster',3e9],['filament',6.9e9]]){assert.equal(MapDetails.opacity(MapLayers.sample(kind),end),0);assert.equal(MapDetails.opacity(MapLayers.sample(kind),cam.span),0);}
  for(const id of ['hyperion','shapley','bootes'])assert.equal(RegionMap.asPoint(object(id)),false,'native region must not become an icon');
  drawObjects();MapLabels.begin();MapAnnotations.draw();
  for(const id of ['mom-z14','jades-z14']){
   assert.ok(hitObjects.some(h=>h.o.id===id),'clickable point: '+id);
   const caption=MapAnnotations.hits.find(h=>h.object.id===id);
   if(caption){
    assert.ok(MapAnnotations.sparseView(),'numeric captions require at most 10 visible objects: '+id);
    for(const box of MapLabels.placed)if(box.key!=='object-'+id)assert.ok(!MapLabels.overlaps(caption.box,box),'sparse caption cannot cover another name');
   }
  }
 `);
 // One interval per point and name, independent of selection, pan and menus.
 run(`for(const o of OBJECTS.filter(o=>MapVisibility.overviewPoint(o))){
  const entry=MapAnnotations.entries.get(o.id),limit=MapVisibility.limit(o),end=entry?.limits[mode==='radial'?1:0]??limit;assert.equal(entry,undefined,'numeric points are absent from generated name metadata');let ended=false,seen=false;
  for(const pixel of [1e-6,end*.5,end*.8,end*.9,end,end*2,limit,limit*2].sort((a,b)=>a-b)){
   cam={x:0,y:0,span:pixel*width};const alpha=MapAnnotations.opacity(o),point=MapDetails.opacity(o,cam.span);
   cam.x=1e20;cam.y=-1e20;state.selected=o.id;assert.equal(MapAnnotations.opacity(o),alpha);assert.equal(MapDetails.opacity(o,cam.span),point);
   if(alpha>.03){assert.ok(!ended,'name reappeared: '+o.id);seen=true;}else if(seen)ended=true;
  }
 }`);
 for(const width of [390,1440]){
  context.viewportWidth=width;
  run(`width=viewportWidth;for(const o of OBJECTS.filter(o=>MapVisibility.overviewPoint(o))){cam={x:0,y:0,span:1.15e11};assert.equal(MapDetails.opacity(o,cam.span),MapVisibility.opacity(o,cam.span,width),'mobile overview obeys the common density threshold');cam.span=Math.min(cam.span,MapVisibility.limit(o)*width*.5);assert.equal(MapDetails.opacity(o,cam.span),1,'focusing reaches the ordinary visibility window');}`);
 }
 run('width=1440');
}
run(`assert.equal(MapVisibility.overviewPoint({kind:'galaxy',cosmicLandmark:true,atlasOnly:true,cosmology:{distanceLy:3e10},p3:[3e10,0,0]}),false);`);
assert.equal(run('JSON.stringify(OBJECTS.map(o=>[o.id,o.p3,o.mapPosition,o.redshift,o.cosmology,o.source,o.navigable,o.region]))'),science);
console.log('PASS sourced cosmic points follow common density in all modes/mobile and remain discoverable by focus; numeric captions require a clear sparse view and remain outside static name metadata; class cutoffs and science are unchanged');

run(`{
state=initial();paused=true;width=1440;height=1000;cam={x:0,y:0,span:7e10};
const light={comoving:Cosmology.horizon(0),radius:Cosmology.horizon(0)},
 ship={comoving:light.comoving*(1-1e-4),radius:light.radius*(1-1e-4)};
// Hyperion and two quasars look inside the XY horizon despite being outside
// the 3D sphere. Also cover targets outside both the circle and the sphere.
for(const epoch of [0,14e9])for(const mode of ['full','radial']){
 MapSlice.mode=mode;Cosmology.cache.clear();state.cosmicTime=epoch;Cosmology.sync(state);
 const comoving=Cosmology.horizon(epoch),q={comoving,radius:comoving*Cosmology.scale()};
 for(const id of ['hyperion','qso-gb1428','qso-he1104','mom-z14','jades-z14']){
  const target=object(id),d=Space.distance(state.ship,target),from=screen(state.ship),to=screen(target),
   marks=ReachDisplay.route(target,q,q);
  assert.ok(d>q.comoving);assert.equal(marks.length,2);
  if(epoch===0&&(id==='hyperion'||id.startsWith('qso-')))assert.ok(Math.hypot(...target.p3.slice(0,2))<q.comoving);
  for(const mark of marks){
   assert.ok(mark.fraction>0&&mark.fraction<1);
   const fraction=Math.hypot(mark.x-from.x,mark.y-from.y)/Math.hypot(to.x-from.x,to.y-from.y);
   assert.ok(Math.abs(fraction*d-q.comoving)<q.comoving*1e-12,'full 3D distance sets the crossing: '+id+' / '+mode);
  }
  assert.deepEqual(ReachDisplay.route(target,{comoving:d*2},null),[],'no crossing before a reachable target');
  const section=ReachDisplay.section(q,target);
  assert.equal(section.plane,mode==='full');
  if(mode==='radial')assert.equal(section.radius,0,'use route crossings for a selected radial leg');
  if(mode==='full')assert.ok(Math.hypot(...target.p3.slice(0,2))*Cosmology.scale()>section.radius,
   'an unreachable target must be outside its own depth section: '+id);
 }
 assert.deepEqual(ReachDisplay.route(object('alpha'),q,q),[],'local targets need no cosmological mark');
}
state.cosmicTime=0;Cosmology.sync(state);MapSlice.mode='full';state.selected='hyperion';
assert.ok(Math.hypot(...object('hyperion').p3.slice(0,2))<light.comoving);
assert.equal(MissionPlanner.preview().unreachable,true,'the screenshot target really is beyond the photon horizon');
const hyperionSection=ReachDisplay.section(light);
assert.ok(hyperionSection.radius>1e10&&hyperionSection.radius<1.1e10,'the visible circle is about 10.9 billion XY light years, not the 16.7-billion silhouette');
assert.equal(light.radius,Cosmology.horizon(0),'the physical horizon does not change with selection');
assert.equal(ReachDisplay.section(light,object('mom-z14')).radius,0,'no circle when the entire target plane is outside the sphere');
const bossSection=ReachDisplay.section(light,object('boss-wall'));
assert.ok(bossSection.radius>Math.hypot(...object('boss-wall').p3.slice(0,2)),'a reachable target remains inside its depth section');
const originalCircle=circle,circles=[];circle=(x,y,r)=>circles.push(r);
const reachShip=ReachDisplay.ship;ReachDisplay.ship=()=>({...ship,setup:{arrivalFuelPercent:50}});
MapLabels.begin();drawReachability();circle=originalCircle;ReachDisplay.ship=reachShip;
assert.ok(circles.some(r=>Math.abs(r-hyperionSection.radius*width/cam.span)<1e-8),'the actual rendered circle uses the section radius');
assert.ok(MapLabels.queue.some(q=>q.key==='light-reach'&&q.name.includes('НА ГЛУБИНЕ ЦЕЛИ')));
MapLabels.begin();drawRouteReachability(ship,light);
assert.equal(MapLabels.queue.filter(q=>q.key.startsWith('route-reach-')).length,1,'near-identical limits share one readable mark');
assert.ok(MapLabels.queue.some(q=>q.name.includes('СВЕТА И ПОЛЁТА')));
MapLabels.begin();drawRouteReachability({...ship,comoving:5e9,radius:5e9},light);
assert.equal(MapLabels.queue.filter(q=>q.key.startsWith('route-reach-')).length,2,'distinct flight and photon limits stay separate');
assert.deepEqual(ReachDisplay.route({navigable:true},ship,light),[]);
state.expansion=false;assert.deepEqual(ReachDisplay.route(object('hyperion'),ship,light),[]);
// After departure, use the remaining physical leg and its saved display
// endpoints, even when the player browses another object or changes modes.
state=initial();state.current=null;state.selected='alpha';
const from=object('boss-wall'),target=object('hyperion'),fraction=.25;
state.ship=Space.point(from.p3.map((x,i)=>x+(target.p3[i]-x)*fraction));
state.flight={cosmic:true,from:Space.point(from.p3),fromId:from.id,target:target.id,
 distance:Space.distance(from,target),covered:Space.distance(from,target)*fraction};
for(const mode of ['full','radial']){
 MapSlice.mode=mode;Cosmology.cache.clear();
 const remaining=Space.distance(state.ship,target),q={comoving:remaining*.4,radius:remaining*.4},
  mark=ReachDisplay.route(target,q,null)[0],p=routeScreenSegment(state.flight.from,target,.55,.55);
 assert.ok(mark&&p);assert.ok(Math.hypot(mark.x-p.a.x,mark.y-p.a.y)<1e-8,'active crossing shares the actual route in '+mode);
 assert.deepEqual(ReachDisplay.route(object('alpha'),q,null),[],'browsing never changes the active crossing');
}
MapSlice.mode='full';state.selected='mom-z14';
const activeSection=ReachDisplay.section(light);
assert.deepEqual(activeSection,ReachDisplay.section(light,target),'an executing leg keeps its own target depth while browsing');
state.flight=null;state.current='boss-wall';state.ship=Space.point(from.p3);
const remoteSection=ReachDisplay.section(light,target),dx=target.p3[0]-from.p3[0],dy=target.p3[1]-from.p3[1];
assert.equal(Math.hypot(dx,dy)<=remoteSection.radius,Space.distance(from,target)<=light.comoving,
 'the section agrees with 3D reachability from a distant departure');
assert.ok(Math.abs(Math.hypot(remoteSection.radius,target.p3[2]-from.p3[2])/light.comoving-1)<1e-12,
 'a distant departure uses relative depth, not depth from the Sun');
console.log('PASS 3D horizon crossings precede distant targets in full/radial maps and later epochs; merged/separate marks, frozen expansion and active affine routes');
console.log('PASS actual horizon circles use the selected target depth; hidden empty sections, reachable/unreachable targets, remote departures and unchanged physical range');
}`);

// Reproduce the radial leg from a parking star at JADES GS DR5 197723.
run(['distant-catalog-data','distant-catalog'].map(n=>fs.readFileSync('dist/'+n+'.js','utf8')).join('\n'));
run(`{
state=initial();state.cosmicTime=9.73e9;
state.flightSetup=FlightSetup.normalize({...state.flightSetup,engine:true,sail:true,collector:true,burst:true});
Cosmology.sync(state);MapSlice.mode='radial';cam={x:0,y:0,span:6e10};
const source=ExtendedCatalog.revealArrival(object('jades-dr4-gs-197723'));
state.current=source.id;state.ship=Space.point(source.p3);
const ship=ReachDisplay.ship(),light=lightReachability(),from=screen(state.ship);
for(const id of ['boss-wall','huge-lqg']){
 const target=object(id),to=screen(target);
 state.selected=id;
 const plan=MissionPlanner.preview();
 assert.equal(plan.unreachable,true,id);
 assert.ok(plan.distance>light.comoving,id);
 assert.ok(Math.hypot(to.x-from.x,to.y-from.y)*cam.span/width<ship.radius,
   'the old radial circle would put '+id+' in range');
 const originalCircle=circle,radii=[];
 circle=(x,y,r)=>radii.push(r);
 MapLabels.begin();drawReachability();circle=originalCircle;
 assert.ok(!radii.some(r=>r>2),'radial map must not draw a misleading circle for '+id);
 assert.ok(MapLabels.queue.some(q=>q.key==='route-reach-both'),'the true limit is marked before '+id);
}
state.selected='sloan';
assert.equal(MissionPlanner.preview().valid,true,'the nearby projected target is actually reachable');
MapLabels.begin();drawReachability();
assert.ok(!MapLabels.queue.some(q=>q.key.startsWith('route-reach-')),'no limit before a reachable target');
state.selected=state.current;
MapLabels.begin();drawReachability();
assert.ok(MapLabels.queue.some(q=>q.key==='ship-reach'),'radial overview still shows the projected range');
console.log('PASS BOSS and Huge-LQG from JADES: the radial map shows the 3D limit on the route, without a misleading circle');
}`);
