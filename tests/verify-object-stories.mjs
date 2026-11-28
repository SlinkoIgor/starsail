import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
const harness=fs.readFileSync('tests/verify-map.mjs','utf8').split('\nrun(`')[0]+'\nexport {context,run};';
const {context,run}=await import('data:text/javascript,'+encodeURIComponent(harness)+'#object-stories');
context.URL=URL;
const index=run('OBJECT_STORIES_INDEX'),source=JSON.parse(fs.readFileSync('data-tools/sky-sources/object-stories.json'));
assert.ok(index.counts.stories>7500&&index.counts.leads>7000,'descriptions cover the whole linked catalogue, not a few hand-picked cards');
assert.ok(index.counts.sections>300&&index.counts.discoveries>3000);
const shards={};
for(const [n,entry] of Object.entries(index.files)){
 const data=JSON.parse(fs.readFileSync('dist/'+entry.url.split('?')[0]));
 assert.equal(data.version,1);assert.equal(Object.keys(data.stories).length,entry.count);
 shards[entry.url.split('?')[0]]=fs.readFileSync('dist/'+entry.url.split('?')[0],'utf8');
 for(const [article,story] of Object.entries(data.stories)){
  context.storyCheck={article,story,n};
  assert.ok(run('ObjectStories.shard(storyCheck.article)===storyCheck.n'),'Python and browser shards agree: '+article);
  assert.ok(run('ObjectStories.valid(storyCheck.story)'),article);
  assert.ok(!/Пояснение причин|Википедия:К |снять этот шаблон|This article (?:needs|may)/.test(story.lead||''),'maintenance banners are not part of a description: '+story.title);
  assert.ok(story.language==='ru'||story.lead===undefined&&story.sections===undefined,'only Russian articles give the card its text: '+story.title);
  assert.ok([story.lead,...(story.sections||[]).map(p=>p.text)].filter(Boolean).every(t=>/[а-яё]/i.test(t)),'description text is Russian: '+story.title);
  assert.ok((story.discovery?.by||[]).every(name=>!/[A-Za-z]/.test(name)),'discoverers are named in Russian: '+story.title);
 }
}
for(const story of Object.values(source.stories)){
 const d=story.discovery;if(!d)continue;
 const text=[story.lead,...Object.values(story.sections).map(s=>s.text)].join(' ');
 if(d.year&&story.language==='en')assert.ok(text.includes(String(d.year)),'an English discovery year is stated by its article: '+story.title);
 assert.ok(d.by.every(name=>d.wikidataDiscoverers.includes(name)),'discoverers come from Wikidata only: '+story.title);
 if(d.year)assert.ok(d.wikidataYears.includes(d.year),'years come from Wikidata only: '+story.title);
}
const title=t=>Object.values(source.stories).find(s=>s.title===t);
assert.equal(title('Галактика Андромеды').discovery,undefined,'Wikidata 1964 for M31 is not confirmed by either article');
assert.equal(title('Конская Голова (туманность)').discovery,undefined,'an unconfirmed Wikidata discoverer is dropped');
assert.deepEqual([title('Крабовидная туманность').discovery.by,title('Крабовидная туманность').discovery.year],[['Джон Бевис'],1731]);
assert.equal(title('Проксима Центавра').discovery.year,1915);
assert.ok(!title('Туманность Улитка').lead.startsWith('Переименовать'),'leading rename banner removed');
context.storyShards=shards;
run(`
const science=JSON.stringify(OBJECTS.map(o=>[o.id,o.p3,o.d,o.facts,o.source]));
assert.equal(ObjectStories.article({id:'arrival-star:test',synthetic:true}),null);
assert.equal(ObjectStories.article({id:'not-a-real-id',name:'Туманность Ориона'}),null,'no description guessed from a display label');
for(const [file,text] of Object.entries(storyShards)){const n=file.match(/-(\\d+)\\.json$/)[1];ObjectStories.cache.set(n,JSON.parse(text).stories);}
const narratedCards=[];
for(const id of ['orion','andromeda','sol','proxima','sirius','centaurus','milkyway','3c273','lalande']){
 const o=object(id),story=ObjectStories.story(o);assert.ok(story&&story.lead,'description for '+id);
 assert.equal(ObjectStories.story(JSON.parse(JSON.stringify(o))),story,'restored identity: '+id);
 $('objectStories').innerHTML='';
 showObject(id);const box=$('objectStories'),card=$('dialogContent').innerHTML,narrated=card.includes('quest-lead');
 assert.equal(card.includes('id="objectStories"'),!narrated,'a quest narrative replaces the description: '+id);
 if(narrated){narratedCards.push(id);$('infoDialog').close();continue;}
 assert.equal(box.hidden,false,id);
 assert.ok(box.innerHTML.includes('object-story-lead')&&box.innerHTML.includes('CC BY-SA 4.0'),'attributed lead: '+id);
 assert.ok(box.innerHTML.includes('https://ru.wikipedia.org/wiki/'),'source link to the same article: '+id);
 assert.ok(!box.innerHTML.includes('lang="en"')&&!box.innerHTML.includes('на английском'),'no English text: '+id);
 assert.ok(card.indexOf('</h2>')<card.indexOf('objectStories')&&card.indexOf('objectStories')<card.indexOf('stellarMedia'),'description sits between the title and the gallery: '+id);
 if(card.includes('quest-story'))assert.ok(card.indexOf('quest-story')<card.indexOf('objectStories'),'quest membership stays above the description: '+id);
 $('infoDialog').close();
}
assert.deepEqual([...narratedCards],['orion','andromeda','proxima','sirius'],'cards with a quest narrative carry no separate description');
const orion=ObjectStories.story(object('orion'));
assert.ok(orion.sections.some(s=>s.kind==='observing'),'observing notes for the Orion Nebula');
{const html=ObjectStories.html(object('orion'));
 assert.ok(html.includes('data-kind="observing" open>'),'observing notes are expanded');
 assert.ok(/data-kind="history">/.test(html),'other sections stay collapsed');
 assert.ok(html.includes('https://telescopius.com/deep-sky-objects/m-42/'));
 assert.ok(html.includes('https://stellarium-web.org/skysource/M42'));}
assert.ok(ObjectStories.links(object('betelgeuse'),null).includes('astrobin.com/search/?q=Betelgeuse'),'stars are searched on AstroBin by their English name');
assert.ok(!ObjectStories.links(object('betelgeuse'),null).includes('telescopius'),'Telescopius only for deep-sky designations');
showObject('sol');{const box=$('objectStories').innerHTML;
 assert.ok(box.includes('astrobin.com/search/?q=Sun"'),'amateur solar photographs are found by the article name');
 assert.ok(!box.includes('telescopius')&&!box.includes('stellarium-web'),'no planner links without a catalogue designation');}
$('infoDialog').close();
assert.ok(ObjectStories.html({...object('orion'),name:'<b>x</b>'}).indexOf('<b>x</b>')<0);
{const [article]=[...ObjectStories.cache.values()].flatMap(Object.entries).find(([,s])=>s.language==='en'&&s.discovery?.year),find=ObjectStories.article;
 ObjectStories.article=()=>article;const html=ObjectStories.html({id:'test',name:'Тест'});ObjectStories.article=find;
 assert.ok(html.includes('Открытие:')&&html.includes('подтверждено статьёй')&&!html.includes('object-story-lead')&&!html.includes('en.wikipedia'),'an English-only article keeps only the Russian discovery line');}
assert.equal(ObjectStories.valid({language:'en',title:'X',lead:'An English paragraph.'}),false,'English text is rejected');
assert.equal(ObjectStories.valid({language:'ru',title:'X',discovery:{by:['William Herschel'],year:1784}}),false,'discoverers in Latin script are rejected');
assert.equal(JSON.stringify(OBJECTS.map(o=>[o.id,o.p3,o.d,o.facts,o.source])),science,'descriptions never change science');
ObjectStories.cache.clear();
`);
const requests=[];
context.fetch=async url=>{requests.push(url);return {ok:true,json:async()=>JSON.parse(fs.readFileSync('dist/'+url.split('?')[0]))};};
await run("Promise.all([ObjectStories.ensure(object('orion')),ObjectStories.ensure(object('orion'))])");
assert.equal(requests.length,1,'concurrent cards share one shard request');
assert.ok(run("!!ObjectStories.story(object('orion'))"));
run('ObjectStories.cache.clear();ObjectStories.failed.clear();');
context.fetch=async()=>({ok:true,json:async()=>({version:1,stories:{bad:{language:'xx'}}})});
await run("ObjectStories.ensure(object('orion'))");
assert.ok(run('ObjectStories.failed.size>0')&&run('ObjectStories.cache.size===0'),'invalid shards fail closed');
context.PARUS_CATALOG_FILES=shards;
run('ObjectStories.failed.clear();');
await run("ObjectStories.ensure(object('orion'))");
assert.ok(run("!!ObjectStories.story(object('orion'))"),'standalone embedded shards');
execFileSync('python3',['-B','-c',String.raw`
import importlib.util
spec=importlib.util.spec_from_file_location('s','data-tools/fetch-object-stories.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
assert m.clean_lead('Эта страница требует существенной переработки. Пояснение причин и обсуждение — на странице Википедия:К улучшению/3 декабря 2025. NGC 4631 — галактика.')=='NGC 4631 — галактика.'
assert m.clean_lead('Сегин — звезда. Не следует путать со звездой гамма Волопаса того же названия.').endswith('того же названия.'), 'a content hatnote inside the text is kept'
assert m.year_of('1915-01-01T00:00:00Z','9')==1915 and m.year_of('+1731-00-00T00:00:00Z','9')==1731
assert m.year_of('1600-01-01T00:00:00Z','7') is None and m.year_of('-0500-01-01T00:00:00Z','9') is None
assert m.mentioned('Уильям Гершель','открыта Гершелем в 1784 году') and not m.mentioned('Антонио Матео Лаос','Флеминг')
assert m.trim('Первое предложение. Второе предложение длиннее.',25)==('Первое предложение.',True)
assert m.sentences('Расстояние ок. 5 св. лет. Далее.')==['Расстояние ок. 5 св. лет.','Далее.']
`]);
execFileSync('python3',['-B','data-tools/build-object-stories.py','--check']);
console.log('PASS object stories: '+index.counts.stories+' attributed descriptions, confirmed discovery facts, observer links, lazy shards, failure/retry, standalone and deterministic rebuild');
