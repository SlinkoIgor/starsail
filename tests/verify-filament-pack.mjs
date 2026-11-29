import fs from 'node:fs';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
const harness=fs.readFileSync('tests/verify-map.mjs','utf8').split('\nrun(`')[0]+'\nexport {run};';
const {run}=await import('data:text/javascript,'+encodeURIComponent(harness)+'#filament-pack');
const text=file=>fs.readFileSync('dist/'+file,'utf8'),json=file=>JSON.parse(text(file));
const key=file=>crypto.createHash('sha256').update(fs.readFileSync('dist/'+file)).digest('hex').slice(0,12);

run(`assert.equal(globalThis.MapFilaments,undefined);assert.equal(MapLayers.packed('0.json'),null);assert.equal(MapLayers.pointCandidates().length,0);`);
run(text('map-filament-data.js'));
run(text('map-filaments.js'));
const io=run('globalThis.io={}'),boot=run('MAP_FILAMENT_BOOT'),bytes=fs.readFileSync('dist/'+boot.file);
io.text=text;
io.buffer=()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.length);

{
 const report=JSON.parse(execFileSync(process.execPath,['data-tools/build-filament-pack.mjs','--check'],{encoding:'utf8'}));
 assert.equal(report.check,true);assert.equal(report.revision,boot.revision);assert.equal(report.bytes,bytes.length);
 const html=text('index.html'),order=['map-filament-data.js','map-filaments.js','map-layers.js'].map(file=>html.indexOf('<script src="'+file+'?v='+key(file)+'"'));
 assert.ok(order.every(at=>at>=0)&&order[0]<order[1]&&order[1]<order[2],'the page loads current pack scripts before the layers');
 const full=json('map-layers/current.json'),radial=json('map-radial/current.json');
 assert.equal(JSON.stringify(boot.trees.map(tree=>[tree.root,tree.revision])),JSON.stringify([[full.dataRoot,full.revision],[radial.dataRoot,radial.revision]]),'the pack belongs to the current layer revisions');
 assert.equal(run('MAP_LAYER_BOOT.dataRoot+" "+MAP_LAYER_BOOT.revision+" "+EXTENDED_BOOT.revision'),[full.dataRoot,full.revision,boot.catalogRevision].join(' '));
 run('MapFilaments.adopt(io.buffer())');
 const single=new Float32Array(1),raw=new Uint32Array(single.buffer);
 const inward=value=>{single[0]=value;if(Math.abs(single[0])>Math.abs(value))raw[0]-=1;return single[0];};
 let filaments=0,vertices=0,worst=0,sum=0;const seen=[new Set(),new Set()];
 for(const [index,tree] of boot.trees.entries())for(const file of Object.keys(tree.leaves)){
  const source=json(tree.root+'/'+file),decoded=run('MapFilaments.leafRows('+index+','+JSON.stringify(file)+')');
  assert.equal(decoded.length,source.length);
  source.forEach((row,i)=>{
   const region=row[11].regionData,stored=decoded[i][11].regionData.offsets3,expected=structuredClone(row);
   assert.equal(stored.length,region.offsets3.length);
   region.offsets3.forEach((vertex,j)=>vertex.forEach((exact,k)=>{
    const value=stored[j][k];
    assert.equal(value,Math.fround(value));assert.equal(value,inward(exact));
    assert.ok(Math.abs(value)<=Math.abs(exact)&&value*exact>=0&&!Object.is(value,-0),'a vertex never leaves the catalogued envelope');
    assert.ok(Math.abs(value-exact)<=Math.abs(exact)*2**-23,'the error is relative to the distance from the anchor');
    if(!index){worst=Math.max(worst,Math.abs(value-exact));sum+=Math.abs(value-exact);vertices++;}
   }));
   assert.ok(stored.some(vertex=>vertex.every(value=>value===0))&&region.offsets3.some(vertex=>vertex.every(value=>value===0)),'the line still passes exactly through its anchor');
   expected[11].regionData.offsets3=stored;expected[11].regionData.points=stored.map(([x,y])=>[x,0-y]);
   assert.equal(JSON.stringify(decoded[i]),JSON.stringify(expected),row[0]);
   assert.ok(!seen[index].has(row[0]));seen[index].add(row[0]);
  });
  if(!index)filaments+=source.length;
 }
 assert.equal(filaments,boot.count);assert.equal(vertices,boot.vertices*3);assert.equal(seen[1].size,boot.count);
 assert.equal(worst,boot.maxErrorLy);assert.ok(worst<16&&sum/vertices<.5);
 console.log('PASS reproducible pack: '+filaments+' filaments, '+boot.vertices+' vertices, both trees equal their tiles, exact anchors, inward float32 vertices (max '+worst+' ly, mean '+(sum/vertices).toFixed(2)+' ly), current pointers and cache keys');
}

