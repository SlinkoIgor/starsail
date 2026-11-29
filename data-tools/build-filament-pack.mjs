import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const BIN = 'map-filaments.bin';
const BOOT = 'map-filament-data.js';
const HEADER = 64;
const MAGIC = 0x4c494650;
const VERSION = 1;
const COLUMNS = 10;

const readJSON = (file) => JSON.parse(fs.readFileSync(path.join(DIST, file), 'utf8'));
const sha = (bytes) => crypto.createHash('sha256').update(bytes).digest();
const align = (n) => Math.ceil(n / 8) * 8;

const single = new Float32Array(1);
const bits = new Uint32Array(single.buffer);
function towardAnchor(value) {
  single[0] = value;
  if (Math.abs(single[0]) > Math.abs(value)) bits[0] -= 1;
  return single[0];
}

function leaves(tree) {
  const found = [];
  const visit = (id) => {
    const node = tree.nodes[id];
    if (node.file) found.push(node.file);
    else node.children.forEach(visit);
  };
  visit(tree.roots.filament);
  return found;
}

function difference(a, b, where = 'row') {
  if (Object.is(a, b)) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null)
    return where + ': ' + JSON.stringify(a) + ' ≠ ' + JSON.stringify(b);
  if (Array.isArray(a) !== Array.isArray(b)) return where + ': разные типы';
  const keys = Object.keys(a),
    other = Object.keys(b);
  if (keys.length !== other.length || keys.some((key, i) => key !== other[i]))
    return where + ': ключи ' + keys.join(',') + ' ≠ ' + other.join(',');
  for (const key of keys) {
    const found = difference(a[key], b[key], where + '.' + key);
    if (found) return found;
  }
  return null;
}

function displayRow(row) {
  const copy = structuredClone(row),
    region = copy[11].regionData;
  region.offsets3 = region.offsets3.map((vertex) => vertex.map(towardAnchor));
  region.points = region.offsets3.map(([x, y]) => [x, 0 - y]);
  return copy;
}

const fullPointer = readJSON('map-layers/current.json'),
  full = readJSON(fullPointer.dataRoot + '/manifest.json'),
  radialPointer = readJSON('map-radial/current.json'),
  radial = readJSON(radialPointer.dataRoot + '/layers.json');
if (full.revision !== fullPointer.revision || radial.revision !== radialPointer.revision)
  throw Error('Указатели слоёв не совпадают с манифестами');
if (full.catalogRevision !== radial.catalogRevision)
  throw Error('Обычный и радиальный слои построены из разных каталогов');

const rows = [],
  index = new Map(),
  fullLeaves = {};
for (const file of leaves(full)) {
  const batch = readJSON(full.dataRoot + '/' + file);
  fullLeaves[file] = [rows.length, batch.length];
  for (const row of batch) {
    if (index.has(row[0])) throw Error('Повтор нити в обычном слое: ' + row[0]);
    index.set(row[0], rows.length);
    rows.push(row);
  }
}
const n = rows.length;
if (n !== full.counts.filament || n !== radial.counts.filament || n > 65535)
  throw Error('Число нитей не совпадает с манифестами слоёв');

const radialOrder = new Uint16Array(n),
  radialLeaves = {};
let placed = 0;
for (const file of leaves(radial)) {
  const batch = readJSON(radial.dataRoot + '/' + file);
  radialLeaves[file] = [placed, batch.length];
  for (const row of batch) {
    const i = index.get(row[0]);
    if (i === undefined) throw Error('Нить радиального слоя отсутствует в обычном: ' + row[0]);
    const found = difference(row, rows[i], row[0]);
    if (found) throw Error('Строки обычного и радиального слоя различаются: ' + found);
    radialOrder[placed++] = i;
  }
}
if (placed !== n || new Set(radialOrder).size !== n)
  throw Error('Радиальный слой содержит другой набор нитей');

const first = rows[0],
  extra = first[11],
  region = extra.regionData,
  number = String(extra.catalogData.ID),
  prefix = (text) => {
    if (!text.endsWith(number)) throw Error('Обозначение не оканчивается номером: ' + text);
    return text.slice(0, -number.length);
  };
const constants = {
  idPrefix: prefix(first[0]),
  namePrefix: prefix(first[1]),
  aliasPrefixes: first[8].map(prefix),
  kind: first[2],
  positionQuality: first[6],
  distanceMethod: first[7],
  source: first[10],
  catalogKey: extra.catalogKey,
  cosmicSubtype: extra.cosmicSubtype,
  catalogTypeLabel: extra.catalogTypeLabel,
  referenceURL: extra.referenceURL,
  arrivalAnchor: extra.arrivalAnchor,
  cosmicCatalog: extra.cosmicCatalog,
  shape: region.shape,
  coordinateFrame: region.coordinateFrame,
  illustrative: region.illustrative,
  regionNote: region.note,
  regionURL: region.url,
};

const vertices = rows.reduce((sum, row) => sum + row[11].regionData.offsets3.length, 0);
const sections = { columns: HEADER };
sections.starts = align(sections.columns + 8 * COLUMNS * n);
sections.ids = align(sections.starts + 4 * (n + 1));
sections.members = align(sections.ids + 2 * n);
const radialOffset = align(sections.members + 2 * n);
sections.vertices = align(radialOffset + 2 * n);
const bytes = sections.vertices + 12 * vertices;

