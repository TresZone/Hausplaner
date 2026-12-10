/**
 * A small reader for GeoTIFF height models (format of the official terrain models, e.g. "DGM1" of the land
 * survey offices). Works offline, entirely in the browser, without any library.
 *
 * Supported: classic TIFF and BigTIFF, little and big endian, strips and tiles, one sample per pixel as 32/64-bit
 * float or 8/16/32-bit integer, no compression, LZW or Deflate, with or without predictor (2: horizontal,
 * 3: floating point). The position comes from the GeoTIFF tags (tie point and pixel scale, or a transformation
 * without rotation).
 */

export class GeoTiffError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GeoTiffError';
  }
}

/** Where a GeoTIFF lies: the map coordinates of the pixel centers (in the units of its coordinate system). */
export interface GeoTiffPlacement {
  /** Map x of the center of the first column. */
  readonly x0: number;
  /** Map y of the center of the first row (the top row; y grows north). */
  readonly y0: number;
  /** Width of a pixel in map units. */
  readonly scaleX: number;
  /** Height of a pixel in map units (positive: rows run south). */
  readonly scaleY: number;
  /** EPSG code of the projected coordinate system, if the file names one. */
  readonly epsg: number | null;
}

export interface GeoTiff {
  readonly width: number;
  readonly height: number;
  readonly placement: GeoTiffPlacement;
  /** Value that marks "no data" (from the GDAL tag), if any. */
  readonly noData: number | null;
  /** Reads a rectangle of pixels as float values (no data: NaN), row by row. */
  readWindow(column: number, row: number, width: number, height: number): Promise<Float32Array>;
}

// TIFF tags used here
const TAG = {
  width: 256,
  height: 257,
  bitsPerSample: 258,
  compression: 259,
  stripOffsets: 273,
  samplesPerPixel: 277,
  rowsPerStrip: 278,
  stripByteCounts: 279,
  planarConfiguration: 284,
  predictor: 317,
  tileWidth: 322,
  tileLength: 323,
  tileOffsets: 324,
  tileByteCounts: 325,
  sampleFormat: 339,
  modelPixelScale: 33550,
  modelTiepoint: 33922,
  modelTransformation: 34264,
  geoKeyDirectory: 34735,
  gdalNoData: 42113,
} as const;

const GEO_KEY_RASTER_TYPE = 1025;
const GEO_KEY_PROJECTED_CRS = 3072;
const RASTER_PIXEL_IS_POINT = 2;

/** Size in bytes of the TIFF field types. */
const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4, 16: 8, 17: 8, 18: 8 };

type Values = number[];

interface Layout {
  readonly blockWidth: number;
  readonly blockHeight: number;
  readonly across: number;
  readonly offsets: Values;
  readonly byteCounts: Values;
}

