'use strict';
// Flat matter + Lambda background, Planck 2018. Catalog coordinates remain the reference epoch.
// Bound groups translate as a whole: their internal separations do not scale with a(t).
const Cosmology={
 H0:67.4/3.0856775814913673e19*31557600,omegaM:.315,omegaL:.685,time:0,enabled:true,cache:new Map(),cacheLimit:65536,
 localGroup:Object.freeze({id:'local-group',p3:Object.freeze([0,0,0]),map:Object.freeze({x:0,y:0})}),
 catalogObject(id,extended=true){return (typeof MapDetails!=='undefined'
  ?(MapDetails.frameObjects||MapDetails.objectsIndex()).get(id):OBJECTS.find(q=>q.id===id))||(extended?ExtendedCatalog.get(id):undefined);},
 logA(t=this.time){const x=1.5*this.H0*Math.sqrt(this.omegaL)*Math.max(0,t),b=1/Math.sqrt(this.omegaL);return 2/3*(x<20?Math.log(Math.cosh(x)+b*Math.sinh(x)):x+Math.log((1+b)/2));},
 scale(t=this.time){if(t!==this.scaleTime){this.scaleTime=t;this.scaleValue=Math.exp(Math.min(80,this.logA(t)));}return this.scaleValue;},
 sync(s){this.time=Math.max(0,s.cosmicTime||0);this.enabled=s.expansion!==false;},
 elapse(s,years){s.universeElapsed=(s.universeElapsed||0)+years;if(s.expansion!==false)s.cosmicTime=(s.cosmicTime||0)+years;this.sync(s);},
 group(o,depth=0){
  if(!o?.p3)return null;if(depth>24)return{id:o.id||null,p3:o.p3,map:MapLayout.baseProject(o)};
  // A nearby game star shares its host's translation, not an independent
  // cosmological expansion of a 0.12 ly transfer. This is a local reference
  // frame around the landmark, not a claim that an entire wall is bound.
  if(o.synthetic&&o.parentObject){const host=this.catalogObject(o.parentObject);if(host&&host!==o&&host.parentObject!==o.id)return this.group(host,depth+1);}
  // Ship coordinates are anonymous Space.point records. While parked or on a
  // local leg, carry the same reference frame as the station/source object.
  if(typeof state==='object'&&state?.ship===o){const id=state.current||(!state.flight?.cosmic?state.flight?.fromId:null),host=id&&this.catalogObject(id);if(host&&host!==o)return this.group(host,depth+1);}
  if(Math.hypot(...o.p3)<4e6)return this.localGroup;
  if(o.boundSystemPrimary&&o.systemAnchorP3)return{id:'bound:'+o.boundSystemPrimary,p3:o.systemAnchorP3,map:MapLayout.base(o.systemAnchorP3)};
  if(o.parentGalaxy&&o.parentGalaxy!=='milkyway'){const g=this.catalogObject(o.parentGalaxy);if(g&&g!==o)return this.group(g,depth+1);}
  const saved=o.id&&this.cache.get(o.id);if(saved)return saved;
  let anchor=o;
  // Only individually identified virialised clusters are treated as bound, not superclusters/voids.
  for(const id of ['virgo','coma']){const c=this.catalogObject(id,false);if(c?.p3&&Space.distance(c,o)<(id==='virgo'?5.05e6:10.1e6)){anchor=c;break;}}
  if(anchor===o&&o.kind!=='galaxy'){
   // Preserve the first catalogue identity and galaxy order. Repeating a full
   // OBJECTS scan for every previously seen galaxy made a cold projection
   // quadratic. Reuse the draw snapshot, or build a fresh index for this call.
   let objects=typeof MapDetails==='undefined'?null:MapDetails.frameObjects||MapDetails.objectsIndex();
   if(!objects){objects=new Map();for(const q of OBJECTS)if(!objects.has(q.id))objects.set(q.id,q);}
   anchor=this.galaxyAnchor(o,objects)||o;
  }
  const result={id:anchor.id||null,p3:anchor.p3,map:MapLayout.baseProject(anchor)};
  // A complete filament layer plus its points exceeds the old 16000 entries.
  // Clearing everything mid-draw made every following frame cold again. Evict
  // only the oldest memo, with enough bounded space for the complete hot view.
  if(o.id){if(this.cache.size>=this.cacheLimit){let spare=Math.max(1,this.cacheLimit>>>6);for(const key of this.cache.keys()){this.cache.delete(key);if(--spare<=0)break;}}this.cache.set(o.id,result);}return result;
 },
 galaxyCell(x,y,z){return Math.imul(x,73856093)^Math.imul(y,19349663)^Math.imul(z,83492791);},
 galaxyIndex(objects,memo){
  const count=GALAXIES.length,first=GALAXIES[0],last=GALAXIES[count-1];let index=memo.get('cosmology:galaxies');
  if(index&&index.count===count&&index.first===first&&index.last===last&&index.objects===objects)return index;
  const entries=[],always=[],cells=new Map();let size=0;
  for(let order=0;order<count;order++){
   const g=GALAXIES[order],c=objects.get(g.id)||ExtendedCatalog.get(g.id),radius=g.diameterLy*.6;
   if(!c?.p3||!(radius>0))continue;
   if(Number.isFinite(radius)&&c.p3.every(Number.isFinite)){entries.push({order,c,radius});size=Math.max(size,radius);}else always.push({order,c,radius});
  }
  size*=1.0001;
  for(const e of entries){const key=this.galaxyCell(Math.floor(e.c.p3[0]/size),Math.floor(e.c.p3[1]/size),Math.floor(e.c.p3[2]/size)),cell=cells.get(key);if(cell)cell.push(e);else cells.set(key,[e]);}
  index={count,first,last,objects,size,cells,always};memo.set('cosmology:galaxies',index);return index;
 },
 galaxyAnchor(o,objects){
  const memo=typeof MapDetails==='undefined'?null:MapDetails.frameMemo;
  if(!memo||!o.p3.every(Number.isFinite)){for(const g of GALAXIES){const c=objects.get(g.id)||ExtendedCatalog.get(g.id);if(c?.p3&&Space.distance(c,o)<g.diameterLy*.6)return c;}return null;}
  const index=this.galaxyIndex(objects,memo),size=index.size,x=Math.floor(o.p3[0]/size),y=Math.floor(o.p3[1]/size),z=Math.floor(o.p3[2]/size);let best=null;
  const visit=e=>{if((!best||e.order<best.order)&&Space.distance(e.c,o)<e.radius)best=e;};
  if(size>0)for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)for(let dz=-1;dz<=1;dz++){const cell=index.cells.get(this.galaxyCell(x+dx,y+dy,z+dz));if(cell)cell.forEach(visit);}
  index.always.forEach(visit);return best?.c||null;
 },
 project(o,base){if(this.time===0)return base;if(!o?.p3&&o?.id)o=this.catalogObject(o.id,false)||o;if(!o?.p3)return base;const a=this.scale(),g=this.group(o);if(g?.id==='local-group')return base;const c=g?.map||base;return{x:base.x+c.x*(a-1),y:base.y+c.y*(a-1)};},
 isCosmic(from,to){if(!from?.p3||!to?.p3||Space.distance(from,to)<1e6)return false;const a=this.group(from),b=this.group(to);return !!(a&&b&&a.id!==b.id);},
 factor(f,t=this.time){return f?.cosmic?this.scale(t):1;},
 referenceView(view){const a=this.scale();if(a===1||Math.hypot(view.x,view.y)<4e6&&view.span<8e6)return view;
  for(const g of GALAXIES){if(view.span>g.diameterLy*4)continue;const q=MapLayout.project(g);if(Math.hypot(view.x-q.x,view.y-q.y)<g.diameterLy){const base=MapLayout.baseProject(g);return{...view,x:base.x+view.x-q.x,y:base.y+view.y-q.y};}}
  return{x:view.x/a,y:view.y/a,span:view.span/a};
 },
 physicalDistance(a,b){const ga=this.group(a),gb=this.group(b);if(ga?.id&&ga.id===gb?.id)return Space.distance(a,b);const pa=this.position(a),pb=this.position(b);return Math.hypot(...pa.map((v,i)=>v-pb[i]));},
 position(o){const a=this.scale(),g=this.group(o);if(!g||g.id==='local-group')return o.p3;return o.p3.map((v,i)=>v+g.p3[i]*(a-1));},
 regionScale(o){return ['structure','wall','void','ring','arc','horizon'].includes(o.kind)?this.scale():1;},
 // Integrate a freely moving massive particle: a*gamma*beta is conserved.
 coast(beta,proper,time=this.time,enabled=this.enabled){
  if(!(proper>0)||!(beta>0))return{distance:0,path:0,earth:0,proper:0,beta};
  const p0=beta/Math.sqrt((1-beta)*(1+beta)),g0=Math.hypot(1,p0),l0=this.logA(time),a0=this.scale(time);
  if(!enabled)return{distance:beta*g0*proper/a0,path:beta*g0*proper,earth:g0*proper,proper,beta};
  const rates=dt=>{const log=this.logA(time+dt),p=p0*Math.exp(l0-log),g=Math.hypot(1,p),b=p/g;return{tau:1/g,chi:b/Math.exp(Math.min(80,log)),path:b,beta:b};};
  if(this.H0*proper*g0<1e-5){let earth=proper*g0;for(let n=0;n<3;n++)earth=proper/rates(earth/2).tau;const r=rates(earth/2);return{distance:earth*r.chi,path:earth*r.path,earth,proper,beta:rates(earth).beta};}
  const integrate=earth=>{const N=128,zmax=Math.log1p(this.H0*earth),h=zmax/N;let tau=0,chi=0,path=0;for(let i=0;i<=N;i++){const z=h*i,t=Math.expm1(z)/this.H0,jac=Math.exp(z)/this.H0,r=rates(t),w=i===0||i===N?1:i%2?4:2;tau+=r.tau*w*jac;chi+=r.chi*w*jac;path+=r.path*w*jac;}return{proper:tau*h/3,distance:chi*h/3,path:path*h/3};};
  let lo=proper,hi=proper*g0;for(let n=0;n<42;n++){const mid=(lo+hi)/2;if(integrate(mid).proper<proper)lo=mid;else hi=mid;}const earth=(lo+hi)/2;return{...integrate(earth),earth,proper,beta:rates(earth).beta};
 },
 // Isotropic free-flight reach for the given local peculiar momentum; dt/a integrated to infinity.
 reach(beta,time=this.time){
  if(!this.enabled)return Infinity;if(!(beta>0))return 0;
  const a=this.scale(time),p=beta/Math.sqrt((1-beta)*(1+beta)),f=x=>p*x/Math.hypot(1,p*x)/Math.sqrt(this.omegaM*(x/a)**3+this.omegaL);
  const simpson=(l,r,fl,fm,fr)=>(r-l)*(fl+4*fm+fr)/6;
  const integrate=(l,r,fl,fm,fr,whole,eps,depth)=>{const m=(l+r)/2,lm=f((l+m)/2),rm=f((m+r)/2),left=simpson(l,m,fl,lm,fm),right=simpson(m,r,fm,rm,fr),error=left+right-whole;if(!depth||Math.abs(error)<15*eps)return left+right+error/15;return integrate(l,m,fl,lm,fm,left,eps/2,depth-1)+integrate(m,r,fm,rm,fr,right,eps/2,depth-1);};
  return integrate(0,1,f(0),f(.5),f(1),simpson(0,1,f(0),f(.5),f(1)),1e-9,22)/(a*this.H0);
 },
 // Remaining photon reach in reference-epoch comoving light years: integral dt/a.
 horizon(time=this.time){const u=1/this.scale(time),N=256,h=u/N;let sum=0;for(let i=0;i<=N;i++){const x=i*h;sum+=(i===0||i===N?1:i%2?4:2)/Math.sqrt(this.omegaM*x*x*x+this.omegaL);}return sum*h/(3*this.H0);},
 beyondHorizon(d,time=this.time){return this.enabled&&d>=this.horizon(time);},
 eta(d,beta,time=this.time){
  if(this.beyondHorizon(d,time))return{proper:Infinity,earth:Infinity,unreachable:true};
  if(!(beta>0))return null;let lo=0,hi=Math.max(1,d*Math.sqrt((1-beta)*(1+beta))/beta*1.1),q;
  // Future travel has a finite comoving reach in a Lambda-dominated universe.
  for(let n=0;n<48;n++){q=this.coast(beta,hi,time);if(q.distance>=d)break;hi*=2;if(hi>2e12)return{proper:Infinity,earth:Infinity,unreachable:true};}
  for(let n=0;n<40;n++){const mid=(lo+hi)/2;if(this.coast(beta,mid,time).distance<d)lo=mid;else hi=mid;}return this.coast(beta,(lo+hi)/2,time);
 }
};