run(`{
 const pack=MapFilaments,boot=pack.boot,file=Object.keys(boot.trees[0].leaves)[0];
 assert.equal(pack.usable(),false,'no network API: the pack is never chosen');assert.equal(MapLayers.packed(file),null);
 globalThis.fetch=()=>Promise.reject(Error('unexpected'));
 try{
  assert.equal(pack.usable(),true);assert.equal(MapLayers.packed(file),pack);
  globalThis.PARUS_CATALOG_FILES={};assert.equal(pack.usable(),false,'the standalone build keeps its embedded tiles');delete globalThis.PARUS_CATALOG_FILES;
  const catalog=boot.catalogRevision;boot.catalogRevision='000000000000';assert.equal(pack.usable(),false,'a pack of another catalogue is ignored');boot.catalogRevision=catalog;
  assert.equal(pack.covers({dataRoot:boot.trees[0].root,revision:'000000000000'},file),false,'another layer revision keeps its own tiles');
  assert.equal(pack.covers(MAP_LAYER_BOOT,'missing.json'),false);
  const views=pack.views;pack.views=null;pack.state='idle';
  const damaged=change=>{const buffer=io.buffer();change(buffer);assert.throws(()=>pack.adopt(buffer));assert.equal(pack.state,'idle');assert.equal(pack.views,null);};
  damaged(buffer=>{new Uint32Array(buffer,0,1)[0]^=1;});
  damaged(buffer=>{new Uint32Array(buffer,4,1)[0]+=1;});
  damaged(buffer=>{new Uint32Array(buffer,8,1)[0]-=1;});
  damaged(buffer=>{new Uint32Array(buffer,12,1)[0]-=1;});
  damaged(buffer=>{new Uint8Array(buffer,16,1)[0]^=1;});
  damaged(buffer=>{new Uint32Array(buffer,boot.sections.starts,1)[0]=1;});
  assert.throws(()=>pack.adopt(io.buffer().slice(0,boot.bytes-12)));assert.throws(()=>pack.adopt({byteLength:boot.bytes}));
  pack.views=views;pack.state='ready';
 }finally{delete globalThis.fetch;}
 console.log('PASS pack selection: network only, matching catalogue and layer revisions, damaged or foreign binaries rejected without partial state');
}`);

