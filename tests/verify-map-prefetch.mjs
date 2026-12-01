import fs from 'node:fs';
const harness = fs.readFileSync('tests/verify-map.mjs', 'utf8').split('\nrun(`')[0] + '\nexport {context,run};';
const {context, run} = await import('data:text/javascript,' + encodeURIComponent(harness) + '#map-prefetch');
context.AbortController = AbortController;
const text = file => fs.readFileSync('dist/' + file, 'utf8');

// The view the camera will show next.
run(`{
  const E=ExtendedCatalog,reset=()=>{E.motion=E.predicted=null;};
  width=1440;height=1000;cameraGoal={x:7,y:8,span:9};cam={x:0,y:0,span:1440};reset();
  assert.equal(typeof fetch,'undefined');assert.equal(E.lookahead(900),null,'nothing is fetched ahead without a loader');
  globalThis.fetch=()=>Promise.reject(Error('unexpected'));cameraGoal=null;
  assert.equal(E.lookahead(1000),null,'the first sample has no motion yet');
  assert.equal(E.lookahead(1200),null,'a resting camera needs nothing beyond its own view');
  cam={x:4,y:0,span:1440};assert.equal(E.lookahead(1400),null,'a drift below eight pixels is rest');
  // A drag of 100 px in 200 ms continues for the next half second.
  cam={x:104,y:0,span:1440};
  const drag=E.lookahead(1600);assert.ok(Math.abs(drag.x-354)<1e-9&&drag.y===0&&drag.span===1440,'a drag is extrapolated by 500 ms');assert.equal(drag.goal,undefined);
  assert.equal(E.lookahead(1650),drag,'samples closer than 100 ms reuse the prediction');
  cam={x:1204,y:0,span:1440};
  const fast=E.lookahead(1800);assert.ok(Math.abs(fast.x-(1204+.6*1440))<1e-6,'the shift is capped at 0.6 of the view');
  cam={x:9204,y:0,span:1440};assert.equal(E.lookahead(2000),null,'an instant jump across the view is not a velocity');
  cam={x:9304,y:0,span:1440*4.5};assert.equal(E.lookahead(2200),null,'nor is an instant change of scale');
  // A change of scale is never extrapolated: tiles belong to a level of detail.
  reset();cam={x:0,y:0,span:1000};E.lookahead(3000);cam={x:50,y:0,span:1100};
  assert.equal(E.lookahead(3200),null,'wheel zoom loads the present view only');
  cam={x:150,y:0,span:1100};assert.ok(E.lookahead(3400),'a drag at the new scale is followed again');
  cam={x:250,y:0,span:1100};E.lookahead(3600);
  cam={x:0,y:0,span:2200};assert.equal(E.lookahead(4300),null,'an old sample is not a velocity');
  // An animated move names its destination and forgets the drag.
  cameraGoal={x:7,y:8,span:9};
  assert.deepEqual(E.lookahead(4400),{x:7,y:8,span:9,goal:true});assert.equal(E.motion,null);
  cameraGoal={x:NaN,y:0,span:9};reset();assert.equal(E.lookahead(4500),null,'a broken destination is ignored');
  cameraGoal={x:7,y:8,span:9};globalThis.navigator={connection:{saveData:true}};
  try{assert.equal(E.lookahead(4600),null,'data saver loads only the present view');}finally{delete globalThis.navigator;}
  cameraGoal=null;reset();
  // A new animated move is served without waiting for the interval.
  E.going=false;assert.equal(E.departing(),false);cameraGoal={x:0,y:0,span:1};assert.equal(E.departing(),true);assert.equal(E.departing(),false,'only its first frame');cameraGoal=null;assert.equal(E.departing(),false);
  console.log('PASS lookahead: loader required, rest, drag extrapolation with a cap, no guess of scale, instant jumps, sample spacing, animated destination, data saver, immediate departure');
}`);