/** Opens a GeoTIFF from its bytes. Throws GeoTiffError with a German message if it can't be read. */
export function openGeoTiff(buffer: ArrayBuffer): GeoTiff {
  if (buffer.byteLength < 16) throw new GeoTiffError('Die Datei ist zu klein für ein GeoTIFF.');
  const view = new DataView(buffer);
  const order = view.getUint16(0, false);
  if (order !== 0x4949 && order !== 0x4d4d) throw new GeoTiffError('Die Datei ist kein TIFF-Bild.');
  const little = order === 0x4949;
  const magic = view.getUint16(2, little);
  const big = magic === 43;
  if (magic !== 42 && !big) throw new GeoTiffError('Die Datei ist kein TIFF-Bild.');
  const readOffset = (at: number): number => (big ? Number(view.getBigUint64(at, little)) : view.getUint32(at, little));
  const tags = readIfd(view, readOffset(big ? 8 : 4), little, big);
  const one = (tag: number, fallback?: number): number => {
    const value = tags.get(tag)?.[0];
    if (value === undefined) {
      if (fallback === undefined) throw new GeoTiffError('Im TIFF fehlen Angaben zur Bildgröße oder zu den Bilddaten.');
      return fallback;
    }
    return value;
  };

  const width = one(TAG.width);
  const height = one(TAG.height);
  const samples = one(TAG.samplesPerPixel, 1);
  const bits = one(TAG.bitsPerSample, 1);
  const format = one(TAG.sampleFormat, 1);
  const compression = one(TAG.compression, 1);
  const predictor = one(TAG.predictor, 1);
  if (samples !== 1) throw new GeoTiffError('Das TIFF hat mehrere Kanäle pro Bildpunkt – ein Höhenmodell hat nur einen.');
  const reader = sampleReader(format, bits, little);
  if (![1, 5, 8, 32946].includes(compression)) {
    throw new GeoTiffError(`Die Kompression des TIFF (Nummer ${compression}) wird nicht unterstützt. Möglich sind ohne, LZW und Deflate.`);
  }
  if (![1, 2, 3].includes(predictor) || (predictor === 2 && bits === 64) || (predictor === 3 && format !== 3)) {
    throw new GeoTiffError(`Der Prädiktor ${predictor} des TIFF wird nicht unterstützt.`);
  }

  const tiled = tags.has(TAG.tileOffsets);
  const layout: Layout = tiled
    ? {
        blockWidth: one(TAG.tileWidth),
        blockHeight: one(TAG.tileLength),
        across: Math.ceil(width / one(TAG.tileWidth)),
        offsets: tags.get(TAG.tileOffsets) ?? [],
        byteCounts: tags.get(TAG.tileByteCounts) ?? [],
      }
    : {
        blockWidth: width,
        blockHeight: Math.min(one(TAG.rowsPerStrip, height), height),
        across: 1,
        offsets: tags.get(TAG.stripOffsets) ?? [],
        byteCounts: tags.get(TAG.stripByteCounts) ?? [],
      };
  if (layout.offsets.length === 0 || layout.offsets.length !== layout.byteCounts.length) {
    throw new GeoTiffError('Die Bilddaten im TIFF sind unvollständig.');
  }

  const placement = readPlacement(tags);
  const noDataText = tags.get(TAG.gdalNoData);
  const noData = noDataText ? Number(String.fromCharCode(...noDataText).replace(/\0/g, '').trim()) : NaN;

  const blocks = new Map<number, Promise<Float32Array>>();
  const block = (index: number): Promise<Float32Array> => {
    let promise = blocks.get(index);
    if (!promise) {
      promise = decodeBlock(buffer, layout, index, { compression, predictor, bits, format, little, reader });
      blocks.set(index, promise);
    }
    return promise;
  };

  return {
    width,
    height,
    placement,
    noData: Number.isFinite(noData) ? noData : null,
    async readWindow(column, row, windowWidth, windowHeight) {
      const out = new Float32Array(windowWidth * windowHeight).fill(Number.NaN);
      const left = Math.max(0, column);
      const top = Math.max(0, row);
      const right = Math.min(width, column + windowWidth);
      const bottom = Math.min(height, row + windowHeight);
      if (left >= right || top >= bottom) return out;
      const { blockWidth, blockHeight, across } = layout;
      for (let by = Math.floor(top / blockHeight); by * blockHeight < bottom; by++) {
        for (let bx = Math.floor(left / blockWidth); bx * blockWidth < right; bx++) {
          const data = await block(by * across + bx);
          const x0 = Math.max(left, bx * blockWidth);
          const x1 = Math.min(right, (bx + 1) * blockWidth);
          const y0 = Math.max(top, by * blockHeight);
          const y1 = Math.min(bottom, (by + 1) * blockHeight);
          for (let y = y0; y < y1; y++) {
            const source = (y - by * blockHeight) * blockWidth - bx * blockWidth;
            const target = (y - row) * windowWidth - column;
            for (let x = x0; x < x1; x++) {
              const value = data[source + x]!;
              out[target + x] = Number.isFinite(noData) && value === noData ? Number.NaN : value;
            }
          }
        }
      }
      return out;
    },
  };
}

