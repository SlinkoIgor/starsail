'use strict';
const SkyVideos = {
  cache:new Map(),pending:new Map(),failed:new Set(),
  hosts:{esahubble:['https://cdn.esahubble.org','/archives/videos/','https://esahubble.org'],
    esawebb:['https://cdn.esawebb.org','/archives/videos/','https://esawebb.org'],
    eso:['https://cdn.eso.org','/videos/','https://www.eso.org']},
  ids(o) {return typeof SKY_VIDEO_INDEX==='undefined'?[]:[...new Set(SkyPhotos.keys(o).flatMap(k=>SKY_VIDEO_INDEX.targets[k]||[]))];},
  publisher(id) {return id.match(/^video-(esahubble|esawebb|eso)-/)?.[1];},
  valid(id,p,v) {
    const host=this.hosts[p];
    if(!host||v.id!==id||v.format!=='video'||this.publisher(id)!==p||!v.title||!v.credit||!v.rights||!v.description)return false;
    try {
      const url=new URL(v.url),poster=new URL(v.poster),source=new URL(v.source);
      return url.origin===host[0]&&url.pathname.startsWith(host[1])&&/\.(?:mp4|m4v)$/.test(url.pathname)&&
        poster.origin===host[0]&&poster.pathname.startsWith(host[1]+'videoframe/')&&source.origin===host[2]&&
        ['observation','composite','diagram','reconstruction'].includes(v.mediaType)&&this.styles.includes(v.style);
    } catch {return false;}
  },
  styles:['zoom','pan','compare','timelapse','model','artist'],limit:6,
  media(o) {
    const clips=this.ids(o).map(id=>this.cache.get(this.publisher(id))?.[id]).filter(Boolean)
      .sort((a,b)=>this.styles.indexOf(a.style)-this.styles.indexOf(b.style)||String(b.date).localeCompare(String(a.date))||a.id.localeCompare(b.id));
    const picked=[],groups=this.styles.map(s=>clips.filter(v=>v.style===s));
    for(let round=0;picked.length<this.limit&&groups.some(g=>g.length>round);round++)
      for(const g of groups)if(g[round]&&picked.length<this.limit)picked.push(g[round]);
    return picked;
  },
  missing(o) {return [...new Set(this.ids(o).map(id=>this.publisher(id)).filter(p=>p&&!this.cache.has(p)))];},
  async ensure(o) {
    const sources=this.missing(o).filter(p=>!this.failed.has(p));
    if(!sources.length)return false;
    await Promise.all(sources.map(p=>{
      if(!this.pending.has(p))this.pending.set(p,Promise.resolve().then(async()=>{
        try {
          const entry=SKY_VIDEO_INDEX.files[p],embedded=globalThis.PARUS_CATALOG_FILES?.[entry.url.split('?')[0]];
          let data;
          if(embedded)data=JSON.parse(embedded);
          else {const response=await fetch(entry.url);if(!response.ok)throw Error('Video metadata HTTP '+response.status);data=await response.json();}
          if(data.version!==1||!data.videos||Object.keys(data.videos).length!==entry.count)throw Error('Video metadata version');
          for(const [id,v] of Object.entries(data.videos))if(!this.valid(id,p,v))throw Error('Video metadata record');
          this.cache.set(p,data.videos);
        } catch {this.failed.add(p);}
        finally {this.pending.delete(p);}
      }));
      return this.pending.get(p);
    }));
    return true;
  },
};
globalThis.SkyVideos=SkyVideos;
