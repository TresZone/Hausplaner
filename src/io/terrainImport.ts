import { utmToPlan } from '../model/parcels';
import { MAX_TERRAIN_CELLS, TERRAIN_HEIGHT_RANGE, type GeoReference, type Terrain, type TerrainGrid } from '../model/types';
import type { Utm, UtmBox } from '../utils/utm';
import { GeoTiffError, openGeoTiff, type GeoTiffPlacement } from './geotiff';
import { looksLikeZip, readZip, ZipError } from './zipReader';

/**
 * Real ground heights from an official terrain model (format 13): GeoTIFF files as the land survey offices
 * offer them for free (in Hessen "DGM1": 1 m raster, ETRS89 / UTM 32N, heights in m above sea level, delivered
 * as tiles of 1 × 1 km, often packed in a ZIP). Everything runs offline in the browser.
 *
 * The app takes the square around the own plot that the aerial photo also covers (180 × 180 m), samples it on a
 * 1 m raster and stores it in the project, so the file is no longer needed afterwards.
 */

export class TerrainImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TerrainImportError';
  }
}

/** A height model file, possibly taken out of a ZIP archive. */
export interface HeightSource {
  readonly name: string;
  read(): Promise<ArrayBuffer>;
}

/** Heights sampled on a north-up raster in UTM 32N. */
export interface HeightRaster {
  /** Easting (m) of the first column's cell centers. */
  readonly west: number;
  /** Northing (m) of the first row's cell centers. */
  readonly north: number;
  /** Distance of the cell centers (m). */
  readonly step: number;
  readonly columns: number;
  readonly rows: number;
  /** Heights in m above sea level, row by row from north to south. */
  readonly heights: Float32Array;
}

export interface SampleResult {
  readonly raster: HeightRaster;
  /** Share of the raster (0…1) that the files covered; the rest was filled from the nearest known height. */
  readonly coverage: number;
  /** Names of the files that contributed heights. */
  readonly used: readonly string[];
}

/** Largest file the app reads (bytes): a whole municipality's ZIP is fine, the tiles are unpacked one by one. */
export const MAX_TERRAIN_FILE_BYTES = 4 * 1024 * 1024 * 1024;

const isTiff = (name: string) => /\.tiff?$/i.test(name);

/** The height model files in the chosen files: GeoTIFFs as they are, and the GeoTIFFs inside ZIP archives. */
export async function collectSources(files: readonly File[]): Promise<HeightSource[]> {
  const sources: HeightSource[] = [];
  for (const file of files) {
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (looksLikeZip(head)) {
      for (const entry of await readZip(file)) {
        if (isTiff(entry.name)) sources.push({ name: entry.name, read: () => entry.read() });
        else if (/\.zip$/i.test(entry.name)) {
          // A ZIP inside the ZIP (packages of several areas)
          const inner = new File([await entry.read()], entry.name);
          for (const nested of await readZip(inner)) {
            if (isTiff(nested.name)) sources.push({ name: nested.name, read: () => nested.read() });
          }
        }
      }
    } else sources.push({ name: file.name, read: () => file.arrayBuffer() });
  }
  if (sources.length === 0) throw new TerrainImportError('In den gewählten Dateien ist kein GeoTIFF (.tif).');
  return sources;
}

/** UTM 32N coordinates of a GeoTIFF; files with the zone in front of the easting (EPSG:4647) are corrected. */
function utmPlacement(placement: GeoTiffPlacement, name: string): GeoTiffPlacement {
  const { epsg } = placement;
  if (epsg !== null && epsg !== 25832 && epsg !== 4647 && epsg !== 32632) {
    throw new TerrainImportError(
      `„${shortName(name)}“ hat das Koordinatensystem EPSG:${epsg}. Nötig ist ETRS89 / UTM 32 (EPSG:25832), wie im Downloadcenter Hessen.`,
    );
  }
  let x0 = placement.x0;
  if (x0 > 32_000_000 && x0 < 33_000_000) x0 -= 32_000_000;
  if (x0 < 100_000 || x0 > 1_000_000 || placement.y0 < 4_000_000 || placement.y0 > 7_000_000) {
    throw new TerrainImportError(`„${shortName(name)}“ liegt nicht in UTM-Koordinaten (Zone 32) – ist es ein Höhenmodell aus Deutschland?`);
  }
  return { ...placement, x0 };
}