function readIfd(view: DataView, start: number, little: boolean, big: boolean): Map<number, Values> {
  const tags = new Map<number, Values>();
  if (start <= 0 || start >= view.byteLength) throw new GeoTiffError('Das TIFF ist beschädigt (Verzeichnis fehlt).');
  const count = big ? Number(view.getBigUint64(start, little)) : view.getUint16(start, little);
  const entrySize = big ? 20 : 12;
  const first = start + (big ? 8 : 2);
  if (first + count * entrySize > view.byteLength) throw new GeoTiffError('Das TIFF ist beschädigt (Verzeichnis abgeschnitten).');
  for (let i = 0; i < count; i++) {
    const at = first + i * entrySize;
    const tag = view.getUint16(at, little);
    const type = view.getUint16(at + 2, little);
    const size = TYPE_SIZE[type];
    if (!size) continue;
    const n = big ? Number(view.getBigUint64(at + 4, little)) : view.getUint32(at + 4, little);
    const inline = big ? 8 : 4;
    const valueAt = at + (big ? 12 : 8);
    const dataAt = n * size <= inline ? valueAt : big ? Number(view.getBigUint64(valueAt, little)) : view.getUint32(valueAt, little);
    if (dataAt + n * size > view.byteLength) throw new GeoTiffError('Das TIFF ist beschädigt (Angaben zeigen über das Dateiende).');
    const values: number[] = [];
    for (let k = 0; k < n; k++) values.push(readValue(view, dataAt + k * size, type, little));
    tags.set(tag, values);
  }
  return tags;
}

function readValue(view: DataView, at: number, type: number, little: boolean): number {
  switch (type) {
    case 3:
      return view.getUint16(at, little);
    case 4:
    case 13:
      return view.getUint32(at, little);
    case 5:
      return view.getUint32(at, little) / view.getUint32(at + 4, little);
    case 6:
      return view.getInt8(at);
    case 8:
      return view.getInt16(at, little);
    case 9:
      return view.getInt32(at, little);
    case 10:
      return view.getInt32(at, little) / view.getInt32(at + 4, little);
    case 11:
      return view.getFloat32(at, little);
    case 12:
      return view.getFloat64(at, little);
    case 16:
    case 18:
      return Number(view.getBigUint64(at, little));
    case 17:
      return Number(view.getBigInt64(at, little));
    default:
      return view.getUint8(at);
  }
}

type SampleReader = (view: DataView, at: number) => number;

function sampleReader(format: number, bits: number, little: boolean): SampleReader {
  if (format === 3 && bits === 32) return (view, at) => view.getFloat32(at, little);
  if (format === 3 && bits === 64) return (view, at) => view.getFloat64(at, little);
  if (format === 1 || format === 4) {
    if (bits === 8) return (view, at) => view.getUint8(at);
    if (bits === 16) return (view, at) => view.getUint16(at, little);
    if (bits === 32) return (view, at) => view.getUint32(at, little);
  }
  if (format === 2) {
    if (bits === 8) return (view, at) => view.getInt8(at);
    if (bits === 16) return (view, at) => view.getInt16(at, little);
    if (bits === 32) return (view, at) => view.getInt32(at, little);
  }
  throw new GeoTiffError(`Das Zahlenformat des TIFF (${bits} Bit, Art ${format}) wird nicht unterstützt.`);
}