await run(`(async()=>{
 const pack=MapFilaments,boot=pack.boot,leaves=boot.trees[0].leaves,requests=[],tiles=[],readJSON=ExtendedCatalog.readJSON,budget=MapLayers.unpackBudgetMs,urgent=MapLayers.urgentBudgetMs;
 const settle=async()=>{for(let i=0;i<40;i++)await Promise.resolve();};
 const reset=async()=>{await settle();pack.state='idle';pack.views=null;pack.promise=null;pack.attempts=0;pack.error=null;MapLayers.setGeometry(null);MapLayers.active=true;requests.length=0;tiles.length=0;};
 const filamentTiles=()=>tiles.filter(path=>Object.hasOwn(leaves,path.split('/').pop()));
 const cached=()=>[...MapLayers.cache.keys()].filter(file=>Object.hasOwn(leaves,file)).length;
 const single=new Float32Array(1),raw=new Uint32Array(single.buffer),inward=value=>{single[0]=value;if(Math.abs(single[0])>Math.abs(value))raw[0]-=1;return single[0];};
 let respond=()=>Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(io.buffer())});
 globalThis.fetch=(url,options)=>{requests.push([url,options.priority]);return respond();};
 ExtendedCatalog.readJSON=path=>{tiles.push(path);return Promise.resolve(Object.hasOwn(leaves,path.split('/').pop())?JSON.parse(io.text(path)):[]);};
 try{
  state=initial();Cosmology.sync(state);MapSlice.mode='full';width=1440;height=1000;cam={x:0,y:0,span:1.125e9};await reset();
  const wanted=MapLayers.filesForView(cam,width,height).get('filament');
  assert.ok(wanted.length>MapLayers.packLimit&&wanted.every(file=>Object.hasOwn(leaves,file)));
  let release;respond=()=>new Promise(resolve=>{release=()=>resolve({ok:true,arrayBuffer:()=>Promise.resolve(io.buffer())});});
  MapLayers.update(1000);MapLayers.update(2000);
  assert.deepEqual(requests,[[boot.file+'?v='+boot.revision,'high']],'a wide view asks for the pack once, urgently');
  assert.equal(filamentTiles().length,0,'no filament tile competes with the pack');assert.equal(MapLayers.ready.get('filament'),false);
  assert.match(MapLayers.readout(),/загрузка/);
  release();await pack.promise;await settle();
  assert.equal(pack.status(),'ready');assert.equal(MapLayers.lastUpdate,-Infinity,'the arrival wakes the layer immediately');
  const count=files=>files.reduce((sum,file)=>sum+leaves[file][1],0),isFilament=o=>o.cosmicSubtype==='filament';
  const ahead=MapLayers.boxFiles('filament',MapLayers.ahead().wide);
  assert.ok(ahead.length>=wanted.length&&wanted.every(file=>ahead.includes(file)),'the prepared area keeps every leaf of the view');
  MapLayers.unpackBudgetMs=0;MapLayers.urgentBudgetMs=0;
  for(let step=1;step<ahead.length;step++){
   MapLayers.update(3000+step);
   assert.equal(cached(),step,'an exhausted frame budget still advances by one leaf');assert.equal(MapLayers.ready.get('filament'),false);
   assert.equal(MapLayers.lastUpdate,-Infinity);assert.equal(MapLayers.visible.some(o=>o.cosmicSubtype==='filament'),false,'a partial network is never drawn');
  }
  MapLayers.update(4000);
  assert.equal(MapLayers.ready.get('filament'),true);assert.equal(cached(),ahead.length);
  const shown=MapLayers.visible.filter(isFilament);
  assert.equal(shown.length,count(ahead));assert.equal(new Set(shown.map(o=>o.id)).size,shown.length);
  assert.equal(filamentTiles().length,0);assert.equal(requests.length,1);
  const sample=wanted[0],expected=JSON.parse(io.text(boot.trees[0].root+'/'+sample)).map(row=>{
   const region=row[11].regionData;region.offsets3=region.offsets3.map(vertex=>vertex.map(inward));region.points=region.offsets3.map(([x,y])=>[x,0-y]);return ExtendedCatalog.decode(row);
  });
  assert.equal(JSON.stringify(MapLayers.cache.get(sample)),JSON.stringify(expected),'decoded objects equal the tile objects with inward float32 vertices');
  assert.ok(expected.every(o=>o.p3.every(Number.isFinite)&&o.arrivalAnchor&&MapGeometry.model(o)?.kind==='spine'));
  MapLayers.setGeometry(null);MapLayers.unpackBudgetMs=Infinity;MapLayers.urgentBudgetMs=Infinity;cameraGoal=null;cam={x:0,y:0,span:3e7};MapLayers.update(10000);
  const local=MapLayers.filesForView(cam,width,height).get('filament'),near=MapLayers.visible.filter(isFilament).map(o=>o.id);
  assert.equal(MapLayers.ready.get('filament'),true,'a ready pack fills a view in the same update');assert.ok(near.length>=count(local));
  const spare=Object.keys(leaves).find(file=>!MapLayers.cache.has(file));
  assert.equal((await MapLayers.load(spare)).length,leaves[spare][1]);assert.equal(filamentTiles().length,0,'explicit loads use the ready pack too');
  cameraGoal={x:0,y:0,span:1.125e9};MapLayers.update(10010);
  assert.equal(MapLayers.lastUpdate,10010,'a new camera goal is served before the regular interval');
  const target=MapLayers.filesForView(cameraGoal,width,height).get('filament'),whole=MapLayers.visible.filter(isFilament).map(o=>o.id),known=new Set(near);
  assert.ok(target.length>local.length&&target.every(file=>MapLayers.cache.has(file)));assert.equal(MapLayers.ready.get('filament'),true);
  assert.ok(whole.length>=count(target)&&target.every(file=>MapLayers.cache.get(file).every(o=>MapLayers.visibleMap.get(o.id)===o)),'the network of the destination is published before the camera moves');
  assert.deepEqual(whole.filter(id=>known.has(id)),near,'filaments already on screen keep their drawing order');
  MapLayers.update(10020);assert.equal(MapLayers.lastUpdate,10010,'the same goal waits for the regular interval');
  cam={x:0,y:0,span:5e8};MapLayers.update(10030);assert.equal(MapLayers.lastUpdate,10010,'moving inside the prepared area changes nothing');
  cameraGoal={x:0,y:0,span:2e10};assert.equal(MapLayers.enabled('filament',cameraGoal,width),false);
  const plain=MapLayers.viewBox(cam,width,height);assert.deepEqual(MapLayers.ahead().need,plain,'a destination without filaments adds nothing');
  cameraGoal=null;MapLayers.update(11000);
  assert.ok(Math.abs((MapLayers.aheadBox[2]-MapLayers.aheadBox[0])/(plain[2]-plain[0])-MapLayers.lookahead)<1e-9&&MapLayers.within(plain,MapLayers.aheadBox));
  cam={x:0,y:0,span:5e8*1.9};MapLayers.update(11010);assert.equal(MapLayers.lastUpdate,11000,'zooming inside the margin waits');
  cam={x:0,y:0,span:5e8*2.1};MapLayers.update(11020);assert.equal(MapLayers.lastUpdate,11020,'a view that leaves the prepared area is served at once');
  MapLayers.setGeometry(null);MapLayers.unpackBudgetMs=0;cam={x:0,y:0,span:1e8};MapLayers.update(12000);
  assert.equal(MapLayers.ready.get('filament'),true,'a view without its network is filled with the urgent budget');
  const base=cached(),before=MapLayers.visible;let grown=0;
  for(let scale=1.05;scale<1.95&&grown<2;scale+=.05){cam={x:0,y:0,span:1e8*scale};grown=MapLayers.boxFiles('filament',MapLayers.ahead().wide).filter(file=>!MapLayers.cache.has(file)).length;}
  assert.ok(grown>=2&&MapLayers.within(MapLayers.ahead().need,MapLayers.slices.get('filament').box),'a covered view with new leaves ahead exists');
  MapLayers.update(12500);
  assert.equal(cached(),base+1,'preparing ahead of a covered view keeps the small frame budget');assert.equal(MapLayers.visible,before,'the shown network stays until the next one is complete');
  for(let step=0;step<grown;step++)MapLayers.update(12600+step);
  assert.equal(MapLayers.ready.get('filament'),true);assert.notEqual(MapLayers.visible,before);
  MapLayers.unpackBudgetMs=Infinity;

  await reset();cam={x:0,y:0,span:1.125e9};
  let few=[];for(let step=0;step<400&&!(few.length>0&&few.length<=MapLayers.packLimit);step++){cam.x=step*2.5e7;few=MapLayers.filesForView(cam,width,height).get('filament');}
  assert.ok(few.length>0&&few.length<=MapLayers.packLimit,'a view with a few leaves exists');
  MapLayers.update(1000);
  assert.equal(requests.length,0,'a few leaves do not wait for the whole pack');
  assert.deepEqual(filamentTiles(),few.map(file=>boot.trees[0].root+'/'+file));
  await settle();MapLayers.update(2000);assert.equal(MapLayers.ready.get('filament'),true);
  const exact=JSON.parse(io.text(boot.trees[0].root+'/'+few[0]));
  assert.equal(JSON.stringify(MapLayers.cache.get(few[0])),JSON.stringify(exact.map(row=>ExtendedCatalog.decode(row))),'tiles keep their exact values');

  for(const failure of [()=>Promise.reject(Error('offline')),()=>Promise.resolve({ok:false}),()=>Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(io.buffer().slice(8))})]){
   await reset();cam={x:0,y:0,span:1.125e9};respond=failure;
   MapLayers.update(1000);await settle();
   assert.equal(requests.length,1);assert.equal(pack.status(),'pending');assert.equal(MapLayers.lastUpdate,-Infinity);assert.equal(filamentTiles().length,0);
   MapLayers.update(2000);await settle();
   assert.equal(requests.length,2,'one retry');assert.equal(pack.status(),'failed');assert.equal(MapLayers.packed(wanted[0]),null);
   for(let step=0;step<wanted.length;step++){MapLayers.update(3000+step);await settle();}
   assert.equal(requests.length,2,'a failed pack is not requested again');
   assert.equal(MapLayers.ready.get('filament'),true,'the tiles complete the layer');assert.equal(filamentTiles().length,wanted.length);
   assert.equal(MapLayers.ahead(),null);assert.equal(MapLayers.visible.filter(isFilament).length,count(wanted),'tiles load the view only');
   await assert.rejects(pack.request());
  }

  await reset();respond=()=>Promise.resolve({ok:true,arrayBuffer:()=>Promise.resolve(io.buffer())});
  const timers=[],timer=globalThis.setTimeout;globalThis.setTimeout=(run,delay)=>{timers.push([run,delay]);return 0;};
  try{
   globalThis.navigator={connection:{saveData:true}};pack.schedule();assert.equal(timers.length,0,'data saving skips the prefetch');delete globalThis.navigator;
   MapLayers.active=false;MapLayers.start();assert.equal(MapLayers.active,true);
   assert.deepEqual(timers.map(([,delay])=>delay),[pack.prefetchDelayMs]);assert.equal(requests.length,0);
   timers[0][0]();assert.deepEqual(requests,[[boot.file+'?v='+boot.revision,'low']],'the idle prefetch is a background request');
   pack.schedule();assert.equal(timers.length,1);
   await pack.promise;assert.equal(pack.status(),'ready');
   cam={x:0,y:0,span:1.125e9};MapLayers.unpackBudgetMs=Infinity;MapLayers.update(1000);
   assert.equal(MapLayers.ready.get('filament'),true,'a prefetched pack shows the network in the first update');assert.equal(requests.length,1);assert.equal(filamentTiles().length,0);
  }finally{globalThis.setTimeout=timer;}

  const reaches=o=>RegionMap.reaches(o,112,0,0),sweep=label=>{
   let skipped=0;
   for(const [x,y,span] of [[0,0,1.125e9],[2.5e8,-1.5e8,6e8],[-4e8,3e8,9e8],[1e8,2e8,2.2e8]]){
    cam={x,y,span};const all=MapLayers.visible,close=MapLayers.near(112),kept=new Set(close),lost=all.filter(o=>!kept.has(o));
    const ordered=all.filter(o=>kept.has(o));assert.ok(MapLayers.parts.members===all);assert.ok(ordered.length===close.length&&ordered.every((o,i)=>o===close[i]),label+': the drawing order is kept');
    assert.equal(lost.filter(reaches).length,0,label+': a line that reaches the padded raster is never skipped');
    assert.ok(close.some(o=>isFilament(o)&&reaches(o)));skipped+=lost.length;
   }
   assert.ok(skipped>0,label+': leaves prepared ahead of the view are skipped');
   const all=MapLayers.visible,extra={id:'near-extra'},view=MapLayers.viewBox(cam,width,height),pixel=(view[2]-view[0])/width,list=MapLayers.parts.list;
   const strips=[[view[2]+50*pixel,view[1],view[2]+60*pixel,view[3]],[view[0]-60*pixel,view[1],view[0]-50*pixel,view[3]],[view[0],view[3]+50*pixel,view[2],view[3]+60*pixel],[view[0],view[1]-60*pixel,view[2],view[1]-50*pixel]];
   for(const box of [undefined,...strips]){
    list.push({box,objects:[extra]});
    try{assert.equal(MapLayers.near(112).at(-1),extra,'a leaf inside the padding, or without a box, is kept');assert.equal(MapLayers.near(16).includes(extra),!box,'a leaf beyond the padding is skipped');}
    finally{list.pop();}
   }
   MapLayers.visible=[...all];
   try{assert.ok(MapLayers.near(112)===MapLayers.visible,'a list published elsewhere is used whole');}finally{MapLayers.visible=all;}
  };
  cam={x:0,y:0,span:1.125e9};sweep('full map');
  state.cosmicTime=3e9;Cosmology.sync(state);
  try{assert.ok(Math.abs(Cosmology.scale()-1)>1e-3);cam={x:0,y:0,span:1.125e9};MapLayers.update(20000);assert.equal(MapLayers.ready.get('filament'),true);sweep('expanded map');}
  finally{state.cosmicTime=0;Cosmology.sync(state);}
  MapSlice.mode='radial';
  try{
   MapLayers.setGeometry(JSON.parse(io.text(boot.trees[1].root+'/layers.json')));cam={x:0,y:0,span:1.125e9};MapLayers.update(30000);
   assert.equal(MapLayers.ready.get('filament'),true);sweep('radial map');
  }finally{MapSlice.mode='full';MapLayers.setGeometry(null);}
  const radial=JSON.parse(io.text(boot.trees[1].root+'/layers.json')),radialFile=Object.keys(boot.trees[1].leaves)[5];
  assert.equal(pack.treeIndex(radial),1);MapLayers.setGeometry(radial);
  assert.deepEqual(MapLayers.unpack(radialFile).map(o=>o.id),JSON.parse(io.text(boot.trees[1].root+'/'+radialFile)).map(row=>row[0]),'the radial tree reads its own leaf order');
  MapLayers.setGeometry(null);assert.equal(MapLayers.cache.size,0);
  console.log('PASS layer loading: one urgent pack request for a wide view, budgeted all-or-nothing unpacking, the destination and a margin prepared ahead, tiles for small views, failures and the standalone build, idle prefetch, redraw candidates from the leaves around the raster, radial order');
 }finally{ExtendedCatalog.readJSON=readJSON;MapLayers.unpackBudgetMs=budget;MapLayers.urgentBudgetMs=urgent;cameraGoal=null;delete globalThis.fetch;}
})()`);

