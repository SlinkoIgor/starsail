import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const harness=fs.readFileSync('tests/verify-map.mjs','utf8').split('\nrun(`')[0]+'\nexport {context,run};';
const {context,run}=await import('data:text/javascript,'+encodeURIComponent(harness)+'#sky-videos');
context.URL=URL;
const index=run('SKY_VIDEO_INDEX'),source=JSON.parse(fs.readFileSync('data-tools/sky-sources/media-videos.json'));
assert.ok(index.videoCount>800,'outreach videos for the whole catalogue, not a few cards');
assert.deepEqual(Object.keys(index.files).sort(),['esahubble','esawebb','eso']);
const files={},all={};
for(const [publisher,entry] of Object.entries(index.files)){
 const name=entry.url.split('?')[0],data=JSON.parse(fs.readFileSync('dist/'+name));files[name]=fs.readFileSync('dist/'+name,'utf8');
 assert.equal(Object.keys(data.videos).length,entry.count);
 for(const [id,v] of Object.entries(data.videos)){
  context.videoCheck={id,publisher,v};
  assert.ok(run('SkyVideos.valid(videoCheck.id,videoCheck.publisher,videoCheck.v)'),id);
  assert.ok(v.targets.length&&v.targets.every(k=>index.targets[k].includes(id)),'index and payload agree: '+id);
  assert.ok(v.durationSeconds<=source.maxSeconds&&!/\s$/.test(v.band),id);
  all[id]=v;
 }
}
for(const r of source.records){
 assert.equal(r.availability.status,200,r.id);
 assert.ok(/^video\/(?:mp4|x-m4v)/.test(r.availability.contentType)||r.availability.contentType.startsWith('application/octet-stream'),r.id);
 assert.ok(!/hubblecast \d|episode|trailer|press conference/i.test(r.title),'episodes are not object videos: '+r.id);
}
const clips=new Set(Object.values(all).map(v=>v.title.toLowerCase().replace(/\W+/g,' ').trim()+'|'+v.durationSeconds));
assert.equal(clips.size,Object.keys(all).length,'a clip republished by another archive is shown once');
assert.ok(!all['video-esahubble-astro_bo']&&all['video-eso-eso1006e'],'the earliest publication of a shared clip is kept');
const photoIds=new Set(Object.values(run('SKY_PHOTO_INDEX.targets')).flat());
assert.ok(Object.keys(all).every(id=>!photoIds.has(id)),'videos never enter the photograph index');
context.videoFiles=files;
run(`
const science=JSON.stringify(OBJECTS.map(o=>[o.id,o.p3,o.d,o.facts,o.source]));
const photoDomain=OBJECTS.map(o=>SkyGuide.hasObservatoryPhoto(o));
for(const [file,text] of Object.entries(videoFiles))SkyVideos.cache.set(file.match(/sky-videos-(\\w+)\\.json/)[1],JSON.parse(text).videos);
assert.equal(JSON.stringify(OBJECTS.map(o=>SkyGuide.hasObservatoryPhoto(o))),JSON.stringify(photoDomain),'animations do not change the photo filter');
for(const id of ['orion','andromeda','opengc-ngc3372','opengc-ngc6611','proxima']){
 const o=object(id)||ExtendedCatalog.get(id),clips=SkyVideos.media(o);
 assert.ok(clips.length>0&&clips.length<=SkyVideos.limit,'videos for '+id);
 const media=SkyGuide.media(o);assert.ok(clips.every(v=>media.includes(v)),'gallery includes the clips: '+id);
 assert.equal(media.length,new Set(media.map(p=>p.url)).size,'no duplicate URLs: '+id);
 const gallery=SkyGuide.gallery(o);
 for(const v of clips)assert.ok(gallery.includes('data-video-src="'+SkyGuide.escape(v.url)+'"')&&gallery.includes(SkyGuide.escape(v.credit)),'playable, credited clip: '+v.id);
 assert.ok(media.findIndex(p=>p.format==='video'&&/^video-/.test(p.id))<=2,'clips follow the first photographs: '+id);
 assert.equal(SkyVideos.media(JSON.parse(JSON.stringify(o))).map(v=>v.id).join(),clips.map(v=>v.id).join(),'restored identity: '+id);
}
const orion=SkyVideos.media(object('orion'));
assert.equal(orion.length,SkyVideos.limit,'busy objects are capped');
assert.ok(new Set(orion.map(v=>v.style)).size>=3,'the cap mixes zooms, pans and visualisations');
assert.ok(SkyVideos.ids(object('orion')).length>orion.length);
const ngc248=[...SkyVideos.cache.values()].flatMap(Object.values).find(v=>v.title==='Zoom in on NGC 248');
assert.equal(JSON.stringify(ngc248.targets),'["deep-sky:ngc248"]','a host named only in the caption does not receive the zoom');
assert.ok(!SkyVideos.media(object('smc')).some(v=>v.id===ngc248.id));
assert.equal(SkyVideos.ids({id:'not-a-real-id',name:'Туманность Ориона'}).length,0,'no clip from a display label');
assert.equal(SkyVideos.ids({id:'arrival-star:test',synthetic:true}).length,0);
assert.equal(SkyVideos.valid('video-eso-x','eso',{id:'video-eso-x',format:'video',title:'x',credit:'x',rights:'x',description:'x',mediaType:'observation',style:'zoom',
 url:'https://example.org/videos/x.mp4',poster:'https://cdn.eso.org/videos/videoframe/x.jpg',source:'https://www.eso.org/public/videos/x/'}),false,'foreign video hosts are rejected');
assert.equal(JSON.stringify(OBJECTS.map(o=>[o.id,o.p3,o.d,o.facts,o.source])),science,'videos never change science');
SkyVideos.cache.clear();
`);
const requests=[];
context.fetch=async url=>{requests.push(url);return {ok:true,json:async()=>JSON.parse(fs.readFileSync('dist/'+url.split('?')[0]))};};
await run("Promise.all([SkyVideos.ensure(object('orion')),SkyVideos.ensure(object('orion'))])");
assert.equal(new Set(requests).size,requests.length,'concurrent cards share publisher requests');
assert.ok(run("SkyVideos.media(object('orion')).length>0"));
run('SkyVideos.cache.clear();SkyVideos.failed.clear();');
context.fetch=async()=>({ok:true,json:async()=>({version:1,videos:{bad:{}}})});
await run("SkyVideos.ensure(object('orion'))");
assert.ok(run('SkyVideos.failed.size>0')&&run('SkyVideos.cache.size===0'),'invalid metadata fails closed');
assert.ok(run("SkyGuide.gallery(object('orion')).includes('data-photo-retry')"),'a failed archive offers retry');
context.PARUS_CATALOG_FILES=files;
run('SkyVideos.failed.clear();');
await run("SkyVideos.ensure(object('orion'))");
assert.ok(run("SkyVideos.media(object('orion')).length>0"),'retry and standalone embedded metadata');
execFileSync('python3',['-B','-c',String.raw`
import importlib.util
import sys
sys.path.insert(0,'data-tools')
spec=importlib.util.spec_from_file_location('v','data-tools/fetch-outreach-videos.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
assert m.kind_of('Zoom into the Cartwheel Galaxy','')==('observation','zoom')
assert m.kind_of('3D journey through the Orion Nebula','')==('reconstruction','model')
assert m.kind_of('Artist’s impression of WASP-107b','')==('diagram','artist')
assert m.kind_of('Webb image of a nebula','',['Pans'])==('observation','pan')
assert m.kind_of('Betelgeuse before and after dimming','')==(None,None)
assert m.NOT_OBJECT_VIDEO.search('Time-lapse Video of VISTA at Work') and m.NOT_OBJECT_VIDEO.search('Hubblecast 106: Orion')
assert m.subjects_of('Solar System : Planet', []) is None
assert m.seconds('1 m 20 s')==80 and m.seconds('') is None
row='<tr><td class="title">Id:</td><td>x1</td></tr><tr><td class="title">Name:</td><td><a href="#">NGC 1</a></td></tr>'
assert m.extract('<h1>Zoom on NGC 1</h1>'+row,'eso','x1')[1]=='unknown-duration', 'ESO td headers are read'
spec=importlib.util.spec_from_file_location('b','data-tools/build-sky-videos.py')
b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
assert b.duration(120)=='2 мин' and b.duration(65)=='1 мин 5 с' and b.duration(30)=='30 с'
aliases={}
video={'archiveTitle':'Zoom in on NGC 248','sourceCaption':'This zoom shows NGC 248 in the Small Magellanic Cloud. More.'}
assert b.stated_targets(video,['NGC 248','Small Magellanic Cloud'],aliases)==['NGC 248']
video={'archiveTitle':'A nebula in the south','sourceCaption':'The Small Magellanic Cloud hosts NGC 248. More.'}
assert b.stated_targets(video,['NGC 248','Small Magellanic Cloud'],aliases)==['Small Magellanic Cloud']
`]);
execFileSync('python3',['-B','data-tools/build-sky-videos.py','--check']);
console.log('PASS outreach videos: '+index.videoCount+' attributed ESA/Hubble, ESA/Webb and ESO clips with stated primary targets, capped galleries, separate photo filter, lazy loading, failure/retry, standalone and deterministic rebuild');
