'use strict';
// Coarser structures are complete spatial layers, never point-LOD samples.
const MapLayers={
 active:false,boot:MAP_LAYER_BOOT,categories:Object.keys(MAP_LAYER_BOOT.roots),cache:new Map(),inflight:new Map(),errors:new Map(),slices:new Map(),ready:new Map(),admitted:new Set(),visible:[],visibleMap:new Map(),wanted:new Set(),lastUpdate:-Infinity,
 loads:new Map(),
 cancelLoads(wanted){
  const keep=new Set(wanted);
  for(const [key,load] of this.loads)if(!keep.has(key)){
   load.controller.abort();this.loads.delete(key);
   if(this.inflight.get(key)===load.promise)this.inflight.delete(key);
  }
 },
 setGeometry(boot){
  this.cancelLoads([]);
  this.boot=boot||MAP_LAYER_BOOT;this.waitingGeometry=globalThis.MapSlice?.mode==='radial'&&!boot;
  this.cache.clear();this.errors.clear();this.slices.clear();this.ready.clear();this.admitted.clear();
  this.visible=[];this.visibleMap.clear();this.wanted.clear();this.prefetch=[];this.landmarkContext=null;this.aheadBox=null;this.lastUpdate=-Infinity;
 },
 category(o){return MapDetails.group(o);},
 manages(o){const category=this.category(o);return Object.hasOwn(this.boot.roots,category)&&(category!=='galaxy'||!!MapGeometry.model(o));},
 get(id){return this.visibleMap.get(id);},
 spineOnly(o){return o.region?.shape==='polyline'&&MapDetails.level(o)>=3&&!Number.isFinite(MapDetails.maxSpan(o))&&MapGeometry.model(o)?.kind==='spine';},
 pointCandidates(){
  const visible=this.visible,promoted=globalThis.MapFilters?.promoted,size=promoted?.size||0,pinned=ExtendedCatalog.pinned.size,core=OBJECTS.length,cached=this.pointCache;
  if(cached&&cached.visible===visible&&cached.length===visible.length&&cached.promoted===promoted&&cached.size===size&&cached.pinned===pinned&&cached.core===core)return cached.objects;
  const objects=visible.filter(o=>!this.spineOnly(o)||size>0&&promoted.has(o.id));
  this.pointCache={visible,length:visible.length,promoted,size,pinned,core,objects};return objects;
 },
 start(){if(this.boot.catalogRevision!==EXTENDED_BOOT.revision){this.error='Версии слоёв карты и каталога различаются';return;}if(typeof fetch==='function'||globalThis.PARUS_CATALOG_FILES)this.active=true;if(this.active)globalThis.MapFilaments?.schedule();},
 sample(category){return{kind:category==='filament'||category==='supercluster'?'structure':category==='stellar-cluster'||category==='galaxy-cluster'?'cluster':category,cosmicSubtype:category,catalogClass:category,cosmicCatalog:true,type:category==='galaxy-cluster'?'Скопление галактик':''};},
 enabled(category,view=cam,viewportWidth=width){
  const memo=view===cam&&viewportWidth===width?MapDetails.frameMemo:null,key='layer:'+category,known=memo?.get(key);if(known!==undefined)return known;
  const result=this.computeEnabled(category,view,viewportWidth);memo?.set(key,result);return result;
 },
 computeEnabled(category,view,viewportWidth){if(globalThis.MapFilters?.narrow)return false;const o=this.sample(category);return (!globalThis.MapFilters||MapFilters.allowsCategory(category))&&ExtendedCatalog.matchesMap(o,true)&&MapDetails.visible(o,view.span,viewportWidth);},
 viewBox(view,w,h,scale=1){const v=Cosmology.referenceView(view),pixel=v.span*scale/Math.max(1,w),cy=h*(w<700?.39:.5);return[v.x-.43*w*pixel,v.y-cy*pixel,v.x+.57*w*pixel,v.y+(h-cy)*pixel];},
 boxFiles(category,box){
  const files=[],visit=id=>{const n=this.boot.nodes[id],b=n.box;if(!(b[0]<=box[2]&&b[2]>=box[0]&&b[1]<=box[3]&&b[3]>=box[1]))return;if(n.file)files.push(n.file);else n.children.forEach(visit);};
  visit(this.boot.roots[category]);return files;
 },
 filesForView(view,w,h){
  const box=this.viewBox(view,w,h),result=new Map();
  for(const category of Object.keys(this.boot.roots))result.set(category,this.enabled(category,view,w)?this.boxFiles(category,box):[]);
  return result;
 },
 packLimit:4,unpackBudgetMs:6,urgentBudgetMs:40,packCategory:'filament',lookahead:2,aheadBox:null,
 // Tiles of the view the camera is heading to: fetched early, published by the usual whole-view rule.
 prefetch:[],spare:48,
 packed(file){const pack=globalThis.MapFilaments;return pack?.covers(this.boot,file)?pack:null;},
 ahead(){
  const pack=globalThis.MapFilaments;
  if(!pack?.usable()||pack.status()!=='ready'||pack.treeIndex(this.boot)<0||!this.enabled(this.packCategory))return null;
  const need=this.viewBox(cam,width,height),wide=this.viewBox(cam,width,height,this.lookahead);
  const goal=typeof cameraGoal==='undefined'?null:cameraGoal;
  if(goal&&[goal.x,goal.y,goal.span].every(Number.isFinite)&&this.enabled(this.packCategory,goal,width)){
   const next=this.viewBox(goal,width,height);
   for(const box of [need,wide]){box[0]=Math.min(box[0],next[0]);box[1]=Math.min(box[1],next[1]);box[2]=Math.max(box[2],next[2]);box[3]=Math.max(box[3],next[3]);}
  }
  return{need,wide};
 },
 leafBox(file){
  let boxes=this.leafBoxes;
  if(boxes?.boot!==this.boot){boxes={boot:this.boot,files:new Map()};for(const node of this.boot.nodes)if(node.file)boxes.files.set(node.file,node.box);this.leafBoxes=boxes;}
  return boxes.files.get(file);
 },
 near(pad=0){
  const parts=this.parts;if(parts?.members!==this.visible)return this.visible;
  const v=Cosmology.referenceView(cam),pixel=v.span/Math.max(1,width),cy=height*(width<700?.39:.5),box=[v.x-(.43*width+pad)*pixel,v.y-(cy+pad)*pixel,v.x+(.57*width+pad)*pixel,v.y+(height-cy+pad)*pixel],result=[];
  for(const part of parts.list){const b=part.box;if(!b||b[0]<=box[2]&&b[2]>=box[0]&&b[1]<=box[3]&&b[3]>=box[1])for(const o of part.objects)result.push(o);}
  return result;
 },
 within(box,outer){return!!outer&&box[0]>=outer[0]&&box[1]>=outer[1]&&box[2]<=outer[2]&&box[3]<=outer[3];},
 unpack(file){
  const objects=MapFilaments.rows(this.boot,file).map(r=>ExtendedCatalog.decode(r));for(const o of objects)ExtendedCatalog.prepareGalaxy(o);
  this.cache.set(file,objects);this.errors.delete(file);return objects;
 },
 load(file){
  if(this.cache.has(file)){const rows=this.cache.get(file);this.cache.delete(file);this.cache.set(file,rows);return Promise.resolve(rows);}
  if(this.packed(file)?.status()==='ready')return Promise.resolve(this.unpack(file));
  const boot=this.boot,key=boot.dataRoot+'/'+file;
  if(this.inflight.has(key))return this.inflight.get(key);
  const load=typeof AbortController==='function'?{controller:new AbortController()}:null;
  const promise=ExtendedCatalog.readJSON(boot.dataRoot+'/'+file,load?{signal:load.controller.signal}:undefined).then(rows=>{if(load?.controller.signal.aborted)throw Object.assign(new Error('Cancelled map request'),{name:'AbortError'});if(this.boot!==boot)return [];const objects=rows.map(r=>ExtendedCatalog.decode(r));for(const o of objects)ExtendedCatalog.prepareGalaxy(o);this.cache.set(file,objects);this.errors.delete(file);return objects;}).catch(e=>{if(this.boot===boot&&e.name!=='AbortError'){this.errors.set(file,performance.now());this.error=e.message;}throw e;}).finally(()=>{if(this.inflight.get(key)===promise)this.inflight.delete(key);if(this.loads.get(key)===load)this.loads.delete(key);this.lastUpdate=-Infinity;});
  if(load){load.promise=promise;this.loads.set(key,load);}
  this.inflight.set(key,promise);return promise;
 },
 update(now){
  if(!this.active||this.waitingGeometry)return;
  const ahead=this.ahead(),going=typeof cameraGoal!=='undefined'&&!!cameraGoal,departed=going&&!this.going;this.going=going;
  // A new animated move is served at once; its destination leaves start loading in the same frame.
  if(now-this.lastUpdate<180&&!departed&&(!ahead||this.within(ahead.need,this.aheadBox)))return;this.lastUpdate=now;
  const groups=this.filesForView(cam,width,height);
  this.aheadBox=ahead?ahead.wide:null;if(ahead)groups.set(this.packCategory,this.boxFiles(this.packCategory,ahead.wide));
  // Load the structural context before its smaller objects. A pending larger
  // cut keeps the previous complete one, while newly exposed detail waits.
  const ordered=['filament','galaxy-cluster','galaxy','stellar-cluster','nebula','supercluster','void'];
  // The filament pack prepares its own wider area; only its tile fallback is fetched here.
  const next=ExtendedCatalog.lookahead?.(now),early=next?this.filesForView(next,width,height):null;
  if(early){const leaves=early.get(this.packCategory);early.set(this.packCategory,leaves.filter(file=>!this.packed(file)));if(next.goal&&leaves.length>this.packLimit&&this.packed(leaves[0])?.status()==='pending')MapFilaments.request().catch(()=>{});}
  this.prefetch=early?ordered.flatMap(category=>early.get(category)||[]):[];
  this.wanted=new Set([...groups.values()].flat().concat(this.prefetch));
  this.cancelLoads([...this.wanted].map(file=>this.boot.dataRoot+'/'+file));
  const present=ordered.flatMap(category=>(groups.get(category)||[]).filter(file=>!this.cache.has(file))),arriving=new Set(this.prefetch.filter(file=>!this.cache.has(file)));
  // An animated camera loads its destination first, then the views it only
  // passes. Those wait until the destination points are requested as well.
  const passing=next?.goal===true,hold=passing&&ExtendedCatalog.aheadPending(now)>0;
  const missing=[...new Set(passing?[...arriving,...present]:[...present,...arriving])],packed=missing.filter(file=>this.packed(file));
  const pack=packed.length?MapFilaments.status():null,started=performance.now();let unpacked=0,waiting=0;
  const budget=ahead&&!this.within(ahead.need,this.slices.get(this.packCategory)?.box)?this.urgentBudgetMs:this.unpackBudgetMs;
  if(pack==='pending'&&packed.length>this.packLimit)MapFilaments.request().catch(()=>{});
  for(const file of missing){
   if(pack&&this.packed(file)){
    if(pack==='ready'){if(!unpacked||performance.now()-started<budget){this.unpack(file);unpacked++;}else waiting++;continue;}
    if(packed.length>this.packLimit)continue;
   }
   if(hold&&!arriving.has(file))continue;
   if(this.inflight.size+ExtendedCatalog.inflight.size<(ExtendedCatalog.requestLimit||4)&&now-(this.errors.get(file)??-Infinity)>3000)this.load(file).catch(()=>{});
  }
  if(waiting)this.lastUpdate=-Infinity;
  let changed=false;
  const part=file=>({box:this.leafBox(file),objects:this.cache.get(file)});
  for(const [category,files] of groups){
   const key=files.join('|'),ready=files.every(file=>this.cache.has(file));this.ready.set(category,ready);
   // The present view is published whole, as before. A complete destination
   // view of a class already shown here is added early: layers carry no
   // representatives, so the extra leaves only widen the same full coverage.
   const slice=this.slices.get(category),base=ready?slice?.key===key?slice.base:files.map(part):slice?.base;
   if(!base)continue;
   const own=new Set(files),more=files.length?(early?.get(category)||[]).filter(file=>!own.has(file)):[];
   const added=more.length&&more.every(file=>this.cache.has(file))?{key:more.join('|'),parts:slice?.added?.key===more.join('|')?slice.added.parts:more.map(part)}:ready?null:slice?.added||null;
   const full=(ready?key:slice.key)+'#'+(added?.key||'');
   if(slice?.full!==full){const parts=added?[...base,...added.parts]:base;this.slices.set(category,{key:ready?key:slice.key,full,base,added,parts,objects:parts.flatMap(q=>q.objects),box:slice?.box});changed=true;}
   if(ready&&category===this.packCategory)this.slices.get(category).box=this.aheadBox;
  }
  if(changed){this.visible=[...this.slices.values()].flatMap(q=>q.objects);this.visibleMap=new Map(this.visible.map(o=>[o.id,o]));this.parts={members:this.visible,list:[...this.slices.values()].flatMap(q=>q.parts)};}
  // Full visible layers are protected. Only old, offscreen tiles are evicted.
  const spare=width<700?this.spare>>1:this.spare;
  if(this.cache.size>this.wanted.size+spare)for(const file of this.cache.keys()){if(!this.wanted.has(file))this.cache.delete(file);if(this.cache.size<=this.wanted.size+spare)break;}
  if(this.admitted.size>this.admittedLimit)this.pruneAdmitted();
 },
 admittedLimit:32768,
 pruneAdmitted(){
  const keep=new Set();
  for(const source of [OBJECTS,ExtendedCatalog.pinned.values(),ExtendedCatalog.visible,this.visible,globalThis.MapFilters?.objects.values()||[]])
   for(const o of source)if(this.admitted.has(o.id))keep.add(o.id);
  this.admitted=keep;this.admittedLimit=Math.max(32768,keep.size*2);
 },
 completeAbove(level){
  // Readiness and filters are shared by every landmark in the same view.
  // Include the ready bits so a completed download (or retry) invalidates it.
  let mask=0;for(let i=0;i<this.categories.length;i++)if(this.ready.get(this.categories[i])===true)mask|=1<<i;
  const chosen=globalThis.MapFilters?.key||(typeof filter==='string'?filter:'all'),cached=this.landmarkContext;
  if(!cached||cached.span!==cam.span||cached.width!==width||cached.filter!==chosen||cached.mask!==mask){let blocked=-1;for(const category of this.categories)if(this.ready.get(category)!==true&&this.enabled(category))blocked=Math.max(blocked,MapDetails.level(this.sample(category)));this.landmarkContext={span:cam.span,width,filter:chosen,mask,blocked};}
  return this.landmarkContext.blocked<=level;
 },
 admits(o){
  if(globalThis.MapFilters?.promotes(o)||globalThis.MapFilters?.anchor(o))return true;
  if(!this.active)return true;
  // A loaded complete-layer member already passed the coverage gate. In the
  // fixed hierarchy it needs no repeated category sample/visibility lookup.
  if(globalThis.MapVisibility?.active&&this.visibleMap.has(o.id))return true;
  // Beyond a complete layer's range, the bounded point catalogue may still
  // supply host-scale members or isolated representatives of that category.
  if(this.manages(o)&&this.enabled(this.category(o))&&!MapDetails.sparse(o,cam.span)&&!ExtendedCatalog.coreIndex?.has(o.id)&&!ExtendedCatalog.pinned.has(o.id)&&!this.visibleMap.has(o.id))return false;
  if(globalThis.MapVisibility?.active)return true;
  const level=MapDetails.level(o);
  // Readiness gates newly exposed detail. Losing readiness while panning
  // must not blank an object whose context has already been shown.
  if(this.admitted.has(o.id)||globalThis.OrbitalMotion?.isOrbiting(o))return true;
  // A small landmark can survive far past its own class. Wait for every
  // enabled coarser layer there, so an unloaded structure is never a gap.
  if(MapDetails.sparse(o,cam.span)){const ready=this.completeAbove(level);if(ready)this.admitted.add(o.id);return ready;}
  const dependencies=level===0?['stellar-cluster','nebula']:level===2?['filament','galaxy-cluster']:level===3?['filament']:[];
  const ready=dependencies.every(category=>!this.enabled(category)||this.ready.get(category)===true);if(ready)this.admitted.add(o.id);return ready;
 },
 readout(){
  const s=cam.span,filaments=this.enabled('filament'),level=s<.01?'Планетные системы':s<2000?'Звёзды · звёздные скопления':s<300000?'Звёздные скопления · туманности':s<3e8?'Галактики · скопления галактик':s<2e9?'Скопления галактик'+(filaments?' · нити':' · крупные структуры'):filaments?'Нити · крупные структуры':'Крупные структуры';
  const chosen=typeof filter==='string'?filter:'all',text=chosen==='all'?level:({star:'Звёзды',pulsar:'Пульсары',blackhole:'Чёрные дыры',quasar:'Квазары',nebula:'Туманности',galaxy:'Галактики','stellar-cluster':'Звёздные скопления','galaxy-cluster':'Скопления галактик',structure:'Мегаструктуры',void:'Войды',horizon:'Горизонт'})[chosen]||level;
  return this.active&&Object.keys(this.boot.roots).some(c=>this.enabled(c)&&this.ready.get(c)!==true)?text+' · загрузка':text;
 }
};
globalThis.MapLayers=MapLayers;
