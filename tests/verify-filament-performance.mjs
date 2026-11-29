import fs from 'node:fs';
const harness=fs.readFileSync('tests/verify-map.mjs','utf8').split('\nrun(`')[0]+'\nexport {run};';
const {run}=await import('data:text/javascript,'+encodeURIComponent(harness)+'#filament-performance');

run(`{
 state=initial();state.expansion=false;Cosmology.sync(state);MapSlice.mode='full';width=1440;height=1000;cam={x:0,y:0,span:1440};
 const offsets=[[-1200,40,-300],[-400,100,-40],[-50,0,0],[20,-60,50],[800,10,300],[2200,-40,400]],
  o={id:'performance-spine',kind:'structure',cosmicSubtype:'filament',p3:[0,0,20],cosmicCatalog:true,region:{shape:'polyline',major:3400,minor:160,points:offsets.map(v=>[v[0],-v[1]]),offsets3:offsets}};
 const science=JSON.stringify(o),full=MapGeometry.view(o);
 for(const mode of ['full','radial','full']){
  MapSlice.mode=mode;
  for(let i=0;i<80;i++){
   cam.x=i*2;cam.span=1000+i*70;
   assert.equal(MapGeometry.view(o),full,'pan/zoom and anchor projection reuse exact local segments');
  }
 }
 MapSlice.mode='full';
 const geometry=MapGeometry.view(o);let buffer,pool,paths;
 for(let i=0;i<100;i++){
  const c={x:300-i*9,y:500+i*2},scale=.2+i*.013,padding=i%3?10:96;
  const expectedPaths=geometry.paths.map(path=>({...path,points:path.points.map(p=>({x:c.x+p.x*scale,y:c.y+p.y*scale}))})),expected=RegionMap.clipPaths(expectedPaths,padding,false),data=RegionMap.spineScreen(o,geometry,c,scale,padding);
  assert.deepEqual(data.paths,expectedPaths);
  assert.deepEqual(data.points,expectedPaths.flatMap(path=>path.points));
  assert.deepEqual(data.box,MapLandmarks.box(data.points));
  assert.deepEqual(data.segments,expected.segments,'clipping retains the same independent endpoints');
  assert.deepEqual(data.runs,expected.runs,'separate subpaths keep the same joins and alpha blending');
  if(i){assert.equal(data,buffer);assert.equal(data.pool,pool);assert.equal(data.paths,paths,'zoom reuses screen buffers');}
  buffer=data;pool=data.pool;paths=data.paths;
 }
 assert.equal(JSON.stringify(o),science,'source points and physical position remain untouched');
 offsets[0][0]-=80;offsets[1][2]+=90;
 const changed=MapGeometry.view(o);
 assert.notEqual(changed,geometry,'in-place source corrections invalidate paths');
 assert.equal(changed.paths[0].points[0].x,offsets[0][0]);
 assert.equal(MapGeometry.indexBounds(o)[0],offsets[0][0],'source corrections invalidate analytic bounds too');
 o.region.offsets3=offsets.map(v=>[...v]);
 assert.notEqual(MapGeometry.view(o),changed,'replaced source arrays invalidate paths');
 MapDetails.beginFrame();const model=MapGeometry.model(o);
 assert.equal(MapGeometry.model(o),model,'one resolved model per synchronous draw');
 MapDetails.endFrame();assert.equal(MapDetails.frameSpines,null);assert.equal(MapDetails.frameModels,null);
 o.region.offsets3[0][0]-=10;
 MapDetails.beginFrame();
 try{assert.notEqual(MapGeometry.model(o),model);assert.equal(MapGeometry.view(o).paths[0].points[0].x,o.region.offsets3[0][0],'next draw observes changed source');}
 finally{MapDetails.endFrame();}
 o.region.offsets3=[];assert.equal(MapGeometry.model(o),null,'missing 3D geometry never becomes an invented contour');
 console.log('PASS exact filament segments, pan/zoom/radial reuse, bounded caches, reusable screen clipping, in-place source corrections, frame cleanup and unchanged scientific data');
}`);