// Point tiles. `legacy` runs before the fixed hierarchy is loaded: destination
// tiles are fetched early but representatives are never mixed into the cut.
const points = (label, fixed) => run(`(async()=>{
  const E=ExtendedCatalog,read=E.readJSON,decode=E.decode,nodes=E.nodesForView,manifest=E.manifest,saved={wanted:E.wanted,ahead:E.ahead,cut:E.cutKey,limit:E.cacheLimit,requests:E.requestLimit,visible:E.visible,map:E.visibleMap};
  const layerUpdate=MapLayers.update,cached=[...E.cache],transitions=E.transitions;
  const requests=[],settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
  const row=(file,i)=>({id:file+':'+i,kind:'star',name:file,p3:[i,0,0]});
  const answer=file=>{const q=requests.find(q=>q.path.endsWith(file)&&!q.done);assert.ok(q,'request for '+file);q.done=true;q.resolve([row(file,0),row(file,1)]);};
  const pending=()=>requests.filter(q=>!q.done&&!q.signal?.aborted).map(q=>q.path.split('/').pop());
  const ids=()=>E.visible.map(o=>o.id).sort().join(' ');
  assert.equal(!!globalThis.MapVisibility?.active,${fixed});
  E.readJSON=(path,options)=>new Promise(resolve=>requests.push({path,signal:options?.signal,resolve}));
  E.decode=o=>o;E.manifest=E.manifest||{nodes:[],roots:[]};
  // Three tiles near, three other tiles at the destination, one shared.
  E.nodesForView=view=>view.span>5000?['far-a.json','far-b.json','shared.json']:view.span>500?['near-a.json','near-b.json','shared.json']:['pass.json','shared.json'];
  E.cache.clear();E.inflight.clear();E.viewLoads.clear();E.errors.clear();E.transitions=new Map();E.visible=[];E.visibleMap=new Map();E.cutKey=null;E.wanted=[];E.ahead=[];E.motion=E.predicted=null;
  MapLayers.inflight.clear();
  try{
    width=1440;height=1000;cameraGoal=null;cam={x:0,y:0,span:1440};
    E.lastUpdate=-Infinity;E.update(1000);
    assert.deepEqual(pending(),['near-a.json','near-b.json','shared.json'],'a resting camera requests its own view');
    assert.deepEqual(E.ahead,[]);
    for(const file of pending())answer(file);await settle();
    E.lastUpdate=-Infinity;E.update(1200);
    assert.equal(ids(),'near-a.json:0 near-a.json:1 near-b.json:0 near-b.json:1 shared.json:0 shared.json:1','the complete present view is published');
    const base=E.cutKey;

    // An animated move: the destination is requested first and kept.
    cameraGoal={x:0,y:0,span:14400};cam={x:0,y:0,span:300};
    E.lastUpdate=-Infinity;E.update(1400);
    assert.deepEqual(E.wanted,['pass.json','shared.json']);assert.deepEqual(E.ahead,['far-a.json','far-b.json'],'shared tiles are not listed twice');
    assert.deepEqual(pending(),['far-a.json','far-b.json','pass.json'],'the destination precedes the view the camera only passes');
    assert.equal(E.aheadPending(1400),0,'requested destination tiles no longer hold the layers');
    assert.equal(E.cutKey,base,'an incomplete view keeps the previous cut');
    const passing=requests.find(q=>q.path.endsWith('pass.json'));
    cam={x:0,y:0,span:3000};E.lastUpdate=-Infinity;E.update(1600);
    assert.ok(passing.signal.aborted,'a view left behind is cancelled');
    assert.ok(!requests.find(q=>q.path.endsWith('far-a.json')).signal.aborted,'the destination survives intermediate views');
    answer('far-a.json');answer('far-b.json');await settle();
    E.lastUpdate=-Infinity;E.update(1800);
    ${fixed
      ? `assert.equal(ids(),'far-a.json:0 far-a.json:1 far-b.json:0 far-b.json:1 near-a.json:0 near-a.json:1 near-b.json:0 near-b.json:1 shared.json:0 shared.json:1','the complete destination joins the cut before the camera arrives');
    assert.equal(E.transitions.get('far-a.json:0').to,1);`
      : `assert.equal(E.cutKey,base,'without the fixed hierarchy representatives are not mixed');assert.ok(E.cache.has('far-a.json'),'the destination is still fetched early');`}
    // Arrival: the same tiles become the present view without a new request.
    cam={x:0,y:0,span:14400};cameraGoal=null;const before=requests.length;
    E.lastUpdate=-Infinity;E.update(2000);
    assert.equal(requests.length,before,'arrival needs no request');
    for(const id of ['far-a.json:0','far-a.json:1','far-b.json:0','far-b.json:1','shared.json:0','shared.json:1'])assert.equal(E.transitions.get(id)?.to,1,'the destination is the present view');
    // Legacy indexes keep changing representatives that are still in view.
    ${fixed ? `assert.equal(E.transitions.get('near-a.json:0').to,0,'points of the old view fade out');` : ''}
    assert.deepEqual(E.ahead,[]);

    // A drag keeps the present view first; early tiles stay while it is incomplete.
    E.motion=E.predicted=null;E.nodesForView=view=>view.x>4000?['east.json']:view.x>1000?['mid.json']:['far-a.json','far-b.json','shared.json'];
    E.lastUpdate=-Infinity;E.update(3000);cam={x:1200,y:0,span:14400};
    E.lastUpdate=-Infinity;E.update(3200);
    assert.deepEqual(E.wanted,['mid.json']);assert.deepEqual(E.ahead,['east.json']);
    assert.deepEqual(pending(),['mid.json','east.json'],'a drag loads the present view before the predicted one');
    answer('east.json');await settle();
    E.lastUpdate=-Infinity;E.update(3250);
    ${fixed ? `assert.ok(E.transitions.get('east.json:0')?.to===1,'a complete predicted view is published');
    E.lastUpdate=-Infinity;E.update(3900);
    assert.deepEqual(E.ahead,[]);assert.ok(E.transitions.get('east.json:0')?.to===1,'early points stay until the present view is complete');
    answer('mid.json');await settle();E.lastUpdate=-Infinity;E.update(4000);
    assert.equal(E.transitions.get('east.json:0').to,0,'a complete present view releases them');assert.equal(E.transitions.get('mid.json:0').to,1);`
      : `assert.equal(E.transitions.get('east.json:0'),undefined);answer('mid.json');await settle();E.lastUpdate=-Infinity;E.update(4000);assert.equal(E.transitions.get('mid.json:0').to,1);`}

    // The projection switch drops both cuts.
    E.cutKey=null;E.cache.delete('mid.json');E.lastUpdate=-Infinity;E.update(5000);
    assert.equal(E.baseCut,null);assert.equal(E.aheadCut,null);

    // Request and cache bounds.
    for(const q of requests)q.done=true;E.inflight.clear();E.viewLoads.clear();E.cache.clear();
    E.requestLimit=3;cameraGoal=null;E.motion=E.predicted=null;cam={x:0,y:0,span:1440};
    E.nodesForView=()=>['q0.json','q1.json','q2.json','q3.json','q4.json'];
    E.lastUpdate=-Infinity;E.update(6000);
    assert.deepEqual(pending(),['q0.json','q1.json','q2.json'],'the shared request limit is respected');
    MapLayers.inflight.set('layer',Promise.resolve());answer('q0.json');await settle();E.lastUpdate=-Infinity;E.update(6200);
    assert.deepEqual(pending(),['q1.json','q2.json'],'layer requests occupy the same slots');MapLayers.inflight.clear();
    for(const q of requests)q.done=true;E.inflight.clear();E.viewLoads.clear();E.cache.clear();
    E.cacheLimit=4;E.wanted=['keep-a.json'];E.ahead=['keep-b.json'];
    E.readJSON=()=>Promise.resolve([]);
    for(const file of ['old-1.json','keep-a.json','old-2.json','keep-b.json','old-3.json','old-4.json','old-5.json'])await E.tile(file);
    assert.deepEqual([...E.cache.keys()],['keep-a.json','keep-b.json','old-4.json','old-5.json'],'the oldest tiles outside both views are evicted first');
    assert.equal(E.cacheLimit,4);
    // A phone keeps half.
    width=390;await E.tile('old-6.json');assert.deepEqual([...E.cache.keys()],['keep-a.json','keep-b.json'],'both views survive on a phone as well');width=1440;
  }finally{
    E.readJSON=read;E.decode=decode;E.nodesForView=nodes;E.manifest=manifest;E.wanted=saved.wanted;E.ahead=saved.ahead;E.cutKey=saved.cut;E.cacheLimit=saved.limit;E.requestLimit=saved.requests;
    E.transitions=transitions;E.visible=saved.visible;E.visibleMap=saved.map;E.baseCut=E.aheadCut=null;E.motion=E.predicted=null;
    E.cache.clear();for(const [file,rows] of cached)E.cache.set(file,rows);E.inflight.clear();E.viewLoads.clear();MapLayers.inflight.clear();MapLayers.update=layerUpdate;cameraGoal=null;
  }
  assert.ok(E.cacheLimit>=124&&E.requestLimit>=6,'one dense view fits the cache and the browser keeps its own connections busy');
  console.log('PASS ${label}: destination first and kept, whole-view publication, ${fixed ? 'early destination and predicted cuts, ' : 'no mixed representatives, '}release, shared request limit and protected cache');
})()`);
await points('legacy point tiles', false);