const pointPasses=(label,annotations)=>run(`{
 globalThis.fetch=()=>Promise.reject(Error('unexpected'));
 const promoted=MapFilters.promoted;
 try{
  state=initial();Cosmology.sync(state);MapSlice.mode='full';width=1440;height=1000;cam={x:0,y:0,span:1.125e9};MapLayers.setGeometry(null);
  const filaments=Object.keys(MapFilaments.boot.trees[0].leaves).slice(0,24).flatMap(file=>MapLayers.unpack(file));
  const bare={id:'pack-bare-line',kind:'structure',cosmicSubtype:'filament',cosmicCatalog:true,p3:[4e8,0,0],region:{shape:'polyline',major:1e7,minor:1e6,points:[[0,0],[1e7,0]]}};
  const others=[object('andromeda'),bare,OBJECTS.find(o=>o.region&&o.region.shape!=='polyline')].filter(Boolean);
  assert.equal(others.length,3);assert.equal(MapGeometry.model(bare),null);
  MapLayers.visible=[others[0],...filaments,others[1],others[2]];
  const points=MapLayers.pointCandidates();
  assert.deepEqual(points.map(o=>o.id),others.map(o=>o.id),'only complete spines leave the point passes; order is kept');
  assert.equal(MapLayers.pointCandidates(),points,'one filter per layer state');
  for(const span of [3e7,1.125e9,2e9,2e10]){
   cam={x:0,y:0,span};MapDetails.beginFrame();
   try{for(const o of filaments){
    assert.equal(MapDetails.sparse(o,span),false);assert.equal(RegionMap.asPoint(o),false);${annotations?'assert.equal(MapAnnotations.componentName(o),false);':''}
    assert.equal(o.id===state.selected||o.id===state.current,false);
   }}finally{MapDetails.endFrame();}
  }
  const chosen=filaments[7];MapFilters.promoted=new Set([chosen.id]);
  assert.deepEqual(MapLayers.pointCandidates().map(o=>o.id),[others[0].id,chosen.id,others[1].id,others[2].id],'a filtered filament stays a point candidate');
  MapFilters.promoted=new Set([filaments[9].id]);
  assert.deepEqual(MapLayers.pointCandidates().map(o=>o.id),[others[0].id,filaments[9].id,others[1].id,others[2].id],'another selection of the same size is filtered again');
  MapFilters.promoted=promoted;assert.deepEqual(MapLayers.pointCandidates().map(o=>o.id),others.map(o=>o.id));
  const before=MapLayers.pointCandidates();MapLayers.visible=[...MapLayers.visible];assert.notEqual(MapLayers.pointCandidates(),before,'a new layer cut is filtered again');
  const again=MapLayers.pointCandidates();OBJECTS.push({id:'pack-added',kind:'star',p3:[1,2,3]});
  try{assert.notEqual(MapLayers.pointCandidates(),again,'catalogue changes invalidate the filter');}finally{OBJECTS.pop();}
  assert.equal(!!globalThis.MapVisibility?.active,${annotations});
  console.log('PASS ${label}: point passes skip '+filaments.length+' complete spines that they always rejected; promoted and model-less lines remain');
 }finally{MapFilters.promoted=promoted;MapLayers.setGeometry(null);delete globalThis.fetch;}
}`);
pointPasses('legacy visibility',false);