run(`{
 state=initial();state.cosmicTime=100000;Cosmology.sync(state);
 const iterator=OBJECTS[Symbol.iterator];let scans=0;
 OBJECTS[Symbol.iterator]=function(){scans++;return iterator.call(this);};
 const a={id:'frame-group-a',kind:'quasar',p3:[9e17,8e17,7e17]},b={...a,id:'frame-group-b'};
 try{
  Cosmology.cache.clear();MapDetails.objectIndex=null;MapDetails.beginFrame();assert.equal(scans,1);
  assert.equal(Cosmology.group(a).id,a.id);assert.equal(Cosmology.group(b).id,b.id);
  assert.equal(scans,1,'cold grouping uses the actual draw snapshot, without rebuilding an index per target');
  MapDetails.endFrame();Cosmology.cache.clear();Cosmology.group(a);
  assert.equal(scans,1,'an unchanged catalogue reuses its validated index outside a draw');
  const added={id:'frame-group-added',kind:'star',p3:[1,2,3]};OBJECTS.push(added);
  try{Cosmology.cache.clear();Cosmology.group(a);assert.equal(scans,2,'a changed catalogue rebuilds the index once');assert.equal(object(added.id),added);}
  finally{OBJECTS.pop();}
  assert.equal(object(added.id),undefined,'a removed row never survives in the index');
 }finally{OBJECTS[Symbol.iterator]=iterator;MapDetails.endFrame();Cosmology.cache.clear();}
 console.log('PASS cold cosmological grouping shares one validated catalogue index, rebuilt only when the catalogue changes');
}`);

run(`{
 const limit=Cosmology.cacheLimit;Cosmology.cache.clear();Cosmology.cacheLimit=4;
 try{
  const rows=Array.from({length:5},(_,i)=>({id:'group-budget-'+i,kind:'galaxy',p3:[9e17+i*1e7,0,0]})),groups=rows.map(o=>Cosmology.group(o));
  assert.equal(Cosmology.cache.size,4,'group memoization stays bounded');
  assert.equal(JSON.stringify([...Cosmology.cache.keys()]),JSON.stringify(rows.slice(1).map(o=>o.id)),'one new group cannot flush the whole view');
  assert.equal(Cosmology.group(rows[1]),groups[1],'unaffected groups retain their exact cached result');
  assert.deepEqual(Cosmology.group(rows[0]),groups[0],'an evicted group is recomputed without losing scientific objects');
  assert.equal(Cosmology.cache.size,4);
 }finally{Cosmology.cacheLimit=limit;Cosmology.cache.clear();}
 console.log('PASS bounded cosmological cache evicts one old memo, retains the hot view and recomputes evicted groups exactly');
}`);