// Structural layers: destination leaves are fetched early and widen the same
// complete coverage of a class that the present view already shows.
await run(`(async()=>{
  const L=MapLayers,E=ExtendedCatalog,read=E.readJSON,decode=E.decode,prepare=E.prepareGalaxy,files=L.filesForView,leafBox=L.leafBox,ahead=L.ahead,pending=E.aheadPending,active=L.active,spare=L.spare;
  const requests=[],settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
  const answer=file=>{const q=requests.find(q=>q.path.endsWith('/'+file)&&!q.done);assert.ok(q,'request for '+file);q.done=true;q.resolve([{id:file,kind:'galaxy'}]);};
  const waiting=()=>requests.filter(q=>!q.done&&!q.signal?.aborted).map(q=>q.path.split('/').pop());
  const shown=()=>L.visible.map(o=>o.id).sort().join(' ');
  E.readJSON=(path,options)=>new Promise(resolve=>requests.push({path,signal:options?.signal,resolve}));
  E.decode=o=>o;E.prepareGalaxy=()=>{};E.inflight.clear();E.ahead=[];E.motion=E.predicted=null;
  L.setGeometry(null);L.active=true;L.ahead=()=>null;L.leafBox=()=>[0,0,1,1];
  const group=(galaxy,nebula=[])=>new Map([...L.categories.map(c=>[c,[]]),['galaxy',galaxy],['nebula',nebula]]);
  L.filesForView=view=>view.span>5000?group(['g1.json','g2.json','g3.json'],['n1.json']):view.span>500?group(['g1.json']):group(['g0.json','g1.json']);
  try{
    width=1440;height=1000;cameraGoal=null;cam={x:0,y:0,span:1440};
    L.update(1000);assert.deepEqual(waiting(),['g1.json']);answer('g1.json');await settle();L.update(1200);
    assert.equal(shown(),'g1.json');assert.equal(L.ready.get('galaxy'),true);
    // Destination first; the passed view waits while destination points are unrequested.
    cameraGoal={x:0,y:0,span:14400};cam={x:0,y:0,span:300};E.aheadPending=()=>2;
    L.update(1400);
    assert.deepEqual(L.prefetch,['g1.json','g2.json','g3.json','n1.json']);
    assert.deepEqual(waiting(),['g2.json','g3.json','n1.json'],'only the destination is requested while its points are pending');
    assert.equal(L.ready.get('galaxy'),false,'readiness still describes the present view');
    assert.equal(shown(),'g1.json','the previous complete slice stays');
    E.aheadPending=()=>0;L.update(1600);
    assert.deepEqual(waiting(),['g2.json','g3.json','n1.json','g0.json'],'then the view the camera passes');
    answer('g2.json');answer('n1.json');await settle();L.update(1800);
    assert.equal(shown(),'g1.json','an incomplete destination class is not published');
    answer('g3.json');await settle();L.update(2000);
    assert.equal(shown(),'g1.json g2.json g3.json','a complete destination widens a class that is already shown');
    assert.ok(!shown().includes('n1.json'),'a class the present view does not show waits for the camera');
    assert.equal(L.slices.get('galaxy').key,'g1.json','the slice key still names the last complete present view');
    assert.ok(L.near(0).length>=3);
    // Arrival.
    cam={x:0,y:0,span:14400};cameraGoal=null;const count=requests.length;
    L.update(2200);
    assert.equal(shown(),'g1.json g2.json g3.json n1.json');assert.equal(L.ready.get('nebula'),true);assert.deepEqual(L.prefetch,[]);
    assert.equal(requests.filter((q,i)=>i>=count&&!q.signal?.aborted).length,0,'arrival needs no request');
    assert.equal(L.slices.get('galaxy').added,null);
    // Eviction keeps both views and a margin for the way back.
    L.spare=2;for(const file of ['x1.json','x2.json','x3.json'])L.cache.set(file,[]);
    L.update(2400);
    assert.deepEqual([...L.cache.keys()].sort(),['g1.json','g2.json','g3.json','n1.json','x2.json','x3.json']);
    width=390;L.update(2600);assert.deepEqual([...L.cache.keys()].sort(),['g1.json','g2.json','g3.json','n1.json','x3.json'],'a phone keeps half of the margin');width=1440;
  }finally{
    E.readJSON=read;E.decode=decode;E.prepareGalaxy=prepare;E.aheadPending=pending;L.filesForView=files;L.leafBox=leafBox;L.ahead=ahead;L.spare=spare;cameraGoal=null;
    L.setGeometry(null);L.active=active;E.inflight.clear();E.motion=E.predicted=null;
  }
  console.log('PASS structural layers: destination leaves first, passed views held behind destination points, whole-view readiness, early widening of shown classes only, arrival without requests, eviction margin');
})()`);

