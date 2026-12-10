import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { importTerrainFiles, terrainCutoutUrl } from '../editor2d/plotActions';
import { EditorStore } from '../editor2d/editorState';
import { aerialBox } from '../io/online/aerial';
import { DGM_WCS, dgmCutoutUrl } from '../io/online/heights';
import { ProjectStore } from '../model/projectStore';
import { TerrainSection } from '../ui/TerrainSection';
import { GeoTiffError, lzwDecode, openGeoTiff } from '../io/geotiff';
import { parseProject, parseProjectWithReport, serializeProject } from '../io/projectJson';
import { collectSources, rasterHeightAt, sampleHeights, terrainFromRaster, type HeightSource } from '../io/terrainImport';
import { looksLikeZip, readZip } from '../io/zipReader';
import { createEmptyProject } from '../model/factory';
import { mainParcel, movePlot, planToUtm } from '../model/parcels';
import { raiseHouse, setTerrain } from '../model/projectCommands';
import { createSampleProject } from '../model/sampleProject';
import { formatSeaLevel, groundHeightAt, gridToPlan, hasTerrain, planToGrid, terrainContours, terrainSurface } from '../model/terrain';
import { MODEL_VERSION, type GeoReference, type Project, type Terrain, type TerrainGrid } from '../model/types';
import { polygonCentroid } from '../utils/geometry';
import { sceneGround } from '../viewer3d/terrainScene';
import lzwFixture from './fixtures/dgm-lzw.tif?inline';
import wcsFixture from './fixtures/dgm-wcs.tif?inline';
import predictorFixture from './fixtures/dgm-predictor2.tif?inline';

// ------------------------------------------------------------ helpers: writing small GeoTIFFs and ZIPs

