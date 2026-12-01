'use strict';
// Galactic XY with a fixed cartographic lift around the Milky Way disk.
// These display thresholds are not measured membership/halo boundaries.
// Physical p3 is never changed by the map.
const MapLayout={
 cache:new Map(),fixedKinds:new Set(['structure','wall','void','ring','arc','horizon']),
 version:4,
 disk:{radius:50000,innerHeight:1500,outerHeight:3000,gap:4000},
 base(p3){return{x:p3[0],y:-p3[1]};},
 center(){return this.diskCenter||(this.diskCenter=this.base(OBJECTS.find(o=>o.id==='sgr').p3));},
 anchorId(o){return o.synthetic&&o.parentObject||o.positionEstimate?.anchor||o.distanceHost||o.boundSystemPrimary||o.galaxyMember&&o.parentGalaxy||null;},
 footprint(o){
  const area=o.regionData,diameter=o.galaxy?.diameterLy||o.diameterLy;
  if(area)return Math.max(area.major,area.minor)/2;
  if(diameter>0&&!o.sizeEstimated&&!o.sizeUnknown)return diameter/2;
  const m=o.catalogMeasurements?.find(m=>m.data?.halfNumberRadiusPc>0),r=o.catalogData?.halfNumberRadiusPc||m?.data.halfNumberRadiusPc;
  if(r>0)return r*3.261563777;
  if(o.angularMajorArcmin>0&&o.d>0)return o.d*Math.tan(o.angularMajorArcmin*Math.PI/21600);
  return 0;
 },
 offset(o,base){
  if(!o.p3?.every(Number.isFinite)||o.atlasOnly||o.id==='milkyway'||this.fixedKinds.has(o.kind)||o.catalogClass==='galaxy-cluster')return{x:0,y:0};
  const c=this.center(),dx=base.x-c.x,dy=base.y-c.y,r=Math.hypot(dx,dy),z=Math.abs(o.p3[2]),d=this.disk;
  const t=o.kind==='galaxy'&&Math.hypot(r,z)>d.radius?1:Math.max(0,Math.min(1,(z-d.innerHeight)/(d.outerHeight-d.innerHeight)));
  if(t===0)return{x:0,y:0};
  // Different heights keep different offsets instead of one artificial ring.
  const minimum=d.radius+d.gap+this.footprint(o)+d.radius*.2*Math.log1p(z/d.outerHeight);
  const shift=Math.max(0,minimum-r)*t*t*(3-2*t);
  if(!shift)return{x:0,y:0};
  // At the exact projected centre the sign of Z selects a stable pole.
  return r>1e-9?{x:dx/r*shift,y:dy/r*shift}:{x:0,y:(o.p3[2]<0?1:-1)*shift};
 },
 rawProject(o){return this.base(o.p3);},
 lookup(id){return (typeof MapDetails==='undefined'?OBJECTS.find(q=>q.id===id):(MapDetails.frameObjects||MapDetails.objectsIndex()).get(id))||this.resolve?.(id);},
 displacement(o,base,resolve,seen){
  if(seen?.has(o.id))return{x:0,y:0};
  const id=this.anchorId(o),host=id&&id!==o.id&&(resolve?resolve(id):this.lookup(id));
  if(host?.p3){
   if(host.mapOffset)return{x:host.mapOffset[0],y:host.mapOffset[1]};
   (seen||(seen=new Set())).add(o.id);
   return this.displacement(host,this.rawProject(host),resolve,seen);
  }
  return this.offset(o,base);
 },
 place(o,base=this.base(o.p3),resolve){const d=o.mapOffset?{x:o.mapOffset[0],y:o.mapOffset[1]}:this.displacement(o,base,resolve);return{x:base.x+d.x,y:base.y+d.y};},
 project(p){const base=globalThis.OrbitalMotion?.position(p)||this.steady(p);return typeof Cosmology==='undefined'?base:Cosmology.project(p,base);},
 // The reference-epoch layout of a full catalogue record depends on its own
 // position, the projection and the records its host and canonical instance
 // are resolved from, never on the camera. Inside a frame it is reused until
 // one of those changes. Render helpers without a class always resolve anew.
 positions:new WeakMap(),positionsKey:null,positionsEpoch:0,positionsNow:NaN,positionsCount:0,
 beginFrame(now=performance.now()){
  // Top-level const bindings are not properties of globalThis.
  const radial=globalThis.MapRadial,stream=typeof ExtendedCatalog==='undefined'?null:ExtendedCatalog,filters=typeof MapFilters==='undefined'?null:MapFilters,quests=typeof Quests==='undefined'?null:Quests;
  // Sources that precede the streamed points when an identifier is resolved,
  // by identity or size. Streamed points resolve to themselves; their fades
  // replace the list every frame and must not empty this cache.
  const key=[globalThis.MapSlice?.mode,radial?.manifest,radial?.key,MapDetails.frameObjects,stream?.coreIndex,globalThis.MapLayers?.visibleMap,stream?.pinned.size,filters?.objects.size,quests?.objects?.size,stream?.identityCache?.size],old=this.positionsKey;
  if(!old||key.some((value,i)=>value!==old[i])){this.positionsKey=key;this.positionsEpoch++;}
  this.positionsNow=now;
 },
 endFrame(){this.positionsNow=NaN;},
 // The record that stands for an identifier: the curated galaxy system, else
 // the first loaded instance, else the caller's own. Projection and geometry
 // ask this for every point of every frame; the answer changes only with the
 // loaded sets, so it shares the lifetime of the positions above.
 canonicals:new WeakMap(),
 canonical(o,resolve){
  const now=this.positionsNow;
  if(!(now>=0)||!o?.id||!o.kind)return resolve(o);
  const saved=this.canonicals.get(o);
  if(saved&&saved.epoch===this.positionsEpoch&&now<saved.until&&now>=saved.since)return saved.value;
  const value=resolve(o);
  this.canonicals.set(o,{value,epoch:this.positionsEpoch,since:now,until:now+1000+(this.positionsCount++&1023)});
  return value;
 },
 steady(p){
  const now=this.positionsNow;
  if(!(now>=0)||!p.p3||!p.id||!p.kind)return this.baseProject(p);
  const saved=this.positions.get(p);
  if(saved&&saved.epoch===this.positionsEpoch&&saved.p3===p.p3&&saved.offset===p.mapOffset&&now<saved.until&&now>=saved.since)return saved.at;
  // Every entry also expires after one to two seconds, at a staggered time,
  // which bounds a dependency that the signature above does not see.
  const at=this.baseProject(p);
  this.positions.set(p,{p3:p.p3,offset:p.mapOffset,at,epoch:this.positionsEpoch,since:now,until:now+1000+(this.positionsCount++&1023)});
  return at;
 },
 baseProject(p){return globalThis.MapRadial?.active()?MapRadial.project(p):this.ordinaryProject(p);},
 ordinaryProject(p){
  if(p.atlasOnly)return{x:NaN,y:NaN};
  if(!p.p3)return this.cache.get(p.id)||{x:p.x,y:p.y};
  return this.place(p);
 },
 init(){
  this.cache.clear();
  const index=new Map();for(const o of OBJECTS)if(!index.has(o.id))index.set(o.id,o);
  const resolve=id=>index.get(id)||this.resolve?.(id);
  for(const o of OBJECTS)if(o.p3)this.cache.set(o.id,this.place(o,undefined,resolve));
  this.cache.set('milkyway',this.cache.get('sgr'));
 }
};
MapLayout.init();
globalThis.MapLayout=MapLayout;