run(`{
 state=initial();state.cosmicTime=1e9;Cosmology.sync(state);
 const index=MapDetails.objectsIndex(),centre=g=>index.get(g.id)||ExtendedCatalog.get(g.id),known=GALAXIES.filter(g=>centre(g)?.p3&&g.diameterLy>0);
 assert.ok(known.length>20);
 let seed=12345;const random=()=>{seed=(Math.imul(seed,1103515245)+12345)>>>0;return seed/4294967296;};
 const probes=[];
 for(const g of known){
  const c=centre(g).p3,r=g.diameterLy*.6;
  for(const f of [0,.3,.9999,1.0001,1.7,2.5]){const a=random()*6.283,b=Math.acos(2*random()-1),d=r*f;probes.push({p3:[c[0]+d*Math.sin(b)*Math.cos(a),c[1]+d*Math.sin(b)*Math.sin(a),c[2]+d*Math.cos(b)]});}
 }
 for(let i=0;i<400;i++)probes.push({p3:[(random()-.5)*4e9,(random()-.5)*4e9,(random()-.5)*4e9]});
 for(let i=0;i<known.length-1;i+=3){const a=centre(known[i]).p3,b=centre(known[i+1]).p3;probes.push({p3:a.map((v,k)=>(v+b[k])/2)});}
 probes.push({p3:[NaN,0,0]},{p3:[Infinity,0,0]},{p3:[0,0,0]});
 const compare=label=>{
  assert.equal(MapDetails.frameMemo,null);
  const linear=probes.map(o=>Cosmology.galaxyAnchor(o,index));
  MapDetails.beginFrame();
  try{
   const frame=MapDetails.frameObjects||index,indexed=probes.map(o=>Cosmology.galaxyAnchor(o,frame));
   indexed.forEach((found,i)=>assert.equal(found,linear[i],label+' probe '+i));
   assert.equal(MapDetails.frameMemo.get('cosmology:galaxies'),MapDetails.frameMemo.get('cosmology:galaxies'));
   const built=MapDetails.frameMemo.get('cosmology:galaxies');Cosmology.galaxyAnchor(probes[0],frame);assert.equal(MapDetails.frameMemo.get('cosmology:galaxies'),built,'one index per draw');
  }finally{MapDetails.endFrame();}
  return linear;
 };
 const linear=compare('catalogue');
 assert.ok(linear.filter(Boolean).length>known.length&&linear.filter(found=>!found).length>400,'both hosted and free probes are covered');
 GALAXIES.push({id:known[0].id,diameterLy:Infinity});
 try{const open=compare('unbounded');assert.ok(open.slice(0,-3).every(Boolean),'an unbounded entry still yields to earlier galaxies in order');assert.equal(open.filter((found,i)=>found!==linear[i]).length>0,true);}
 finally{GALAXIES.pop();}
 MapDetails.beginFrame();
 try{
  const frame=MapDetails.frameObjects||index;Cosmology.galaxyAnchor(probes[0],frame);const built=MapDetails.frameMemo.get('cosmology:galaxies');
  GALAXIES.push({id:known[1].id,diameterLy:1});
  try{Cosmology.galaxyAnchor(probes[0],frame);assert.notEqual(MapDetails.frameMemo.get('cosmology:galaxies'),built,'a changed registry rebuilds the index');}finally{GALAXIES.pop();}
 }finally{MapDetails.endFrame();}
 assert.equal(MapDetails.frameMemo,null);
 console.log('PASS galaxy host lookup: '+probes.length+' probes around '+known.length+' galaxies give the linear first-match result through the frame index, including boundaries, overlaps, unbounded and non-finite cases');
}`);

run(['map-visibility-data','map-visibility','map-label-data','map-annotations'].map(name=>text(name+'.js')).join('\n'));
pointPasses('indexed visibility',true);