const fromDataUrl = (url: string): ArrayBuffer => {
  const binary = atob(url.slice(url.indexOf(',') + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
};

async function pack(data: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

interface TiffOptions {
  readonly width: number;
  readonly height: number;
  /** Value per pixel (column, row). */
  readonly value: (column: number, row: number) => number;
  /** Map coordinates of the top-left pixel corner. */
  readonly west: number;
  readonly north: number;
  readonly pixel?: number;
  readonly tile?: number;
  readonly rowsPerStrip?: number;
  readonly deflate?: boolean;
  readonly floatPredictor?: boolean;
  readonly bigEndian?: boolean;
  readonly epsg?: number;
  readonly noData?: number;
}

/** A float32 GeoTIFF (classic TIFF), written the way GDAL does. */
async function makeTiff(o: TiffOptions): Promise<ArrayBuffer> {
  const little = !o.bigEndian;
  const pixel = o.pixel ?? 1;
  const blockWidth = o.tile ?? o.width;
  const blockHeight = o.tile ?? Math.min(o.rowsPerStrip ?? o.height, o.height);
  const across = Math.ceil(o.width / blockWidth);
  const down = Math.ceil(o.height / blockHeight);
  const blocks: Uint8Array[] = [];
  for (let by = 0; by < down; by++) {
    for (let bx = 0; bx < across; bx++) {
      // Tiles are always full size; the last strip may be shorter
      const rows = o.tile ? blockHeight : Math.min(blockHeight, o.height - by * blockHeight);
      const raw = new Uint8Array(blockWidth * rows * 4);
      const view = new DataView(raw.buffer);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < blockWidth; c++) {
          const column = bx * blockWidth + c;
          const row = by * blockHeight + r;
          const value = column < o.width && row < o.height ? o.value(column, row) : 0;
          view.setFloat32((r * blockWidth + c) * 4, value, o.floatPredictor ? false : little);
        }
      }
      if (o.floatPredictor) {
        // Bytes regrouped into planes (most significant first), then byte differences along the row
        for (let r = 0; r < rows; r++) {
          const row = raw.slice(r * blockWidth * 4, (r + 1) * blockWidth * 4);
          const planes = new Uint8Array(row.length);
          for (let i = 0; i < blockWidth; i++) for (let b = 0; b < 4; b++) planes[b * blockWidth + i] = row[i * 4 + b]!;
          for (let i = planes.length - 1; i > 0; i--) planes[i] = (planes[i]! - planes[i - 1]!) & 0xff;
          raw.set(planes, r * blockWidth * 4);
        }
      }
      blocks.push(o.deflate ? await pack(raw, 'deflate') : raw);
    }
  }
  const noDataText = o.noData !== undefined ? `${o.noData}\0` : '';
  type Entry = { tag: number; type: number; values: number[] | string };
  const entries: Entry[] = [
    { tag: 256, type: 3, values: [o.width] },
    { tag: 257, type: 3, values: [o.height] },
    { tag: 258, type: 3, values: [32] },
    { tag: 259, type: 3, values: [o.deflate ? 8 : 1] },
    { tag: 277, type: 3, values: [1] },
    { tag: 317, type: 3, values: [o.floatPredictor ? 3 : 1] },
    { tag: 339, type: 3, values: [3] },
    ...(o.tile
      ? [
          { tag: 322, type: 3, values: [o.tile] },
          { tag: 323, type: 3, values: [o.tile] },
          { tag: 324, type: 4, values: blocks.map(() => 0) },
          { tag: 325, type: 4, values: blocks.map((b) => b.length) },
        ]
      : [
          { tag: 273, type: 4, values: blocks.map(() => 0) },
          { tag: 278, type: 3, values: [blockHeight] },
          { tag: 279, type: 4, values: blocks.map((b) => b.length) },
        ]),
    { tag: 33550, type: 12, values: [pixel, pixel, 0] },
    { tag: 33922, type: 12, values: [0, 0, 0, o.west, o.north, 0] },
    { tag: 34735, type: 3, values: [1, 1, 0, 2, 1025, 0, 1, 1, 3072, 0, 1, o.epsg ?? 25832] },
    ...(noDataText ? [{ tag: 42113, type: 2, values: noDataText }] : []),
  ];
  const size: Record<number, number> = { 2: 1, 3: 2, 4: 4, 12: 8 };
  const ifdSize = 2 + entries.length * 12 + 4;
  let cursor = 8 + ifdSize;
  const extraAt = new Map<Entry, number>();
  for (const entry of entries) {
    const bytes = entry.values.length * size[entry.type]!;
    if (bytes > 4) {
      extraAt.set(entry, cursor);
      cursor += bytes + (bytes % 2);
    }
  }
  const offsets: number[] = [];
  for (const block of blocks) {
    offsets.push(cursor);
    cursor += block.length;
  }
  const offsetTag = entries.find((e) => e.tag === 324 || e.tag === 273)!;
  offsetTag.values = offsets;
  const buffer = new ArrayBuffer(cursor);
  const view = new DataView(buffer);
  view.setUint16(0, little ? 0x4949 : 0x4d4d, false);
  view.setUint16(2, 42, little);
  view.setUint32(4, 8, little);
  view.setUint16(8, entries.length, little);
  const write = (at: number, type: number, value: number | string, k: number) => {
    if (type === 2) view.setUint8(at, (value as string).charCodeAt(k));
    else if (type === 3) view.setUint16(at, value as number, little);
    else if (type === 4) view.setUint32(at, value as number, little);
    else view.setFloat64(at, value as number, little);
  };
  entries.forEach((entry, i) => {
    const at = 10 + i * 12;
    view.setUint16(at, entry.tag, little);
    view.setUint16(at + 2, entry.type, little);
    view.setUint32(at + 4, entry.values.length, little);
    const target = extraAt.get(entry);
    if (target !== undefined) view.setUint32(at + 8, target, little);
    const base = target ?? at + 8;
    for (let k = 0; k < entry.values.length; k++) {
      write(base + k * size[entry.type]!, entry.type, typeof entry.values === 'string' ? entry.values : entry.values[k]!, k);
    }
  });
  blocks.forEach((block, i) => new Uint8Array(buffer, offsets[i]!, block.length).set(block));
  return buffer;
}

/** A ZIP archive with deflated entries. */
async function makeZip(files: ReadonlyArray<{ name: string; data: Uint8Array }>): Promise<Blob> {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = new TextEncoder().encode(file.name);
    const packed = await pack(file.data, 'deflate-raw');
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(8, 8, true);
    local.setUint32(18, packed.length, true);
    local.setUint32(22, file.data.length, true);
    local.setUint16(26, name.length, true);
    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(10, 8, true);
    central.setUint32(20, packed.length, true);
    central.setUint32(24, file.data.length, true);
    central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    parts.push(new Uint8Array(local.buffer), name, packed);
    directory.push(new Uint8Array(central.buffer), name);
    offset += 30 + name.length + packed.length;
  }
  const directorySize = directory.reduce((n, d) => n + d.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, new Uint8Array(end.buffer)] as BlobPart[]);
}

