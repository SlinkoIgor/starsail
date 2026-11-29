'use strict';
const MapFilaments = {
  boot: typeof MAP_FILAMENT_BOOT === 'undefined' ? null : MAP_FILAMENT_BOOT,
  magic: 0x4c494650,
  headerBytes: 64,
  columnNames: ['d', 'raDeg', 'decDeg', 'x', 'y', 'z', 'lengthLy', 'major', 'minor', 'lengthMpcH'],
  maxAttempts: 2,
  timeoutMs: 60000,
  prefetchDelayMs: 2500,
  state: 'idle',
  views: null,
  promise: null,
  attempts: 0,
  error: null,
  lookup: new WeakMap(),
  usable() {
    const boot = this.boot;
    return !!(
      boot &&
      boot.version === 1 &&
      !globalThis.PARUS_CATALOG_FILES &&
      typeof fetch === 'function' &&
      (typeof EXTENDED_BOOT === 'undefined' || boot.catalogRevision === EXTENDED_BOOT.revision)
    );
  },
  treeIndex(layerBoot) {
    if (!layerBoot || !this.boot) return -1;
    let index = this.lookup.get(layerBoot);
    if (index === undefined) {
      index = this.boot.trees.findIndex(
        (tree) => tree.root === layerBoot.dataRoot && tree.revision === layerBoot.revision,
      );
      this.lookup.set(layerBoot, index);
    }
    return index;
  },
  covers(layerBoot, file) {
    if (!this.usable() || this.status() === 'failed') return false;
    const index = this.treeIndex(layerBoot);
    return index >= 0 && Object.hasOwn(this.boot.trees[index].leaves, file);
  },
  status() {
    if (this.state === 'ready') return 'ready';
    if (this.state === 'failed' && this.attempts >= this.maxAttempts) return 'failed';
    return 'pending';
  },
  adopt(buffer) {
    const boot = this.boot,
      sections = boot.sections,
      n = boot.count;
    if (
      Object.prototype.toString.call(buffer) !== '[object ArrayBuffer]' ||
      buffer.byteLength !== boot.bytes
    )
      throw Error('Размер пакета нитей не совпадает с описанием');
    const header = new Uint32Array(buffer, 0, 4),
      digest = new Uint8Array(buffer, 16, 6);
    let revision = '';
    for (const byte of digest) revision += byte.toString(16).padStart(2, '0');
    if (
      header[0] !== this.magic ||
      header[1] !== boot.version ||
      header[2] !== n ||
      header[3] !== boot.vertices ||
      revision !== boot.revision
    )
      throw Error('Пакет нитей не соответствует описанию');
    const views = {
      columns: new Float64Array(buffer, sections.columns, n * this.columnNames.length),
      starts: new Uint32Array(buffer, sections.starts, n + 1),
      ids: new Uint16Array(buffer, sections.ids, n),
      members: new Uint16Array(buffer, sections.members, n),
      vertices: new Float32Array(buffer, sections.vertices, boot.vertices * 3),
      orders: boot.trees.map((tree) =>
        tree.order === null ? null : new Uint16Array(buffer, tree.order, n),
      ),
    };
    if (views.starts[0] !== 0 || views.starts[n] !== boot.vertices)
      throw Error('Индекс вершин пакета нитей повреждён');
    this.views = views;
    this.state = 'ready';
    this.error = null;
    return views;
  },
  row(i) {
    const boot = this.boot,
      c = boot.constants,
      v = this.views,
      n = boot.count,
      id = v.ids[i],
      first = v.starts[i],
      end = v.starts[i + 1],
      points = [],
      offsets3 = [];
    for (let j = first; j < end; j++) {
      const x = v.vertices[3 * j],
        y = v.vertices[3 * j + 1];
      offsets3.push([x, y, v.vertices[3 * j + 2]]);
      points.push([x, 0 - y]);
    }
    const p3 = [v.columns[3 * n + i], v.columns[4 * n + i], v.columns[5 * n + i]];
    return [
      c.idPrefix + id,
      c.namePrefix + id,
      c.kind,
      v.columns[i],
      v.columns[n + i],
      v.columns[2 * n + i],
      c.positionQuality,
      c.distanceMethod,
      c.aliasPrefixes.map((prefix) => prefix + id),
      null,
      c.source,
      {
        catalogKey: c.catalogKey,
        p3,
        cosmicSubtype: c.cosmicSubtype,
        catalogTypeLabel: c.catalogTypeLabel,
        referenceURL: c.referenceURL,
        distanceMethod: c.distanceMethod,
        positionQuality: c.positionQuality,
        arrivalAnchor: c.arrivalAnchor,
        filamentLengthLy: v.columns[6 * n + i],
        catalogData: {
          ID: id,
          Npts: end - first,
          LenMpcH: v.columns[9 * n + i],
          Ng1: v.members[i],
        },
        regionData: {
          shape: c.shape,
          major: v.columns[7 * n + i],
          minor: v.columns[8 * n + i],
          points,
          offsets3,
          coordinateFrame: c.coordinateFrame,
          illustrative: c.illustrative,
          note: c.regionNote,
          url: c.regionURL,
        },
        cosmicCatalog: c.cosmicCatalog,
      },
      p3[0],
      0 - p3[1],
    ];
  },
  leafRows(treeIndex, file) {
    const tree = this.boot.trees[treeIndex],
      [start, count] = tree.leaves[file],
      order = this.views.orders[treeIndex],
      rows = new Array(count);
    for (let k = 0; k < count; k++) rows[k] = this.row(order ? order[start + k] : start + k);
    return rows;
  },
  rows(layerBoot, file) {
    return this.leafRows(this.treeIndex(layerBoot), file);
  },
  request(background = false) {
    if (this.state === 'ready') return Promise.resolve(this.views);
    if (this.promise) return this.promise;
    if (!this.usable() || this.status() === 'failed')
      return Promise.reject(Error(this.error || 'Пакет нитей недоступен'));
    const boot = this.boot,
      timeout = globalThis.AbortSignal?.timeout?.(this.timeoutMs);
    this.state = 'loading';
    this.attempts++;
    const promise = fetch(boot.file + '?v=' + boot.revision, {
      priority: background ? 'low' : 'high',
      ...(timeout ? { signal: timeout } : {}),
    })
      .then((response) => {
        if (!response.ok) throw Error('Не удалось загрузить пакет нитей');
        return response.arrayBuffer();
      })
      .then((buffer) => this.adopt(buffer))
      .catch((error) => {
        this.state = 'failed';
        this.error = error.message;
        throw error;
      })
      .finally(() => {
        if (this.promise === promise) this.promise = null;
        if (globalThis.MapLayers) MapLayers.lastUpdate = -Infinity;
      });
    this.promise = promise;
    return promise;
  },
  schedule() {
    if (this.state !== 'idle' || !this.usable() || globalThis.navigator?.connection?.saveData)
      return;
    const run = () => {
      if (this.state === 'idle') this.request(true).catch(() => {});
    };
    setTimeout(() => {
      if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 4000 });
      else run();
    }, this.prefetchDelayMs);
  },
};
globalThis.MapFilaments = MapFilaments;