const shortName = (name: string) => name.split('/').pop() ?? name;

/**
 * Samples the heights of the files on a north-up raster covering `box` with cells of `step` m. Cells the files
 * don't cover take the height of the nearest covered cell. Throws TerrainImportError if no file covers the box.
 */
export async function sampleHeights(sources: readonly HeightSource[], box: UtmBox, step = 1): Promise<SampleResult> {
  const columns = Math.floor((box.east - box.west) / step) + 1;
  const rows = Math.floor((box.north - box.south) / step) + 1;
  if (columns * rows > MAX_TERRAIN_CELLS) throw new TerrainImportError('Der gewünschte Ausschnitt ist zu groß.');
  // Weighted sums of the pixels around each cell; at the border between two tiles both files add their part
  const sums = new Float64Array(columns * rows);
  const weights = new Float64Array(columns * rows);
  const used: string[] = [];
  let anyTiff = false;
  let firstProblem = '';
  for (const source of sources) {
    let tiff;
    try {
      tiff = openGeoTiff(await source.read());
    } catch (error) {
      if (error instanceof GeoTiffError || error instanceof ZipError) {
        // One unreadable file among many tiles is reported only when nothing else fits
        if (sources.length === 1) throw new TerrainImportError(`„${shortName(source.name)}“: ${error.message}`);
        firstProblem ||= ` Bei „${shortName(source.name)}“: ${error.message}`;
        continue;
      }
      throw error;
    }
    anyTiff = true;
    const placement = utmPlacement(tiff.placement, source.name);
    if (sampleInto(sums, weights, columns, rows, box, step, placement, await readCover(tiff, placement, box))) used.push(shortName(source.name));
  }
  if (!anyTiff) throw new TerrainImportError(`Keine der ${sources.length} Dateien ließ sich als GeoTIFF lesen.${firstProblem}`);
  const heights = new Float32Array(columns * rows);
  for (let i = 0; i < heights.length; i++) heights[i] = weights[i]! > 1e-6 ? sums[i]! / weights[i]! : Number.NaN;
  const covered = heights.reduce((n, h) => (Number.isNaN(h) ? n : n + 1), 0);
  if (covered === 0) {
    throw new TerrainImportError(
      'Die Datei passt nicht zum Grundstück: Sie zeigt ein anderes Gebiet. Bitte die Kachel herunterladen, in der das Grundstück liegt.',
    );
  }
  fillGaps(heights, columns, rows);
  toMeters(heights);
  return { raster: { west: box.west, north: box.north, step, columns, rows, heights }, coverage: covered / heights.length, used };
}

interface Cover {
  readonly column: number;
  readonly row: number;
  readonly width: number;
  readonly height: number;
  readonly values: Float32Array;
}

/** Reads the pixels of a file around the box (one pixel extra on each side for interpolation). */
async function readCover(tiff: ReturnType<typeof openGeoTiff>, placement: GeoTiffPlacement, box: UtmBox): Promise<Cover | null> {
  const column = Math.max(0, Math.floor((box.west - placement.x0) / placement.scaleX) - 1);
  const right = Math.min(tiff.width, Math.ceil((box.east - placement.x0) / placement.scaleX) + 2);
  const row = Math.max(0, Math.floor((placement.y0 - box.north) / placement.scaleY) - 1);
  const bottom = Math.min(tiff.height, Math.ceil((placement.y0 - box.south) / placement.scaleY) + 2);
  if (column >= right || row >= bottom) return null;
  const width = right - column;
  const height = bottom - row;
  return { column, row, width, height, values: await tiff.readWindow(column, row, width, height) };
}