const source = (name: string, buffer: ArrayBuffer): HeightSource => ({ name, read: async () => buffer });

/** A slope rising 10 cm per meter towards the east, 300 m above sea level at easting 478000. */
const slope = (west: number) => (column: number) => 300 + (west + column + 0.5 - 478_000) * 0.1;

// ------------------------------------------------------------ GeoTIFF reader

describe('GeoTIFF reader', () => {
  it('reads an LZW compressed float GeoTIFF written by libtiff', async () => {
    const tiff = openGeoTiff(fromDataUrl(lzwFixture));
    expect(tiff.width).toBe(120);
    expect(tiff.height).toBe(90);
    expect(tiff.noData).toBe(-9999);
    expect(tiff.placement.epsg).toBe(25832);
    // Pixel is area: the first pixel's center lies half a meter inside the tie point
    expect(tiff.placement.x0).toBeCloseTo(478000.5);
    expect(tiff.placement.y0).toBeCloseTo(5552089.5);
    const values = await tiff.readWindow(0, 0, 120, 90);
    expect(Number.isNaN(values[0]!)).toBe(true);
    expect(values[1]).toBeCloseTo(300.2886657714844, 5);
    expect(values[45 * 120 + 60]).toBeCloseTo(297.9934387207031, 5);
    expect(values[17 * 120 + 33]).toBeCloseTo(300.28155517578125, 5);
    expect(values[89 * 120 + 119]).toBeCloseTo(296.09820556640625, 5);
    let sum = 0;
    for (const v of values) if (!Number.isNaN(v)) sum += v;
    expect(sum).toBeCloseTo(3224286.176422119, 1);
  });

  it('reads float heights with the horizontal predictor (2), as in the DGM1 download of Hessen', async () => {
    // Written with integer differencing of the float bit patterns (libtiff/GDAL), checked against libtiff
    const tiff = openGeoTiff(await (await fetch(predictorFixture)).arrayBuffer());
    expect([tiff.width, tiff.height]).toEqual([60, 40]);
    expect(tiff.noData).toBe(-9999);
    const values = await tiff.readWindow(0, 0, 60, 40);
    const expected = (c: number, r: number) => Math.fround(250 + 0.1 * c - 0.05 * r + 0.001 * c * r);
    expect(values[0]).toBeCloseTo(250, 4);
    expect(values[1]).toBeCloseTo(expected(1, 0), 4);
    expect(values[39 * 60 + 59]).toBeCloseTo(expected(59, 39), 3);
    expect(values[20 * 60 + 33]).toBeCloseTo(expected(33, 20), 3);
    expect(Number.isNaN(values[5 * 60 + 7]!)).toBe(true);
  });

  it('reads a window across strips and outside the image', async () => {
    const tiff = openGeoTiff(fromDataUrl(lzwFixture));
    const all = await tiff.readWindow(0, 0, 120, 90);
    const part = await tiff.readWindow(100, 10, 30, 20);
    expect(part[0]).toBe(all[10 * 120 + 100]);
    expect(part[19 * 30 + 19]).toBe(all[29 * 120 + 119]);
    // Beyond the right edge: no data
    expect(Number.isNaN(part[20]!)).toBe(true);
  });

  it('reads tiles, Deflate, the floating point predictor and big endian files', async () => {
    const value = (c: number, r: number) => 250 + c * 0.25 - r * 0.5;
    for (const options of [
      { tile: 16 },
      { tile: 16, deflate: true, floatPredictor: true },
      { rowsPerStrip: 7, deflate: true },
      { rowsPerStrip: 5, floatPredictor: true, bigEndian: true },
    ]) {
      const tiff = openGeoTiff(await makeTiff({ width: 40, height: 33, value, west: 478000, north: 5553000, ...options }));
      const values = await tiff.readWindow(0, 0, 40, 33);
      for (const [c, r] of [[0, 0], [17, 3], [39, 32], [20, 16]] as const) expect(values[r * 40 + c]).toBeCloseTo(value(c, r), 4);
    }
  });

  it('explains files it cannot use', () => {
    expect(() => openGeoTiff(new TextEncoder().encode('just some text, no picture').buffer)).toThrow(GeoTiffError);
    expect(() => openGeoTiff(new ArrayBuffer(4))).toThrow(/zu klein/);
  });

  it('decodes LZW with growing code sizes', () => {
    // Codes 9 bits: clear, "A", "B", 258 ("AB"), end
    const bits = [256, 65, 66, 258, 257].map((c) => c.toString(2).padStart(9, '0')).join('');
    const bytes = new Uint8Array(Math.ceil(bits.length / 8));
    for (let i = 0; i < bits.length; i++) if (bits[i] === '1') bytes[i >> 3]! |= 0x80 >> (i & 7);
    expect(Array.from(lzwDecode(bytes))).toEqual([65, 66, 65, 66]);
  });
});