// Fixed thresholds and the layout memo, on the real catalogue.
const passes = (label, fixed) => run(`{
  const promoted=MapFilters.promoted,system=ExtendedCatalog.systemView,objects=OBJECTS.slice();
  try{
    state=initial();Cosmology.sync(state);width=1440;height=1000;MapDetails.ceilingEpoch=null;
    let rejected=0,checked=0;
    for(const mode of ['full','radial'])for(const time of [0,4e9]){
      MapSlice.mode=mode;state.cosmicTime=time;Cosmology.sync(state);
      for(const span of [1e-3,24,300,2000,2e4,1e5,3e6,1e8,1.1e9,5e9,1.15e11]){
        cam={x:0,y:0,span};MapDetails.beginFrame();
        try{
          const ceilings=MapDetails.ceilings(OBJECTS),floor=MapDetails.ceilingFloor();
          ${fixed ? `assert.ok(ceilings,'thresholds are available');
          for(let i=0;i<OBJECTS.length;i++){
            const o=OBJECTS[i];checked++;
            if(MapDetails.ceilingAt(ceilings,i,o)>floor)continue;
            rejected++;
            assert.equal(MapDetails.visible(o,span),false,'a rejected point is invisible: '+o.id+' '+mode+' '+span);
            if(!o.atlasOnly)assert.equal(MapDetails.opacity(o,span),0,'and exactly transparent');
            assert.equal(MapDetails.sparse(o,span),false);
          }` : `assert.equal(ceilings,null,'the legacy sparse mode keeps the complete passes');`}
        }finally{MapDetails.endFrame();}
      }
    }
    state.cosmicTime=0;Cosmology.sync(state);MapSlice.mode='full';
    ${fixed ? `assert.ok(rejected>checked*.2,'thresholds reject a large share: '+rejected+'/'+checked);
    // Live rules that can show a point beyond its threshold switch the filter off.
    cam={x:0,y:0,span:1e5};
    MapFilters.promoted=new Set(['alpha']);assert.equal(MapDetails.ceilings(OBJECTS),null);MapFilters.promoted=promoted;
    ExtendedCatalog.systemView={selected:'none'};assert.equal(MapDetails.ceilings(OBJECTS),null);ExtendedCatalog.systemView=system;
    // A list edited in place is re-read by identity; atlas-only records never pass.
    const list=[object('alpha'),object('andromeda')],first=MapDetails.ceilings(list),alpha=first.values[0],m31=first.values[1];
    assert.ok(alpha<m31,'a star leaves the map before a galaxy');
    list.reverse();assert.equal(MapDetails.ceilingAt(MapDetails.ceilings(list),0,list[0]),m31);assert.equal(MapDetails.ceilingAt(MapDetails.ceilings(list),1,list[1]),alpha);
    list.push({id:'threshold-atlas',kind:'star',atlasOnly:true,p3:[1,0,0]});assert.equal(MapDetails.ceilings(list).values[2],0);
    assert.equal(MapDetails.ceiling(object('sol')),Infinity,'the origin has no threshold');
    assert.equal(MapDetails.ceiling({id:'threshold-hole',kind:'blackhole',p3:[1,0,0]}),Infinity,'a nucleus follows its host');
    assert.equal(MapDetails.ceiling({id:'threshold-helper',p3:[1,0,0]}),Infinity,'a helper without a class is not classified');
    const width0=width;width=390;assert.notEqual(MapDetails.ceilings(OBJECTS).epoch,first.epoch,'another viewport width starts a new epoch');width=width0;
    MapSlice.mode='radial';assert.equal(MapDetails.ceilings(OBJECTS).epoch.mode,'radial');MapSlice.mode='full';
    assert.equal(MapDetails.limitOf(object('alpha'),width),MapVisibility.limit(object('alpha'),width));` : ''}

    // Both point passes give the same records with and without the thresholds.
    const record=()=>{
      MapDetails.beginFrame();
      try{MapLabels.begin();drawObjects();ExtendedCatalog.draw();}finally{MapDetails.endFrame();}
      return JSON.stringify([hitObjects.map(h=>[h.o.id,Math.round(h.p.x*1e6),Math.round(h.p.y*1e6),h.r,!!h.background]),MapLabels.queue.map(q=>[q.key,q.priority,q.opacity])]);
    };
    const ceilings=MapDetails.ceilings;let drawn=0;
    for(const mode of ['full','radial'])for(const span of [24,2000,1e5,3e6,1e8,5e9]){
      MapSlice.mode=mode;cam={x:0,y:0,span};
      const fast=record();MapDetails.ceilings=()=>null;
      try{assert.equal(record(),fast,'identical hits and labels at '+span+' '+mode);}finally{MapDetails.ceilings=ceilings;}
      drawn+=hitObjects.length;
    }
    assert.ok(drawn>100);MapSlice.mode='full';
    console.log('PASS ${label}: ${fixed ? "'+rejected+' of '+checked+' threshold rejections are invisible and exactly transparent in both projections and epochs; live rules, in-place lists, atlas-only, origin, nuclei, width and mode; " : 'thresholds off; '}identical hits and labels in 12 views');
  }finally{MapFilters.promoted=promoted;ExtendedCatalog.systemView=system;OBJECTS.splice(0,OBJECTS.length,...objects);MapSlice.mode='full';state=initial();Cosmology.sync(state);}
}`);
passes('legacy point passes', false);