/** Adds the heights of one file to the cells it covers (bilinear between its pixels); true if any. */
function sampleInto(
  sums: Float64Array,
  weights: Float64Array,
  columns: number,
  rows: number,
  box: UtmBox,
  step: number,
  placement: GeoTiffPlacement,
  cover: Cover | null,
): boolean {
  if (!cover) return false;
  let filled = false;
  const value = (c: number, r: number) =>
    c < 0 || r < 0 || c >= cover.width || r >= cover.height ? Number.NaN : cover.values[r * cover.width + c]!;
  for (let r = 0; r < rows; r++) {
    const northing = box.north - r * step;
    const fr = (placement.y0 - northing) / placement.scaleY - cover.row;
    for (let c = 0; c < columns; c++) {
      const index = r * columns + c;
      const easting = box.west + c * step;
      const fc = (easting - placement.x0) / placement.scaleX - cover.column;
      const c0 = Math.floor(fc);
      const r0 = Math.floor(fr);
      const tc = fc - c0;
      const tr = fr - r0;
      const corners = [
        [value(c0, r0), (1 - tc) * (1 - tr)],
        [value(c0 + 1, r0), tc * (1 - tr)],
        [value(c0, r0 + 1), (1 - tc) * tr],
        [value(c0 + 1, r0 + 1), tc * tr],
      ] as const;
      // Bilinear between the four pixels around; missing pixels are left out (at the edge of the data)
      let sum = 0;
      let weight = 0;
      for (const [h, w] of corners) {
        if (Number.isNaN(h) || w <= 0) continue;
        sum += h * w;
        weight += w;
      }
      if (weight > 1e-6) {
        sums[index] = sums[index]! + sum;
        weights[index] = weights[index]! + weight;
        filled = true;
      }
    }
  }
  return filled;
}

/**
 * Heights stored as whole millimeters or centimeters (some offices deliver integer rasters) become meters: no
 * ground in Germany lies higher than 3 000 m, so a typical height above 10 000 can only be another unit.
 */
function toMeters(heights: Float32Array): void {
  const sorted = Float32Array.from(heights).sort();
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  if (median <= 10_000) return;
  const factor = median > 100_000 ? 1000 : 100;
  for (let i = 0; i < heights.length; i++) heights[i] = heights[i]! / factor;
}

/** Fills empty cells with the height of the nearest filled cell (spreading out ring by ring). */
function fillGaps(heights: Float32Array, columns: number, rows: number): void {
  let frontier: number[] = [];
  for (let i = 0; i < heights.length; i++) if (!Number.isNaN(heights[i]!)) frontier.push(i);
  while (frontier.length > 0) {
    const next: number[] = [];
    for (const i of frontier) {
      const c = i % columns;
      const r = (i - c) / columns;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= columns || nr >= rows) continue;
        const j = nr * columns + nc;
        if (Number.isNaN(heights[j]!)) {
          heights[j] = heights[i]!;
          next.push(j);
        }
      }
    }
    frontier = next;
  }
}

/** Height (m above sea level) of the raster at a map point, between the cell centers; nearest edge outside. */
export function rasterHeightAt(raster: HeightRaster, point: Utm): number {
  const c = Math.min(Math.max((point.easting - raster.west) / raster.step, 0), raster.columns - 1);
  const r = Math.min(Math.max((raster.north - point.northing) / raster.step, 0), raster.rows - 1);
  const c0 = Math.min(Math.floor(c), Math.max(raster.columns - 2, 0));
  const r0 = Math.min(Math.floor(r), Math.max(raster.rows - 2, 0));
  const c1 = Math.min(c0 + 1, raster.columns - 1);
  const r1 = Math.min(r0 + 1, raster.rows - 1);
  const at = (cc: number, rr: number) => raster.heights[rr * raster.columns + cc]!;
  const top = at(c0, r0) * (1 - (c - c0)) + at(c1, r0) * (c - c0);
  const bottom = at(c0, r1) * (1 - (c - c0)) + at(c1, r1) * (c - c0);
  return top * (1 - (r - r0)) + bottom * (r - r0);
}

/**
 * The terrain of the project from sampled heights: laid into the plan through the map link, heights counted
 * from ±0, which lies at `datum` (cm above sea level).
 */
export function terrainFromRaster(geo: GeoReference, raster: HeightRaster, datum: number): Terrain {
  const [low, high] = TERRAIN_HEIGHT_RANGE;
  const origin = utmToPlan(geo, { easting: raster.west, northing: raster.north });
  const grid: TerrainGrid = {
    origin: { x: Math.round(origin.x * 10) / 10, y: Math.round(origin.y * 10) / 10 },
    angle: geo.rotation,
    step: raster.step * 100,
    columns: raster.columns,
    rows: raster.rows,
    heights: Array.from(raster.heights, (h) => Math.min(Math.max(Math.round(h * 100) - datum, low), high)),
  };
  return { points: [], grid, datum: Math.round(datum) };
}

/** Opens a file dialog for height model files (GeoTIFF or ZIP, several at once). Empty if the user cancels. */
export function pickTerrainFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = '.tif,.tiff,.zip,image/tiff,application/zip';
    input.addEventListener('change', () => resolve(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}
