// Full-catalogue positions of everything a colony wave can settle. The game
// counts settled objects from this index, independently of streamed map tiles.
// Run from the repository root: node data-tools/build-colony-index.mjs [--check]
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {readMapCatalog} from './map-radial-catalog.mjs';

const check = process.argv.includes('--check');
const {objects, manifest, pointer, c} = await readMapCatalog({supplement: true});
// Region sizes and the compact-object layer are additive browser modules.
vm.runInContext(['regions', 'black-hole-catalog-data', 'black-hole-catalog']
  .map(n => fs.readFileSync('dist/' + n + '.js', 'utf8')).join('\n'), c);

// Order is part of the format: the runtime reports per-kind totals by code.
const KINDS = ['home', 'star', 'pulsar', 'blackhole', 'nebula', 'cluster', 'galaxy', 'quasar', 'structure'];
const all = [...new Map([...objects, ...vm.runInContext('OBJECTS', c)].map(o => [o.id, o])).values()];
const located = o => o.p3?.every(Number.isFinite) && !o.atlasOnly && !o.synthetic && !o.supersededBy &&
  !o.invalidIdentification && !o.retired && !o.cosmicEpoch && !o.rangeProbe;
const bodies = all.filter(o => located(o) && KINDS.includes(o.kind) && o.kind !== 'structure');

// A filament or supercluster stands in for its contents only where the
// catalogue has nothing smaller inside the same diameter. Voids, walls, rings,
// arcs and the horizon are regions, not places to settle.
const size = o => {
  const r = o.region || o.regionData;
  return Math.max(r?.major || 0, r?.minor || 0, o.filamentLengthLy || 0);
};
const members = bodies.filter(o => ['galaxy', 'cluster', 'quasar'].includes(o.kind) && Math.hypot(...o.p3) > 4e6);
const cell = 5e7, grid = new Map(), key = (x, y, z) => x + ',' + y + ',' + z;
for (const o of members) {
  const k = key(...o.p3.map(v => Math.floor(v / cell)));
  if (grid.has(k)) grid.get(k).push(o.p3); else grid.set(k, [o.p3]);
}
const occupied = (p, radius) => {
  const lo = p.map(v => Math.floor((v - radius) / cell)), hi = p.map(v => Math.floor((v + radius) / cell));
  for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++)
    for (const q of grid.get(key(x, y, z)) || [])
      if (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) <= radius) return true;
  return false;
};
const structures = all.filter(o => located(o) && o.kind === 'structure');
const standalone = structures.filter(o => !occupied(o.p3, size(o) / 2));

const rows = [...bodies, ...standalone]
  .sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
const positions = new Float32Array(rows.length * 3), kinds = new Uint8Array(rows.length), counts = {};
rows.forEach((o, i) => {
  positions.set(o.p3, i * 3);
  kinds[i] = KINDS.indexOf(o.kind);
  counts[o.kind] = (counts[o.kind] || 0) + 1;
});
const data = {
  version: 1,
  catalogRevision: pointer.revision,
  geometryVersion: manifest.geometryVersion,
  units: 'light-year; reference-epoch Galactic Cartesian coordinates; little-endian float32 xyz',
  kinds: KINDS,
  count: rows.length,
  counts,
  structures: {catalogued: structures.length, standalone: standalone.length},
  positions: Buffer.from(positions.buffer).toString('base64'),
  kind: Buffer.from(kinds.buffer).toString('base64'),
};
const payload = JSON.stringify(data) + '\n',
  revision = crypto.createHash('sha256').update(payload).digest('hex').slice(0, 12),
  boot = "'use strict';\nconst COLONY_INDEX_BOOT=" +
    JSON.stringify({revision, catalogRevision: pointer.revision, count: rows.length, counts}) + ';\n';
const outputs = [['dist/colony-index.json', payload], ['dist/colony-index-data.js', boot]];
if (check) {
  for (const [path, text] of outputs)
    if (!fs.existsSync(path) || fs.readFileSync(path, 'utf8') !== text) {
      console.error('Stale or missing: ' + path);
      process.exit(1);
    }
} else {
  for (const [path, text] of outputs) fs.writeFileSync(path, text);
  const htmlPath = 'dist/index.html', html = fs.readFileSync(htmlPath, 'utf8'),
    bootHash = crypto.createHash('sha256').update(boot).digest('hex').slice(0, 12);
  fs.writeFileSync(htmlPath, html.replace(/(src="colony-index-data\.js)(?:\?[^"]*)?"/, (_, prefix) => prefix + '?v=' + bootHash + '"'));
}
console.log(`${rows.length} settleable objects; ${JSON.stringify(counts)}; structures ${standalone.length}/${structures.length} standalone; ${(payload.length / 1e6).toFixed(2)} MB; ${revision}`);