// ------------------------------------------------------------ ZIP

describe('ZIP archives of terrain tiles', () => {
  it('lists and unpacks the files', async () => {
    const data = new TextEncoder().encode('Höhen '.repeat(200));
    const zip = await makeZip([
      { name: 'dgm1/dgm1_32_478_5552_1_he.tif', data },
      { name: 'liesmich.txt', data: new TextEncoder().encode('hallo') },
    ]);
    expect(looksLikeZip(new Uint8Array(await zip.slice(0, 4).arrayBuffer()))).toBe(true);
    const entries = await readZip(zip);
    expect(entries.map((e) => e.name)).toEqual(['dgm1/dgm1_32_478_5552_1_he.tif', 'liesmich.txt']);
    expect(new Uint8Array(await entries[0]!.read())).toEqual(data);
  });

  it('finds the GeoTIFFs inside a downloaded ZIP and samples them', async () => {
    const tiff = await makeTiff({ width: 100, height: 100, value: slope(478000), west: 478000, north: 5552100, tile: 32, deflate: true });
    const zip = await makeZip([
      { name: 'dgm1_32_478_5552_1_he.tif', data: new Uint8Array(tiff) },
      { name: 'metadaten.xml', data: new TextEncoder().encode('<x/>') },
    ]);
    const sources = await collectSources([new File([zip], 'dgm1_gemeinde.zip')]);
    expect(sources.map((s) => s.name)).toEqual(['dgm1_32_478_5552_1_he.tif']);
    const { raster, coverage } = await sampleHeights(sources, BOX);
    expect(coverage).toBe(1);
    expect(rasterHeightAt(raster, { easting: 478050, northing: 5552030 })).toBeCloseTo(305, 3);
    await expect(collectSources([new File([new TextEncoder().encode('<x/>')], 'notiz.txt')])).resolves.toHaveLength(1);
  });
});

// ------------------------------------------------------------ sampling and the model

const BOX = { west: 478010, south: 5552010, east: 478070, north: 5552060 };