run(`{
  state=initial();Cosmology.sync(state);width=1440;height=1000;cam={x:0,y:0,span:1e5};
  const base=MapLayout.baseProject,pinned=ExtendedCatalog.pinned;let calls=0;
  MapLayout.baseProject=function(p){calls++;return base.call(this,p);};
  // Orbiting stars are positioned by their orbit and never reach this memo.
  const galaxy=object('andromeda'),star=OBJECTS.find(o=>o.kind==='galaxy'&&o.id!=='andromeda'&&o.p3?.every(Number.isFinite)&&!OrbitalMotion.position(o)),same=(a,b)=>assert.ok(Math.abs(a.x-b.x)<1e-9&&Math.abs(a.y-b.y)<1e-9);
  try{
    for(const mode of ['full','radial']){
      MapSlice.mode=mode;MapLayout.positions=new WeakMap();MapLayout.canonicals=new WeakMap();
      calls=0;const outside=MapLayout.project(galaxy);MapLayout.project(galaxy);assert.equal(calls,2,'outside a frame every call is computed');
      MapDetails.beginFrame();
      try{
        calls=0;const first=MapLayout.project(galaxy);assert.equal(calls,1);same(first,outside);
        same(MapLayout.project(galaxy),first);assert.equal(calls,1,'a full record is laid out once');
        // Anonymous vertices and class-less render helpers keep the direct path.
        MapLayout.project({x:1,y:2});MapLayout.project({id:'layout-helper',p3:galaxy.p3});MapLayout.project({id:'layout-helper',p3:galaxy.p3});
        assert.equal(calls,4);
      }finally{MapDetails.endFrame();}
      // The next frame reuses it; a change of a resolving set does not.
      MapDetails.beginFrame();try{calls=0;MapLayout.project(galaxy);assert.equal(calls,0,'reused across frames');}finally{MapDetails.endFrame();}
      pinned.set('layout-pin',star);
      MapDetails.beginFrame();try{calls=0;MapLayout.project(galaxy);assert.equal(calls,1,'a pinned record starts a new epoch');}finally{MapDetails.endFrame();pinned.delete('layout-pin');}
      MapDetails.beginFrame();try{calls=0;MapLayout.project(galaxy);assert.equal(calls,1,'and so does its removal');}finally{MapDetails.endFrame();}
      // A replaced position or offset is recomputed at once.
      const p3=galaxy.p3,offset=galaxy.mapOffset;
      MapDetails.beginFrame();
      try{
        galaxy.p3=[...p3];calls=0;MapLayout.project(galaxy);assert.equal(calls,1,'a replaced position array is not trusted');
        galaxy.mapOffset=[5,6];MapLayout.project(galaxy);assert.equal(calls,2,'nor a replaced offset');
      }finally{galaxy.p3=p3;if(offset===undefined)delete galaxy.mapOffset;else galaxy.mapOffset=offset;MapDetails.endFrame();}
      // Every entry expires within one to two seconds.
      const later=1e9;
      MapLayout.beginFrame(later);calls=0;MapLayout.project(star);assert.equal(calls,1);MapLayout.endFrame();
      MapLayout.beginFrame(later+900);MapLayout.project(star);assert.equal(calls,1,'kept for a second');MapLayout.endFrame();
      MapLayout.beginFrame(later+2100);MapLayout.project(star);assert.equal(calls,2,'expired after two');MapLayout.endFrame();
      MapLayout.beginFrame(later);MapLayout.project(star);assert.equal(calls,3,'a clock that went back is not trusted');MapLayout.endFrame();
      MapLayout.positions=new WeakMap();MapLayout.canonicals=new WeakMap();
    }
    // The projection switch is part of the signature.
    MapSlice.mode='full';MapDetails.beginFrame();const full=MapLayout.project(star);MapDetails.endFrame();
    MapSlice.mode='radial';MapDetails.beginFrame();calls=0;const radial=MapLayout.project(star);MapDetails.endFrame();assert.equal(calls,1);
    MapSlice.mode='full';MapDetails.beginFrame();same(MapLayout.project(star),full);MapDetails.endFrame();
    // The canonical instance is memoised with the same lifetime.
    let resolved=0;const resolve=o=>{resolved++;return o;};
    assert.equal(MapLayout.canonical(star,resolve),star);assert.equal(MapLayout.canonical(star,resolve),star);assert.equal(resolved,2,'outside a frame it is resolved every time');
    MapDetails.beginFrame();
    try{resolved=0;MapLayout.canonical(star,resolve);MapLayout.canonical(star,resolve);assert.equal(resolved,1);MapLayout.canonical({id:'layout-helper'},resolve);MapLayout.canonical({id:'layout-helper'},resolve);assert.equal(resolved,3,'helpers resolve anew');}
    finally{MapDetails.endFrame();}
    const model=MapGeometry.model(galaxy);MapDetails.beginFrame();try{assert.deepEqual(MapGeometry.model(galaxy),model,'geometry models are unchanged');}finally{MapDetails.endFrame();}
  }finally{MapLayout.baseProject=base;MapSlice.mode='full';pinned.delete('layout-pin');}
  console.log('PASS layout memo: full records laid out once per epoch in both projections, direct path outside frames and for helpers and vertices, new epoch on a changed resolving set, replaced positions, expiry, canonical instances');
}`);

run(['map-visibility-data', 'map-visibility', 'map-label-data', 'map-annotations'].map(name => text(name + '.js')).join('\n'));
await points('indexed point tiles', true);
passes('indexed point passes', true);
