'use strict';
// Shared formatting and theme helpers. No simulation or startup work.
const $ = (id) => document.getElementById(id);
// Reuse unchanged content. Selected readouts update in place, keeping the
// browser's selection attached to the live text instead of freezing its value.
const UIContent = {
  htmlValues: new WeakMap(),
  text(node, value) { this.write(node, 'textContent', value); },
  html(node, value) { this.write(node, 'innerHTML', value); },
  write(node, property, value) {
    value = String(value ?? '');
    if (UIPatch.queue) UIPatch.put(node, '#', { property, value });
    else this.commit(node, property, value);
  },
  commit(node, property, value) {
    const current = node[property], cached = this.htmlValues.get(node);
    if (current === value || (property === 'innerHTML' && cached?.value === value && cached.dom === current)) return;
    const saved = this.selection(node);
    if (saved) {
      const source = node.cloneNode(false);
      source[property] = value;
      this.patch(node, source);
      const [anchor, focus] = saved.points.map(point => this.restorePoint(node, point, saved.text));
      saved.selection.setBaseAndExtent(anchor.node, anchor.offset, focus.node, focus.offset);
    } else node[property] = value;
    if (property === 'innerHTML') this.htmlValues.set(node, { value, dom: node.innerHTML });
    else this.htmlValues.delete(node);
  },
  selection(node) {
    const selection = document.getSelection?.();
    if (!selection?.rangeCount || (!node.contains(selection.anchorNode) && !node.contains(selection.focusNode))) return null;
    const points = [[selection.anchorNode, selection.anchorOffset], [selection.focusNode, selection.focusOffset]]
      .map(([container, offset]) => {
        if (!node.contains(container)) return { node: container, offset, outside: true };
        const range = document.createRange();
        range.selectNodeContents(node);
        range.setEnd(container, offset);
        return { node: container, offset, text: container.nodeValue, position: range.toString().length };
      });
    return { selection, points, text: node.textContent };
  },
  // Keep matching elements and text nodes, including the native mouse-drag
  // anchor. Only changed attributes, text and structure need DOM mutations.
  patch(node, source) {
    for (let i = 0; i < source.childNodes.length; i++) {
      const next = source.childNodes[i], child = node.childNodes[i];
      if (!child) node.appendChild(next.cloneNode(true));
      else if (child.nodeType !== next.nodeType || child.nodeName !== next.nodeName)
        node.replaceChild(next.cloneNode(true), child);
      else if (child.nodeType === 1) {
        for (const attr of Array.from(child.attributes))
          if (!next.hasAttribute(attr.name)) child.removeAttribute(attr.name);
        for (const attr of next.attributes)
          if (child.getAttribute(attr.name) !== attr.value) child.setAttribute(attr.name, attr.value);
        this.patch(child, next);
      } else if (child.nodeValue !== next.nodeValue) child.nodeValue = next.nodeValue;
    }
    while (node.childNodes.length > source.childNodes.length) node.removeChild(node.lastChild);
  },
  offset(before, after, offset) {
    if (offset === 0) return 0;
    if (offset === before.length) return after.length;
    let prefix = 0, suffix = 0;
    while (prefix < Math.min(before.length, after.length) && before[prefix] === after[prefix]) prefix++;
    while (suffix < Math.min(before.length, after.length) - prefix &&
      before[before.length - suffix - 1] === after[after.length - suffix - 1]) suffix++;
    if (offset <= prefix) return offset;
    if (offset >= before.length - suffix) return after.length - (before.length - offset);
    return Math.min(offset, after.length - suffix);
  },
  restorePoint(root, point, before) {
    if (point.outside) return point;
    if (point.node.nodeType === 3 && root.contains(point.node))
      return { node: point.node, offset: this.offset(point.text, point.node.nodeValue, point.offset) };
    let offset = this.offset(before, root.textContent, point.position);
    const walker = document.createTreeWalker(root, 4); // NodeFilter.SHOW_TEXT
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      if (offset <= text.length) return { node: text, offset };
      offset -= text.length;
    }
    return { node: root, offset: root.childNodes.length };
  },
};
const UIPatch = {
  queue: null,
  styles: new WeakMap(),
  flags: new Set(['hidden', 'disabled', 'checked']),
  begin() {
    if (this.queue) return false;
    this.queue = new Map();
    return true;
  },
  end() {
    const queue = this.queue;
    this.queue = null;
    if (!queue) return;
    for (const [node, changes] of queue)
      for (const [key, value] of changes) this.apply(node, key, value);
  },
  put(node, key, value) {
    if (!this.queue) {
      this.apply(node, key, value);
      return;
    }
    let changes = this.queue.get(node);
    if (!changes) this.queue.set(node, (changes = new Map()));
    changes.set(key, value);
  },
  set(node, name, value) {
    this.put(node, name, this.flags.has(name) ? !!value : name === 'title' ? String(value ?? '') : value);
  },
  attr(node, name, value) { this.put(node, '@' + name, String(value)); },
  style(node, name, value) { this.put(node, '~' + name, String(value)); },
  toggle(node, name, on) { this.put(node, '.' + name, !!on); },
  get(node, name) {
    const changes = this.queue?.get(node);
    return changes?.has(name) ? changes.get(name) : node[name];
  },
  text(node) {
    const content = this.queue?.get(node)?.get('#');
    return content?.property === 'textContent' ? content.value : node.textContent;
  },
  apply(node, key, value) {
    const kind = key[0], name = key.slice(1);
    if (kind === '#') UIContent.commit(node, value.property, value.value);
    else if (kind === '@') {
      if (node.getAttribute?.(name) !== value) node.setAttribute(name, value);
    } else if (kind === '~') {
      let written = this.styles.get(node);
      if (!written) this.styles.set(node, (written = {}));
      if (written[name] === value) return;
      node.style[name] = value;
      written[name] = value;
    } else if (kind === '.') node.classList.toggle(name, value);
    else if (node[key] !== value) node[key] = value;
  },
};
// Intl setup is much more expensive than formatting a value. There are only
// a handful of precisions in the UI; reuse the formatter for each precision.
const numberFormats = new Map();
const fmt = (n, d = 2) => {
  let formatter = numberFormats.get(d);
  if (!formatter) {
    formatter = new Intl.NumberFormat('ru-RU', {
      maximumFractionDigits: d,
      minimumFractionDigits: d,
    });
    numberFormats.set(d, formatter);
  }
  return formatter.format(Number(n));
};
const angleText = (n) =>
  n > 0 && n < 0.01
    ? Number(n).toLocaleString('ru-RU', { notation: 'scientific', maximumSignificantDigits: 6 })
    : fmt(n, 2);