function readPlacement(tags: Map<number, Values>): GeoTiffPlacement {
  const keys = tags.get(TAG.geoKeyDirectory) ?? [];
  const geoKeys = new Map<number, number>();
  // Header (4 values), then 4 values per key; only keys with their value stored inline (location 0) are used
  for (let i = 4; i + 3 < keys.length; i += 4) {
    if (keys[i + 1] === 0) geoKeys.set(keys[i]!, keys[i + 3]!);
  }
  const pixelIsPoint = geoKeys.get(GEO_KEY_RASTER_TYPE) === RASTER_PIXEL_IS_POINT;
  const epsgKey = geoKeys.get(GEO_KEY_PROJECTED_CRS);
  const epsg = epsgKey !== undefined && epsgKey > 0 && epsgKey < 32767 ? epsgKey : null;
  // Pixel centers lie half a pixel inside when the tie point marks the pixel corner ("pixel is area")
  const shift = pixelIsPoint ? 0 : 0.5;

  const transformation = tags.get(TAG.modelTransformation);
  if (transformation && transformation.length >= 16) {
    const [a, b, , d, e, f, , h] = transformation as [number, number, number, number, number, number, number, number];
    if (Math.abs(b) > 1e-9 || Math.abs(e) > 1e-9) throw new GeoTiffError('Das GeoTIFF ist gedreht – das wird nicht unterstützt.');
    return { x0: d + a * shift, y0: h + f * shift, scaleX: a, scaleY: -f, epsg };
  }
  const scale = tags.get(TAG.modelPixelScale);
  const tie = tags.get(TAG.modelTiepoint);
  if (!scale || scale.length < 2 || !tie || tie.length < 6) {
    throw new GeoTiffError('Das TIFF hat keine Lageangaben (kein GeoTIFF). Bitte die Datei als GeoTIFF herunterladen.');
  }
  const [i, j, , x, y] = tie as [number, number, number, number, number];
  const [scaleX, scaleY] = scale as [number, number];
  if (!(scaleX > 0) || !(scaleY > 0)) throw new GeoTiffError('Die Pixelgröße im GeoTIFF ist ungültig.');
  return { x0: x + (shift - i) * scaleX, y0: y - (shift - j) * scaleY, scaleX, scaleY, epsg };
}

interface Decoding {
  readonly compression: number;
  readonly predictor: number;
  readonly bits: number;
  readonly format: number;
  readonly little: boolean;
  readonly reader: SampleReader;
}

async function decodeBlock(buffer: ArrayBuffer, layout: Layout, index: number, decoding: Decoding): Promise<Float32Array> {
  const { blockWidth, blockHeight } = layout;
  const pixels = blockWidth * blockHeight;
  const out = new Float32Array(pixels).fill(Number.NaN);
  const offset = layout.offsets[index];
  const count = layout.byteCounts[index];
  if (offset === undefined || count === undefined || count === 0) return out;
  if (offset + count > buffer.byteLength) throw new GeoTiffError('Die Bilddaten im TIFF sind abgeschnitten.');
  const raw = new Uint8Array(buffer, offset, count);
  const bytesPerSample = decoding.bits / 8;
  const expected = pixels * bytesPerSample;
  let bytes: Uint8Array;
  if (decoding.compression === 5) bytes = lzwDecode(raw, expected);
  else if (decoding.compression === 8 || decoding.compression === 32946) bytes = await inflate(raw);
  else bytes = raw.slice();
  // Strips at the bottom may hold fewer rows
  const rows = Math.min(blockHeight, Math.floor(bytes.length / (blockWidth * bytesPerSample)));
  const rowBytes = blockWidth * bytesPerSample;
  if (decoding.predictor === 3) {
    for (let r = 0; r < rows; r++) undoFloatPredictor(bytes.subarray(r * rowBytes, (r + 1) * rowBytes), bytesPerSample);
  }
  // After the floating point predictor the bytes are in little endian order
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (decoding.predictor === 2) {
    // Horizontal differencing: running sums of the raw words modulo the sample size, written back in place.
    // libtiff (and GDAL) apply it to float data too, on the bit patterns of the 32-bit values.
    for (let r = 0; r < rows; r++) undoHorizontalPredictor(view, r * rowBytes, blockWidth, decoding.bits, decoding.little);
  }
  const read = decoding.predictor === 3 ? sampleReader(3, decoding.bits, true) : decoding.reader;
  for (let i = 0; i < rows * blockWidth; i++) out[i] = read(view, i * bytesPerSample);
  return out;
}

