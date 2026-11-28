'use strict';
const ObjectStories = {
  cache:new Map(),pending:new Map(),failed:new Set(),
  labels:{observing:'Наблюдателю',name:'Название',history:'История',facts:'Интересные факты',culture:'В культуре'},
  article(o) {
    if(typeof WIKIPEDIA_INDEX==='undefined'||typeof Wikipedia==='undefined')return null;
    const ids=[...new Set(Wikipedia.objectIds(o).map(id=>WIKIPEDIA_INDEX.targets[id]).filter(Boolean))];
    return ids.length===1?ids[0]:null;
  },
  shard(id) {
    let h=2166136261;
    for(let i=0;i<id.length;i++)h=Math.imul(h^id.charCodeAt(i),16777619);
    return String((h>>>0)%OBJECT_STORIES_INDEX.shardCount);
  },
  story(o) {
    const id=this.article(o);
    return id?this.cache.get(this.shard(id))?.[id]||null:null;
  },
  missing(o) {
    const id=this.article(o);
    return !!id&&!this.cache.has(this.shard(id))&&!this.failed.has(this.shard(id));
  },
  valid(s) {
    const text=v=>typeof v==='string'&&v.length>0&&v.length<4000;
    if(!s||!['ru','en'].includes(s.language)||!text(s.title))return false;
    if(s.language!=='ru'&&(s.lead!==undefined||s.sections!==undefined))return false;
    if(s.lead!==undefined&&!text(s.lead))return false;
    if(s.sections!==undefined&&!(Array.isArray(s.sections)&&s.sections.every(p=>Object.hasOwn(this.labels,p.kind)&&text(p.text)&&text(p.heading))))return false;
    const d=s.discovery;
    if(d!==undefined&&!(d&&(d.by===undefined||Array.isArray(d.by)&&d.by.every(n=>text(n)&&!/[A-Za-z]/.test(n)))&&(d.year===undefined||Number.isInteger(d.year))))return false;
    return !!(s.lead||s.sections||s.discovery);
  },
  async ensure(o) {
    const id=this.article(o);
    if(!id)return false;
    const s=this.shard(id);
    if(this.cache.has(s)||this.failed.has(s))return false;
    if(!this.pending.has(s))this.pending.set(s,Promise.resolve().then(async()=>{
      try {
        const entry=OBJECT_STORIES_INDEX.files[s],embedded=globalThis.PARUS_CATALOG_FILES?.[entry.url.split('?')[0]];
        let data;
        if(embedded)data=JSON.parse(embedded);
        else {const response=await fetch(entry.url);if(!response.ok)throw Error('Object stories HTTP '+response.status);data=await response.json();}
        if(data.version!==1||!data.stories||Object.keys(data.stories).length!==entry.count)throw Error('Object stories version');
        for(const [key,story] of Object.entries(data.stories))if(this.shard(key)!==s||!this.valid(story))throw Error('Object stories record');
        this.cache.set(s,data.stories);
      } catch {this.failed.add(s);}
      finally {this.pending.delete(s);}
    }));
    await this.pending.get(s);
    return true;
  },
  designations(o) {
    const names=[o.name,...String(o.name||'').split(' · '),...(o.aliases||[]),o.ngc||''].flatMap(n=>String(n).split(' · ')).map(n=>n.trim());
    const found={};
    for(const name of names) {
      const deep=name.match(/^(M|NGC|IC)\s*(\d{1,4}[A-Z]?)$/i),hip=name.match(/^HIP\s*(\d+)$/i);
      if(deep&&!found.deep)found.deep=[deep[1].toUpperCase(),deep[2].toUpperCase()];
      if(hip&&!found.hip)found.hip=hip[1];
    }
    return found;
  },
  links(o,story) {
    const d=this.designations(o),esc=SkyGuide.escape,links=[];
    const label=d.deep?d.deep.join(' '):d.hip?'HIP '+d.hip:'',article=this.article(o);
    const english=article&&WIKIPEDIA_INDEX.articles[article]?.[0]?.replace(/\s*\([^)]*\)$/,'');
    const query=d.deep?label:english||label;
    if(query)links.push(['https://www.astrobin.com/search/?q='+encodeURIComponent(query),'AstroBin — снимки любителей']);
    if(d.deep)links.push(['https://telescopius.com/deep-sky-objects/'+d.deep[0].toLowerCase()+'-'+d.deep[1].toLowerCase()+'/','Telescopius — планирование съёмки']);
    if(label)links.push(['https://stellarium-web.org/skysource/'+encodeURIComponent(label.replace(/\s+/g,'')),'Stellarium Web — найти на небе']);
    return links.map(([url,text])=>'<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(text)+' ↗</a>').join('');
  },
  discoveryText(d) {
    if(!d)return '';
    const by=(d.by||[]).join(', ');
    return by&&d.year?by+', '+d.year+' г.':by||(d.year?d.year+' г.':'');
  },
  html(o) {
    const story=this.story(o),esc=SkyGuide.escape,links=this.links(o,story);
    if(!story&&!links)return '';
    const more=s=>s?' <span class="object-story-more">…</span>':'';
    let body='';
    if(story?.lead)body+='<p class="object-story-lead">'+esc(story.lead)+more(story.leadTruncated)+'</p>';
    const discovery=this.discoveryText(story?.discovery);
    if(discovery)body+='<p class="object-story-discovery"><b>Открытие:</b> '+esc(discovery)+'</p>';
    for(const part of story?.sections||[]) {
      const open=part.kind==='observing'?' open':'';
      body+='<details class="object-story-part" data-kind="'+part.kind+'"'+open+'><summary>'+this.labels[part.kind]+
        '</summary><p>'+esc(part.text)+more(part.truncated)+'</p></details>';
    }
    if(story?.lead||story?.sections) {
      const url='https://ru.wikipedia.org/wiki/'+encodeURIComponent(story.title.replace(/ /g,'_'));
      body+='<p class="object-story-source">Текст: <a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">Википедия, «'+esc(story.title)+'» ↗</a> · CC BY-SA 4.0'+
        (discovery?' · открытие: Wikidata (CC0)':'')+'</p>';
    } else if(discovery)body+='<p class="object-story-source">Открытие: Wikidata (CC0), подтверждено статьёй Википедии</p>';
    if(links)body+='<p class="object-story-links"><span>Любителям астрономии:</span> '+links+'</p>';
    return '<h3>Об объекте</h3>'+body;
  },
  render(o,box) {
    const html=this.html(o);
    box.hidden=!html;
    box.innerHTML=html;
  },
  async mount(o) {
    const box=document.getElementById('objectStories');
    if(!box||typeof OBJECT_STORIES_INDEX==='undefined')return;
    this.render(o,box);
    if(!this.missing(o))return;
    await this.ensure(o);
    if(box.isConnected&&document.getElementById('infoDialog')?.dataset.objectId===o.id)this.render(o,box);
  },
};
globalThis.ObjectStories=ObjectStories;