const compact = (n) =>
  n < 0
    ? '−' + compact(-n)
    : n >= 1e9
      ? fmt(n / 1e9, n >= 1e10 ? 1 : 2) + ' млрд'
      : n >= 1e6
        ? fmt(n / 1e6, n >= 1e7 ? 1 : 2) + ' млн'
        : n >= 1e3
          ? fmt(n / 1e3, 1) + ' тыс.'
          : fmt(n, n < 100 ? 2 : 0);
const distanceText = (n) =>
  Number.isFinite(n) ? compact(n) + ' св. лет' : 'расстояние неизвестно';
const scaleDistanceText = (n) =>
  n < 0.001
    ? n * 63241.077 >= 0.01
      ? fmt(n * 63241.077, 2) + ' а.е.'
      : fmt((n * LY) / 1000, 0) + ' км'
    : n < 1000
      ? fmt(n, n < 1 ? 2 : 0) + ' св. лет'
      : distanceText(n);
const objectIn = (index, id) => (ExtendedCatalog.pinned.get(id)?.historicalStellarNavigation || ExtendedCatalog.pinned.get(id)?.historicalCoordinateNavigation)
  ? ExtendedCatalog.get(id)
  : index.get(id) || ExtendedCatalog.get(id);
const object = (id) => objectIn(MapDetails.frameObjects || MapDetails.objectsIndex(), id);