const buffer = new ArrayBuffer(bytes),
  columns = new Float64Array(buffer, sections.columns, COLUMNS * n),
  starts = new Uint32Array(buffer, sections.starts, n + 1),
  ids = new Uint16Array(buffer, sections.ids, n),
  members = new Uint16Array(buffer, sections.members, n),
  coordinates = new Float32Array(buffer, sections.vertices, 3 * vertices);
new Uint16Array(buffer, radialOffset, n).set(radialOrder);

let cursor = 0,
  maxError = 0,
  errorSum = 0;
rows.forEach((row, i) => {
  const e = row[11],
    r = e.regionData,
    c = e.catalogData,
    values = [row[3], row[4], row[5], ...e.p3, e.filamentLengthLy, r.major, r.minor, c.LenMpcH];
  if (values.length !== COLUMNS || !values.every(Number.isFinite))
    throw Error('Нечисловое поле нити ' + row[0]);
  if (![c.ID, c.Ng1].every((v) => Number.isInteger(v) && v >= 0 && v <= 65535))
    throw Error('Номер или число галактик вне диапазона: ' + row[0]);
  values.forEach((value, k) => {
    columns[k * n + i] = value;
  });
  ids[i] = c.ID;
  members[i] = c.Ng1;
  starts[i] = cursor;
  for (const vertex of r.offsets3) {
    if (vertex.length !== 3 || !vertex.every(Number.isFinite))
      throw Error('Некорректная вершина нити ' + row[0]);
    for (let k = 0; k < 3; k++) {
      const stored = towardAnchor(vertex[k]),
        error = Math.abs(stored - vertex[k]);
      coordinates[3 * cursor + k] = stored;
      maxError = Math.max(maxError, error);
      errorSum += error;
    }
    cursor++;
  }
});
starts[n] = cursor;
if (cursor !== vertices) throw Error('Счётчик вершин не сошёлся');

const header = new Uint32Array(buffer, 0, 4);
header.set([MAGIC, VERSION, n, vertices]);
const digest = sha(new Uint8Array(buffer, HEADER)).subarray(0, 6);
new Uint8Array(buffer, 16, 6).set(digest);
const revision = digest.toString('hex');

const boot = {
  version: VERSION,
  generator: 'data-tools/build-filament-pack.mjs',
  revision,
  file: BIN,
  bytes,
  count: n,
  vertices,
  catalogRevision: full.catalogRevision,
  maxErrorLy: maxError,
  sections,
  constants,
  trees: [
    { root: full.dataRoot, revision: full.revision, order: null, leaves: fullLeaves },
    { root: radial.dataRoot, revision: radial.revision, order: radialOffset, leaves: radialLeaves },
  ],
};

const context = vm.createContext({ MAP_FILAMENT_BOOT: boot });
vm.runInContext(fs.readFileSync(path.join(DIST, 'map-filaments.js'), 'utf8'), context);
const reader = context.MapFilaments;
reader.adopt(buffer);
const expected = rows.map(displayRow);
for (const [treeIndex, tree] of boot.trees.entries())
  for (const [file, [start, count]] of Object.entries(tree.leaves)) {
    const decoded = reader.leafRows(treeIndex, file);
    for (let k = 0; k < count; k++) {
      const source = expected[treeIndex ? radialOrder[start + k] : start + k],
        found = difference(decoded[k], source, source[0]);
      if (found) throw Error('Пакет не воспроизводит строку слоя: ' + found);
    }
  }
for (const [i, row] of rows.entries()) {
  const exact = row[11].regionData.offsets3,
    stored = expected[i][11].regionData.offsets3;
  for (let j = 0; j < exact.length; j++)
    for (let k = 0; k < 3; k++)
      if (Math.abs(stored[j][k]) > Math.abs(exact[j][k]) || Math.sign(stored[j][k]) * Math.sign(exact[j][k]) < 0)
        throw Error('Вершина вышла за исходную оболочку: ' + row[0]);
}

const check = process.argv.includes('--check');
const publish = (file, content) => {
  const target = path.join(DIST, file),
    data = Buffer.isBuffer(content) ? content : Buffer.from(content),
    current = fs.existsSync(target) && fs.readFileSync(target).equals(data);
  if (current) return false;
  if (check) throw Error('Устарел или отсутствует dist/' + file);
  const temporary = target + '.tmp';
  fs.writeFileSync(temporary, data);
  fs.renameSync(temporary, target);
  return true;
};
const script = "'use strict';\nconst MAP_FILAMENT_BOOT=" + JSON.stringify(boot) + ';\n';
publish(BIN, Buffer.from(buffer));
publish(BOOT, script);
const htmlPath = path.join(DIST, 'index.html'),
  html = fs.readFileSync(htmlPath, 'utf8'),
  key = sha(Buffer.from(script)).toString('hex').slice(0, 12);
if (!/map-filament-data\.js\?v=/.test(html)) throw Error('dist/index.html не подключает ' + BOOT);
const updated = html.replace(/(map-filament-data\.js\?v=)[^" ]+/, (_, p) => p + key);
if (updated !== html) {
  if (check) throw Error('Устарел ключ ' + BOOT + ' в dist/index.html');
  fs.writeFileSync(htmlPath, updated);
}
console.log(
  JSON.stringify({
    check,
    revision,
    bytes,
    filaments: n,
    vertices,
    trees: boot.trees.map((tree) => tree.root + ':' + Object.keys(tree.leaves).length),
    maxErrorLy: maxError,
    meanErrorLy: errorSum / (3 * vertices),
  }),
);
