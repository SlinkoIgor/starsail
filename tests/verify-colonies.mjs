// Colonies: wave clock, settlement epochs against brute force, arrival seeds,
// saves, mutation, beam braking and the counter. Uses the real full index.
import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
const harness = fs.readFileSync('tests/verify-map.mjs', 'utf8').split('\nrun(`')[0] + '\nexport {run,context};';
const {run, context} = await import('data:text/javascript,' + encodeURIComponent(harness) + '#colonies');
context.COLONY_INDEX_JSON = fs.readFileSync('dist/colony-index.json', 'utf8');
context.COLONY_BUILDER = fs.readFileSync('data-tools/build-colony-index.mjs', 'utf8');
// One function scope: the test's short names must not collide with app globals.
run(`(()=>{
// Values cross the vm realm boundary: compare their JSON, as the other suites do.
const same=(a,b,message)=>assert.equal(JSON.stringify(a),JSON.stringify(b),message);
const near=(a,b,tolerance,message)=>assert.ok(Math.abs(a-b)<=tolerance*Math.max(1,Math.abs(a),Math.abs(b)),message+': '+a+' vs '+b);
const fresh=(u=0,expansion=true)=>{state=initial();state.expansion=expansion;Colonies.setEnabled(true);state.universeElapsed=state.earth=u;state.cosmicTime=expansion?u:0;Cosmology.sync(state);paused=true;Colonies.derived=null;MissionPlanner.cache.clear();return state;};
const at=u=>{const d=u-state.universeElapsed;state.universeElapsed=u;state.earth+=d;if(state.expansion!==false)state.cosmicTime+=d;Cosmology.sync(state);};
const fly=id=>{state.selected=id;const p=MissionPlanner.preview();assert.ok(p.valid,'plan to '+id+': '+p.reason);launch();paused=false;for(let n=0;state.flight&&n<4e5;n++)Simulation.tick(Math.max(1e-4,p.proper/300));paused=true;assert.ok(!state.flight,'flight to '+id+' ends');return p;};

// A clean expedition does no colony work until the settings switch is used.
state=initial();
renderUI();
assert.equal(state.colonies.enabled,false);assert.equal(state.multiplayer,false);
assert.equal($('colonizationToggle').checked,false);
assert.equal($('colonyReadout').hidden,true);assert.equal($('colonyMenu').hidden,true);
assert.equal(Colonies.index,null);assert.equal(Colonies.loading,null);
state.colonies.beams=true;
assert.equal(Colonies.beamCandidate(object('sol')),false);
same(Colonies.layout(),[]);same(Colonies.arrived(object('sirius')),[]);same(state.colonies.seeds,[]);
fly('sirius');
same(state.colonies.seeds,[],'no seeds on an actual arrival while disabled');
at(1000);
$('colonizationToggle').onchange({target:{checked:true}});
same(state.colonies.seeds,[{id:'sol',p3:[0,0,0],u:1000}]);
assert.equal(state.multiplayer,false,'the switches are independent');
assert.equal($('colonyReadout').hidden,false);assert.equal($('colonyMenu').hidden,false);
assert.equal(Colonies.status(object('alpha')),0,'nothing spreads before opt-in');
at(1010);
$('colonizationToggle').onchange({target:{checked:false}});
assert.equal(Colonies.status(object('sol')),0);assert.equal($('colonyReadout').hidden,true);
at(1100);
state=restore(state);renderUI();
assert.equal($('colonizationToggle').checked,false);same(Colonies.arrived(object('alpha')),[]);
$('colonizationToggle').onchange({target:{checked:true}});
state=restore(state);renderUI();
assert.equal($('colonizationToggle').checked,true);
same(state.colonies.clock,[[0,0,true,0],[1000,1000,true,.1],[1010,1010,true,0],[1100,1100,true,.1]]);
assert.equal(state.colonies.seeds.length,1);
assert.equal(Colonies.status(object('alpha')),0,'a disabled interval covers no distance');
at(1140);assert.equal(Colonies.status(object('alpha')),1,'re-enabling resumes the wave');
console.log('PASS default off, explicit opt-in, independent control, no progress while disabled, and toggle persistence');

// Without the index the feature still founds, saves and marks colonies.
fresh();
assert.equal(Colonies.index,null);assert.equal(Colonies.stats(),null,'no invented count before the index arrives');
same(state.colonies.seeds,[{id:'sol',p3:[0,0,0],u:0}],'the expedition starts with the home colony');
assert.equal(Colonies.status(object('sol')),1);assert.equal(Colonies.status(object('alpha')),0);
const alphaDistance=Space.distance(object('sol'),object('alpha'));
at(alphaDistance/Colonies.speed-.01);assert.equal(Colonies.status(object('alpha')),0);
at(alphaDistance/Colonies.speed+.01);assert.equal(Colonies.status(object('alpha')),1,'the wave reaches Alpha Centauri at 0.1 c');
for(const id of ['bootes','cfa','ring','horizon'])assert.equal(Colonies.status(object(id),1e13),0,'regions are never settled: '+id);
Colonies.render();assert.equal($('colonyCount').textContent,'семян: 1');
console.log('PASS without the index: home seed, 0.1 c arrival and no fabricated totals');

// Wave clock against the independent horizon integral: at the speed of light it is the light path.
fresh();
const light=[[0,0,true,1]];
for(const u of [1e6,1e8,1e9,1.4e10,6e10])near(Colonies.covered(u,true,light),Cosmology.horizon(0)-Cosmology.horizon(u),2e-7,'comoving light path at '+u);
for(const u of [1e6,1e9,6e10])near(Colonies.covered(u,true),.1*Colonies.covered(u,true,light),1e-14,'a probe covers its speed times the light path at '+u);
for(const u of [3e6,2e9,5e10])near(Colonies.epoch(Colonies.covered(u,true,light),true,light),u,1e-9,'inverse clock at '+u);
near(Colonies.table().total,Cosmology.horizon(0),1e-7,'total future light path');
assert.equal(Colonies.epoch(Colonies.table().total*1.001,true,light),Infinity,'beyond the horizon is never reached');
assert.equal(Colonies.arrive(0,Colonies.table().total*Colonies.speed*1.001),Infinity);
assert.ok(Colonies.arrive(0,1e9)>1e10,'a receding group takes longer than d/v');
near(Colonies.arrive(5,4.2),5+42,1e-12,'bound neighbours take exactly d/v');
const frozen=[[0,0,false,1]];near(Colonies.covered(7e9,true,frozen),7e9,1e-12,'no expansion: the wave clock is the observer clock');near(Colonies.epoch(3e10,true,frozen),3e10,1e-12,'no expansion: no limit');
const mixed=[[0,0,true,1],[1e9,1e9,false,1],[3e9,1e9,true,1]];
near(Colonies.covered(5e9,true,mixed),Colonies.conformal(1e9)+2e9/Cosmology.scale(1e9)+Colonies.conformal(3e9)-Colonies.conformal(1e9),1e-12,'frozen interval keeps its scale');
for(const u of [5e8,2e9,2e10])near(Colonies.epoch(Colonies.covered(u,true,mixed),true,mixed),u,1e-9,'inverse over a toggled history at '+u);
// A history of speeds: every interval keeps its own, a pause covers nothing.
const paced=[[0,0,true,.1],[1e9,1e9,true,.5],[2e9,2e9,true,0],[3e9,3e9,true,.2]];
near(Colonies.covered(4e9,false,paced),1e8+5e8+2e8,1e-12,'ground between bound neighbours');
near(Colonies.covered(4e9,true,paced),.1*Colonies.conformal(1e9)+.5*(Colonies.conformal(2e9)-Colonies.conformal(1e9))+.2*(Colonies.conformal(4e9)-Colonies.conformal(3e9)),1e-12,'comoving ground');
near(Colonies.epoch(3.5e8,false,paced),1.5e9,1e-12,'reached in the fast interval');near(Colonies.epoch(6.5e8,false,paced),3.25e9,1e-12,'the pause delays everything beyond it');
for(const u of [4e8,1.7e9,3.6e9,2e10])for(const far of [false,true])near(Colonies.epoch(Colonies.covered(u,far,paced),far,paced),u,1e-9,'inverse over a speed history at '+u);
assert.equal(Colonies.epoch(1,false,[[0,0,true,0]]),Infinity,'a stopped wave never arrives');assert.equal(Colonies.arrive(3,0,paced),3,'zero distance is the departure epoch');
// The live clock records a change of the expansion setting once.
fresh(2e9);state.expansion=false;Cosmology.sync(state);Colonies.sync();same(state.colonies.clock,[[0,0,true,.1],[2e9,2e9,false,.1]]);
at(3e9);Colonies.sync();assert.equal(state.colonies.clock.length,2,'a steady setting adds no segments');
state.expansion=true;Cosmology.sync(state);Colonies.sync();same(state.colonies.clock.at(-1),[3e9,2e9,true,.1]);
at(4e9);for(let n=0;n<5;n++)Colonies.sync();assert.equal(state.colonies.clock.length,3);
// And a change of the speed, from that moment on.
state.colonies.speed=.3;for(let n=0;n<3;n++)Colonies.sync();same(state.colonies.clock.at(-1),[4e9,3e9,true,.3]);assert.equal(state.colonies.clock.length,4);
state.colonies.speed=.1;Colonies.sync();same(state.colonies.clock.at(-1),[3e9,2e9,true,.1],'a change undone at the same instant leaves no segment');
fresh();state.colonies.speed=.5;Colonies.sync();same(state.colonies.clock,[[0,0,true,.5]],'a speed chosen before the start holds from the start');
fresh();at(20);assert.equal(Colonies.status(object('alpha')),0);state.colonies.speed=.5;Colonies.sync();
const alphaFast=20+(alphaDistance-2)/.5;assert.ok(alphaFast<alphaDistance/.1&&alphaFast>alphaDistance/.5,'neither the old nor the new speed alone');
at(alphaFast-.01);assert.equal(Colonies.status(object('alpha')),0,'the ground already covered is kept, not rescaled');at(alphaFast+.01);assert.equal(Colonies.status(object('alpha')),1,'the rest is covered at the new speed');
state.colonies.speed=0;Colonies.sync();at(1e6);assert.equal(Colonies.status(object('sirius')),0,'a stopped wave waits');state.colonies.speed=.1;Colonies.sync();
at(1e6+(Space.distance(object('sol'),object('sirius'))-alphaDistance-.005)/.1+.01);assert.equal(Colonies.status(object('sirius')),1,'and goes on from where it stood');
console.log('PASS wave clock: horizon integral, inverse, frozen and toggled expansion, speed history');

// The real index.
Colonies.adopt(JSON.parse(COLONY_INDEX_JSON));
const index=Colonies.index;
assert.equal(index.n,COLONY_INDEX_BOOT.count);assert.equal(index.kind.length,index.n);
same(index.kinds,['home','star','pulsar','blackhole','nebula','cluster','galaxy','quasar','structure']);
assert.ok(!/void|wall|ring|arc|horizon/.test(index.kinds.join()),'regions are not settleable');
assert.ok(COLONY_BUILDER.includes(JSON.stringify(index.kinds).replace(/"/g,"'").replace(/,/g,', ')),'builder and runtime agree on kind codes');
const kindTotals=new Array(index.kinds.length).fill(0);for(const k of index.kind)kindTotals[k]++;
index.kinds.forEach((k,i)=>assert.equal(kindTotals[i],index.counts[k]||0,'kind total '+k));
assert.ok(index.reachable<index.n&&index.reachable>index.n*.9,'only objects inside the initial light horizon count towards the share');
for(const id of ['sol','alpha','sirius','andromeda','virgo','coma','3c273'])assert.ok(Colonies.lookup(object(id).p3)>=0,'indexed: '+id);
assert.equal(Colonies.lookup(object('laniakea').p3),-1,'a basin full of catalogued galaxies does not stand for them');
assert.equal(Colonies.countable(object('laniakea')),false);
assert.equal(Colonies.lookup(object('shapley').p3),-1);
assert.equal(index.kinds[index.kind[Colonies.lookup(object('huge-lqg').p3)]],'structure','a structure with nothing smaller inside is kept');assert.equal(Colonies.countable(object('huge-lqg')),true);
assert.ok(index.counts.structure>0&&index.counts.structure<16744,'only standalone filaments and superclusters are counted');
console.log('PASS index: '+index.n+' settleable objects, kind totals, light-horizon share and the structure rule');

// Counts over cosmic time with the Sun alone.
fresh();
let s=Colonies.stats();assert.equal(s.ours,1);assert.equal(s.linked,1);assert.equal(s.mutants,0);assert.equal(s.reachable,index.reachable);
let previous=1;
for(const u of [50,1e3,3e4,1e6,1e8,1e9,1.4e10,1e11,1e13]){
 at(u);s=Colonies.stats();
 assert.ok(s.ours>=previous,'settlement never shrinks at '+u);previous=s.ours;
 assert.equal(s.byKind.reduce((a,b)=>a+b,0),s.ours);assert.ok(s.ours<=s.final&&s.final<=s.reachable);assert.ok(s.linked<=s.ours);
 if(u<=1e9)assert.equal(s.linked,s.ours,'every nearby colony still hears the ship at '+u);
}
assert.equal(s.ours,s.final,'the forecast is the count at the deadline');
assert.ok(s.linked<s.ours,'expansion cuts distant colonies off from the ship');
assert.ok(s.final<s.reachable,'one seed cannot reach everything light could');
const sunOnly=s.final;
// Structures left out of the count are still marked once the wave reaches their own catalogue point.
for(const id of ['attractor','laniakea','quipu','shapley','hercules-supercluster']){const o=object(id),reached=Colonies.arrive(0,Math.hypot(...o.p3));
 assert.equal(Colonies.lookup(o.p3),-1,'not counted: '+id);assert.ok(reached<1e13,'within the wave limit: '+id);
 assert.equal(Colonies.status(o,reached*(1-1e-9)),0,'unmarked before the wave: '+id);assert.equal(Colonies.status(o,reached*(1+1e-9)),1,'marked when the wave arrives: '+id);}
for(const id of ['boss-wall','hyperion'])assert.equal(Colonies.status(object(id),1e13),0,'beyond the limit of the home wave: '+id);
const structureCode=index.kinds.indexOf('structure'),countedStructures=Colonies.stats().byKind[structureCode];assert.ok(countedStructures>0&&countedStructures<=index.counts.structure,'the count holds standalone structures only');
at(1e15);assert.equal(Colonies.stats().ours,sunOnly,'nothing is settled after the stars fade');
fresh(0,false);at(1e12);s=Colonies.stats();assert.equal(s.linked,s.ours,'without expansion every colony stays in contact');assert.equal(s.ours,index.n,'and the wave reaches the whole catalogue');
// Speed: epochs against d/v and the independent horizon integral; light speed reaches everything light can.
fresh();state.colonies.speed=.25;let quick=Colonies.sync();
for(let i=1;i<index.n;i+=1501){const r=Math.hypot(index.positions[3*i],index.positions[3*i+1],index.positions[3*i+2]),t=quick.T[i];
 if(r<Colonies.localLimit)near(t,r/.25,1e-12,'bound object at a quarter of c '+i);
 else if(t<Infinity)near(Cosmology.horizon(0)-Cosmology.horizon(t),r/.25,1e-6,'comoving object at a quarter of c '+i);
 else assert.ok(r>.25*Colonies.table().total*(1-1e-9),'unreachable only beyond the limit '+i);}
assert.ok(Colonies.stats().final>sunOnly,'faster probes reach more');
fresh();state.colonies.speed=1;assert.equal(Colonies.stats().final,index.reachable,'at light speed the forecast is everything inside the light horizon');
fresh();state.colonies.speed=0;Colonies.sync();at(1e9);s=Colonies.stats();assert.equal(s.ours,1);assert.equal(s.final,1,'a stopped wave promises nothing');
console.log('PASS counts: monotone growth, per-kind sums, forecast, contact horizon and the stellar deadline');

// Arrival epochs against a brute-force minimum over seeds; a new seed is added incrementally.
fresh();
const bruteForce=i=>{let best=Infinity;const c=state.colonies;for(const q of c.seeds){const d=Math.hypot(index.positions[3*i]-q.p3[0],index.positions[3*i+1]-q.p3[1],index.positions[3*i+2]-q.p3[2]),t=d<1e-6*(1+Math.hypot(...q.p3))?q.u:Colonies.arrive(q.u,d);if(t<best)best=t;}return best<=Colonies.deadline?best:Infinity;};
const compare=label=>{const d=Colonies.sync();for(let i=0;i<index.n;i+=97){const expected=bruteForce(i);if(expected===Infinity)assert.equal(d.T[i],Infinity,label+' unreachable '+i);else near(d.T[i],expected,1e-12,label+' epoch '+i);}};
compare('sun');
at(4e8);state.colonies.seeds.push({id:'coma',p3:[...object('coma').p3],u:4e8});compare('coma added');
at(2e9);state.colonies.seeds.push({id:'boss-wall',p3:[...object('boss-wall').p3],u:2e9});compare('far wall added');
const incremental=Array.from(Colonies.sync().T);Colonies.derived=null;same(Array.from(Colonies.sync().T),incremental,'incremental seeds equal a full rebuild');
// The same with a history of speeds; epochs already passed do not move.
state.colonies.speed=.4;compare('faster from two billion years');
const kept=Colonies.sync().T;for(let i=0;i<index.n;i+=53)if(incremental[i]<=2e9)near(kept[i],incremental[i],1e-12,'a later speed does not rewrite the past '+i);else if(incremental[i]<Infinity)assert.ok(kept[i]>2e9&&kept[i]<incremental[i],'what was still ahead comes sooner '+i);
at(5e9);state.colonies.speed=.05;state.colonies.seeds.push({id:'virgo',p3:[...object('virgo').p3],u:5e9});compare('slower from five billion years');
assert.ok(Colonies.stats().final>sunOnly,'a seed beyond the home wave raises the forecast');
for(const id of ['alpha','andromeda','virgo','3c273']){const o=object(id),i=Colonies.lookup(o.p3);assert.equal(Colonies.times(o).t,Colonies.sync().T[i],'map mark and counter share one epoch: '+id);}
console.log('PASS settlement epochs equal brute force; incremental seeds equal a rebuild');

// Real arrivals found colonies; the autopilot, saves and rollback keep them.
fresh();fly('sirius');
assert.equal(state.current,'sirius');same(state.colonies.seeds.map(q=>q.id),['sol','sirius']);
const sirius=state.colonies.seeds[1];near(sirius.u,state.universeElapsed,1e-12,'founded at the arrival epoch');same(sirius.p3,object('sirius').p3);
assert.ok(state.journal.some(e=>e.text.startsWith('Колония основана: ')&&e.text.includes(object('sirius').name)));
assert.equal(Colonies.status(object('sirius')),1);
const saved=JSON.parse(JSON.stringify(state));state=restore(saved);Colonies.derived=null;
same(state.colonies,saved.colonies,'save and reload keep seeds, clock and options');
at(state.universeElapsed+200);const departed=state.universeElapsed,countAt=u=>{const T=Colonies.sync().T;let n=0;for(let i=0;i<T.length;i++)if(T[i]<=u)n++;return n;},atDeparture=countAt(departed);
fly('alpha');same(state.colonies.seeds.map(q=>q.id),['sol','sirius'],'an already settled star gets no second seed');
const gainedInFlight=countAt(state.universeElapsed)-atDeparture;assert.ok(gainedInFlight>0,'the wave keeps spreading during a flight');
assert.ok(state.journal.some(e=>e.text==='За время перелёта заселено объектов: '+fmt(gainedInFlight,0)+'.'),'the journal reports what was settled meanwhile');
fresh();state.colonies.auto=false;fly('sirius');same(state.colonies.seeds.map(q=>q.id),['sol'],'automatic founding can be switched off');
assert.equal(Colonies.here().id,'sirius');assert.ok(Colonies.dialogHTML().includes('data-colony-action="plant"'));
Colonies.plant([Colonies.here()]);same(state.colonies.seeds.map(q=>q.id),['sol','sirius'],'manual founding');assert.ok(!Colonies.dialogHTML().includes('data-colony-action="plant"'));
// A destination that is not a star seeds both its parking star and itself.
fresh();fly('andromeda');assert.ok(state.colonies.seeds.some(q=>q.id===state.current),'the parking star is the seed');assert.equal(Colonies.status(object('andromeda')),1,'and the galaxy at its position is settled with it');
fresh();same(Colonies.arrived(object('sirius'),object('andromeda')).map(o=>o.id),['sirius','andromeda'],'a distant destination of its own is seeded too');assert.equal(Colonies.arrived(object('sirius'),object('bootes')).length,0,'a void is not a place to settle');
// A stop at a structure outside the count still founds a seed there; the structure itself is marked, not counted.
fresh(1e3);const structuresBefore=Colonies.stats().byKind[structureCode];assert.equal(Colonies.status(object('shapley')),0);
same(Colonies.arrived(object('shapley')).map(o=>o.id),['shapley']);assert.equal(Colonies.status(object('shapley')),1,'settled at the founding instant');
assert.equal(Colonies.stats().byKind[structureCode],structuresBefore,'but not counted');assert.equal(Colonies.arrived(object('shapley')).length,0,'and not founded twice');
at(2e9);assert.ok(Colonies.stats().final>sunOnly,'its wave settles what the home wave cannot');
// Cancelling a flight returns to the departure snapshot, colonies included.
fresh();fly('sirius');const beforeLeg=JSON.stringify(state.colonies);state.selected='alpha';launch();paused=false;Simulation.tick(.5);state.colonies.seeds.push({id:'x',p3:[1,1,1],u:state.universeElapsed});FlightHistory.cancel();
assert.equal(JSON.stringify(state.colonies),beforeLeg,'rollback restores the colonies of the departure');
// Older saves start disabled. Only pre-existing colony records are retained.
fresh(5e4);state.visited=['sol','sirius','andromeda'];const legacy=JSON.parse(JSON.stringify(state));delete legacy.colonies;state=restore(legacy);
assert.equal(state.colonies.enabled,false);same(state.colonies.seeds,[]);
same(state.colonies.clock,[[0,0,true,0]]);assert.equal(state.colonies.speed,.1);
Colonies.setEnabled(true);same(state.colonies.seeds,[{id:'sol',p3:[0,0,0],u:5e4}]);
const offLegacy={...legacy,expansion:false,cosmicTime:2e4};state=restore(offLegacy);
same(state.colonies.clock,[[0,0,true,0]],'restoring a paused wave keeps its clock unchanged');
Colonies.setEnabled(true);same(state.colonies.clock,[[0,0,true,0],[2e4,2e4,false,0],[5e4,2e4,false,.1]]);
// A save from before the speed and opt-in settings keeps its earlier epochs.
state=restore({...legacy,cosmicTime:3e4,expansion:false,colonies:{version:1,auto:true,beams:false,mutation:false,mutationRate:.001,aggression:.2,seeds:[{id:'sol',p3:[0,0,0],u:0}],clock:[[0,0,true],[3e4,3e4,false]]}});
assert.equal(state.colonies.enabled,false);
assert.equal(state.colonies.speed,.1);same(state.colonies.clock,[[0,0,true,.1],[3e4,3e4,false,.1],[5e4,3e4,false,0]]);
Colonies.setEnabled(true);assert.equal(Colonies.status(object('alpha')),1);
same(state.colonies.clock,[[0,0,true,.1],[3e4,3e4,false,.1]]);
// Damaged colony data is repaired, never trusted.
state=restore({...legacy,colonies:{version:1,enabled:1,auto:'no',speed:7,beams:1,mutationRate:9,aggression:-3,seeds:[{id:'sol',p3:[0,0,0],u:0},{id:'sol',p3:[0,0,0],u:5},{id:7,p3:[0,0,0],u:1},{id:'bad',p3:[0,NaN,0],u:1},{id:'late',p3:[1,2,3],u:-4},{id:'ok',p3:[1,2,3],u:9}],clock:[[4,4,true]]}});
same(state.colonies,{version:1,enabled:false,auto:true,speed:1,beams:false,mutation:false,mutationRate:.05,aggression:0,seeds:[{id:'sol',p3:[0,0,0],u:0},{id:'ok',p3:[1,2,3],u:9}],clock:[[0,0,true,0]]});
state=restore({...legacy,colonies:{version:1,enabled:true,speed:'fast',seeds:[],clock:[[0,0,true,-2],[5,5,true,'x']]}});assert.equal(state.colonies.speed,.1);same(state.colonies.clock,[[0,0,true,0],[5,5,true,.1]],'speeds in the clock are clamped');
console.log('PASS arrivals found colonies once; saves, legacy migration, repair and rollback');

// Destroyed stars are not counted or marked.
fresh(1e3);const before=Colonies.stats().ours;assert.equal(Colonies.status(object('alpha')),1);
state.destroyed.push('alpha');assert.equal(Colonies.stats().ours,before-1);
Colonies.draw();
console.log('PASS a destroyed star leaves the count');

// Mutation: off by default, deterministic, bounded by luck, never the Sun.
fresh(3e4);assert.equal(state.colonies.mutation,false);assert.equal(Colonies.sync().mutants,null);
const clean=Colonies.stats();
state.colonies.mutation=true;let d=Colonies.sync();assert.ok(d.mutants.origins.length>50,'default rate gives origins in the full catalogue');
assert.equal(Colonies.stats().pending,true);assert.equal(Colonies.stats().mutants,0,'no partial mutation is shown');
for(let n=0;n<1e5&&!Colonies.mutate(0);n++);assert.equal(d.mutants.done,true,'chunked calculation finishes');
const chunked=Array.from(d.M);Colonies.derived=null;d=Colonies.sync();assert.equal(Colonies.mutate(),true);same(Array.from(d.M),chunked,'chunked and single-pass results agree');
s=Colonies.stats();assert.equal(s.pending,false);assert.ok(s.mutants>0&&s.lost>0);assert.equal(s.ours+s.lost,clean.ours,'every lost colony was ours');assert.ok(s.final<clean.final);
assert.equal(d.M[Colonies.lookup([0,0,0])],Infinity,'the Sun never mutates');assert.equal(Colonies.status(object('sol')),1);
const origins=d.mutants.origins,c=state.colonies;
for(const k of origins)assert.ok(d.M[k]<=d.T[k],'an origin is a mutant from its own settlement');
const mutantEpoch=i=>{let best=Infinity;for(const k of origins){if(k!==i&&!(index.resistance[i]<c.aggression*index.luck[k]))continue;const r=Math.hypot(index.positions[3*i]-index.positions[3*k],index.positions[3*i+1]-index.positions[3*k+1],index.positions[3*i+2]-index.positions[3*k+2]),t=k===i?d.T[k]:Colonies.arrive(d.T[k],r);if(t<best)best=t;}return best<=Colonies.deadline?best:Infinity;};
for(let i=1;i<index.n;i+=211){const expected=mutantEpoch(i);if(expected===Infinity)assert.equal(d.M[i],Infinity);else near(d.M[i],expected,1e-12,'mutant epoch '+i);}
const originSet=new Set(origins);let weakest=0;for(let i=0;i<index.n;i++)if(d.M[i]<Infinity&&!originSet.has(i))weakest=Math.max(weakest,index.resistance[i]);
assert.ok(weakest<c.aggression,'no object above the luck range is ever taken');
const lostAtDefault=s.lost;c.aggression=.6;d=Colonies.sync();Colonies.mutate();assert.ok(Colonies.stats().lost>lostAtDefault,'more luck, more losses');
c.aggression=0;d=Colonies.sync();assert.equal(d.mutants,null);assert.equal(Colonies.stats().mutants,0);
c.aggression=.2;c.mutationRate=0;d=Colonies.sync();assert.equal(Colonies.stats().mutants,0);
c.mutationRate=.001;d=Colonies.sync();Colonies.mutate();const mutant=d.mutants.origins.find(k=>d.T[k]<=state.universeElapsed&&index.kind[k]===1);
const fake={id:'colony-test-mutant',kind:'star',name:'m',p3:[index.positions[3*mutant],index.positions[3*mutant+1],index.positions[3*mutant+2]]};
assert.equal(Colonies.status(fake),2,'a mutated star is marked as such');assert.notEqual(Colonies.ink(2),Colonies.ink(1));
assert.equal(Colonies.plant([fake]).length,0,'a mutated star cannot be re-seeded');
// An object outside the index (a filament left out of the count) resists with the roll of its own coordinates.
const rollOf=p3=>{const f=new Float32Array(p3),bits=new Uint32Array(f.buffer);return Math.fround(Colonies.roll((bits[0]^Math.imul(bits[1],0x9e3779b1)^Math.imul(bits[2],0x85ebca77))>>>0,0x03707344));};
for(const i of [1,777,99999,index.n-1])assert.equal(rollOf(index.positions.subarray(3*i,3*i+3)),index.resistance[i],'one rule of resistance for every object');
let takenOutside=0,sparedOutside=0;
for(const k of d.mutants.origins.slice(0,120)){const p3=[index.positions[3*k]+.25,index.positions[3*k+1],index.positions[3*k+2]],outside={id:'colony-test-outside-'+k,kind:'structure',name:'f',p3};
 if(Colonies.lookup(p3)>=0)continue;
 const resistance=rollOf(p3);let expected=Infinity;
 for(const q of d.mutants.origins){if(!(resistance<c.aggression*index.luck[q]))continue;const t=Colonies.arrive(d.T[q],Math.hypot(p3[0]-index.positions[3*q],p3[1]-index.positions[3*q+1],p3[2]-index.positions[3*q+2]));if(t<expected)expected=t;}
 if(expected>Colonies.deadline)expected=Infinity;
 const e=Colonies.times(outside);if(expected===Infinity){assert.equal(e.m,Infinity);sparedOutside++;}else{near(e.m,expected,1e-12,'mutant epoch outside the index '+k);takenOutside++;assert.equal(Colonies.status(outside,expected*(1+1e-9)+1),2);}}
assert.ok(takenOutside>0&&sparedOutside>0,'some unindexed neighbours of mutants fall, the lucky ones do not');
console.log('PASS mutation: off by default, deterministic, chunked, brute-force epochs, luck bound, immune Sun');

// Beam braking at a colony.
const lightShip=()=>{state.flightSetup=FlightSetup.defaults(state);MissionPlanner.cache.clear();};
fresh(200);lightShip();state.selected='alpha';
const ordinary=MissionPlanner.preview();assert.ok(ordinary.valid);assert.notEqual(ordinary.brake.kind,'beam','colony collectors are off by default');
const ordinaryJSON=JSON.stringify(ordinary);
state.colonies.beams=true;MissionPlanner.cache.clear();
const beamed=MissionPlanner.preview();assert.ok(beamed.valid);assert.equal(beamed.brake.kind,'beam');assert.equal(beamed.arrival,null,'a beam stop is a full stop, not a capture orbit');
assert.ok(beamed.proper<ordinary.proper/5,'no braking fuel or gas: a much shorter flight on board');
near(beamed.arrivalFuelKg,beamed.initialFuelKg,1e-12,'light out, light in: the tank is untouched');
const b=beamed.brake.plan,g=b.a;near(g,state.flightSetup.maxBrakingG*9.80665,1e-12,'braking at the chosen limit');
near(b.proper,Rocket.c*b.eta0/(g*Rocket.year),1e-12,'proper time of a constant deceleration');near(b.distance,Rocket.c**2*(Math.cosh(b.eta0)-1)/(g*LY),1e-12,'stopping distance');near(b.earth,Rocket.c*Math.sinh(b.eta0)/(g*Rocket.year),1e-12,'observer time');
near(Math.tanh(b.eta0),beamed.coast.beta,1e-12,'braking starts at the coast speed');
const end=MissionPlanner.stageSample(beamed,2,b.proper);assert.equal(end.beta,0);near(end.distance,b.distance,1e-12,'sample reaches the stop');assert.equal(end.mass,b.massKg);
const middle=MissionPlanner.stageSample(beamed,2,b.proper/2);near(middle.eta,b.eta0/2,1e-12,'rapidity falls linearly in proper time');
near(beamed.accelerationEnd.comoving+beamed.coast.distance+beamed.brake.comoving,beamed.distance,1e-9,'stages cover the whole route');
const fuel=state.matter;fly('alpha');assert.equal(state.current,'alpha');assert.equal(state.beta,0);assert.equal(state.orbit,null);near(state.matter,fuel,1e-9,'fuel after the real flight');
// Not settled in time: the ordinary plan, bit for bit.
fresh(0);lightShip();state.colonies.beams=true;state.selected='alpha';assert.equal(JSON.stringify(MissionPlanner.preview()),JSON.stringify((()=>{state.colonies.beams=false;MissionPlanner.cache.clear();return MissionPlanner.preview();})()),'an unsettled destination is planned as before');
fresh(200);lightShip();state.selected='alpha';assert.equal(JSON.stringify(MissionPlanner.preview()),ordinaryJSON,'the switched-off option leaves plans untouched');
// The wave must have arrived before the first braking photons leave.
fresh(alphaDistance/Colonies.speed-1.5);lightShip();state.colonies.beams=true;state.selected='alpha';
const justBefore=MissionPlanner.preview();assert.notEqual(justBefore.brake.kind,'beam','the colony must exist when its first braking light leaves');
at(alphaDistance/Colonies.speed-.01);MissionPlanner.cache.clear();assert.equal(MissionPlanner.preview().brake.kind,'beam','a colony founded during the flight can still catch the ship');
// Engine-only ships lose fuel on a beam stop and are faster on gas: the autopilot keeps the shorter plan.
fresh(1e8);lightShip();state.colonies.beams=true;state.selected='andromeda';
const far=MissionPlanner.preview();state.colonies.beams=false;MissionPlanner.cache.clear();const farOrdinary=MissionPlanner.preview();
assert.ok(far.valid&&farOrdinary.valid);assert.ok(far.proper<=farOrdinary.proper*(1+1e-12),'never slower than the ordinary plan');
// A weak or absent beam cannot be assumed.
fresh(200);lightShip();
const source=ColonyBeam.source(object('alpha'),state.flightSetup);assert.ok(source.power>0);
ShipPhysics.run(state.flightSetup,()=>{
 assert.equal(ColonyBeam.stopping(source,state.flightSetup,2,.9,0,0,false,true).valid,true);
 assert.equal(ColonyBeam.stopping({...source,power:1},state.flightSetup,2,.9,0,0,false,true).valid,false,'the beam must supply the braking force');
 assert.equal(ColonyBeam.stopping(source,state.flightSetup,1.2,.9,.5,0,false,true).valid,false,'a beam does not refill the tank');
 const cosmic=ColonyBeam.stopping(source,state.flightSetup,2,.999999,0,1e9,true,true),flat=ColonyBeam.stopping(source,state.flightSetup,2,.999999,0,1e9,true,false);
 near(flat.comoving,flat.distance/Cosmology.scale(1e9),1e-12,'frozen expansion divides by the scale');assert.ok(cosmic.comoving<flat.comoving&&cosmic.comoving>flat.comoving*.99,'expansion during braking shortens the comoving path slightly');
});
// A mutated destination does not help.
fresh(3e4);lightShip();state.colonies.beams=true;state.colonies.mutation=true;d=Colonies.sync();Colonies.mutate();
assert.equal(Colonies.beamCandidate(fake),true);assert.equal(Colonies.beamReady(fake,0,0),false,'mutants do not brake our ship');
// Save and reload in the middle of beam braking.
fresh(200);lightShip();state.colonies.beams=true;state.selected='sirius';const leg=MissionPlanner.preview();assert.equal(leg.brake.kind,'beam');launch();paused=false;
for(let n=0;state.flight&&state.phase!=='brake'&&n<4e5;n++)Simulation.tick(leg.proper/300);assert.equal(state.phase,'brake');Simulation.tick(leg.brake.proper/3);
const midFlight=JSON.parse(JSON.stringify(state));for(let n=0;state.flight&&n<4e5;n++)Simulation.tick(leg.proper/300);const direct=[state.current,state.proper,state.earth,state.matter];
state=restore(midFlight);Cosmology.sync(state);Colonies.derived=null;paused=false;for(let n=0;state.flight&&n<4e5;n++)Simulation.tick(leg.proper/300);
assert.equal(state.current,'sirius');near(state.proper,direct[1],1e-9,'reloaded braking ends at the same ship time');near(state.earth,direct[2],1e-9,'and observer time');assert.equal(state.matter,direct[3]);
console.log('PASS beam braking: constant deceleration, untouched tank, timing, weak beam, mutants, autopilot choice, reload');

// Counter, map marks and dialog.
fresh(100);paused=true;resize();width=1440;height=1000;cam={x:0,y:0,span:24};MapLabels.begin();drawObjects();
const marked=hitObjects.filter(h=>Colonies.status(h.o)===1).map(h=>h.o.id);assert.ok(marked.includes('sol')&&marked.includes('alpha'));
const beyond=hitObjects.filter(h=>Space.distance(h.o,object('sol'))>10.5&&Colonies.settleable(h.o));assert.ok(beyond.length>0&&beyond.every(h=>Colonies.status(h.o)===0),'stars beyond the wave are unmarked');
const frame=JSON.stringify(state);Colonies.draw();assert.equal(JSON.stringify(state),frame,'drawing cannot change the expedition');
same(Colonies.marks.filter(m=>!m.contour).map(m=>m.o.id).sort(),[...marked].sort(),'every settled glyph on screen gets one ring');assert.ok(Colonies.marks.every(m=>m.status===1));
// Objects drawn as contours are marked at their catalogue point.
fresh(8e9);cam={x:0,y:0,span:3e8};MapLabels.begin();drawGalaxyBackground();RegionMap.draw();drawObjects();Colonies.draw();
const contourMarks=Colonies.marks.filter(m=>m.contour);assert.ok(RegionMap.hits.some(h=>h.o.id==='virgo'),'Virgo is drawn as a region here');
// A structure outside the count is ringed too once the wave is there, and the same structure is bare before.
const drawnStructures=[...RegionMap.hits,...MapLabels.contours].map(h=>h.o||h.object).filter(o=>o&&o.kind==='structure'&&Colonies.lookup(o.p3)<0&&Colonies.status(o)===1);
assert.ok(drawnStructures.length>0,'an uncounted structure is on screen');for(const o of drawnStructures){const p=screen(o);if(p.x>=0&&p.x<=width&&p.y>=0&&p.y<=height)assert.ok(Colonies.marks.some(m=>m.o===o&&m.status===1),'ringed: '+o.id);}
assert.ok(contourMarks.some(m=>m.o.id==='virgo'),'a settled cluster drawn as a contour is marked');assert.equal(new Set(Colonies.marks.map(m=>m.o.id)).size,Colonies.marks.length,'one mark per object');
for(const m of Colonies.marks)assert.equal(Colonies.status(m.o),m.status);
fresh(100);cam={x:0,y:0,span:24};MapLabels.begin();drawObjects();
renderUI();assert.equal($('colonyReadout').hidden,false);assert.equal($('colonyCount').textContent,fmt(Colonies.stats().ours,0));assert.equal($('colonyShare').textContent,Colonies.percent(Colonies.stats().ours,index.reachable));
state.tutorialStep='zoom';renderUI();assert.equal($('colonyReadout').hidden,true,'the tutorial keeps its own screen');state.tutorialStep=null;
assert.equal(Colonies.percent(1,index.reachable),'0,0004 %');assert.equal(Colonies.percent(1,0),'—');
Colonies.show();const html=$('dialogContent').innerHTML;
for(const text of ['Заселено объектов','На связи с кораблём','Прогноз к угасанию звёзд','До угасания звёзд','100 трлн лет','Звёзды','Галактики','data-colony="auto"','data-colony="speed"','со скоростью 0,1 c','data-colony="beams"','data-colony="mutation"'])assert.ok(html.includes(text),'dialog: '+text);
// The speed setting: clamped, recorded in the clock and the journal, plans discarded.
MissionPlanner.cache.set('stale',1);$('dialogContent').onchange({target:{dataset:{colony:'speed'},value:'0.5'}});assert.equal(state.colonies.speed,.5);same(state.colonies.clock.at(-1),[100,100,true,.5]);
assert.ok(!MissionPlanner.cache.has('stale'));assert.ok(state.journal.some(e=>e.text==='Скорость волны колоний: 0,5 c.'));assert.ok($('dialogContent').innerHTML.includes('со скоростью 0,5 c'));
const journalLength=state.journal.length;for(const value of ['','abc','0.5'])$('dialogContent').onchange({target:{dataset:{colony:'speed'},value}});assert.equal(state.colonies.speed,.5,'no number, no change');assert.equal(state.journal.length,journalLength);
$('dialogContent').onchange({target:{dataset:{colony:'speed'},value:'7'}});assert.equal(state.colonies.speed,1);$('dialogContent').onchange({target:{dataset:{colony:'speed'},value:'-3'}});assert.equal(state.colonies.speed,0);
$('dialogContent').onchange({target:{dataset:{colony:'speed'},value:'0.1'}});same(state.colonies.clock,[[0,0,true,.1]].concat(state.colonies.clock.slice(1)));assert.equal(state.colonies.clock.at(-1)[3],.1);
$('dialogContent').onchange({target:{dataset:{colony:'mutation'},checked:true}});assert.equal(state.colonies.mutation,true);
$('dialogContent').onchange({target:{dataset:{colony:'mutationRate'},value:'0.5'}});assert.equal(state.colonies.mutationRate,.005);
$('dialogContent').onchange({target:{dataset:{colony:'aggression'},value:'7'}});assert.equal(state.colonies.aggression,1);
MissionPlanner.cache.set('stale',1);MissionPlanner.fuelLimitCache.set('stale',1);$('dialogContent').onchange({target:{dataset:{colony:'beams'},checked:true}});assert.equal(state.colonies.beams,true);assert.ok(!MissionPlanner.cache.has('stale')&&!MissionPlanner.fuelLimitCache.has('stale'),'switching collectors discards cached plans');
$('dialogContent').onchange({target:{dataset:{}}});
assert.ok($('dialogContent').innerHTML.includes('Мутировавших колоний'));
console.log('PASS counter, tutorial hiding, map marks and the options dialog');
})();
`);
// The committed index is exactly what the builder produces from the installed catalogue.
const check = spawnSync(process.execPath, ['data-tools/build-colony-index.mjs', '--check'], {encoding: 'utf8'});
if (check.status !== 0) throw Error('colony index is stale: ' + check.stdout + check.stderr);
console.log('PASS the colony index is reproducible: ' + check.stdout.trim().split(';')[0]);
