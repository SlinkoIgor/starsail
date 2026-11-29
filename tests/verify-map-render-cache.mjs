import fs from 'node:fs';
const harness=fs.readFileSync('tests/verify-map.mjs','utf8').split('\nrun(`')[0]+'\nexport {context,run};';
const {run}=await import('data:text/javascript,'+encodeURIComponent(harness));
run(`{
state=initial();state.expansion=false;Cosmology.sync(state);MapSlice.mode='full';width=1440;height=1000;dpr=2;filter='all';state.selected=null;hover=null;
MapLayers.active=false;MapLayers.visible=[];ExtendedCatalog.visible=[];ExtendedCatalog.pinned.clear();
const originalObjects=[...OBJECTS],make=(id,name,x,points)=>({id,name,kind:'structure',cosmicSubtype:'filament',cosmicLandmark:true,p3:[x,0,0],mapPosition:{x,y:0},region:{shape:'polyline',major:800,minor:240,points,offsets3:points.map(([x,y])=>[x,-y,0])}});
const a=make('cache-a','Тестовая нить',0,[[-200,-80],[0,0],[200,100]]),b=make('cache-b','Крайняя нить',865,[[0,-50],[80,30]]);
OBJECTS.splice(0,OBJECTS.length,a,b);cam={x:0,y:0,span:1440};
const scientific=JSON.stringify(OBJECTS),render=RegionMap.render;let renders=0;RegionMap.render=function(...args){renders++;return render.apply(this,args);};RegionMap.renderCache=null;
const draw=()=>{MapLabels.begin();RegionMap.draw();MapLabels.draw();};
draw();assert.equal(renders,1);const surface=RegionMap.renderCache.canvas,initialHit=RegionMap.hits.find(h=>h.o===a),before=initialHit.points.map(p=>({...p})),runBefore=initialHit.runs.flatMap(r=>r.points).map(p=>({...p})),label={...initialHit.label};assert.ok(initialHit.label,'named contour label is placed');
assert.equal(surface.width,(width+192)*dpr);assert.equal(surface.height,(height+192)*dpr);
cam.x=40;cam.y=-25;draw();assert.equal(renders,1,'small pan translates the cached raster');assert.equal(RegionMap.renderCache.canvas,surface);
const shifted=RegionMap.hits.find(h=>h.o===a);for(let i=0;i<before.length;i++){assert.ok(Math.abs(shifted.points[i].x-before[i].x+40)<1e-9);assert.ok(Math.abs(shifted.points[i].y-before[i].y-25)<1e-9);}
for(const [i,p] of shifted.runs.flatMap(r=>r.points).entries()){assert.ok(Math.abs(p.x-runBefore[i].x+40)<1e-9);assert.ok(Math.abs(p.y-runBefore[i].y-25)<1e-9,'cached hover paths translate exactly once with the clipped segments');}
assert.ok(Math.abs(shifted.label.x-label.x+40)<1e-9);assert.ok(Math.abs(shifted.label.y-label.y-25)<1e-9,'cached label callback follows its contour');
const p=shifted.points[1];assert.equal(RegionMap.hit(p.x,p.y)?.id,a.id,'picking uses translated screen coordinates');MapLandmarks.prepare();assert.equal(MapLandmarks.clear({x:p.x-2,y:p.y-2,w:4,h:4},null),false,'collision grid follows the same translated segment');
cam.x=80;draw();assert.equal(renders,1);const edge=RegionMap.hits.find(h=>h.o===b),e=edge.segments[0][0];assert.ok(e.x<width,'padded geometry enters the viewport');assert.equal(RegionMap.hit(e.x,e.y)?.id,b.id,'newly exposed edge is clickable without a rebuild');
let strokes=0;const stroke=ctx.stroke;ctx.stroke=()=>strokes++;hover=a;MapLabels.begin();RegionMap.draw();assert.equal(strokes,1,'hover draws one contour overlay');hover=b;MapLabels.begin();RegionMap.draw();assert.equal(strokes,2);assert.equal(renders,1,'changing hover cannot rebuild thousands of contours');ctx.stroke=stroke;
cam.x=130;draw();assert.equal(renders,2,'pan outside the padding rebuilds');assert.equal(RegionMap.renderCache.canvas,surface,'surface allocation is reused');
cam.span*=1.001;draw();assert.equal(renders,3,'zoom rebuilds at the exact scale');theme=theme==='dark'?'light':'dark';draw();assert.equal(renders,4,'theme invalidates raster');state.selected=a.id;draw();assert.equal(renders,5,'selection refreshes permanent style and labels');
filter='galaxy';draw();assert.equal(RegionMap.hits.length,0,'filters cannot leave cached click targets');filter='all';draw();assert.equal(RegionMap.hits.length,2);
assert.equal(JSON.stringify(OBJECTS),scientific,'pan, hover and zoom never alter world vertices or catalogue coordinates');
OBJECTS.splice(0,OBJECTS.length,...originalObjects);RegionMap.render=render;
console.log('PASS padded pan raster, entering edge spines, translated labels/picking/collision grid, hover overlay without rebuild, exact zoom/theme/selection/filter invalidation, unchanged source geometry and DPR2');
}`);
run(`{
 const originalSize=[width,height];width=200;height=100;
 const strokes=[];let points=[],closed=false,moves=0;
 const pen={lineDashOffset:1.25,getLineDash:()=>[3,6],beginPath(){points=[];closed=false;},moveTo(x,y){moves++;points.push([x,y]);},lineTo(x,y){points.push([x,y]);},closePath(){closed=true;},stroke(){strokes.push({points,closed,phase:this.lineDashOffset});}};
 const dense={closed:false,points:Array.from({length:161},(_,i)=>({x:20+i,y:50}))},source=JSON.stringify(dense);
 RegionMap.strokePaths(pen,RegionMap.clipPaths([dense],0).runs);
 assert.equal(strokes.length,1);assert.equal(moves,1,'subdividing a line must not restart its dash pattern');assert.equal(strokes[0].phase,1.25);assert.equal(JSON.stringify(dense),source);
 width=100;strokes.length=0;
 const excursion={closed:false,points:[{x:20,y:20},{x:150,y:20},{x:150,y:80},{x:20,y:80}]};
 RegionMap.strokePaths(pen,RegionMap.clipPaths([excursion],0).runs);
 assert.equal(strokes.length,2,'hidden segments must not introduce a screen-space bridge');assert.deepEqual(strokes[0].points,[[20,20],[100,20]]);assert.deepEqual(strokes[1].points,[[100,80],[20,80]]);
 assert.equal(strokes[1].phase,1.25+240%9,'visible reentry continues the pattern after the full offscreen distance');assert.equal(pen.lineDashOffset,1.25);
 strokes.length=0;RegionMap.strokePaths(pen,RegionMap.clipPaths([{closed:true,points:[{x:20,y:20},{x:80,y:20},{x:80,y:80},{x:20,y:80}]}],0).runs);
 assert.equal(strokes.length,1);assert.equal(strokes[0].closed,true,'a complete contour retains its closing join');
 [width,height]=originalSize;
 console.log('PASS screen-space dash subdivision invariance, offscreen phase continuity, separate clipped runs, closed joins and unchanged source vertices');
}`);
run(`{
 state=initial();state.expansion=false;Cosmology.sync(state);MapSlice.mode='full';width=1440;height=1000;dpr=1;filter='all';state.selected=null;hover=null;
 const saved={objects:[...OBJECTS],active:MapLayers.active,ready:MapLayers.ready,admitted:MapLayers.admitted,enabled:MapLayers.enabled,render:RegionMap.render};
 const make=(id,x,points=[[-60,-40],[0,0],[60,50]])=>({id,name:id.toUpperCase(),kind:'structure',cosmicSubtype:'filament',cosmicLandmark:true,p3:[x,0,0],mapPosition:{x,y:0},region:{shape:'polyline',major:800,minor:240,points,offsets3:points.map(([x,y])=>[x,-y,0])}});
 const stream=list=>{ExtendedCatalog.visible=list;ExtendedCatalog.visibleMap=new Map(list.map(o=>[o.id,o]));},members=list=>{MapLayers.visible=list;MapLayers.visibleMap=new Map(list.map(o=>[o.id,o]));};
 let renders=0;RegionMap.render=function(...args){renders++;return saved.render.apply(this,args);};
 const draw=()=>{MapLabels.begin();RegionMap.draw();MapLabels.draw();return renders;},shown=()=>RegionMap.hits.map(h=>h.o.id).sort().join(),labelled=()=>RegionMap.renderCache.labels.map(label=>label.object.id).sort().join();
 const restart=()=>{RegionMap.renderCache=null;renders=0;cam={x:0,y:0,span:1440};return draw();};
 const core=make('valid-core',0),inside=make('valid-inside',300),band=make('valid-band',865,[[0,-50],[40,30]]),point={id:'valid-point',kind:'star',p3:[10,10,0],mapPosition:{x:10,y:10}};
 try{
  MapLayers.active=false;members([]);ExtendedCatalog.pinned.clear();ExtendedCatalog.transitions.clear();OBJECTS.splice(0,OBJECTS.length,core);
  stream([inside,band,point]);assert.equal(restart(),1);assert.equal(shown(),'valid-band,valid-core,valid-inside');assert.equal(labelled(),'valid-band,valid-core,valid-inside');
  const surface=RegionMap.renderCache.canvas,edge=RegionMap.hits.find(h=>h.o===band).points[0].x;assert.ok(edge>width&&edge<width+96,'the edge contour is drawn in the padding only');
  stream([inside,band,point,{...point,id:'valid-point-2'}]);
  assert.equal(draw(),1,'a refreshed list with the same contours keeps the raster');assert.equal(RegionMap.renderCache.points,ExtendedCatalog.visible,'the raster adopts the refreshed list');
  stream([...ExtendedCatalog.visible]);members([]);assert.equal(draw(),1);assert.equal(RegionMap.renderCache.layers,MapLayers.visible);
  stream([...ExtendedCatalog.visible,make('valid-far',2400)]);assert.equal(draw(),1,'a contour outside the padded raster changes nothing');
  const retired={...make('valid-retired',150),supersededBy:'valid-core'};assert.equal(RegionMap.eligible(retired),false);assert.equal(RegionMap.reaches(retired,0,0,0),true);
  stream([...ExtendedCatalog.visible,retired]);assert.equal(draw(),1,'a row that the map never draws changes nothing');
  stream(ExtendedCatalog.visible.filter(o=>o!==retired));assert.equal(draw(),1,'and it leaves without a trace');
  stream([...ExtendedCatalog.visible,make('valid-core',150)]);assert.equal(draw(),1,'a stream copy of a core object is never drawn');
  cam.x=90;assert.equal(draw(),1);
  stream([...ExtendedCatalog.visible,make('valid-beyond',930,[[0,-50],[40,30]])]);assert.equal(draw(),1,'the raster area, not the panned view, decides what it could have held');
  stream([...ExtendedCatalog.visible,make('valid-behind',-700,[[0,-50],[40,30]])]);assert.equal(draw(),2,'a contour inside the padding behind the pan redraws');
  assert.ok(shown().includes('valid-behind')===false&&RegionMap.renderCache.x===90,'the new raster is centred on the current view');
  cam.x=0;stream([...ExtendedCatalog.visible]);assert.equal(draw(),2,'the same rows are judged against the new raster');
  assert.equal(RegionMap.renderCache.canvas,surface);

  stream([inside,band,point]);assert.equal(restart(),1);
  stream([...ExtendedCatalog.visible,make('valid-entering',40)]);assert.equal(draw(),2,'a new contour in view redraws');assert.ok(shown().includes('valid-entering'));
  stream([inside,band,point]);assert.equal(restart(),1);
  const near=MapLayers.near,asked=[];MapLayers.near=function(pad){asked.push(pad);return near.call(this,pad);};
  try{members([make('valid-member',-200)]);assert.equal(draw(),2,'a new layer member in view redraws');assert.deepEqual(asked,[112],'layer members are taken from the leaves around the padded raster');}
  finally{MapLayers.near=near;}
  stream([inside,band,point,make('valid-member',-100)]);assert.equal(draw(),2,'a stream copy of a shown layer member is never drawn');
  assert.equal(RegionMap.hits.find(h=>h.o.id==='valid-member').o,MapLayers.visible[0]);

  members([]);stream([inside,band,point]);assert.equal(restart(),1);
  stream([inside,point]);assert.equal(draw(),1,'a contour that left the list outside the view keeps the raster');
  assert.equal(shown(),'valid-core,valid-inside','its click target is removed');assert.equal(labelled(),'valid-core,valid-inside','its label is removed');
  cam.x=90;assert.equal(draw(),1);assert.equal(RegionMap.hit(edge-90,-50),null,'the removed contour cannot be picked from the padding');
  stream([inside,band,point]);assert.equal(draw(),2,'a contour that returns to the list is drawn again');assert.equal(shown(),'valid-band,valid-core,valid-inside');
  stream([point]);assert.equal(draw(),3,'a contour that left the list while in view redraws');assert.equal(shown(),'valid-core');
  stream([inside,point]);assert.equal(restart(),1);
  stream([inside,point]);assert.equal(draw(),1);stream([{...inside},point]);assert.equal(draw(),2,'a replaced copy of a shown contour redraws');
  assert.equal(RegionMap.hits.find(h=>h.o.id===inside.id).o,ExtendedCatalog.visible[0]);

  const twin=make('valid-band',865,[[0,-50],[40,30]]);
  stream([inside,twin,point]);members([band]);assert.equal(restart(),1);assert.equal(RegionMap.hits.find(h=>h.o.id===band.id).o,band,'the layer member is the drawn copy');
  members([]);assert.equal(draw(),2,'a remaining copy takes over a removed layer member');assert.equal(RegionMap.hits.find(h=>h.o.id===band.id).o,twin);
  stream([inside,{...twin,atlasOnly:true},point]);members([band]);assert.equal(restart(),1);
  members([]);assert.equal(draw(),1,'a copy that the map never draws cannot take over');assert.equal(shown(),'valid-core,valid-inside');

  MapLayers.ready=new Map();MapLayers.admitted=new Set([inside.id,band.id,core.id]);
  stream([inside,band,point]);members([]);assert.equal(restart(),1);
  MapLayers.active=true;stream([...ExtendedCatalog.visible]);assert.equal(draw(),2,'a list published after the layers start redraws');
  const base=restart();
  stream([...ExtendedCatalog.visible]);assert.equal(draw(),base,'active layers keep the raster too');
  MapLayers.ready.set(MapLayers.categories[0],true);assert.equal(draw(),base,'readiness is examined with the list it belongs to');
  stream([...ExtendedCatalog.visible]);assert.equal(draw(),base+1,'a list published with another layer readiness redraws');
  stream([...ExtendedCatalog.visible]);assert.equal(draw(),base+1);
  MapLayers.ready.set(MapLayers.categories[1],true);members([]);assert.equal(draw(),base+2);
  MapLayers.ready.set(MapLayers.categories[0],false);members([]);assert.equal(draw(),base+3);

  assert.equal(MapLayers.manages(inside),true);assert.equal(MapLayers.enabled('filament'),true);assert.equal(RegionMap.eligible(inside),false);
  ExtendedCatalog.transitions.set(inside.id,{o:inside,alpha:.5,to:1});
  const owned=draw();assert.equal(draw(),owned,'a stream row of a class that its complete layer owns is not animated');
  MapLayers.enabled=()=>false;assert.equal(RegionMap.eligible(inside),true);
  const fading=draw();assert.equal(fading,owned+1);assert.equal(draw(),fading+1,'a fading stream contour is redrawn every frame');
  assert.ok(Math.abs(RegionMap.hits.find(h=>h.o===inside).opacity/RegionMap.hits.find(h=>h.o===band).opacity-.5)<1e-9);
  ExtendedCatalog.transitions.get(inside.id).alpha=1;const settled=draw();assert.equal(draw(),settled,'a finished transition leaves the raster alone');
  ExtendedCatalog.transitions.get(inside.id).alpha=.5;members([{...inside}]);const covered=draw();assert.equal(draw(),covered,'a contour drawn by its layer ignores the stream transition');
  members([]);ExtendedCatalog.transitions.set(inside.id,{o:{...inside,atlasOnly:true},alpha:.5,to:1});const hidden=draw();assert.equal(draw(),hidden,'a transition of a row that is not drawn costs nothing');
  MapLayers.active=false;ExtendedCatalog.transitions.set(inside.id,{o:inside,alpha:.5,to:1});const legacy=draw();assert.equal(draw(),legacy+1);
  console.log('PASS raster kept across list refreshes; redraw for contours entering the padded raster, removed in view, replaced copies and readiness; pruned click targets and labels; fading stream contours');
 }finally{
  OBJECTS.splice(0,OBJECTS.length,...saved.objects);RegionMap.render=saved.render;RegionMap.renderCache=null;MapLayers.active=saved.active;MapLayers.ready=saved.ready;MapLayers.admitted=saved.admitted;MapLayers.enabled=saved.enabled;
  members([]);stream([]);ExtendedCatalog.transitions.clear();
 }
}`);