/** Undoes predictor 2 on one row of `width` samples of `bits` bits that starts at byte `start`. */
function undoHorizontalPredictor(view: DataView, start: number, width: number, bits: number, little: boolean): void {
  if (bits === 8) {
    for (let c = 1, at = start + 1; c < width; c++, at++) view.setUint8(at, (view.getUint8(at) + view.getUint8(at - 1)) & 0xff);
  } else if (bits === 16) {
    for (let c = 1, at = start + 2; c < width; c++, at += 2) {
      view.setUint16(at, (view.getUint16(at, little) + view.getUint16(at - 2, little)) & 0xffff, little);
    }
  } else {
    for (let c = 1, at = start + 4; c < width; c++, at += 4) {
      view.setUint32(at, (view.getUint32(at, little) + view.getUint32(at - 4, little)) >>> 0, little);
    }
  }
}

/** Undoes predictor 3 on one row: byte differences, then the bytes of each value regrouped (big endian planes). */
function undoFloatPredictor(row: Uint8Array, bytesPerSample: number): void {
  for (let i = 1; i < row.length; i++) row[i] = (row[i]! + row[i - 1]!) & 0xff;
  const copy = row.slice();
  const count = row.length / bytesPerSample;
  for (let i = 0; i < count; i++) {
    for (let b = 0; b < bytesPerSample; b++) row[i * bytesPerSample + b] = copy[(bytesPerSample - b - 1) * count + i]!;
  }
}

/** TIFF flavour of LZW: codes of 9 to 12 bits, most significant bit first, "early change" of the code size. */
export function lzwDecode(input: Uint8Array, expectedSize = 0): Uint8Array {
  const prefix = new Int16Array(4096);
  const suffix = new Uint8Array(4096);
  const first = new Uint8Array(4096);
  const length = new Uint16Array(4096);
  for (let i = 0; i < 256; i++) {
    prefix[i] = -1;
    suffix[i] = i;
    first[i] = i;
    length[i] = 1;
  }
  let out = new Uint8Array(Math.max(expectedSize, 1024));
  let written = 0;
  const ensure = (extra: number) => {
    if (written + extra <= out.length) return;
    const bigger = new Uint8Array(Math.max(out.length * 2, written + extra));
    bigger.set(out);
    out = bigger;
  };
  const emit = (code: number) => {
    const n = length[code]!;
    ensure(n);
    let at = written + n - 1;
    let c = code;
    while (c >= 0) {
      out[at--] = suffix[c]!;
      c = prefix[c]!;
    }
    written += n;
  };

  let bitPosition = 0;
  const totalBits = input.length * 8;
  let codeLength = 9;
  let next = 258;
  let previous = -1;
  while (bitPosition + codeLength <= totalBits) {
    let code = 0;
    for (let k = 0; k < codeLength; k++) {
      const bit = (input[(bitPosition + k) >> 3]! >> (7 - ((bitPosition + k) & 7))) & 1;
      code = (code << 1) | bit;
    }
    bitPosition += codeLength;
    if (code === 257) break;
    if (code === 256) {
      codeLength = 9;
      next = 258;
      previous = -1;
      continue;
    }
    if (previous === -1) {
      if (code > 255) throw new GeoTiffError('Die LZW-Daten im TIFF sind beschädigt.');
      emit(code);
      previous = code;
      continue;
    }
    if (code < next) {
      emit(code);
      if (next < 4096) addEntry(next, previous, first[code]!);
    } else if (code === next) {
      if (next < 4096) addEntry(next, previous, first[previous]!);
      emit(code);
    } else throw new GeoTiffError('Die LZW-Daten im TIFF sind beschädigt.');
    next++;
    if (next + 1 >= 1 << codeLength && codeLength < 12) codeLength++;
    previous = code;
  }
  return out.subarray(0, written);

  function addEntry(code: number, before: number, last: number) {
    prefix[code] = before;
    suffix[code] = last;
    first[code] = first[before]!;
    length[code] = length[before]! + 1;
  }
}

/** Deflate data with zlib header (TIFF compression 8), unpacked by the browser. */
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  return unpack(data, 'deflate');
}

/** Unpacks data with the browser's own decompression ('deflate': zlib, 'deflate-raw': as in ZIP files). */
export async function unpack(data: Uint8Array, format: 'deflate' | 'deflate-raw'): Promise<Uint8Array> {
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream(format));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    throw new GeoTiffError('Die gepackten Daten sind beschädigt.');
  }
}