run(`{
 state=initial();state.expansion=false;Cosmology.sync(state);MapSlice.mode='full';width=1440;height=1000;cam={x:0,y:0,span:144};
 const wave=Array.from({length:401},(_,i)=>[(i-200)*10,Math.sin(i/9)*40+(i%2?.3:-.3),i%7]);wave[200]=[0,0,0];
 const o={id:'simplified-spine',kind:'structure',cosmicSubtype:'filament',p3:[0,0,20],cosmicCatalog:true,region:{shape:'polyline',major:4000,minor:160,points:wave.map(v=>[v[0],-v[1]]),offsets3:wave}};
 const science=JSON.stringify(o),base=MapGeometry.projected(o),source=base.paths.map(path=>path.points[0]).concat(base.paths.at(-1).points[1]);
 assert.equal(base.paths.length,400);assert.equal(MapGeometry.view(o),base,'a close view keeps every catalogued vertex');
 const distance=(p,a,b)=>{const dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy,t=length?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/length)):0;return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);};
 const counts=[],originals=new Set(base.points);
 for(const span of [1440,5760,46080,86400,737280,1.8e7]){
  cam={x:0,y:0,span};const pixel=span/width/Cosmology.regionScale(o),g=MapGeometry.view(o),chain=g.paths.map(path=>path.points[0]).concat(g.paths.at(-1).points[1]);
  assert.notEqual(g,base);assert.ok(g.paths.length<base.paths.length);counts.push(g.paths.length);
  assert.ok(g.paths.every((path,i)=>!path.closed&&path.points.length===2&&(!i||path.points[0].x===g.paths[i-1].points[1].x&&path.points[0].y===g.paths[i-1].points[1].y)),'the line stays connected');
  assert.deepEqual(g.points,g.paths.flatMap(path=>path.points));assert.equal(g.bounds,base.bounds);assert.equal(g.model,base.model);
  assert.ok(g.points.every(p=>!originals.has(p))&&new Set(g.points).size===g.points.length,'every stroke owns its endpoints');
  assert.deepEqual(chain[0],source[0]);assert.deepEqual(chain.at(-1),source.at(-1),'both ends are kept');
  assert.ok(chain.some(p=>p.x===0&&p.y===0),'the arrival anchor is kept');
  let at=0,worst=0;
  for(const p of chain){while(at<source.length&&(source[at].x!==p.x||source[at].y!==p.y))at++;assert.ok(at<source.length,'only catalogued vertices are drawn, in their order');}
  at=0;
  for(const p of source){while(at<chain.length-2&&(chain[at+1].x<p.x))at++;worst=Math.max(worst,distance(p,chain[at],chain[at+1]));}
  assert.ok(worst<=pixel*.5,'no vertex moves away by more than half a pixel');assert.ok(span>1440||worst>0);
  for(const x of [0,span*.3,-span*2]){cam.x=x;assert.equal(MapGeometry.view(o),g,'panning reuses the simplified line');}
  cam.span=span*1.05;assert.equal(MapGeometry.view(o),g,'zooming inside one tolerance step reuses it too');
 }
 assert.deepEqual([...counts].sort((a,b)=>b-a),counts);assert.equal(counts.at(-1),2,'a subpixel wave is drawn through its ends and the anchor');
 cam={x:0,y:0,span:1440};const fine=MapGeometry.view(o);cam.span=5760;const middle=MapGeometry.view(o);
 cam.span=1440;assert.equal(MapGeometry.view(o),fine,'the two latest zoom steps stay cached');cam.span=5760;assert.equal(MapGeometry.view(o),middle);
 cam.span=46080;const coarse=MapGeometry.view(o);cam.span=5760;assert.equal(MapGeometry.view(o),middle);
 cam.span=1440;const again=MapGeometry.view(o);assert.notEqual(again,fine,'older zoom steps are released');assert.deepEqual(again,fine);
 assert.equal(MapGeometry.simplified.get(base).size,MapGeometry.spineLevels);
 const c={x:300,y:500},first=RegionMap.spineScreen(o,again,c,1,96),second=RegionMap.spineScreen(o,coarse,c,1,96);
 assert.equal(second.paths.length,coarse.paths.length,'screen buffers follow the simplified line');assert.ok(first.paths!==second.paths||again.paths.length===coarse.paths.length);
 assert.equal(JSON.stringify(o),science,'the catalogued vertices are never changed');
 const gap={paths:[{closed:false,points:[{x:0,y:0},{x:10,y:0}]},{closed:false,points:[{x:10,y:1},{x:20,y:0}]},{closed:false,points:[{x:20,y:0},{x:30,y:0}]}],points:[],bounds:[0,0,30,1],model:base.model};
 cam.span=1e9;assert.equal(MapGeometry.spineView(o,gap),gap,'separate strokes are never joined');
 const single={paths:[base.paths[0]],points:base.paths[0].points,bounds:base.bounds,model:base.model};assert.equal(MapGeometry.spineView(o,single),single);
 const line=Array.from({length:9},(_,i)=>({x:i,y:0}));
 assert.deepEqual([...MapGeometry.thin(line,.1)],[1,0,0,0,0,0,0,0,1]);assert.equal(MapGeometry.thin(line.slice(0,2),.1),null,'nothing to drop');
 const bent=line.map((p,i)=>({x:p.x,y:i===4?.3:0}));assert.deepEqual([...MapGeometry.thin(bent,.25)],[1,0,0,0,1,0,0,0,1]);assert.deepEqual([...MapGeometry.thin(bent,.3)],[1,0,0,0,0,0,0,0,1]);
 assert.deepEqual([...MapGeometry.thin(bent,.1)],[1,0,0,1,1,1,0,0,1],'refinement continues until every dropped vertex is within the tolerance');
 const anchored=line.map(p=>({x:p.x-3,y:0}));assert.deepEqual([...MapGeometry.thin(anchored,.1)],[1,0,0,1,0,0,0,0,1],'the anchor survives on a straight line');
 assert.equal(MapGeometry.thin([{x:1,y:1},{x:10,y:1},{x:2,y:1}],.5),null,'a fold is measured against the segment, not the infinite line');
 cam={x:0,y:0,span:20736};const plain=MapGeometry.view(o).paths.length;cam.span=25920;assert.ok(MapGeometry.view(o).paths.length<plain);state.cosmicTime=3e9;Cosmology.sync(state);
 try{
  const grown=Cosmology.regionScale(o);assert.ok(grown>1.15&&grown<1.3);
  cam.span=20736*grown;assert.equal(MapGeometry.view(o).paths.length,plain,'the tolerance is half a screen pixel on an expanded map too');
  cam.span=25920;assert.equal(MapGeometry.view(o).paths.length,plain);
 }finally{state.cosmicTime=0;Cosmology.sync(state);}
 wave[0][0]-=500;cam.span=46080;const corrected=MapGeometry.view(o);
 assert.notEqual(corrected,coarse);assert.equal(corrected.paths[0].points[0].x,wave[0][0],'an in-place correction reaches the simplified line');
 console.log('PASS zoom-level spine simplification: catalogued vertices only, connected, ends and anchor kept, at most half a pixel, reused across pans, two cached steps, unchanged science');
}`);