function objectTypeText(o) {
  return !o
    ? ''
    : (state.destroyed.includes(o.id) && o.kind === 'star'
        ? 'ОСТАТОК ЗВЕЗДЫ'
        : MapDetails.typeLabel(o)) +
        (MapDetails.multiplicity(o) ? ' · ' + MapDetails.multiplicity(o) : '');
}
const distance = (a, b) => Space.distance(a, b);
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const INITIAL_UNIVERSE_AGE = 13.8e9;
const TIME_RATES = [0, 0.01, 0.1, 1, 10, 100, 1000];
const SPEED_TICKS = [
  0, 0.09, 0.99, 0.999, 0.9999, 0.99999, 0.999999, 0.9999999, 0.99999999, 0.999999999,
];
function speedScale(beta) {
  beta = clamp(beta, 0, SPEED_TICKS.at(-1));
  const x = -Math.log1p(-beta) / Math.LN10;
  for (let i = 1; i < SPEED_TICKS.length; i++)
    if (beta <= SPEED_TICKS[i]) {
      const a = -Math.log1p(-SPEED_TICKS[i - 1]) / Math.LN10,
        b = -Math.log1p(-SPEED_TICKS[i]) / Math.LN10;
      return (i - 1 + (x - a) / (b - a)) / (SPEED_TICKS.length - 1);
    }
  return 1;
}
function clockRate() {
  if (!state.flight && !state.orbit) return 1;
  const beta = clamp(state.beta, 0, 1 - Number.EPSILON);
  if (state.phase === 'flyby' && state.flight?.encounter?.plan) {
    const p = state.flight.encounter.plan,
      q = Gravity.atProper(p, p.elapsedProper || 0),
      lapse = 1 - p.rp / (p.q * q.r);
    return clamp(lapse * Math.sqrt((1 - p.beta) * (1 + p.beta)), 0, 1);
  }
  return Math.sqrt((1 - beta) * (1 + beta));
}
function renderVelocity() {
  UIContent.html($('velocity'), speedNumber(state.beta) + '<small>% c</small>');
  UIPatch.set($('velocity'), 'title', fmt((state.beta * Rocket.c) / 1000, state.beta < 0.01 ? 3 : 1) +
    ' км/с относительно неподвижного наблюдателя');
  UIPatch.style($('velocityFill'), 'width', speedScale(state.beta) * 100 + '%');
  UIPatch.attr($('velocityBar'), 'aria-valuenow', String(state.beta * 100));
  UIPatch.attr($('velocityBar'), 'aria-valuetext', percentC(state.beta));
  UIContent.text($('readoutVelocity'), percentC(state.beta));
}
const DILATION_MAX = 1e6;
function dilationScale(ratio) {
  return Math.log10(clamp(ratio, 1, DILATION_MAX)) / Math.log10(DILATION_MAX);
}
function renderClockRatio() {
  const ratio = 1 / Math.max(Number.EPSILON, clockRate()),
    value = ratio === 1 ? '1' : compact(ratio);
  UIContent.text($('timeDilation'), value);
  UIContent.text($('readoutDilation'), '1 : ' + value);
  UIContent.text($('dilationUnit'), ratio === 1 ? 'год наблюдателя' : 'лет наблюдателя');
  const position = dilationScale(ratio) * 100;
  UIPatch.style($('dilationFill'), 'width', position + '%');
  UIPatch.style($('dilationMarker'), 'left', position + '%');
  UIPatch.attr($('dilationBar'), 'aria-valuenow', String(Math.min(DILATION_MAX, ratio)));
  UIPatch.attr($('dilationBar'), 'aria-valuetext', fmt(ratio, ratio < 100 ? 2 : 0) + ' лет неподвижного наблюдателя за 1 год на корабле');
  UIPatch.set($('timeDilationRow'), 'title', 'Мгновенное соотношение при сохранении текущей скорости' +
    (state.phase === 'flyby' ? ' и гравитационного потенциала' : '') +
    '. Наблюдатель неподвижен в принятой системе отсчёта; направление полёта не меняет соотношение. Это не задержка радиосигнала.');
}
const STORE = 'parus-expedition-v1';
const SHIP_NAME = 'Ковчег';
const G0 = 9.80665;
const speedDigits = (beta) =>
  beta >= 0.99 ? Math.min(14, Math.max(4, Math.ceil(-Math.log10(100 * (1 - beta))) + 1)) : 2;
