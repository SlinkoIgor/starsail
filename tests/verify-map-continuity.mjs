import fs from 'node:fs';import assert from 'node:assert/strict';
const harness=fs.readFileSync('tests/verify-map.mjs','utf8').split('\nrun(`')[0]+'\nexport {context,run};';
const {context,run}=await import('data:text/javascript,'+encodeURIComponent(harness)+'#continuity');
run(fs.readFileSync('dist/universe-map.js','utf8'));
context.radialManifest=JSON.parse(fs.readFileSync('dist/'+JSON.parse(fs.readFileSync('dist/map-radial/current.json')).dataRoot+'/manifest.json'));
run(`{
 state=initial();paused=true;state.expansion=false;Cosmology.sync(state);MapSlice.setMode('full');MapLayers.active=false;width=1440;height=1000;cam={x:0,y:0,span:24};cameraGoal=null;
 ExtendedCatalog.transitions.clear();
 const a={id:'continuity-a',kind:'star',p3:[1,1,0],mapPosition:{x:1,y:-1}},b={id:'continuity-b',kind:'star',p3:[2,1,0],mapPosition:{x:2,y:-1}};
 ExtendedCatalog.adoptCut([a,b],0);ExtendedCatalog.advanceVisibility(1000);assert.equal(ExtendedCatalog.transitions.get(a.id).alpha,1);
 for(const [x,span] of [[1,24],[1,24.1],[2,23.9]]){cam={x,y:0,span};ExtendedCatalog.adoptCut([b],1200);ExtendedCatalog.advanceVisibility(2200);assert.equal(ExtendedCatalog.transitions.get(a.id).alpha,1,'pan/zoom cannot replace already visible representatives');}
 cam.x=10000;ExtendedCatalog.adoptCut([b],3000);ExtendedCatalog.advanceVisibility(4500);assert.equal(ExtendedCatalog.transitions.has(a.id),false,'offscreen history is released');
 MapLayers.active=true;const enabled=MapLayers.enabled;MapLayers.enabled=()=>true;MapLayers.admitted.clear();MapLayers.ready.clear();
 const known={id:'known-detail',kind:'star'},fresh={id:'fresh-detail',kind:'star'};assert.equal(MapLayers.admits(known),false);MapLayers.ready.set('stellar-cluster',true);MapLayers.ready.set('nebula',true);assert.equal(MapLayers.admits(known),true);MapLayers.ready.clear();assert.equal(MapLayers.admits(known),true,'a pending pan cannot hide admitted detail');assert.equal(MapLayers.admits(fresh),false,'initial detail still waits for its context');MapLayers.enabled=enabled;MapLayers.active=false;
 const filament={kind:'structure',cosmicSubtype:'filament'},end=6.9e9;
 const bounds=canvas.getBoundingClientRect;
 for(const w of [390,800,1440,1920,3440,7680]){
  canvas.getBoundingClientRect=()=>({width:w,height:1000});resize();
  const span=Number($('filamentZoom').dataset.zoom);
  assert.ok(Math.abs(zoomInterpolate(4,'value','span')/span-1)<1e-12);
  assert.equal(zoomInterpolate(span,'span','value'),4);
  assert.equal(gridMetrics({span},w).unit,100e6,'filament ruler at '+w+' CSS pixels');
  assert.ok(MapDetails.visible(filament,span,w),'filaments are visible at their preset');
 }
 canvas.getBoundingClientRect=bounds;width=1440;height=1000;
 const fade=[.6,.7,.8,.9,.99,1].map(f=>MapDetails.opacity(filament,end*f));assert.equal(fade[0],1);assert.equal(fade.at(-1),0);for(let i=1;i<fade.length;i++)assert.ok(fade[i]<fade[i-1]);assert.ok(Math.abs(fade[2]-.5)<1e-12);
 // A first press centres the ship. Every zoom input must preserve that anchor.
 followShip=false;cam={x:100,y:200,span:24};focusShip();assert.equal(followShip,true);
 for(const deltaY of [-100,100,220,-220]){zoomAtPointer({preventDefault(){},deltaY,clientX:30,clientY:200});const p=screen(state.ship);assert.ok(Math.hypot(p.x-width/2,p.y-height/2)<1e-7);}
 const c=shipCamera(.01);goCamera(cam.x,cam.y,.01,true,true);assert.ok(Math.hypot(cam.x-c.x,cam.y-c.y)<1e-12);releaseShipCamera();
 // Every zoom path must end at the same overview, including in a frozen late epoch.
 const expedition=JSON.stringify(state),presets=JSON.stringify(zoomStops);
 for(const size of [[1440,1000],[390,844]])for(const epoch of [0,15e9,100e9,1e12])for(const expanding of [true,false]){
  [width,height]=size;state.cosmicTime=epoch;state.expansion=expanding;Cosmology.sync(state);
  const physics=JSON.stringify(state),radius=UniverseMap.radius*Cosmology.scale(),overview=UniverseMap.overview();
  cam={...overview,span:overview.span/2};cameraGoal=null;
  const pointer={preventDefault(){},deltaY:220,clientX:width*.43,clientY:mapOriginY()};
  zoomAtPointer(pointer);
  assert.deepEqual(cam,overview,'wheel stops exactly at the current Universe overview');
  zoomAtPointer({...pointer,clientX:width*.8});
  assert.deepEqual(cam,overview,'extra wheel input at the limit leaves the view in place');
  assert.equal(zoomInterpolate(6,'value','span'),overview.span,'slider ends at the same overview');
  const centre=screen(object('sol')),r=radius*width/cam.span;
  assert.ok(centre.x-r>=0&&centre.x+r<=width&&centre.y-r>=0&&centre.y+r<=height,'the whole atlas boundary fits');
  for(const o of OBJECTS.filter(o=>o.p3&&!o.atlasOnly)){
   const p=screen(o);assert.ok(p.x>=0&&p.x<=width&&p.y>=0&&p.y<=height,'catalogue position fits: '+o.id);
  }
  const span=cam.span;focusShip();assert.ok(cam.span<span,'centring restores the ship surroundings from the expanded overview');releaseShipCamera();
  goCamera(cam.x,cam.y,span*2,true);assert.equal(cam.span,overview.span,'camera navigation obeys the same limit');
  assert.ok(Number.isFinite(gridMetrics().majorPixels));updateZoomControl();
  assert.equal($('zoomSlider').value,'6','the slider rests on the Universe mark');
  // Return to the solar neighbourhood with the existing atlas navigation.
  ExtendedCatalog.focus(object('sol'));assert.equal(cameraGoal.span,24);assert.equal(cameraGoal.x,0);assert.equal(cameraGoal.y,0);
  assert.equal(JSON.stringify(state),physics,'camera actions never advance or edit the expedition');
 }
 state=JSON.parse(expedition);Cosmology.sync(state);width=1440;height=1000;cameraGoal=null;cam={x:0,y:0,span:24};
 const cursor={preventDefault(){},deltaY:220,clientX:width*.71,clientY:height*.32},anchor=world(cursor.clientX,cursor.clientY);
 for(let i=0;i<30;i++)zoomAtPointer(cursor);
 const at=screen(anchor);assert.ok(Math.hypot(at.x-cursor.clientX,at.y-cursor.clientY)<1e-7,'wheel keeps its cursor anchor at the overview limit');
 for(let i=0;i<40;i++)zoomAtPointer({...cursor,deltaY:-220});
 assert.equal(cam.span,SOLAR_CAMERA_SPAN,'wheel stops at the Planets mark');
 zoomAtPointer(cursor);assert.ok(cam.span>SOLAR_CAMERA_SPAN,'reverse direction works immediately at the limit');
 const broad=UniverseMap.overview().span;
 goCamera(0,0,broad,true);goCamera(0,0,broad*2);
 canvas.getBoundingClientRect=()=>({width:390,height:844});resize();
 assert.ok(UniverseMap.overview().span<broad);
 assert.equal(cam.span,UniverseMap.overview().span,'resize bounds the current camera');
 assert.equal(cameraGoal.span,cam.span,'resize bounds an in-flight animation too');
 canvas.getBoundingClientRect=bounds;width=1440;height=1000;
 assert.equal(JSON.stringify(zoomStops),presets);
 cam={x:0,y:0,span:24};cameraGoal=null;
 // Every orbit in radial is exactly the ordinary XY ellipse plus one translation.
 MapRadial.manifest=radialManifest;
 for(const years of [0,40,200000]){
  state.universeElapsed=years;const tracks={};
  MapSlice.setMode('full');for(const id of ['alpha','hyg-71453','proxima'])tracks[id]=OrbitalMotion.alphaTrack(id);
  MapSlice.setMode('radial');for(const id of Object.keys(tracks)){const radial=OrbitalMotion.alphaTrack(id),plain=tracks[id],dx=radial.points[0].x-plain.points[0].x,dy=radial.points[0].y-plain.points[0].y;assert.equal(radial.points.length,plain.points.length);for(let i=0;i<plain.points.length;i++)assert.ok(Math.hypot(radial.points[i].x-plain.points[i].x-dx,radial.points[i].y-plain.points[i].y-dy)<1e-10,'ellipse shape preserved for '+id);}
 }
 state.universeElapsed=0;state.selected='alpha';const trace=OrbitalMotion.traceCurve;
 for(const mode of ['full','radial']){cam={...MapLayout.project(object('alpha')),span:.002};MapSlice.setMode(mode);let n=0;OrbitalMotion.traceCurve=(pointAt,{knots})=>{if(['alpha','hyg-71453'].some(id=>{const p=MapLayout.project(object(id));return knots.some(E=>{const q=pointAt(E);return Math.hypot(p.x-q.x,p.y-q.y)<1e-11;})}))n++;};OrbitalMotion.draw();assert.equal(n,2,'both A/B tracks immediately drawn in '+mode);}
 OrbitalMotion.traceCurve=trace;MapSlice.setMode('full');
}`);
run(`{
 const input=$('expansionFromShip'), prefs=new Map();
 localStorage={getItem:key=>prefs.get(key)??null,setItem:(key,value)=>prefs.set(key,value)};
 const near=(a,b,scale=1)=>assert.ok(Math.abs(a-b)<1e-9*scale,a+' ≈ '+b);
 const host=object('virgo'), home=object('sol');
 for(const mode of ['full','radial']){
  state=initial();state.current=state.selected=host.id;state.ship=Space.point(host.p3);
  state.cosmicTime=15e9;Cosmology.sync(state);MapSlice.setMode(mode,false);
  cam={...FlightView.ship(),span:1e8};cameraGoal=null;followShip=false;
  prefs.clear();MapExpansion.setup();
  assert.equal(input.checked,false,'the default frame is centred on the Sun');
  input.checked=true;input.onchange();
  const fixed=screen(state.ship), sun=screen(home), before={...cam};
  assert.equal(prefs.get(MapExpansion.storageKey),'ship');
  assert.deepEqual(cam,before,'switching frames does not jump the camera');
  const midpoint=FlightView.expansionAnchor();
  const a0=Cosmology.scale(), pinch={x:120,y:100};
  cameraGoal={...cam,glide:{anchor:{x:200,y:150}}};
  state.cosmicTime=30e9;Cosmology.sync(state);
  const physics=JSON.stringify(state), distance=Cosmology.physicalDistance(home,host);
  MapExpansion.update(pinch);
  const dx=midpoint.x*(Cosmology.scale()-a0),dy=midpoint.y*(Cosmology.scale()-a0);
  near(screen(state.ship).x,fixed.x,1440);near(screen(state.ship).y,fixed.y,1000);
  near(screen(home).x,sun.x-dx*width/cam.span,1440);
  near(screen(home).y,sun.y-dy*width/cam.span,1000);
  near(cam.x,before.x+dx,1e8);near(cam.y,before.y+dy,1e8);
  near(MapExpansion.origin.x,dx,1e8);near(MapExpansion.origin.y,dy,1e8);
  near(cameraGoal.x,cam.x,1e8);near(cameraGoal.y,cam.y,1e8);
  near(cameraGoal.glide.anchor.x,200+dx,1e8);near(pinch.y,100+dy,1e8);
  assert.equal(JSON.stringify(state),physics,'the map frame does not edit the expedition');
  assert.equal(Cosmology.physicalDistance(home,host),distance);

  state.expansion=false;Cosmology.elapse(state,1e9);
  const frozen={...cam};MapExpansion.update();
  assert.deepEqual(cam,frozen,'freezing expansion freezes the frame');
  MapExpansion.setup();
  assert.equal(input.checked,true,'the preference survives setup');
  input.checked=false;input.onchange();
  const stopped={...cam};
  state.expansion=true;Cosmology.elapse(state,1e9);MapExpansion.update();
  assert.deepEqual(cam,stopped,'the solar frame does not move the camera');
  assert.ok(Math.abs(screen(state.ship).x-fixed.x)+Math.abs(screen(state.ship).y-fixed.y)>1);
 }
 // Route movement and the cosmological drift are independent, even in flight.
 state=initial();state.current=null;state.cosmicTime=15e9;Cosmology.sync(state);
 state.flight={fromId:'sol',target:host.id,from:Space.point(home.p3),distance:host.d,covered:host.d*.4};
 state.phase='cruise';
 const fraction=.4,start=FlightView.ship(),epoch=Cosmology.scale();
 cam={...start,span:1e8};cameraGoal=null;input.checked=true;input.onchange();
 const anchor=FlightView.expansionAnchor(), end=Cosmology.group(host).map;
 near(anchor.x,end.x*fraction,1e8);near(anchor.y,end.y*fraction,1e8);
 state.flight.covered=host.d*.5;MapExpansion.update();
 assert.deepEqual(cam,{...start,span:1e8},'ship movement at fixed scale does not move the camera');
 const moved=screen(state.ship);
 Cosmology.elapse(state,5e9);MapExpansion.update();
 near(screen(state.ship).x,moved.x,1440);near(screen(state.ship).y,moved.y,1000);
 near(cam.x-start.x,end.x*.5*(Cosmology.scale()-epoch),1e8);
 state=initial();Cosmology.sync(state);const beforeReset={...cam};MapExpansion.update();
 assert.deepEqual(cam,beforeReset,'restoring a different expedition does not backtrack the camera');
 assert.deepEqual(MapExpansion.origin,{x:0,y:0});
}`);
console.log('PASS saved map expansion origin in both projections, fixed stations, in-flight movement, freeze and reset');
console.log('PASS retained viewport detail, readiness during pan, smooth filament fade, bounded zoom from Planets to the expanded Universe and solar return, ship/cursor anchoring and XY ellipses with immediate AB tracks in all modes');