run(`{
 state=initial();state.expansion=false;Cosmology.sync(state);MapSlice.mode='full';width=1440;height=1000;
 const pick=kind=>OBJECTS.find(o=>o.region&&o.region.shape!=='polyline'&&MapGeometry.model(o)?.kind===kind),samples=['sphere','footprint'].map(pick);
 assert.ok(samples.every(Boolean),'the catalogue has both outline models');
 const classic=o=>{const pixel=cam.span/width,scale=Cosmology.regionScale(o),p=screen(MapLayout.project(o)),pad=192;return{tolerance:pixel*.15/scale,steps:96,viewport:[(-pad-p.x)*pixel/scale,(-pad-p.y)*pixel/scale,(width+pad-p.x)*pixel/scale,(height+pad-p.y)*pixel/scale]};};
 for(const o of samples){
  const m=MapGeometry.model(o),reach=Math.hypot(m.radius,m.minorRadius||m.radius),at=MapLayout.project(o),science=JSON.stringify(o);
  cam={x:at.x,y:at.y,span:width*reach/40};
  const far=MapGeometry.view(o);assert.equal(far.paths.length,1);assert.equal(far.paths[0].points.length,96);
  assert.deepEqual(far.paths,MapGeometry.projected(o,classic(o)).paths,'a small outline equals its viewport tessellation');
  for(const shift of [.2,-.35,3]){cam.x=at.x+cam.span*shift;assert.equal(MapGeometry.view(o),far,'panning reuses the outline');assert.deepEqual(far.paths,MapGeometry.projected(o,classic(o)).paths);}
  const tip=far.paths[0].points.reduce((a,p)=>p.x>a.x?p:a),scale=Cosmology.regionScale(o);cam={x:at.x+tip.x*scale,y:at.y+tip.y*scale,span:width*reach/4000};
  const near=MapGeometry.view(o);assert.equal(near,MapGeometry.projected(o,classic(o)),'a large outline is refined inside the viewport');
  assert.ok(near.paths[0].points.length>96);
  cam.x+=cam.span*.2;assert.notEqual(MapGeometry.view(o),near);assert.equal(MapGeometry.view(o),MapGeometry.projected(o,classic(o)));
  assert.equal(JSON.stringify(o),science);
 }
 console.log('PASS outline reuse: a fixed polygon that already meets the tolerance is shared across pans and equals the viewport tessellation; large outlines keep viewport refinement');
}`);

run(`{
 const limit=Cosmology.cacheLimit;assert.ok(limit>=65536,'the memo holds the busiest network view');Cosmology.cache.clear();Cosmology.cacheLimit=256;
 try{
  const rows=Array.from({length:259},(_,i)=>({id:'group-batch-'+i,kind:'galaxy',p3:[9e17+i*1e7,0,0]})),ids=rows.map(o=>o.id);
  rows.slice(0,256).forEach(o=>Cosmology.group(o));assert.equal(Cosmology.cache.size,256);
  Cosmology.group(rows[256]);
  assert.equal(JSON.stringify([...Cosmology.cache.keys()]),JSON.stringify(ids.slice(4,257)),'a full memo releases its oldest sixty-fourth at once');
  Cosmology.group(rows[257]);Cosmology.group(rows[258]);assert.equal(JSON.stringify([...Cosmology.cache.keys()]),JSON.stringify(ids.slice(4,259)),'the freed room is used before the next release');
 }finally{Cosmology.cacheLimit=limit;Cosmology.cache.clear();}
 console.log('PASS cosmological memo releases old entries in small batches');
}`);