describe('sampling terrain model files', () => {
  it('samples a north-up raster and joins neighbouring tiles', async () => {
    // Two tiles side by side, the border runs through the box
    const left = await makeTiff({ width: 40, height: 100, value: slope(478000), west: 478000, north: 5552100 });
    const right = await makeTiff({ width: 60, height: 100, value: slope(478040), west: 478040, north: 5552100, deflate: true });
    const { raster, coverage, used } = await sampleHeights([source('a.tif', left), source('b.tif', right)], BOX);
    expect(raster.columns).toBe(61);
    expect(raster.rows).toBe(51);
    expect(coverage).toBe(1);
    expect(used).toEqual(['a.tif', 'b.tif']);
    // The slope runs on across the border
    for (const easting of [478010, 478039.5, 478040.5, 478070]) {
      expect(rasterHeightAt(raster, { easting, northing: 5552030 })).toBeCloseTo(300 + (easting - 478000) * 0.1, 3);
    }
  });

  it('fills what the file does not cover from the nearest height and says how much that was', async () => {
    const half = await makeTiff({ width: 30, height: 100, value: slope(478000), west: 478000, north: 5552100, noData: -9999 });
    const { raster, coverage } = await sampleHeights([source('half.tif', half)], BOX);
    expect(coverage).toBeGreaterThan(0.3);
    expect(coverage).toBeLessThan(0.4);
    expect(rasterHeightAt(raster, { easting: 478065, northing: 5552030 })).toBeCloseTo(rasterHeightAt(raster, { easting: 478029.5, northing: 5552030 }), 1);
  });

  it('passes over tiles of other areas and refuses files that miss the plot', async () => {
    const elsewhere = await makeTiff({ width: 10, height: 10, value: () => 100, west: 490000, north: 5560000 });
    await expect(sampleHeights([source('fern.tif', elsewhere)], BOX)).rejects.toThrow(/anderes Gebiet/);
    const fitting = await makeTiff({ width: 100, height: 100, value: slope(478000), west: 478000, north: 5552100 });
    const { used } = await sampleHeights([source('fern.tif', elsewhere), source('ok.tif', fitting)], BOX);
    expect(used).toEqual(['ok.tif']);
  });

  it('reads heights given in millimeters as meters', async () => {
    const millimeters = await makeTiff({ width: 100, height: 100, value: (c) => slope(478000)(c) * 1000, west: 478000, north: 5552100 });
    const { raster } = await sampleHeights([source('mm.tif', millimeters)], BOX);
    expect(rasterHeightAt(raster, { easting: 478050, northing: 5552030 })).toBeCloseTo(305, 2);
  });

  it('names the reason when none of several files can be read', async () => {
    const broken = new TextEncoder().encode('not a tiff at all').buffer as ArrayBuffer;
    await expect(sampleHeights([source('a.tif', broken), source('b.tif', broken)], BOX)).rejects.toThrow(
      /Keine der 2 Dateien .*Bei „a\.tif“: Die Datei ist kein TIFF-Bild/,
    );
  });

  it('refuses other coordinate systems with a clear message', async () => {
    const gk = await makeTiff({ width: 10, height: 10, value: () => 100, west: 3478000, north: 5552100, epsg: 31467 });
    await expect(sampleHeights([source('gk.tif', gk)], BOX)).rejects.toThrow(/EPSG:31467/);
  });
});

/** A project with the sample house on a plot that is linked to the map, turned by `rotation` degrees. */
function linkedProject(rotation = 0): Project {
  const sample = createSampleProject();
  const geo: GeoReference = { crs: 'EPSG:25832', easting: 478000, northing: 5552100, rotation };
  return { ...sample, site: { ...sample.site, geo } };
}

async function importedTerrain(project: Project, datum: number): Promise<Terrain> {
  const tiff = await makeTiff({ width: 300, height: 300, value: slope(477900), west: 477900, north: 5552200 });
  const main = mainParcel(project.site)!;
  const center = planToUtm(project.site.geo!, polygonCentroid(main.polygon));
  const box = { west: Math.round(center.easting) - 40, south: Math.round(center.northing) - 40, east: Math.round(center.easting) + 40, north: Math.round(center.northing) + 40 };
  const { raster } = await sampleHeights([source('t.tif', tiff)], box);
  return terrainFromRaster(project.site.geo!, raster, datum);
}

