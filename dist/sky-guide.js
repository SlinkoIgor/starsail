'use strict';
// Earth-facing J2000 finding charts. Independent of expedition time, map
// projection, navigation coordinates and photographic plate/image selection.
const SkyGuide = {
  rad: Math.PI / 180,
  escape(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); },
  hasDirection(o) {
    return !!o && !o.synthetic && Number.isFinite(o.raDeg) && o.raDeg >= 0 && o.raDeg < 360 &&
      Number.isFinite(o.decDeg) && Math.abs(o.decDeg) <= 90;
  },
  eligible(o) { return this.hasDirection(o) && o.kind === 'star'; },
  catalogueKey(s) { return String(s).toLowerCase().replace(/messier/g,'m').replace(/\b(ngc|ic|m)\s*0*(\d+)/g,'$1$2').replace(/[^a-z0-9*+.-]/g,''); },
  identityKeys(o) {
    return SkyPhotos.ownNames(o).map(s=>this.catalogueKey(s));
  },
  visualCollection(o) {
    if (!['nebula','cluster','galaxy'].includes(o.kind)) return null;
    for (const id of this.identityKeys(o)) {
      if (/^m([1-9]\d?|10\d|110)$/.test(id)) return 'Мессье';
      if (SKY_GUIDE_DATA.visualTargets?.some(q=>this.catalogueKey(q[0])===id)) return 'Колдуэлла';
    }
    return null;
  },
  observingEvidence(o) {
    const identifiers=this.identityKeys(o);
    return SKY_GUIDE_DATA.observingEvidence?.find(q=>q.kind===o.kind&&q.identifiers.some(id=>identifiers.includes(this.catalogueKey(id))))||null;
  },
  observing(o) {
    if (!this.hasDirection(o)) return null;
    // Finding charts are for naked-eye targets and the Sun's stellar neighbours.
    // The 25 ly radius matches the existing nearby-stars collection.
    // Never borrow a host galaxy's brightness for its black hole/pulsar.
    if (!['star','nebula','cluster','galaxy','quasar'].includes(o.kind)) return null;
    const v=this.magnitude(o), stellar=o.kind==='star'||o.kind==='quasar',
      major=o.angularMajorArcmin, minor=o.angularMinorArcmin,
      surface=v!==null&&major>0&&minor>0 ? v+2.5*Math.log10(Math.PI*major*minor*900) : null;
    const collection=this.visualCollection(o),evidence=this.observingEvidence(o),
      nakedEye=!!evidence?.nakedEye || v!==null && v<=6.5 && (stellar || surface===null || surface<=23),
      nearby=o.kind==='star' && Number.isFinite(o.d) && o.d>=0 && o.d<=25;
    if (!nakedEye && !nearby) return null;
    return {v, surface, collection, evidence, nakedEye, nearby,
      text:evidence?.nakedEye?'Видно глазом на тёмном небе':stellar ? this.visibility(o).text : 'Видно глазом на тёмном небе'};
  },
  canChart(o) { return !!this.observing(o); },
  constellation(ra, dec) {
    if (!Number.isFinite(ra) || !Number.isFinite(dec) || Math.abs(dec) > 90) return null;
    // IAU 1976 precession, J2000 -> B1875 (the epoch of Roman's boundaries).
    // This small independent transform is verified against Astropy; a star's
    // historical Bayer/Flamsteed designation is not a boundary assignment.
    const r = this.rad, t = (2415020.31352 - 25 * 365.242198781 - 2451545) / 36525,
      zeta = (2306.2181*t + .30188*t*t + .017998*t*t*t) / 3600*r,
      z = (2306.2181*t + 1.09468*t*t + .018203*t*t*t) / 3600*r,
      theta = (2004.3109*t - .42665*t*t - .041833*t*t*t) / 3600*r,
      a = ra*r + zeta, b = dec*r,
      A = Math.cos(b)*Math.sin(a),
      B = Math.cos(theta)*Math.cos(b)*Math.cos(a) - Math.sin(theta)*Math.sin(b),
      C = Math.sin(theta)*Math.cos(b)*Math.cos(a) + Math.cos(theta)*Math.sin(b),
      hour = ((Math.atan2(A,B)+z)/r % 360 + 360) % 360 / 15,
      latitude = Math.asin(Math.max(-1,Math.min(1,C)))/r;
    return SKY_GUIDE_DATA.boundaries.find(q => hour >= q[0] && hour < q[1] && latitude >= q[2])?.[3] || null;
  },
  separation(a, b) {
    const r = this.rad, x = a[1]*r, y = b[1]*r, d = (a[0]-b[0])*r;
    return 2*Math.asin(Math.min(1,Math.sqrt(Math.sin((x-y)/2)**2 + Math.cos(x)*Math.cos(y)*Math.sin(d/2)**2)))/r;
  },
  latitudeLimits(decMin, decMax = decMin) {
    if (![decMin,decMax].every(Number.isFinite) || decMin < -90 || decMax > 90 || decMin > decMax) return null;
    // At upper culmination h = 90° - |latitude - declination|. "Whole"
    // means every part can rise, each at its own sidereal time, not all at once.
    return {whole:[Math.max(-90,decMax-90),Math.min(90,decMin+90)],
      partial:[Math.max(-90,decMin-90),Math.min(90,decMax+90)]};
  },
  latitudeText(range) {
    if (!range) return 'Диапазон пока неизвестен';
    const [south,north]=range, latitude=n=>n===0?'экватора':'≈ '+Math.abs(n).toLocaleString('ru-RU',{maximumFractionDigits:0})+'° '+(n>0?'с. ш.':'ю. ш.');
    if (south===-90 && north===90) return 'С любых широт';
    if (south===-90) return 'Южнее '+latitude(north);
    if (north===90) return 'Севернее '+latitude(south);
    return 'От '+latitude(south)+' до '+latitude(north);
  },
  magnitude(o) {
    if (Number.isFinite(o.apparentV)) return o.apparentV;
    if (o.kind!=='star' || o.unresolvedSourcePhotometry) return null;
    const hip = Number(o.hip);
    return hip ? SKY_GUIDE_DATA.stars.find(s => s[0] === hip)?.[3] ?? null : null;
  },
  visibility(o) {
    const v = this.magnitude(o);
    return {v, text:v === null ? 'Яркость пока неизвестна' : v <= 3 ? 'Хорошо видна глазом' : v <= 6 ? 'Видна глазом на тёмном небе' : v <= 6.5 ? 'На пределе видимости глазом' : 'Для наблюдения нужна оптика'};
  },
  chart(o, close = false) {
    if (!this.canChart(o)) return '';
    const con = this.constellation(o.raDeg,o.decDeg), c = SKY_GUIDE_DATA.constellations[con];
    if (!c) return '';
    const esc = this.escape, r = this.rad,
      compact = window.matchMedia ? window.matchMedia('(max-width: 700px)').matches : typeof width === 'number' && width < 700,
      v = this.magnitude(o), limit = SKY_GUIDE_DATA.magnitudeLimit,
      faint = o.kind === 'star' && v !== null && v > limit,
      plotBottom = faint ? 290 : 350,
      center = [o.raDeg,o.decDeg],
      a = center[0]*r, d = center[1]*r,
      project = (ra,dec) => {
        const x = ra*r-a, y = dec*r, cos = Math.sin(d)*Math.sin(y)+Math.cos(d)*Math.cos(y)*Math.cos(x), den = 1+cos;
        return den < .12 ? null : [-2*Math.cos(y)*Math.sin(x)/den, -2*(Math.cos(d)*Math.sin(y)-Math.sin(d)*Math.cos(y)*Math.cos(x))/den];
      },
      target = project(o.raDeg,o.decDeg),
      scale = close ? Math.min(510/.21,270/.134)/1.2 : 510/(4*Math.tan(150*r/4)),
      cx = 0, cy = 0,
      screen = p => [300+(p[0]-cx)*scale,(faint?170:200)+(p[1]-cy)*scale],
      inside = (p,pad=0) => p && p[0]>28+pad && p[0]<572-pad && p[1]>45+pad && p[1]<plotBottom-pad,
      pos = screen(target), occupied = [], shapes = [], labels = [], neighbours = [];
    const addLabel = (p, name, selected = false) => {
      const text = esc(name), w = name.length*(compact?10:6.6)+10;
      for (const [dx,dy] of [[12,-10],[12,compact?26:17],[-w-10,-10],[-w-10,compact?26:17],[-w/2,-22],[-w/2,compact?34:28]]) {
        const b = [p[0]+dx,p[1]+dy-(compact?20:12),p[0]+dx+w,p[1]+dy+4];
        if (b[0]<30 || b[2]>570 || b[1]<45 || b[3]>plotBottom+1) continue;
        if (!selected && occupied.some(q=>b[0]<q[2]&&b[2]>q[0]&&b[1]<q[3]&&b[3]>q[1])) continue;
        occupied.push(b);
        labels.push('<text x="'+b[0].toFixed(2)+'" y="'+(p[1]+dy).toFixed(2)+'" class="'+(selected?'sky-target-label':'sky-star-label')+'">'+text+'</text>');
        return;
      }
    };
    addLabel(pos,o.name,true);
    // Constellation names take priority over individual star labels on the overview.
    const path = (line) => {
      let out='', last=null;
      for (const point of line) {
        const raw=project(...point), p=raw&&screen(raw);
        // Never join across the back of the sky/projection singularity.
        if (!p || Math.abs(p[0])>2000 || Math.abs(p[1])>2000) {last=null;continue;}
        out+=(last?'L':'M')+p[0].toFixed(2)+','+p[1].toFixed(2);last=p;
      }
      return out;
    };
    for (const [id,q] of Object.entries(SKY_GUIDE_DATA.constellations)) {
      for (const line of q.lines) {
        const pts=line.map(p=>{const a=project(...p);return a&&screen(a);});
        if (!pts.some(p=>inside(p))) continue;
        shapes.push('<path class="'+(id===con?'sky-figure':'sky-neighbour-figure')+'" d="'+path(line)+'"/>');
      }
      if (id!==con) for(const center of q.centers) {
        const p=project(...center), s=p&&screen(p);
        if(inside(s,28)&&Math.hypot(s[0]-pos[0],s[1]-pos[1])>70) neighbours.push({p:s,name:q.name,id});
      }
    }
    if (!close) {
      for (const center of c.centers) {
        const p=project(...center), q=p&&screen(p);
        if (inside(q,12)&&Math.hypot(q[0]-pos[0],q[1]-pos[1])>35) addLabel(q,c.name);
      }
      for (const q of neighbours.sort((a,b)=>Math.hypot(...a.p.map((v,i)=>v-pos[i]))-Math.hypot(...b.p.map((v,i)=>v-pos[i])))) addLabel(q.p,q.name);
    }
    const stars = SKY_GUIDE_DATA.stars.map(s=>{const p=project(s[1],s[2]);return {s,p:p&&screen(p)};})
      .filter(q=>inside(q.p)).sort((a,b)=>a.s[3]-b.s[3]);
    for (const {s,p} of stars) {
      const radius = Math.max(.65,3.8-.49*(s[3]+1.5));
      shapes.push('<circle cx="'+p[0].toFixed(2)+'" cy="'+p[1].toFixed(2)+'" r="'+radius.toFixed(2)+'" class="sky-star"><title>'+esc(s[4]||'HIP '+s[0])+' · V '+s[3]+'</title></circle>');
      if(s[4]&&s[3]<=3.5&&Math.hypot(p[0]-pos[0],p[1]-pos[1])>22&&labels.length<(close?(compact?8:15):(compact?13:24))) addLabel(p,s[4]);
    }
    if (close) for (const q of neighbours.slice(0,4)) addLabel(q.p,q.name);
    const span = 4*Math.atan(510/(4*scale))/r,
      clipId = 'skyChartClip-'+(close?'close-':'wide-')+String(o.id||'star').replace(/[^\w-]/g,'-');
    return '<svg class="sky-finding-chart'+(compact?' compact':'')+'" viewBox="0 0 600 390" role="img" aria-label="'+esc('Поисковая карта: '+o.name+', '+c.name)+'">'+
      '<defs><clipPath id="'+clipId+'"><rect x="24" y="42" width="552" height="'+(plotBottom-37)+'" rx="2"/></clipPath></defs>'+
      '<text x="30" y="26" class="sky-chart-heading">'+esc(c.name)+'</text><text x="570" y="26" text-anchor="end" class="sky-orientation">СЕВЕР ↑ · ВОСТОК ←</text>'+
      '<g clip-path="url(#'+clipId+')">'+shapes.join('')+labels.join('')+
      '<g class="sky-target" transform="translate('+pos[0].toFixed(2)+' '+pos[1].toFixed(2)+')"><circle r="9"/><path d="M-15 0h4m22 0h4M0-15v4m0 22v4"/></g></g>'+
      (faint?'<g class="sky-faint-notice"><text x="30" y="328">Выбранная звезда: V = '+v.toLocaleString('ru-RU',{maximumFractionDigits:2})+'</text><text x="30" y="353">Слабее всех фоновых звёзд (V ≤ '+limit+')</text></g>':'')+
      '<text x="30" y="376" class="sky-orientation">ФОНОВЫЕ ЗВЁЗДЫ ДО V = '+limit+' · ШИРИНА ПОЛЯ ≈ '+Math.round(span)+'°</text><text x="570" y="376" text-anchor="end" class="sky-orientation">ВИД С ЗЕМЛИ</text></svg>';
  },
  observingNotes(o) {
    const v=this.observing(o);
    if (!v) return [];
    const esc=this.escape, system=ExtendedCatalog.systemByMember.get(o.id),
      close=system?.members.some(id=>{const p=object(id);return id!==o.id&&p&&this.eligible(p)&&this.separation([o.raDeg,o.decDeg],[p.raDeg,p.decDeg])<1/60;});
    return [
      'С Земли '+(o.kind==='star'?'звезда':'объект')+' поднимается над горизонтом '+this.latitudeText(this.latitudeLimits(o.decDeg).whole).toLocaleLowerCase('ru-RU').replace(/\.$/,'')+'.',
      close?'Тесные компоненты этой системы глазом сливаются в одну точку.':'',
      ['star','quasar'].includes(o.kind)?'':'У протяжённых объектов важна поверхностная яркость: детали и цвета фотографий глазом и в окуляр обычно не видны.',
      v.evidence?'Видимость глазом подтверждена <a href="'+esc(v.evidence.source)+'" target="_blank" rel="noopener">'+esc(v.evidence.publisher)+' ↗</a>.':'',
      v.collection?'Цель каталога '+v.collection+'; о любительских наблюдениях — <a href="https://science.nasa.gov/mission/hubble/science/explore-the-night-sky/hubble-'+(v.collection==='Мессье'?'messier':'caldwell')+'-catalog/" target="_blank" rel="noopener">NASA ↗</a>.':''
    ].filter(Boolean);
  },
  hasObservatoryPhoto(o) {
    if (!o || o.synthetic) return false;
    if(o.supersededBy){const current=ExtendedCatalog.get(o.supersededBy);if(current)return this.hasObservatoryPhoto(current);}
    if (typeof SkyImaging!=='undefined' && SkyImaging.has(o)) return true;
    if (typeof Wikipedia!=='undefined' && Wikipedia.hasObservation(o)) return true;
    // The identity index is available before publisher metadata or image pixels.
    if (SkyPhotos.ids(o).some(id=>!SkyPhotos.surveys.has(id))) return true;
    if (!this.curatedPhotoTargets) {
      this.curatedPhotoTargets=new Set(SKY_GUIDE_DATA.media.flatMap(p=>[
        ...p.objects.map(id=>'id:'+id),
        ...(p.identifiers||[]).map(id=>p.kind+':'+this.catalogueKey(id))
      ]));
    }
    return (o.catalogObjectIds||[o.id]).some(id=>this.curatedPhotoTargets.has('id:'+id)) ||
      this.identityKeys(o).some(id=>this.curatedPhotoTargets.has(o.kind+':'+id)||
        (o.opticalGroup||['nebula','cluster','galaxy'].includes(o.kind))&&this.curatedPhotoTargets.has('deep-sky:'+id));
  },
  labelled(p) {
    const l=p.labelled;
    return l?{...p,url:l.url,title:l.title,source:l.source,credit:l.credit,rights:l.rights,archive:l.archive,archiveLabel:l.archiveLabel,
      instrument:l.instrument||p.instrument,band:l.band||p.band,clean:p.url,
      description:p.description+' Показана версия издателя с подписями на кадре.'}:p;
  },
  media(o) {
    if (!o || o.synthetic) return [];
    if (o.planetMedia) return o.planetMedia;
    if(o.supersededBy){const current=ExtendedCatalog.get(o.supersededBy);if(current)return this.media(current);}
    const identifiers=this.identityKeys(o);
    const curated=SKY_GUIDE_DATA.media.filter(p=>p.objects.some(id=>(o.catalogObjectIds||[o.id]).includes(id)) ||
      (p.kind===o.kind || p.kind==='deep-sky'&&(o.opticalGroup||['nebula','cluster','galaxy'].includes(o.kind))) && p.identifiers?.some(id=>identifiers.includes(this.catalogueKey(id))));
    // One release page can contain several distinct observations. Deduplicate
    // actual image URLs, never the source article shared by those images.
    const seen=new Set(curated.map(p=>p.url));
    const archive=SkyPhotos.media(o).map(this.labelled),imaging=typeof SkyImaging==='undefined'?[]:SkyImaging.media(o),wiki=typeof Wikipedia==='undefined'?[]:Wikipedia.media(o).map(this.labelled);
    const media=[...curated,...[...archive.filter(p=>p.mediaKind!=='survey'),...imaging,...wiki.filter(p=>p.mediaKind!=='survey'),...archive.filter(p=>p.mediaKind==='survey'),...wiki.filter(p=>p.mediaKind==='survey')]
      .filter(p=>{if(seen.has(p.url))return false;seen.add(p.url);return true;})];
    // Keep the two finding charts in gallery() first; give Webb observations
    // the first photographic frames rather than burying them behind Hubble.
    media.sort((a,b)=>Number(/\b(?:Webb|JWST)\b/i.test(b.instrument))-Number(/\b(?:Webb|JWST)\b/i.test(a.instrument)));
    const clips=typeof SkyVideos==='undefined'?[]:SkyVideos.media(o).filter(p=>{if(seen.has(p.url))return false;seen.add(p.url);return true;}),
      at=media.findIndex(p=>p.mediaKind==='survey'||/^wiki-/.test(p.id));
    media.splice(Math.min(at<0?media.length:at,2),0,...clips);
    return media;
  },
  survey(o) {
    if (!this.hasDirection(o)) return null;
    if (o.kind==='star') {
      const url=SkyDSS.preview(o);
      return {id:'dss',title:'Звёздное поле вокруг '+o.name,instrument:'DSS / STScI',band:'Красная полоса · 10′ × 10′',date:'Архивный снимок',url,source:url,credit:'Digitized Sky Survey · POSS-II / UK Schmidt Telescope',
        description:'Звёздное поле из архива DSS. Яркие звёзды бывают пересвечены, тесные и далёкие объекты могут сливаться.'};
    }
    if (!['nebula','cluster','galaxy','quasar'].includes(o.kind) || (!Number.isFinite(o.apparentV)&&o.d>1e9)) return null;
    // Field size is angular, independent of navigation/display geometry. Large
    // targets are explicitly cropped; photographic coverage is not visibility.
    const size=Math.max(10,Math.min(60,(o.angularMajorArcmin||15)*1.4)),
      url='https://archive.stsci.edu/cgi-bin/dss_search?v=poss2ukstu_red&r='+encodeURIComponent(o.raDeg)+'&d='+encodeURIComponent(o.decDeg)+'&e=J2000&h='+size+'&w='+size+'&f=gif&c=none';
    return {id:'survey',title:o.name+' — архивное поле',instrument:'DSS / STScI',band:'Красная полоса · '+Number(size.toFixed(1))+'′ × '+Number(size.toFixed(1))+'′',date:'Архивный снимок',url,source:url,
      credit:'Digitized Sky Survey · POSS-II / UK Schmidt Telescope',
      description:(o.angularMajorArcmin>size?'Показана центральная часть объекта. ':'')+'Реальное фотографическое поле по каталожным координатам. Слабые детали могут не проявиться; это не вид невооружённым глазом.'};
  },
  photos(o) {
    const survey=this.survey(o);
    return [...this.media(o),...(survey?[survey]:[])];
  },
  epochDiagram(o) {
    const stages={
      'epoch-qgp':['Кварки и глюоны','q и g — условные обозначения частиц',0],
      'epoch-particles':['Адроны → лёгкие ядра','Протоны и нейтроны образуют ядра',1],
      'epoch-plasma':['Фотоны рассеиваются','Свободные электроны мешают свету пройти напрямую',2],
      'epoch-dark':['Нейтральный газ','Атомы уже есть · звёзды ещё не зажглись',3],
      'epoch-beyond':['За горизонтом наблюдений','Что находится дальше — прямых данных нет',4]
    },q=stages[o?.id];
    if(!q)return '';
    const esc=this.escape,[title,subtitle,stage]=q,age=stage===4?'':o.age,
      dot=(x,y,label,color='#587a9b',r=20)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+color+'"/><text x="'+x+'" y="'+(y+6)+'" text-anchor="middle" fill="white" font-size="18">'+label+'</text>';
    let drawing='';
    if(stage===0)for(let i=0;i<18;i++)drawing+=dot(95+(i%6)*122,160+Math.floor(i/6)*68,i%3?'q':'g',i%3?'#6488ab':'#b26f58',17);
    if(stage===1){
      drawing=dot(135,226,'p⁺')+dot(182,241,'n','#888')+'<path d="M250 232h110m-16-12 16 12-16 12" stroke="#bbb" stroke-width="3" fill="none"/>';
      drawing+=dot(458,217,'p⁺')+dot(492,240,'n','#888')+dot(457,256,'n','#888')+dot(492,278,'p⁺');
      drawing+='<text x="147" y="330" fill="#ddd" text-anchor="middle">Адроны</text><text x="477" y="350" fill="#ddd" text-anchor="middle">Ядро гелия-4</text>';
    }
    if(stage===2){
      for(let i=0;i<7;i++)drawing+=dot(92+i*96,202+i%2*92,i%2?'e⁻':'p⁺',i%2?'#b26f58':'#6488ab',17);
      drawing+='<path d="M45 325 185 294 310 150 476 294 660 170 755 256" stroke="#e9c977" stroke-width="3" fill="none"/><text x="355" y="370" text-anchor="middle" fill="#e9c977">Путь фотона · условная схема</text>';
    }
    if(stage===3)for(let i=0;i<10;i++){
      const x=88+i%5*153,y=185+Math.floor(i/5)*125;
      drawing+='<ellipse cx="'+x+'" cy="'+y+'" rx="33" ry="21" stroke="#7c9fb8" fill="none"/>'+dot(x,y,'H','#6488ab',15)+'<circle cx="'+(x+33)+'" cy="'+y+'" r="4" fill="#e9c977"/>';
    }
    if(stage===4)drawing='<circle cx="300" cy="255" r="125" fill="#294252" stroke="#c2d4df" stroke-width="2"/><circle cx="300" cy="255" r="5" fill="white"/><text x="300" y="284" text-anchor="middle" fill="white">Наблюдатель</text><text x="300" y="344" text-anchor="middle" fill="#c2d4df" font-size="14">Наблюдаемая область</text><text x="610" y="245" text-anchor="middle" fill="#ddd" font-size="19">Неизвестно</text><path d="M435 255h58" stroke="#ddd" stroke-dasharray="5 5"/><text x="400" y="414" text-anchor="middle" fill="#ccc" font-size="14">Горизонт — предел наблюдений, не край пространства</text>';
    const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 520" role="img" aria-label="'+esc(title)+'" style="font-family:Arial,sans-serif"><rect width="800" height="520" fill="#15202b"/><text x="40" y="52" fill="white" font-size="27">'+esc(title)+'</text><text x="40" y="88" fill="#c2d4df" font-size="17">'+esc(subtitle)+'</text>'+drawing+'<text x="40" y="480" fill="#c2d4df" font-size="15">Схема'+(age?' · '+esc(age):'')+' · размеры и расстояния условны</text></svg>';
    return '<figure class="stellar-photo stellar-epoch-diagram" data-photo="epoch-scheme"><div class="stellar-photo-field">'+svg+'</div><figcaption><strong>'+esc(title)+'</strong><span>Поясняющая схема'+(age?' · '+esc(age):'')+'</span><p>'+esc(o.note)+' Условные символы показывают физический смысл, а не наблюдённое расположение частиц или объектов.</p><a class="stellar-photo-source" href="https://lambda.gsfc.nasa.gov/education/graphic_history/univ_evol.html" target="_blank" rel="noopener">NASA · история Вселенной ↗</a></figcaption></figure>';
  },
  lead(o,photos) {
    const id=o.planetLead||(typeof ExpeditionTutorial==='undefined'?null:ExpeditionTutorial.galleryLead(o))||SKY_GUIDE_DATA.leads?.[o.id];
    return id?photos.find(p=>p.id===id)||null:null;
  },
  preloadFrames:3,warmFrames:new Map(),warmVideo:null,
  preload(o) {
    if(typeof Image==='undefined'||typeof fetch!=='function'||!o||o.synthetic||globalThis.navigator?.connection?.saveData)return;
    this.preloadTarget=o.id;
    clearTimeout(this.preloadTimer);
    this.preloadTimer=setTimeout(async()=>{
      await Promise.all([SkyPhotos.ensure(o),typeof SkyImaging==='undefined'?false:SkyImaging.ensure(o),typeof Wikipedia==='undefined'?false:Wikipedia.ensure(o),
        typeof SkyVideos==='undefined'?false:SkyVideos.ensure(o),globalThis.ObjectStories?.ensure(o)]);
      if(this.preloadTarget!==o.id)return;
      const photos=this.media(o),lead=this.lead(o,photos),frames=[...(lead?[lead]:[]),...photos.filter(p=>p!==lead)].slice(0,this.preloadFrames),
        clip=frames.find(p=>p.format==='video');
      for(const p of frames){
        const url=p.format==='video'?p.poster:p.url;
        if(this.warmFrames.has(url))continue;
        const img=new Image();img.referrerPolicy='no-referrer';img.decoding='async';img.src=url;
        this.warmFrames.set(url,img);
        if(this.warmFrames.size>12)this.warmFrames.delete(this.warmFrames.keys().next().value);
      }
      if(this.warmVideo&&this.warmVideo.dataset.url!==clip?.url){this.warmVideo.removeAttribute('src');this.warmVideo.load();this.warmVideo=null;}
      if(clip&&!this.warmVideo){
        const video=document.createElement('video');
        video.dataset.url=clip.url;video.muted=true;video.preload='auto';video.src=clip.url;
        this.warmVideo=video;
      }
    },250);
  },
  gallery(o) {
    const own=!!o.planetMedia,photos=this.photos(o), chartable=this.canChart(o), diagram=this.epochDiagram(o),missing=own?[]:SkyPhotos.missing(o),imagingMissing=own||typeof SkyImaging==='undefined'?[]:SkyImaging.missing(o),wikiMissing=own||typeof Wikipedia==='undefined'?[]:Wikipedia.missing(o),
      videoMissing=own||typeof SkyVideos==='undefined'?[]:SkyVideos.missing(o),
      heading=o.galleryHeading||(o.cosmicEpoch||['structure','wall','void','ring','arc'].includes(o.kind)?'Снимки и визуализации':'Небо и снимки'),
      types={observation:'Наблюдение',map:'Карта по данным наблюдений',reconstruction:'Реконструкция по данным',diagram:'Иллюстрация / схема',illustration:'Изображение из статьи',composite:'Наблюдение и иллюстрация'};
    if(!photos.length&&!chartable&&!diagram&&!missing.length&&!imagingMissing.length&&!wikiMissing.length&&!videoMissing.length)return '';
    const esc=this.escape, chart=close=>
      '<figure class="stellar-photo stellar-chart" data-photo="'+(close?'chart-close':'chart-wide')+'"><div class="stellar-photo-field stellar-chart-field">'+this.chart(o,close)+'</div>'+
      '<figcaption><strong>'+(close?'Ближе к объекту':'Положение на ночном небе')+'</strong><span>Поисковая схема · вид с Земли · J2000</span><p>'+
      (close?'Выбранный объект в центре поля. Сопоставьте ближайшие звёзды с архивным снимком.':'Широкий обзор неба: найдите знакомые созвездия и проследите линии до отмеченного объекта.')+
      '</p><small>Звёзды: <a href="https://cdsarc.cds.unistra.fr/viz-bin/cat/V/137D" target="_blank" rel="noopener">XHIP</a> · названия и линии: <a href="https://github.com/ofrohn/d3-celestial" target="_blank" rel="noopener">d3-celestial</a> · границы созвездий: <a href="https://cdsarc.cds.unistra.fr/viz-bin/cat/VI/42" target="_blank" rel="noopener">IAU / Roman 1987</a></small></figcaption></figure>',
      marks=p=>p.marks&&p.size?'<div class="stellar-photo-marks" data-ratio="'+p.size[0]/p.size[1]+'" style="--ratio:'+p.size[0]/p.size[1]+'" hidden><div>'+
        p.marks.map(m=>'<span class="stellar-photo-mark'+(m.ring?' has-ring':'')+'" style="left:'+100*m.x+'%;top:'+100*m.y+'%"><b>'+esc(m.label)+'</b></span>').join('')+'</div></div>':'',
      photo=p=>'<figure class="stellar-photo" data-photo="'+esc(p.id)+'"><div class="stellar-photo-field">'+
        (p.format==='video'?'<video controls playsinline loop preload="none" data-video-src="'+esc(p.url)+'" data-video-poster="'+esc(p.poster)+'" aria-label="'+esc(p.title)+'"></video>':
          '<img '+(p.id==='dss'?'id="stellarSkyImage" data-dss-src="':'data-photo-src="')+esc(p.url)+'"'+(p.clean?' data-photo-clean="'+esc(p.clean)+'"':'')+' alt="'+esc(p.title)+'" loading="lazy" decoding="async" referrerpolicy="no-referrer">'+marks(p))+
        '<p class="stellar-photo-loading" role="status"'+(p.format==='video'?' hidden':'')+'>'+(p.format==='video'?'Загрузка видео…':'Загрузка снимка…')+'</p>'+
        '<p class="stellar-photo-error" hidden>'+(p.format==='video'?'Видео сейчас недоступно.':'Снимок сейчас недоступен.')+' Его можно открыть в архиве по ссылке ниже.</p></div>'+
        '<figcaption><strong>'+esc(p.title)+'</strong><span>'+(p.format==='video'?'Видео · ':'')+(types[p.mediaType]?esc(types[p.mediaType])+' · ':'')+esc(p.instrument)+(p.band?' · '+esc(p.band):'')+' · <span class="stellar-photo-date">'+esc(p.date)+'</span></span><p'+(p.id==='dss'?' class="stellar-dss-description"':'')+'>'+esc(p.description)+'</p>'+
        '<a class="stellar-photo-source" href="'+esc(p.source)+'" target="_blank" rel="noopener">Источник и '+(p.format==='video'?'полное видео':'полное изображение')+' ↗</a><small>'+(p.format==='video'?'Видео: ':'Изображение: ')+(p.creditUrl?'<a href="'+esc(p.creditUrl)+'" target="_blank" rel="noopener">'+esc(p.credit)+'</a>':esc(p.credit))+'</small>'+
        (p.rights?'<small>Права: '+esc(p.rights)+' · <a href="'+esc(p.archive)+'" target="_blank" rel="noopener">'+esc(p.archiveLabel||'AstroPix')+' ↗</a></small>':'')+'</figcaption></figure>',
      failed=missing.some(p=>SkyPhotos.failed.has(p))||imagingMissing.some(p=>SkyImaging.failed.has(p))||wikiMissing.some(p=>Wikipedia.failed.has(p))||videoMissing.some(p=>SkyVideos.failed.has(p)),
      pending=missing.length||imagingMissing.length||wikiMissing.length||videoMissing.length?'<figure class="stellar-photo" data-photo="archive-pending"><div class="stellar-photo-field"><p class="'+(failed?'stellar-photo-error':'stellar-photo-loading')+'" role="status">'+(failed?'Архив сейчас недоступен. <button data-photo-retry>Повторить загрузку</button>':'Загрузка изображений…')+'</p></div><figcaption><strong>Изображения объекта</strong><span>Обсерватории и Wikimedia Commons</span><p>Снимки, карты и иллюстрации с подписями и источниками.</p></figcaption></figure>':'',
      // Keep both available finding charts together before any photographs.
      lead=this.lead(o,photos),rest=photos.filter(p=>p!==lead),
      slides=[...(lead?[photo(lead)]:[]),...(chartable?[chart(false),chart(true)]:[]),...(diagram?[diagram]:[]),...rest.filter(p=>!['dss','survey'].includes(p.id)).map(photo),...(pending?[pending]:[]),...rest.filter(p=>['dss','survey'].includes(p.id)).map(photo)];
    return '<section class="stellar-gallery" id="stellarMedia" aria-label="'+heading+'" aria-roledescription="карусель">'+
      '<div class="stellar-gallery-viewport"><div class="stellar-gallery-track" id="stellarGallery" tabindex="0" role="region" aria-label="Карты неба и фотографии. Листайте горизонтально">'+slides.join('')+'</div>'+
      '<div class="stellar-gallery-nav"><button id="stellarGalleryPrev" aria-label="Предыдущий кадр" aria-controls="stellarGallery" disabled>←</button><button id="stellarGalleryNext" aria-label="Следующий кадр" aria-controls="stellarGallery">→</button></div></div><div class="stellar-gallery-heading"><h3 id="stellarGalleryTitle">'+heading+'</h3><span id="stellarGalleryPosition" aria-live="polite" aria-atomic="true">1 / '+slides.length+'</span></div></section>';
  },
  // Commons answers bursts of thumbnail requests with HTTP 429, and the STScI
  // cutout service can stall. Both have an equivalent second origin.
  slowImageMs:12000,
  fallback(url) {
    let u;
    try{u=new URL(url);}catch{return null;}
    if(u.hostname==='thumb.wikimedia.org'){u.hostname='upload.wikimedia.org';return {url:u.href,note:''};}
    if(u.hostname==='archive.stsci.edu'&&u.pathname==='/cgi-bin/dss_search'){
      const q=u.searchParams,ra=Number(q.get('r')),dec=Number(q.get('d')),arcmin=Number(q.get('h'))||10;
      if(!Number.isFinite(ra)||!Number.isFinite(dec))return null;
      const pixels=Math.round(Math.min(1000,Math.max(400,arcmin*60)));
      return {url:'https://alasky.cds.unistra.fr/hips-image-services/hips2fits?hips='+encodeURIComponent('CDS/P/DSS2/red')+'&width='+pixels+'&height='+pixels+
        '&fov='+(arcmin/60)+'&projection=TAN&coordsys=icrs&ra='+ra+'&dec='+dec+'&format=jpg',
        note:'Архив STScI не ответил; показано то же поле DSS2 в красной полосе через CDS hips2fits (Страсбург). Дата пластинки и точная отметка для этого кадра не подтверждены.'};
    }
    return null;
  },
  watchImage(photo) {
    clearTimeout(photo.slowTimer);
    photo.slowTimer=setTimeout(()=>{
      if(!photo.isConnected||photo.complete&&photo.naturalWidth||!photo.getAttribute('src'))return;
      const loading=photo.parentElement?.querySelector('.stellar-photo-loading');
      if(loading&&!loading.hidden)loading.textContent='Источник отвечает медленно — снимок ещё загружается…';
      const next=!photo.dataset.photoFallback&&this.fallback(photo.getAttribute('src'));
      if(!next)return;
      const probe=new Image();probe.referrerPolicy='no-referrer';
      probe.onload=()=>{if(photo.isConnected&&!(photo.complete&&photo.naturalWidth))this.useFallback(photo,next);};
      probe.src=next.url;
    },this.slowImageMs);
  },
  useFallback(photo,next) {
    photo.dataset.photoFallback='1';
    const figure=photo.closest('figure');
    if(next.note&&figure){
      const small=figure.querySelector('figcaption small');
      if(small&&!figure.querySelector('.stellar-photo-fallback')){const p=document.createElement('small');p.className='stellar-photo-fallback';p.textContent=next.note;small.before(p);}
      figure.querySelector('.stellar-photo-overlay')?.remove();figure.querySelector('.stellar-photo-north')?.remove();
    }
    photo.src=next.url;
    this.watchImage(photo);
  },
  pauseVideos(except) {
    for(const video of this.photoVideos||[])if(video!==except)video.pause();
  },
  autoplay(video) {
    video.muted=true;
    video.play()?.catch(()=>{});
  },
  mount(o, retainedVideo) {
    this.photoAbort?.abort();
    this.pauseVideos(retainedVideo);
    this.photoVideos=[];
    const track=document.getElementById('stellarGallery'),dialog=document.getElementById('infoDialog');
    if(!track)return;
    let active=-1;
    const cards=[...track.querySelectorAll('figure')],prev=document.getElementById('stellarGalleryPrev'),next=document.getElementById('stellarGalleryNext'),
      current=()=>cards.reduce((best,c,i)=>Math.abs(c.offsetLeft-track.scrollLeft)<Math.abs(cards[best].offsetLeft-track.scrollLeft)?i:best,0),
      update=()=>{
        if(!dialog.open||!track.isConnected)return;
        const i=current();
        if(i===active)return;
        active=i;prev.disabled=i===0;next.disabled=i===cards.length-1;
        document.getElementById('stellarGalleryPosition').textContent=(i+1)+' / '+cards.length;
        for(const [j,card] of cards.entries()){
          card.inert=j!==i;card.setAttribute('aria-hidden',String(j!==i));card.setAttribute('aria-label',(j+1)+' из '+cards.length);card.querySelector('figcaption').hidden=j!==i;
          const video=card.querySelector('video');
          if(j===i){
            const img=card.querySelector('img[data-photo-src]');if(img&&!img.getAttribute('src')){img.src=img.dataset.photoSrc;this.watchImage(img);}
            if(video){
              if(!video.getAttribute('src')){video.poster=video.dataset.videoPoster;video.src=video.dataset.videoSrc;}
              if(video!==retainedVideo)this.autoplay(video);
            }
          }else if(video)video.pause();
        }
        retainedVideo=null;
      },
      move=delta=>{const i=Math.max(0,Math.min(cards.length-1,current()+delta));track.scrollTo({left:cards[i].offsetLeft,behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});};
    prev.onclick=()=>move(-1);next.onclick=()=>move(1);track.addEventListener('scroll',update,{passive:true});
    document.getElementById('stellarMedia').addEventListener('keydown',e=>{if(e.target.closest?.('video'))return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(e.key==='ArrowRight'?1:-1);}});
    for(const photo of track.querySelectorAll('img')) {
      const settled=failed=>{photo.hidden=failed;const p=photo.parentElement;p.querySelector('.stellar-photo-loading').hidden=true;p.querySelector('.stellar-photo-error').hidden=!failed;p.classList.toggle('unavailable',failed);
        const marks=p.querySelector('.stellar-photo-marks');if(marks)marks.hidden=failed||Math.abs(photo.naturalWidth/photo.naturalHeight-Number(marks.dataset.ratio))>.01;};
      photo.onload=()=>{clearTimeout(photo.slowTimer);settled(false);};
      photo.onerror=()=>{
        const clean=photo.dataset?.photoClean,next=!photo.dataset?.photoFallback&&this.fallback(photo.getAttribute('src'));
        if(clean&&photo.getAttribute('src')!==clean){delete photo.dataset.photoClean;photo.src=clean;this.watchImage(photo);}
        else if(next)this.useFallback(photo,next);
        else{clearTimeout(photo.slowTimer);settled(true);}
      };if(photo.getAttribute?.('src')&&photo.complete)settled(!photo.naturalWidth);
    }
    this.photoVideos=[...track.querySelectorAll('video')];
    for(const video of this.photoVideos){
      const field=video.parentElement,loading=field.querySelector('.stellar-photo-loading'),error=field.querySelector('.stellar-photo-error');
      video.onloadstart=video.onwaiting=()=>{loading.hidden=video.paused;};
      video.onloadeddata=video.oncanplay=video.onplaying=video.onpause=()=>{loading.hidden=true;};
      video.onerror=()=>{video.hidden=true;loading.hidden=true;error.hidden=false;};
    }
    if(typeof fetch==='function'&&typeof AbortController==='function') {
      this.photoAbort=new AbortController();
      const signal=this.photoAbort.signal,dss=track.querySelector('figure[data-photo="dss"]');
      if(!this.photoDialogClose) {
        this.photoDialogClose=()=>{
          if(dialog.open)return;
          this.photoAbort?.abort();
          this.pauseVideos();
        };
        dialog.addEventListener('close',this.photoDialogClose);
      }
      if(dss)SkyDSS.mount(o,dss,signal);
    }
    if(cards.length)update();
    const refresh=async retry=>{
      if(retry){for(const p of SkyPhotos.missing(o))SkyPhotos.failed.delete(p);if(typeof SkyImaging!=='undefined')for(const p of SkyImaging.missing(o))SkyImaging.failed.delete(p);if(typeof Wikipedia!=='undefined')for(const p of Wikipedia.missing(o))Wikipedia.failed.delete(p);if(typeof SkyVideos!=='undefined')for(const p of SkyVideos.missing(o))SkyVideos.failed.delete(p);}
      const changed=(await Promise.all([SkyPhotos.ensure(o),typeof SkyImaging==='undefined'?false:SkyImaging.ensure(o),typeof Wikipedia==='undefined'?false:Wikipedia.ensure(o),typeof SkyVideos==='undefined'?false:SkyVideos.ensure(o)])).some(Boolean);
      // Closing/switching cards during a request must not reopen an old card.
      if(!changed||!dialog.open||document.getElementById('stellarGallery')!==track||!track.isConnected)return;
      const at=current(),selected=cards[at]?.dataset.photo,video=at===active?cards[at].querySelector('video'):null;
      document.getElementById('stellarMedia').outerHTML=this.gallery(o);
      const replacement=document.getElementById('stellarGallery'),figures=[...replacement.querySelectorAll('figure')],
        target=(at>0&&figures.find(c=>c.dataset.photo===selected))||
          (selected==='archive-pending'&&figures.find(c=>/^(?:astropix-|esawebb-|sga-grz-|wiki-|video-)/.test(c.dataset.photo)))||figures[0];
      const placeholder=target.querySelector('video');
      // Adding archive results must preserve the viewer's current play/pause state.
      const keepVideo=target.dataset.photo===selected&&video&&placeholder?.dataset.videoSrc===video.dataset.videoSrc;
      if(keepVideo)placeholder.replaceWith(video);
      replacement.scrollLeft=target.offsetLeft;
      this.mount(o,keepVideo?video:null);
    };
    const retry=track.querySelector('[data-photo-retry]');if(retry)retry.onclick=()=>refresh(true);
    if(typeof fetch==='function'&&!o.planetMedia)refresh(false);
  },
};
globalThis.SkyGuide=SkyGuide;
