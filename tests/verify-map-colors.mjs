import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const harness=fs.readFileSync('tests/verify-map.mjs','utf8').split('\nrun(`')[0]+'\nexport {context,run};';
const {context,run}=await import('data:text/javascript,'+encodeURIComponent(harness));
const html=fs.readFileSync('dist/index.html','utf8');
const read=path=>JSON.parse(fs.readFileSync(path,'utf8'));
const frozenAges=read('data-tools/cluster-ages.json'),agesAudit=read('data-tools/cluster-ages-audit.json'),frozenColours=read('data-tools/color-indices.json'),coloursAudit=read('data-tools/color-indices-audit.json');
const tiles='dist/'+read('dist/catalog-data/current.json').dataRoot,streamGlobulars=new Map();
for(const name of fs.readdirSync(tiles)){
 if(!/^\d+\.json$/.test(name))continue;
 for(const row of read(tiles+'/'+name)){const extra=row[11]||{};if(row[2]==='cluster'&&extra.catalogType==='GCl')streamGlobulars.set(row[0],{id:row[0],name:row[1],kind:'cluster',aliases:row[8]||[],ngc:extra.ngc,catalogClass:extra.catalogClass});}
}
const table=/const palettes=(\{[^\n]*\});\n/.exec(html);
assert.ok(table,'the synchronous bootstrap keeps its palette table');
Object.assign(context,{bootPalettes:Function('return '+table[1])(),frozenAges,agesAudit,frozenColours,coloursAudit,streamGlobulars:[...streamGlobulars.values()]});
for(const layer of ['cluster-ages-data','color-index-data'])assert.equal(html.split(layer+'.js?v=').length,2,'one script tag for '+layer);
if(!vm.runInContext('typeof MapAnnotations',context).startsWith('o'))vm.runInContext(fs.readFileSync('dist/map-annotations.js','utf8'),context);
assert.match(html,/root\.dataset\.theme=p\[3\]\|\|selected;\s*root\.dataset\.palette=selected;/,'bootstrap separates the CSS family from the chosen palette');
assert.match(html,/<script src="map-colors\.js\?v=[0-9a-f]{12}" data-app><\/script>/,'colour rules ship with the app bundle');
run(`{
state=initial();state.expansion=true;Cosmology.sync(state);
const id='dark-spectrum',light='light-spectrum',q=COLOR_THEMES[id],w=COLOR_THEMES[light],neutral=Object.keys(COLOR_THEMES).filter(key=>!COLOR_THEMES[key].objects);
assert.deepEqual(Object.keys(COLOR_THEMES).filter(key=>COLOR_THEMES[key].objects),[id,light],'spectrum themes colour objects');
assert.deepEqual(THEME_ORDER.slice(0,2),[id,light],'spectrum themes lead the picker');
assert.deepEqual(Object.keys(bootPalettes).sort(),Object.keys(COLOR_THEMES).sort(),'every theme can be restored before the first paint');
for(const [key,p] of Object.entries(COLOR_THEMES)){
 const boot=bootPalettes[key];assert.equal(boot[0],p.bg,key);assert.equal(boot[1],p.ink,key);assert.equal(boot[2]||'dark',p.scheme||'dark',key);assert.equal(boot[3]||key,p.base||key,key);
}
assert.equal(q.base,'dark');assert.equal(q.objects,'physical');assert.equal(q.bg,COLOR_THEMES.dark.bg);assert.equal(q.ink,COLOR_THEMES.dark.ink,'the interface keeps the black palette');assert.equal(q.swatch.length,3);assert.ok(q.note);
applyTheme(id);assert.equal(theme,id);assert.equal(themeBase(),'dark');assert.equal(document.documentElement.dataset.theme,'dark');assert.equal(document.documentElement.dataset.palette,id);
for(const gray of ['#252525','#424242','#777777','#878787','#d2d2d2','#f6f6f6'])assert.equal(paint(gray),(applyTheme('dark'),paint(gray)),'interface greys match the black theme');
applyTheme(id);assert.equal(paint('rgb(1,2,3)'),'rgb(1,2,3)','final object inks pass through unchanged');
assert.equal(w.base,'light');assert.equal(w.objects,'physical');assert.equal(w.bg,COLOR_THEMES.light.bg);assert.equal(w.ink,COLOR_THEMES.light.ink,'the interface keeps the white palette');
applyTheme(light);assert.equal(theme,light);assert.equal(themeBase(),'light');assert.equal(document.documentElement.dataset.theme,'light');assert.equal(document.documentElement.dataset.palette,light);
for(const gray of ['#252525','#424242','#777777','#878787','#d2d2d2','#f6f6f6'])assert.equal(paint(gray),(applyTheme('light'),paint(gray)),'white-spectrum interface greys match the white theme');
applyTheme(light);assert.equal(MapColors.mode(),'physical','both spectrum themes paint objects');
assert.equal(paint('tutorial'),'#262626','white-spectrum tutorial uses a neutral highlight');
assert.equal(paint('rgba(37,38,32,0.3)'),'rgba(37,37,37,0.3)','white-spectrum flight effects use a neutral ink');
for(const gone of ['dark-color','light-color']){applyTheme(gone);assert.equal(theme,'dark-spectrum','a removed theme falls back to the default spectrum');}
applyTheme(id);
const pick=key=>OBJECTS.find(o=>MapDetails.group(o)===key&&o.p3),classes=['star','stellar-cluster','nebula','blackhole','galaxy-cluster','galaxy','pulsar','quasar','structure','void'],
 rgb=value=>{const m=/^rgb\\((\\d+),(\\d+),(\\d+)\\)$/.exec(value);assert.ok(m,value);return m.slice(1).map(Number);},
 apart=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
for(const key of classes)assert.ok(pick(key),'catalogue sample for '+key);
for(const key of neutral){
 applyTheme(key);assert.equal(MapColors.mode(),'');
 for(const name of classes)for(const gray of ['#171717','#424242','#777777'])assert.equal(MapColors.ink(pick(name),gray),gray,key+' stays monochrome');
}
const kelvin=text=>MapColors.spectralTemperature(text),close=(text,expected,tolerance)=>assert.ok(Math.abs(kelvin(text)-expected)<=tolerance,text+' '+kelvin(text));
close('G2 V',5770,60);close('M5.5 Ve',3000,80);close('A0 V',9700,1);close('A1 V + белый карлик DA',9350,80);close('K1 V',5170,100);close('O5',41400,1);close('B8',11500,1200);
close('M1–M2 Ia–ab',3680,60);close('DA2',25200,1);close('sdM1',3690,60);close('WN5',40000,1);close('L5',1750,1);close('T6.5',780,1);
close('m',3060,1);close('k-m',4440,1);close('gM2',3512,60);close('dM4',3204,60);close('kA5hF0mF2',8080,1);
for(const text of ['','?','DA','WD','pec','Симбиотическая','Cme','C','R...','N','S...'])assert.equal(kelvin(text),0,'no temperature is invented for '+JSON.stringify(text));
{let last=Infinity;for(const letter of 'OBAFGKM')for(let n=0;n<10;n++){const t=kelvin(letter+n);assert.ok(t<last,letter+n+' is cooler than the previous subclass');last=t;}}
const sol=object('sol'),sirius=object('sirius'),proxima=object('proxima'),andromeda=object('andromeda'),quasar=object('3c273'),virgo=object('virgo');
assert.ok(Math.abs(MapColors.temperature(sol)-5772)<60);assert.ok(MapColors.temperature(sirius)>9000);assert.ok(MapColors.temperature(proxima)<3200);
assert.equal(MapColors.temperature(andromeda),0);assert.equal(MapColors.temperature({kind:'star',name:'x',p3:[1,0,0]}),0,'a star without a spectral class has no temperature');
assert.equal(MapColors.temperature({kind:'star',name:'x',p3:[1,0,0],temperatureK:12000}),12000,'a measured temperature wins');
assert.ok(Math.abs(MapColors.temperature({kind:'star',name:'y',p3:[1,0,0],spectral:'M0'})-3850)<1);assert.equal(MapColors.temperature({kind:'star',name:'x',p3:[1,0,0],temperatureK:12000,synthetic:true,spectral:'M0'}),0,'game-made stars have no observed colour');
const steps=MapColors.steps,range=MapColors.redshiftRange,limits=MapColors.distanceLimits(),zOf=i=>MapColors.value('redshift',i),
 reference=z=>{const n=20000;let sum=0;for(let i=0;i<n;i++){const x=(i+.5)*z/n;sum+=1/Math.sqrt(Cosmology.omegaM*(1+x)**3+Cosmology.omegaL);}return sum*z/n/Cosmology.H0;};
assert.equal(limits.length,steps);assert.equal(zOf(0),range[0]);assert.ok(Math.abs(zOf(steps-1)/range[1]-1)<1e-12);
for(const i of [0,15,31,47,63])assert.ok(Math.abs(limits[i]/reference(zOf(i))-1)<1e-5,'distance of redshift step '+i);
assert.ok(Math.abs(reference(1)/1.108e10-1)<.01,'Planck 2018 comoving distance to z = 1');
for(let i=1;i<limits.length;i++)assert.ok(limits[i]>limits[i-1]);
applyTheme(id);assert.equal(MapColors.mode(),'physical');
const far=(d,name)=>({id:name,kind:'galaxy',name,p3:[d,0,0]}),at=(z,name)=>far(reference(z),name),home=state.ship.p3.slice(),current=state.current;
applyTheme(light);
const paperBg=MapColors.channels(COLOR_THEMES.light.bg), apartPaper=c=>apart(rgb(c),paperBg);
assert.ok(apartPaper(MapColors.ink(sol,'#969696'))>=42,'the Sun stays visible on light star glyphs');
assert.ok(apartPaper(MapColors.ink(sirius,'#858585'))>=42,'hot stars stay visible on the white field');
assert.ok(apartPaper(MapColors.ink(andromeda,'#777777'))>=38,'blueshift stays visible on faint galaxies');
assert.ok(apartPaper(MapColors.ink(at(.05,'colour-faint'),'#b6b6b6'))>=36,'redshift stays visible on bright glyphs');
{
 const alpha=object('alpha'),alphaB=object('hyg-71453'),receding=at(.2,'colour-paper-receding');
 for(const gray of ['#171717','#424242','#646464']){
  const color=o=>rgb(MapColors.ink(o,gray)),a=color(alpha),b=color(alphaB),p=color(proxima),s=color(sirius),m=color(andromeda),r=color(receding);
  assert.deepEqual(a,color(sol),'Alpha Centauri A and the Sun use the same gold');
  assert.ok(a[0]>a[1]&&a[1]-a[2]>=60,'Alpha Centauri A retains its gold at every symbol and label strength');
  assert.ok(b[0]-b[1]>=a[0]-a[1]+20&&apart(a,b)>=18,'the K star stays distinct from the G star');
  assert.ok(p[0]-p[1]>=65&&s[2]-s[0]>=70,'the M and A stars span orange-red to blue');
  assert.ok(m[2]-m[0]>=45&&r[0]-r[1]>=100,'approaching and receding galaxies retain opposite tints');
 }
 const luminance=channels=>channels.map(v=>v/255).reduce((sum,v,i)=>
  sum+[.2126,.7152,.0722][i]*(v<=.04045?v/12.92:((v+.055)/1.055)**2.4),0);
 for(const o of [alpha,alphaB,proxima,sirius,andromeda,receding]){
  const contrast=(luminance(paperBg)+.05)/(luminance(rgb(MapColors.ink(o,'#646464')))+.05);
  assert.ok(contrast>=4.5,o.id+' has a readable white-spectrum label: '+contrast);
 }
}
applyTheme(id);
for(const z of [.0005,.002,.01,.05,.2,1,5])assert.ok(Math.abs(MapColors.shift(at(z,'colour-z-'+z))/z-1)<.003,'the distance to z = '+z+' gives that redshift back');
assert.equal(MapColors.shift(far(reference(40),'colour-beyond')),range[1],'the scale saturates at its last redshift');
assert.equal(MapColors.facts(at(.05,'colour-modelled')).observed,false,'a redshift from the distance is not reported as measured');
{
 const measured=OBJECTS.filter(o=>o.p3&&!o.synthetic&&o.kind!=='galaxy'&&typeof o.redshift==='number'&&o.redshift>range[0]);
 assert.ok(measured.length>=20,'catalogue redshifts to compare with: '+measured.length);
 for(const o of measured){assert.equal(MapColors.shift(o),o.redshift,o.id+' keeps its catalogue redshift');assert.equal(MapColors.facts(o).observed,true);}
 const ratios=measured.filter(o=>o.redshift<1).map(o=>MapColors.distanceShift(Math.hypot(...o.p3))/o.redshift).sort((a,b)=>a-b);
 assert.ok(Math.abs(ratios[ratios.length>>1]-67.4/70)<.01,'distances alone would give the importer offset (H0 70 against 67.4), so the catalogue value comes first');
}
const warm=rgb(MapColors.ink(proxima,'#424242')),white=rgb(MapColors.ink(sol,'#424242')),hot=rgb(MapColors.ink(sirius,'#424242'));
assert.ok(warm[0]-warm[2]>90,'a red dwarf is red');assert.ok(hot[2]>hot[0],'an A star is blue-white');assert.ok(white[0]>=white[2]&&white[0]-white[2]<warm[0]-warm[2],'the Sun sits between them');
for(const key of ['pulsar','nebula','blackhole'])assert.equal(MapColors.ink(pick(key),'#424242'),'#424242','no colour is invented for '+key);
{
 const rows=frozenAges.clusters.rows,model=frozenAges.model.rows,layer=CLUSTER_AGES;
 assert.equal(layer.units,'log10(yr)');assert.equal(layer.scale,100);assert.equal(layer.revision,agesAudit.revision);assert.equal(agesAudit.clusters,rows.length);assert.ok(rows.length>6900);
 assert.deepEqual([...frozenAges.clusters.columns],['ID','logAge16','logAge50','logAge84']);
 for(const q of [layer.source,layer.model])assert.ok(q.url.startsWith('https://')&&q.label&&q.method.length>60&&q.catalog);
 const expected=new Array(layer.ages.length).fill(0);
 for(const [id,low,median,high] of rows){assert.ok(low<=median&&median<=high,'published percentiles are ordered');expected[id]=Math.round(median*100);}
 assert.equal(JSON.stringify(layer.ages),JSON.stringify(expected),'the layer is exactly the published median age per catalogue ID');
 assert.equal(layer.ages.filter(Boolean).length,rows.length,'a cluster without a published age has no entry');
 const knots=layer.model.knots;assert.equal(knots.length,16);assert.equal(knots[0][0],6.5);assert.equal(knots[15][0],10.25);
 for(const [age,colour] of knots){const window=model.filter(r=>Math.abs(r[0]-age)<=.125).map(r=>r[1]);assert.ok(window.length>=2);assert.ok(Math.abs(window.reduce((a,b)=>a+b,0)/window.length-colour)<.0006,'knot '+age+' is the model average of its 0.25 dex bin');}
 assert.ok(knots[0][1]<-.2&&Math.abs(knots[6][1]-.11)<.03&&Math.abs(knots[10][1]-.59)<.03&&knots[14][1]>.9,'the population reddens from B−V ≈ −0.24 to ≈ 0.94');
 assert.ok(Math.abs(MapColors.colorTemperature(.653)-5772)<60,'the colour–temperature relation returns the Sun');assert.ok(Math.abs(MapColors.colorTemperature(0)-10125)<5);
 let last=Infinity;for(const age of [6.5,6.75,7,8,8.5,9,9.5,10,10.25]){const t=MapColors.populationTemperature(age);assert.ok(t<last,'older populations are cooler');last=t;}
 assert.equal(MapColors.populationTemperature(5),MapColors.populationTemperature(6.5));assert.equal(MapColors.populationTemperature(11),MapColors.populationTemperature(10.25));
 const young=object('opengc-ic2391'),old=object('opengc-ngc6819'),globular=object('omega');
 const linked=o=>o.catalogMeasurements.find(q=>q.catalog==='Gaia-Clusters').data.ID;
 assert.equal(MapColors.facts(young).age,layer.ages[linked(young)]/100);assert.ok(MapColors.facts(young).age<7.6&&MapColors.facts(old).age>9);
 const blue=rgb(MapColors.ink(young,'#424242')),warm=rgb(MapColors.ink(old,'#424242'));
 assert.ok(blue[2]>blue[0],'a young open cluster is blue-white');assert.ok(warm[0]-warm[2]>50,'an old open cluster is yellow');
 const dwarf=object('opengc-ngc1049');assert.equal(MapColors.globular(dwarf),null);assert.equal(MapColors.ink(dwarf,'#424242'),'#424242','a cluster without a published age or colour stays neutral');assert.equal(MapColors.temperature(dwarf),0);
 assert.equal(MapColors.temperature(virgo),0,'a galaxy cluster has no stellar-population colour');
 const direct={id:'colour-cluster',kind:'cluster',name:'x',p3:[900,0,0],catalogKey:'Gaia-Clusters',catalogData:{ID:linked(old)}};
 assert.equal(MapColors.ink(direct,'#424242'),MapColors.ink(old,'#424242'),'a catalogue row and a merged measurement give one colour');
 assert.equal(MapColors.ink({...direct,catalogData:{ID:0}},'#424242'),'#424242');assert.equal(MapColors.ink({...direct,catalogData:{ID:1e6}},'#424242'),'#424242');
 assert.equal(MapColors.ink({...direct,synthetic:true},'#424242'),'#424242');assert.equal(MapColors.ink({...direct,catalogKey:'MCXC-II'},'#424242'),'#424242');
 const coloured=OBJECTS.filter(o=>MapDetails.group(o)==='stellar-cluster'&&MapColors.temperature(o)>0).length;assert.ok(coloured>=15,'core open clusters are coloured: '+coloured);
 applyTheme('dark');assert.equal(MapColors.ink(young,'#424242'),'#424242');applyTheme(id);
}
assert.equal(MapColors.ink({kind:'star',name:'x',p3:[30,0,0]},'#858585'),'#858585','unknown spectral class stays neutral');
{
 const bound={id:'colour-bound',kind:'galaxy',name:'x',p3:[2.5e6,0,0]};
 assert.equal(MapColors.shift(bound),0,'the Local Group does not expand');assert.equal(MapColors.tone(bound),0);assert.equal(MapColors.ink(bound,'#777777'),'#777777','no shift is invented for a bound galaxy without a measured velocity');
}
{
 let last=0,lastRatio=Infinity;const seen=new Set();
 for(const [i,z] of [.0015,.004,.01,.03,.08,.2,.6,2,8].entries()){
  const o=at(z,'colour-far-'+i),step=MapColors.tone(o),c=rgb(MapColors.ink(o,'#424242'));
  assert.ok(step>last,'the colour step grows with distance');assert.ok(Math.abs(step-1-MapColors.step('redshift',z))<=1,'the step matches the redshift');
  assert.ok(c[0]>=c[2],'redshifted objects are warm');assert.ok(c[1]/c[0]<=lastRatio+.04,'farther objects are redder');seen.add(c.join());last=step;lastRatio=c[1]/c[0];
 }
 assert.equal(seen.size,9,'every decade of redshift has its own colour');
 for(const [near,distant,gray,what] of [[.024,.125,'#777777','filaments'],[.008,.086,'#555555','catalogue galaxies'],[.03,.44,'#424242','galaxy clusters'],[.2,6,'#424242','quasars']])
  assert.ok(apart(rgb(MapColors.ink(at(near,'colour-near-'+what),gray)),rgb(MapColors.ink(at(distant,'colour-distant-'+what),gray)))>=75,'near and far '+what+' are clearly different');
 const bands=new Set([.024,.035,.05,.07,.09,.125].map(z=>MapColors.ink(at(z,'colour-band-'+z),'#777777')));assert.equal(bands.size,6,'the filament range is not one colour');
}
{
 const layer=COLOR_INDICES,scaled=v=>Math.floor(v*100+.5),law=3.626-.302,same=(a,b,what)=>assert.equal(JSON.stringify(a),JSON.stringify(b),what),
  tint=(blue,infrared,excess)=>blue===null||infrared===null||excess>.5?null:scaled(blue-infrared-law*excess);
 assert.equal(layer.revision,coloursAudit.revision);assert.equal(layer.scale,100);assert.equal(layer.units,'mag');
 for(const q of [layer.globulars,layer.galaxies.dust,layer.galaxies.glade,layer.galaxies.ngc,layer.galaxies.ungc])assert.ok(q.url.startsWith('https://')&&q.label&&q.catalog);
 assert.ok(layer.globulars.method.length>60&&layer.galaxies.method.length>60&&layer.galaxies.velocity.length>40&&layer.galaxies.dust.law);
 const harris=frozenColours.globulars.rows.filter(r=>r[2]<=layer.globulars.limit);
 same(layer.globulars.names,harris.map(r=>r[0]),'globular names are the Harris identifiers');same(layer.globulars.values,harris.map(r=>scaled(r[1]-r[2])),'globular colours are the published B−V minus E(B−V)');
 assert.equal(harris.length,coloursAudit.globulars.used);assert.equal(harris.length,116);assert.ok(!layer.globulars.names.includes('Terzan 5'),'a colour behind E(B−V) > 1.5 is not used');
 const glade=frozenColours.glade.rows.map(r=>[r[0],tint(r[1],r[2],r[3])]).filter(r=>r[1]!==null);let id=0;
 same(layer.galaxies.glade.steps.map(step=>id+=step),glade.map(r=>r[0]),'GLADE+ identifiers');same(layer.galaxies.glade.values,glade.map(r=>r[1]),'GLADE+ colours are B−K minus the foreground reddening');
 assert.equal(glade.length,coloursAudit.galaxies.glade.coloured);assert.ok(glade.length>44000);
 for(const part of ['ngc','ungc']){
  const rows=frozenColours[part].rows,q=layer.galaxies[part];
  same(q.names,rows.map(r=>r[0]),part+' names');same(q.values,rows.map(r=>tint(r[1],r[2],r[3])),part+' colours');same(q.velocities,rows.map(r=>r[4]),part+' heliocentric velocities');
  assert.equal(new Set(q.names).size,q.names.length);assert.equal(q.values.filter(v=>v!==null).length,coloursAudit.galaxies[part].coloured);
  assert.equal(q.velocities.filter(v=>v!==null).length,coloursAudit.galaxies.velocities[part].rows);assert.equal(q.velocities.filter(v=>v<0).length,coloursAudit.galaxies.velocities[part].approaching);
 }
 assert.ok(coloursAudit.galaxies.dustCheck.median<.01,'the dust map reproduces the extinction published in UNGC');
}
{
 const layer=COLOR_INDICES.galaxies,c=MapColors.lightSpeed,ids=[],gray='#555555';let id=0;for(const step of layer.glade.steps)ids.push(id+=step);
 const listed=test=>ids[layer.glade.values.findIndex(test)],blueId=listed(v=>v<=200),redId=listed(v=>v>=430),midId=listed(v=>v===340);
 const glade=(n,z,p3=[2e8,0,0])=>({id:'colour-glade-'+n+'-'+z,kind:'galaxy',name:'g',p3,redshift:z*1.1,catalogKey:'GLADE+',catalogData:{'GLADE+':n,zhelio:z,zcmb:z*1.1}});
 const blue=glade(blueId,.004),red=glade(redId,.004),mid=glade(midId,.004),unknown=glade(1e9,.004),base=MapColors.shiftStep(.004);
 assert.ok(blueId&&redId&&midId);assert.equal(MapColors.shift(blue),.004,'the heliocentric redshift of GLADE+ wins over its CMB-frame value');
 assert.equal(MapColors.facts(unknown).colour,null);assert.equal(MapColors.tone(unknown),base);assert.equal(MapColors.facts(unknown).cool,0,'a galaxy without photometry keeps the plain redshift colour');
 assert.equal(MapColors.ink(mid,gray),MapColors.ink(unknown,gray),'a median galaxy looks like an unmeasured one');
 assert.equal(MapColors.tone(red),base+MapColors.warmReach);assert.equal(MapColors.facts(red).cool,0);assert.equal(MapColors.tone(blue),base);assert.equal(MapColors.facts(blue).cool,MapColors.coolLevels);
 const b=rgb(MapColors.ink(blue,gray)),m=rgb(MapColors.ink(mid,gray)),r=rgb(MapColors.ink(red,gray));
 assert.ok(b[2]>=b[0],'a star-forming galaxy is blue-white');assert.ok(m[0]-m[2]>90,'a median galaxy keeps the warm redshift colour');assert.ok(r[0]-r[2]>m[0]-m[2]+15,'a red-sequence galaxy is deeper');assert.ok(apart(b,r)>=120,'blue and red galaxies at one distance are clearly different');
 {let last=Infinity;for(const value of [4.4,4,3.7,3.4,3.1,2.8,2.5,2.2,1.8]){const level=MapColors.warmth(value)-MapColors.coolness(value);assert.ok(level<=last);last=level;}assert.equal(MapColors.warmth(3.4)+MapColors.coolness(3.4),0);}
 const merged={id:'colour-merged',kind:'galaxy',name:'g',p3:[2e8,0,0],catalogKey:'Cosmicflows-4',catalogData:{VcmbKmS:1500},catalogMeasurements:[{catalog:'GLADE+',data:{'GLADE+':blueId,zhelio:.004}}]};
 assert.equal(MapColors.ink(merged,gray),MapColors.ink(blue,gray),'a merged GLADE+ measurement gives the same colour');
 assert.equal(MapColors.ink({...blue,id:'colour-made',synthetic:true},gray),MapColors.ink(far(2e8,'colour-made-plain'),gray),'a game-made galaxy takes no catalogue colour or velocity');
 const flows=p3=>MapColors.shift({id:'colour-flows',kind:'galaxy',name:'g',p3,catalogKey:'Cosmicflows-4',catalogData:{VcmbKmS:3000}}),apex=MapColors.apex();
 assert.ok(Math.abs(Math.hypot(...apex)-1)<1e-12&&Math.abs(apex[2]-Math.sin(48.26*Math.PI/180))<1e-12);
 assert.ok(Math.abs(flows(apex.map(v=>v*1e8))*c-(3000-371))<1e-6,'towards the CMB apex the heliocentric velocity is smaller');assert.ok(Math.abs(flows(apex.map(v=>-v*1e8))*c-(3000+371))<1e-6);
 const m87=object('m87'),row=layer.ngc.names.indexOf(m87.ngc);assert.ok(row>=0);assert.equal(MapColors.shift(m87),layer.ngc.velocities[row]/c,'OpenNGC radial velocity');assert.equal(MapColors.facts(m87).colour,layer.ngc.values[row]/100);
 const near=o=>layer.ungc.names.indexOf(o.catalogMeasurements.find(q=>q.catalog==='Nearby-Galaxies').data.name),triangulum=object('triangulum'),lmc=object('lmc');
 for(const o of [andromeda,triangulum]){
  const n=near(o);assert.ok(n>=0);assert.equal(MapColors.shift(o),layer.ungc.velocities[n]/c,'UNGC velocity comes first for '+o.id);assert.equal(MapColors.facts(o).colour,layer.ungc.values[n]/100);
  assert.ok(MapColors.shift(o)<-.0005&&MapColors.tone(o)<=-5,o.id+' approaches the Sun');const ink=rgb(MapColors.ink(o,gray));assert.ok(ink[2]-ink[0]>55,o.id+' is blue');
 }
 assert.ok(MapColors.tone(triangulum)<MapColors.shiftStep(MapColors.shift(triangulum)),'a blue approaching galaxy is bluer still');
 assert.ok(MapColors.shift(lmc)>.0005&&MapColors.tone(lmc)>0,'a receding neighbour is warm');{const ink=rgb(MapColors.ink(lmc,gray));assert.ok(ink[0]>ink[2]);}
 {const barnard=object('opengc-ngc6822');assert.ok(MapColors.shift(barnard)<0&&MapColors.tone(barnard)===0&&MapColors.facts(barnard).cool>0,'a slow approach below the first step leaves only the own colour of the galaxy');}
 assert.equal(MapColors.shiftStep(.00029),0);assert.equal(MapColors.shiftStep(-.00029),0);assert.equal(MapColors.shiftStep(.0003),1);assert.equal(MapColors.shiftStep(-.0003),-1);assert.equal(MapColors.shiftStep(-20),-steps);assert.equal(MapColors.shiftStep(20),steps);
 {let last=0;for(const z of [-.0004,-.0008,-.0015,-.003]){const ink=rgb(MapColors.ink(glade(1e9,z,[2e6,0,0]),gray));assert.ok(ink[2]-ink[0]>last,'a faster approach is bluer');last=ink[2]-ink[0];}}
 const dusty=layer.ngc.names[layer.ngc.values.findIndex((v,i)=>v===null&&layer.ngc.velocities[i]>1000)],hidden={id:'colour-dusty',kind:'galaxy',name:'g',p3:[5e7,0,0],ngc:dusty};
 assert.ok(dusty);assert.equal(MapColors.facts(hidden).colour,null);assert.equal(MapColors.tone(hidden),MapColors.shiftStep(MapColors.shift(hidden)),'no colour is invented behind heavy dust');
}
{
 const layer=COLOR_INDICES.globulars,value=name=>layer.values[layer.names.indexOf(name)]/100,young=object('opengc-ic2391');
 for(const [id,name] of [['omega','NGC 5139'],['opengc-ngc0104','NGC 104'],['opengc-ngc6205','NGC 6205']]){
  const o=object(id);assert.equal(MapColors.globular(o),value(name),id+' takes the Harris colour');assert.equal(MapColors.temperature(o),MapColors.colorTemperature(value(name)));
  const ink=rgb(MapColors.ink(o,'#424242'));assert.ok(ink[0]-ink[2]>50,id+' is yellow');
 }
 assert.ok(Math.abs(value('NGC 104')-.84)<1e-9&&Math.abs(value('NGC 5139')-.66)<1e-9);
 const aged={id:'colour-aged',kind:'cluster',name:'NGC 6397',p3:[7000,0,0],catalogKey:'Gaia-Clusters',catalogData:{ID:young.catalogMeasurements.find(q=>q.catalog==='Gaia-Clusters').data.ID}};
 assert.equal(MapColors.temperature(aged),MapColors.colorTemperature(value('NGC 6397')),'a measured colour comes before the isochrone age of a globular cluster');assert.equal(MapColors.facts(aged).age,0);
 for(const o of [{name:'NGC0104'},{name:'x',ngc:'NGC0104'},{name:'47 Тукана',aliases:['ngc 104']},{name:'Pal 13'},{name:'Palomar 8',aliases:['ESO 591-12','Pal 8']},{name:'Скопление',aliases:['Arp 2']}])assert.notEqual(MapColors.globular({id:'colour-alias',kind:'cluster',p3:[9000,0,0],...o}),null,JSON.stringify(o));
 for(const o of [{name:'Terzan 5'},{name:'NGC 104',catalogClass:'galaxy-cluster'},{name:'NGC 104',synthetic:true},{name:'NGC 1049'}])assert.equal(MapColors.ink({id:'colour-plain',kind:'cluster',p3:[9000,0,0],...o},'#424242'),'#424242',JSON.stringify(o));
 const core=OBJECTS.filter(o=>o.kind==='cluster'&&/шаров|· GCl/i.test(o.type||'')),known=new Set(core.map(o=>o.id)),all=[...core,...streamGlobulars.filter(o=>!known.has(o.id))],coloured=all.filter(o=>MapColors.globular(o)!==null);
 assert.equal(core.length,4);assert.ok(all.length>=65,'globular clusters of the game: '+all.length);console.log('globular clusters with a measured colour: '+coloured.length+' of '+all.length);
 assert.ok(coloured.length/all.length>.8,'more than 80% of the globular clusters have a measured colour: '+coloured.length+' of '+all.length);
}
{
 applyTheme(id);const inks=()=>JSON.stringify(OBJECTS.map(o=>[MapColors.ink(o,'#424242'),MapColors.ink(o,'#777777')])),before=inks(),time=state.cosmicTime;
 assert.notEqual(MapColors.ink(quasar,'#424242'),'#424242');assert.ok(MapColors.shift(quasar)>MapColors.shift(virgo)&&MapColors.shift(virgo)>0);
 state.current=null;state.ship.p3=quasar.p3.map(v=>v*.999);assert.equal(inks(),before,'colours are measured from the Sun wherever the ship is');
 state.ship.p3=home.slice();state.current=current;
 state.expansion=false;Cosmology.sync(state);assert.equal(inks(),before,'the expansion switch of the game does not repaint the sky');
 state.expansion=true;state.cosmicTime=5e9;Cosmology.sync(state);assert.ok(Cosmology.scale()>1.3);assert.equal(inks(),before,'colours describe the present-day sky, not the epoch of the expedition');
 state.cosmicTime=time;Cosmology.sync(state);assert.equal(inks(),before);
}
for(const o of OBJECTS)if(o.p3&&!o.synthetic&&Math.hypot(...o.p3)<MapColors.localRange)assert.equal(Cosmology.group(o)?.id,'local-group','the local shortcut follows Cosmology.group for '+o.id);
{
 MapSlice.mode='full';width=1440;height=1000;dpr=1;filter='all';state.selected=null;hover=null;MapLayers.active=false;MapLayers.visible=[];ExtendedCatalog.visible=[];ExtendedCatalog.pinned.clear();
 const originalObjects=[...OBJECTS],x=4e9,region={id:'colour-region',name:'Тестовая стена',kind:'structure',cosmicSubtype:'filament',cosmicLandmark:true,p3:[x,0,0],mapPosition:{x,y:0},
  region:{shape:'polyline',major:8e8,minor:2e8,points:[[-2e8,-8e7],[0,0],[2e8,1e8]],offsets3:[[-2e8,8e7,0],[0,0,0],[2e8,-1e8,0]]}};
 OBJECTS.splice(0,OBJECTS.length,region);cam={x,y:0,span:1.44e9};
 const render=RegionMap.render;let renders=0;RegionMap.render=function(...args){renders++;return render.apply(this,args);};RegionMap.renderCache=null;
 const draw=()=>{MapLabels.begin();RegionMap.draw();MapLabels.draw();};
 draw();assert.equal(renders,1);draw();assert.equal(renders,1,'a parked ship reuses the raster');
 state.current=null;state.ship.p3=[3e9,0,0];draw();assert.equal(renders,1,'a moved ship keeps the raster: colours do not depend on it');
 applyTheme('dark');draw();assert.equal(renders,2,'a theme change redraws cached contours');applyTheme(id);
 state.ship.p3=home.slice();state.current=current;OBJECTS.splice(0,OBJECTS.length,...originalObjects);RegionMap.render=render;RegionMap.renderCache=null;
}
{
 applyTheme(id);state.ship.p3=home.slice();state.current=current;state.selected=null;hover=null;width=1440;height=1000;cam={x:0,y:0,span:60};
 const drawn=[];ctx.fillText=text=>drawn.push([text,ctx.fillStyle]);
 const labels=(o,caption)=>{drawn.length=0;MapLabels.begin();MapLabels.add({key:'colour-label',name:'Подпись',object:o,size:10,color:'#454545',detail:caption,candidates:[{x:700,y:520,align:'left'}]});MapLabels.draw();return drawn.map(v=>v[1]);};
 assert.deepEqual(labels(proxima,'пояснение'),[MapColors.ink(proxima,'#454545'),MapColors.ink(proxima,'#999999')],'a map label and its caption take the colour of the object');
 const named=test=>OBJECTS.find(o=>o.p3&&test(o)&&MapDetails.mapLabelName(o,false)),distant=named(o=>MapColors.tone(o)>12),plain=named(o=>o.kind==='nebula');
 assert.ok(distant&&plain);assert.deepEqual(labels(distant),[MapColors.ink(distant,'#454545')],'a redshifted object has a redshifted label');assert.notEqual(MapColors.ink(distant,'#454545'),paint('#454545'));
 assert.deepEqual(labels(plain),[paint('#454545')],'an uncoloured object keeps the neutral label');
 state.selected=proxima.id;assert.deepEqual(labels(proxima),[MapColors.ink(proxima,'#171717')],'the selected label keeps its emphasis');state.selected=null;
 const annotate=o=>{drawn.length=0;MapLabels.begin();Object.assign(MapAnnotations,{hits:[],notableBoxes:[],filteredGlyphs:[],structureLabels:[],originBox:null});MapAnnotations.place({key:'colour-note',name:'Заметка',object:o,p:{x:700,y:520},size:10,alpha:1},[]);return drawn.map(v=>v[1]);};
 assert.deepEqual(annotate(sirius),[MapColors.ink(sirius,'#454545')],'annotation labels follow the same rule');
 assert.deepEqual(labels(andromeda),[MapColors.ink(andromeda,'#454545')],'an approaching galaxy has a blue label');{const ink=rgb(MapColors.ink(andromeda,'#454545'));assert.ok(ink[2]>ink[0]);}
 applyTheme(light);
 assert.deepEqual(labels(proxima,'Расстояние'),[MapColors.ink(proxima,'#454545'),'#707070'],'white-spectrum map captions are neutral but object names retain the spectrum');
 state.selected=proxima.id;
 assert.deepEqual(labels(proxima,'ЦЕЛЬ · 4,24 св. лет'),[MapColors.ink(proxima,'#171717'),'#454545'],'white-spectrum target information stays neutral');
 const stroke=ctx.stroke, inks=[];
 try {
  ctx.stroke=()=>inks.push(ctx.strokeStyle);
  drawSymbol(proxima,{x:700,y:520},true);
  assert.ok(inks.includes(MapColors.ink(proxima,'#171717')),'a selected star retains its spectral marker');
  assert.deepEqual(inks.slice(-4),['#555555','#555555','#555555','#555555'],'white-spectrum selection brackets are neutral');
 } finally {
  ctx.stroke=stroke;state.selected=null;
 }
 for(const palette of [id,light]){
  applyTheme(palette);
  const spectral=MapColors.ink(proxima,'#424242'), alpha=object('alpha'), alphaInk=MapColors.ink(alpha,'#424242');
  assert.notEqual(spectral,'#424242');
  for(const step of ['zoom','propulsion','star','card']){
   state.tutorialStep=step;
   assert.equal(MapColors.ink(proxima,'#424242'),'#424242',palette+' Proxima marker at '+step);
   assert.deepEqual(labels(proxima),[paint('#454545')],palette+' Proxima label at '+step);
   assert.equal(MapColors.ink(alpha,'#424242'),alphaInk,palette+' the other star keeps its colour at '+step);
  }
  state.tutorialStep=null;
  assert.equal(MapColors.ink(proxima,'#424242'),spectral,palette+' Proxima is spectral after the tutorial');
 }
 applyTheme('dark');assert.deepEqual(labels(proxima,'пояснение'),[paint('#454545'),paint('#999999')],'monochrome themes keep neutral labels');assert.deepEqual(annotate(sirius),[paint('#454545')]);
 delete ctx.fillText;
}
applyTheme('dark');assert.equal(theme,'dark');assert.equal(paint('#424242'),'#bdbdbd');
console.log('PASS spectrum theme: bootstrap table, unchanged monochrome inks, spectral temperatures, open-cluster ages, globular colours, measured and modelled shifts from the Sun, galaxy colours, blueshift, graded filaments, coloured labels, ship-independent rasters');
}`);