describe('imported terrain in the project (format 13)', () => {
  it('lays the heights into the plan through the map link, counted from ±0', async () => {
    for (const rotation of [0, 30]) {
      const project = linkedProject(rotation);
      const terrain = await importedTerrain(project, 30_500);
      expect(hasTerrain(terrain)).toBe(true);
      expect(terrain.datum).toBe(30_500);
      const main = mainParcel(project.site)!;
      const middle = polygonCentroid(main.polygon);
      const utm = planToUtm(project.site.geo!, middle);
      // Ground there: 300 m + 10 cm per meter east, minus ±0 at 305 m
      expect(groundHeightAt(terrain, middle)).toBeCloseTo((300 + (utm.easting - 478000) * 0.1) * 100 - 30_500, 0);
      // The raster corners map back onto themselves
      const corner = gridToPlan(terrain.grid!, 3, 5);
      const cell = planToGrid(terrain.grid!, corner);
      expect(cell.column).toBeCloseTo(3, 6);
      expect(cell.row).toBeCloseTo(5, 6);
    }
  });

  it('keeps the ground flat beyond the raster and draws contours over it', async () => {
    const project = linkedProject();
    const terrain = await importedTerrain(project, 30_000);
    const surface = terrainSurface(terrain);
    expect(surface.sloped).toBe(true);
    const far = { x: surface.bounds.maxX + 50_000, y: (surface.bounds.minY + surface.bounds.maxY) / 2 };
    const edge = { x: surface.bounds.maxX, y: far.y };
    expect(groundHeightAt(terrain, far)).toBeCloseTo(groundHeightAt(terrain, edge), 3);
    expect(terrainContours(terrain).length).toBeGreaterThan(10);
    const withTerrain = setTerrain(project, terrain, 'Gelände aus Datei laden').apply(project);
    expect(sceneGround(withTerrain)).not.toBeNull();
  });

  it('moves with the plot and with the house height, and is saved and opened again', async () => {
    const project = linkedProject();
    const terrain = await importedTerrain(project, 30_000);
    const withTerrain = setTerrain(project, terrain, 'Gelände aus Datei laden').apply(project);
    const spot = polygonCentroid(mainParcel(withTerrain.site)!.polygon);
    const before = groundHeightAt(withTerrain.site.terrain, spot);

    // Moving the plot carries the ground along
    const moved = movePlot(withTerrain, { x: 300, y: -200 }, 12).apply(withTerrain);
    const movedSpot = polygonCentroid(mainParcel(moved.site)!.polygon);
    expect(groundHeightAt(moved.site.terrain, movedSpot)).toBeCloseTo(before, 0);

    // Raising the house lowers the ground below ±0, and ±0 moves up above sea level
    const raised = raiseHouse(withTerrain, 40).apply(withTerrain);
    expect(groundHeightAt(raised.site.terrain, spot)).toBeCloseTo(before - 40, 0);
    expect(raised.site.terrain!.datum).toBe(30_040);

    const opened = parseProject(serializeProject(withTerrain));
    expect(opened.site.terrain!.grid!.heights).toEqual(withTerrain.site.terrain!.grid!.heights);
    expect(opened.site.terrain!.datum).toBe(30_000);
    expect(groundHeightAt(opened.site.terrain, spot)).toBeCloseTo(before, 3);
  });

  it('drops a damaged raster with a warning and opens plans of format 12', () => {
    const grid: TerrainGrid = { origin: { x: 0, y: 0 }, angle: 0, step: 100, columns: 3, rows: 2, heights: [1, 2, 3] };
    const empty = createEmptyProject();
    const data = JSON.parse(serializeProject(empty)) as { site: Record<string, unknown>; version: number };
    data.site.terrain = { points: [], grid };
    const report = parseProjectWithReport(JSON.stringify(data));
    expect(report.project.site.terrain).toBeUndefined();
    expect(report.warnings.join(' ')).toMatch(/Höhenmodell/);

    data.version = 12;
    data.site.terrain = { points: [{ id: 'h', position: { x: 0, y: 0 }, height: -50 }] };
    const old = parseProject(JSON.stringify(data));
    expect(old.version).toBe(MODEL_VERSION);
    expect(MODEL_VERSION).toBeGreaterThanOrEqual(13);
    expect(old.site.terrain!.points).toHaveLength(1);
  });

  it('writes heights above sea level the German way', () => {
    expect(formatSeaLevel(31_245)).toBe('312,45 m ü. NHN');
  });
});