const speedNumber = (beta) => {
  const [whole, fraction = ''] = fmt(beta * 100, speedDigits(beta)).split(',');
  return whole + ',' + fraction.replace(/0+$/, '').padEnd(2, '0');
};
const percentC = (beta) => speedNumber(beta) + ' % c';
const durationYears = new Intl.NumberFormat('ru-RU', {
  style: 'unit', unit: 'year', unitDisplay: 'long', maximumFractionDigits: 2,
});
const durationText = (years) => {
  if (!Number.isFinite(years)) return 'недостижимо';
  if (years >= 1000) return compact(years) + ' лет';
  if (years >= 1) return durationYears.format(years >= 100 ? Math.round(years) : years);
  if (years >= 1 / 365.25) return fmt(years * 365.25, 1) + ' сут.';
  if (years >= 1 / (365.25 * 24)) return fmt(years * 365.25 * 24, 1) + ' ч';
  return fmt(years * Rocket.year, 0) + ' с';
};
const massText = (tonnes) => {
  const kg = tonnes * 1000;
  return kg >= 1
    ? fmt(kg, 3) + ' кг'
    : kg >= 0.001
      ? fmt(kg * 1e3, 3) + ' г'
      : fmt(kg * 1e6, 3) + ' мг';
};
const COLOR_THEMES = {
  'dark-spectrum': {name:'Чёрный спектр', bg:'#000000', ink:'#ededed', accent:'#ededed', base:'dark', objects:'physical',
    swatch:['#98b4ff','#ffe066','#ff4530'], note:'Чёрная тема: звёзды по температуре, скопления по возрасту, галактики по цвету и смещению спектра от Солнца'},
  'light-spectrum': {name:'Белый спектр', bg:'#f8f8f8', ink:'#252620', accent:'#252620', base:'light', scheme:'light', objects:'physical',
    questMarker:{ink:'#595959',fill:'#e8e8e8'}, tutorialInk:'#262626',
    swatch:['#496bab','#8b6e10','#bd3032'], note:'Белая тема: спектральные оттенки, подобранные для светлого фона'},
  dark: {name:'Чёрная', bg:'#000000', ink:'#ededed', accent:'#ededed'},
  light: {name:'Белая', bg:'#f8f8f8', ink:'#252620', accent:'#252620', scheme:'light'},
  amber: {name:'Янтарь', bg:'#161006', ink:'#f8ddb0', accent:'#ffb84d'},
  parchment: {name:'Пергамент', bg:'#f4eee4', ink:'#381d00', accent:'#813e00', scheme:'light'},
  blueprint: {name:'Blueprint', bg:'#081e39', ink:'#d2eaff', accent:'#76c9ff'},
  radar: {name:'Радар', bg:'#06100b', ink:'#bcf5c7', accent:'#63ec91'},
  monokai: {name:'Monokai', bg:'#272822', ink:'#f8f8f2', accent:'#a6e22e'},
  dracula: {name:'Dracula', bg:'#282a36', ink:'#f8f8f2', accent:'#bd93f9'},
  nord: {name:'Nord', bg:'#2e3440', ink:'#eceff4', accent:'#88c0d0'},
  solarized: {name:'Solarized', bg:'#002b36', ink:'#eee8d5', accent:'#2aa198'},
};
const THEME_ORDER = ['dark-spectrum','light-spectrum','dark','light','amber','parchment','blueprint','radar','monokai','dracula','nord','solarized'];
let theme = document.documentElement.dataset.palette || document.documentElement.dataset.theme || 'dark-spectrum';
const themeBase = () => COLOR_THEMES[theme]?.base || theme;
function themeSwatch(q) {
  const dots = (q.swatch || []).map((color, i) =>
    'radial-gradient(circle at ' + ['30% 34%', '70% 46%', '40% 74%'][i] + ',' + color + ' 0 2.6px,transparent 3.2px)');
  return '<i style="background:' + [...dots, q.bg].join(',') + ';border-color:' + q.ink + ';color:' + q.accent + '">' +
    (dots.length ? '' : '●') + '</i>';
}
// Include the critical colors installed in <head> before the stylesheet loads.
const darkInk = new Map(), themeProperties = new Set(['--paper', '--ink', 'color-scheme']);
function blendInk(a, b, fraction) {
  return '#' + [1,3,5].map(i => Math.round(parseInt(a.slice(i,i+2),16) * (1-fraction) + parseInt(b.slice(i,i+2),16) * fraction).toString(16).padStart(2,'0')).join('');
}
function themeInk(color) {
  const h = color.slice(1), hex = h.length === 3 ? [...h].map(c => c+c).join('') : h;
  if (!/^[0-9a-f]{6}$/i.test(hex)) return color;
  const tone = (.2126*parseInt(hex.slice(0,2),16)+.7152*parseInt(hex.slice(2,4),16)+.0722*parseInt(hex.slice(4,6),16))/255;
  const p = COLOR_THEMES[theme];
  return blendInk(p.bg, p.ink, clamp((248/255-tone)/(248/255),0,1));
}
function applyTheme(value) {
  const previous = theme;
  theme = COLOR_THEMES[value] ? value : 'dark-spectrum';
  const p = COLOR_THEMES[theme], base = themeBase(), root = document.documentElement;
  root.dataset.theme = base;
  root.dataset.palette = theme;
  // Reset overrides before returning to either original neutral theme.
  for (const key of themeProperties) root.style?.removeProperty(key);
  themeProperties.clear(); darkInk.clear();
  const put = (key, color) => { root.style?.setProperty(key, color); themeProperties.add(key); };
  put('--tutorial-ink', paint('tutorial'));
  if (base !== 'dark' && base !== 'light') {
    put('color-scheme', p.scheme || 'dark');
    const tones = ['f6f6f6','e3e3e3','9b9b9b','7e7e7e','252525','a7a7a7','949494','d2d2d2','bcbcbc','dedede','878787','858585','333','aaa','ddd','bbb','999','555','777'];
    for (const h of tones) put('--tone-'+h, themeInk('#'+h));
    put('--tone-f6f6f6f5', p.bg+'f5'); put('--tone-00000008', p.ink+'08');
    put('--tone-0002', p.scheme === 'light' ? p.ink+'22' : '#000a');
    put('--tone-2225', p.scheme === 'light' ? p.ink+'55' : '#000b'); put('--tone-0001', p.ink+'11');
    put('--paper',p.bg); put('--ink',p.ink); put('--muted',blendInk(p.bg,p.ink,.65));
    put('--line',blendInk(p.bg,p.ink,.24)); put('--card-muted',blendInk(p.bg,p.ink,.7));
    put('--accent',p.accent);
  }
  $('themeBtn').setAttribute('aria-label', 'Выбрать тему · сейчас: '+p.name);
  $('themeBtn').title = 'Выбрать тему · сейчас: '+p.name;
  $('themePicker').innerHTML = THEME_ORDER.filter(id => COLOR_THEMES[id]).map(id => {
    const q = COLOR_THEMES[id];
    return '<button data-color-theme="'+id+'" aria-pressed="'+(theme===id)+'"'+(q.note ? ' title="'+q.note+'"' : '')+'>'+themeSwatch(q)+'<span>'+q.name+'</span></button>';
  }).join('');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = p.bg;
  try { localStorage.setItem('parus-theme', theme); } catch {}
  GameAnalytics.themeChanged(previous, theme);
}
// Canvas and CSS use the same palette. Neutral dark retains its established inks.
function paint(color) {
  if (color === 'tutorial') {
    const p = COLOR_THEMES[theme];
    return p?.tutorialInk ?? (p?.scheme === 'light' ? '#ab312a' : '#ff8b80');
  }
  const base = themeBase();
  if (theme === 'light-spectrum' && color.startsWith('rgba(')) return color.replace('37,38,32', '37,37,37');
  if (base === 'light' || color.startsWith('rgb(')) return color;
  if (color === '#f8f8f8') return COLOR_THEMES[theme]?.bg || '#000000';
  if (color.startsWith('rgba')) {
    if (base === 'dark') return color.replace('37,38,32', '218,218,218');
    const rgb = COLOR_THEMES[theme].ink.match(/[0-9a-f]{2}/gi).map(h => parseInt(h,16));
    return color.replace('37,38,32', rgb.join(','));
  }
  const key = theme + ':' + color, cached = darkInk.get(key);
  if (cached) return cached;
  const h = color.slice(1);
  if (!/^[0-9a-f]{3,6}$/i.test(h)) return color;
  const hex = h.length === 3 ? [...h].map(c => c+c).join('') : h;
  const value = base === 'dark' ? '#' + [0,2,4].map(i => (255-parseInt(hex.slice(i,i+2),16)).toString(16).padStart(2,'0')).join('') : themeInk(color);
  if (darkInk.size >= 128) darkInk.clear();
  darkInk.set(key, value);
  return value;
}