describe('heights around the plot from the land survey office of Hessen (WCS)', () => {
  it('builds the download address of the square around the plot, with a small margin', () => {
    const url = new URL(dgmCutoutUrl({ west: 477910, south: 5551990, east: 478090, north: 5552170 }));
    expect(url.origin + url.pathname).toBe(DGM_WCS);
    expect(url.searchParams.get('REQUEST')).toBe('GetCoverage');
    expect(url.searchParams.get('COVERAGEID')).toBe('he_dgm1');
    expect(url.searchParams.get('FORMAT')).toBe('image/tiff');
    expect(url.searchParams.getAll('SUBSET')).toEqual(['E(477908,478092)', 'N(5551988,5552172)']);
  });

  it('offers the download for the square the import takes, only with a plot', () => {
    const project = linkedProject();
    const services = { project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) };
    const box = aerialBox(planToUtm(project.site.geo!, polygonCentroid(mainParcel(project.site)!.polygon)));
    expect(terrainCutoutUrl(services)).toBe(dgmCutoutUrl(box));
    const html = renderToStaticMarkup(createElement(TerrainSection, { services }));
    expect(html).toContain(`href="${dgmCutoutUrl(box).replace(/&/g, '&amp;')}"`);
    expect(html).toContain('1. Höhen herunterladen');
    expect(html).toContain('2. Datei öffnen');

    const plain = createEmptyProject();
    const without = { project: new ProjectStore(plain), editor: new EditorStore(plain.floors[0]!.id) };
    expect(terrainCutoutUrl(without)).toBeNull();
    expect(renderToStaticMarkup(createElement(TerrainSection, { services: without }))).toContain('Höhen aus Datei');
  });

  it('reads the file the service sends (real answer, uncompressed float with nodata)', async () => {
    const buffer = await (await fetch(wcsFixture)).arrayBuffer();
    const tiff = openGeoTiff(buffer);
    expect([tiff.width, tiff.height]).toEqual([184, 184]);
    expect(tiff.placement.epsg).toBe(25832);
    expect(tiff.placement.x0).toBeCloseTo(477998.5, 3);
    const box = { west: 478000, south: 5552000, east: 478180, north: 5552180 };
    const { raster, coverage } = await sampleHeights([source('he_dgm1.tiff', buffer)], box);
    expect(coverage).toBe(1);
    const height = rasterHeightAt(raster, { easting: 478090, northing: 5552090 });
    expect(height).toBeGreaterThan(50);
    expect(height).toBeLessThan(1000);
  });

  it('tells the caller whether the heights were taken (the plot setup shows it)', async () => {
    const project = linkedProject();
    const services = { project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) };
    const box = aerialBox(planToUtm(project.site.geo!, polygonCentroid(mainParcel(project.site)!.polygon)));
    const tiff = await makeTiff({ width: 190, height: 190, value: slope(box.west - 5), west: box.west - 5, north: box.north + 5 });
    const message = await importTerrainFiles(services, [new File([tiff], 'he_dgm1.tiff')]);
    expect(message).toMatch(/^Gelände übernommen \(he_dgm1\.tiff\)/);
    expect(services.project.project.site.terrain?.grid).toBeDefined();
    expect(await importTerrainFiles(services, [new File(['kein tiff'], 'x.tif')])).toBeNull();
    expect(services.editor.get().toast?.kind).toBe('error');
  });
});
