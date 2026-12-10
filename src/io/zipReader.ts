import { unpack } from './geotiff';

/**
 * Reads files out of a ZIP archive (as the download centers of the land survey offices deliver them), offline
 * and without a library. Only the table of contents is read first; a file is unpacked when it is needed, so
 * even a large archive does not have to fit into memory as a whole. Supports stored and deflated entries and
 * ZIP64 (archives over 4 GB).
 */

export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipError';
  }
}

export interface ZipEntry {
  /** Path of the file inside the archive. */
  readonly name: string;
  /** Size after unpacking (bytes). */
  readonly size: number;
  read(): Promise<ArrayBuffer>;
}

const END_OF_DIRECTORY = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_END = 0x06064b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const MAX_COMMENT = 0xffff;

/** True when the first bytes look like a ZIP archive. */
export function looksLikeZip(head: Uint8Array): boolean {
  return head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 3 && head[3] === 4;
}

async function bytesOf(blob: Blob, start: number, end: number): Promise<DataView> {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

/** The files in a ZIP archive (folders left out). Throws ZipError with a German message if it is no ZIP. */
export async function readZip(blob: Blob): Promise<ZipEntry[]> {
  const tailStart = Math.max(0, blob.size - (22 + MAX_COMMENT));
  const tail = await bytesOf(blob, tailStart, blob.size);
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === END_OF_DIRECTORY) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError('Die Datei ist kein ZIP-Archiv oder unvollständig heruntergeladen.');
  let count = tail.getUint16(end + 10, true);
  let directorySize = tail.getUint32(end + 12, true);
  let directoryStart = tail.getUint32(end + 16, true);
  // ZIP64: the real numbers are in an extra record before the end record
  if (end >= 20 && tail.getUint32(end - 20, true) === ZIP64_LOCATOR) {
    const recordAt = Number(tail.getBigUint64(end - 20 + 8, true));
    const record = await bytesOf(blob, recordAt, recordAt + 56);
    if (record.getUint32(0, true) !== ZIP64_END) throw new ZipError('Das ZIP-Archiv ist beschädigt.');
    count = Number(record.getBigUint64(32, true));
    directorySize = Number(record.getBigUint64(40, true));
    directoryStart = Number(record.getBigUint64(48, true));
  }
  if (directoryStart + directorySize > blob.size) throw new ZipError('Das ZIP-Archiv ist unvollständig heruntergeladen.');
  const directory = await bytesOf(blob, directoryStart, directoryStart + directorySize);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let i = 0; i < count && at + 46 <= directory.byteLength; i++) {
    if (directory.getUint32(at, true) !== DIRECTORY_ENTRY) throw new ZipError('Das ZIP-Archiv ist beschädigt.');
    const method = directory.getUint16(at + 10, true);
    let packedSize = directory.getUint32(at + 20, true);
    let size = directory.getUint32(at + 24, true);
    const nameLength = directory.getUint16(at + 28, true);
    const extraLength = directory.getUint16(at + 30, true);
    const commentLength = directory.getUint16(at + 32, true);
    let localAt = directory.getUint32(at + 42, true);
    const name = decoder.decode(new Uint8Array(directory.buffer, directory.byteOffset + at + 46, nameLength));
    // ZIP64 extra field: the 64-bit values for those fields that are 0xffffffff, in this order
    let extra = at + 46 + nameLength;
    const extraEnd = extra + extraLength;
    while (extra + 4 <= extraEnd) {
      const id = directory.getUint16(extra, true);
      const length = directory.getUint16(extra + 2, true);
      if (id === 0x0001) {
        let field = extra + 4;
        if (size === 0xffffffff) {
          size = Number(directory.getBigUint64(field, true));
          field += 8;
        }
        if (packedSize === 0xffffffff) {
          packedSize = Number(directory.getBigUint64(field, true));
          field += 8;
        }
        if (localAt === 0xffffffff) localAt = Number(directory.getBigUint64(field, true));
      }
      extra += 4 + length;
    }
    at = extraEnd + commentLength;
    if (name.endsWith('/')) continue;
    const entrySize = size;
    const entryPacked = packedSize;
    const entryLocal = localAt;
    entries.push({
      name,
      size: entrySize,
      async read() {
        const header = await bytesOf(blob, entryLocal, entryLocal + 30);
        if (header.getUint32(0, true) !== LOCAL_HEADER) throw new ZipError('Das ZIP-Archiv ist beschädigt.');
        const dataAt = entryLocal + 30 + header.getUint16(26, true) + header.getUint16(28, true);
        const packed = new Uint8Array(await blob.slice(dataAt, dataAt + entryPacked).arrayBuffer());
        if (method === 0) return packed.buffer;
        if (method !== 8) throw new ZipError(`„${name}“ ist mit einem unbekannten Verfahren gepackt.`);
        const data = await unpack(packed, 'deflate-raw');
        return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
      },
    });
  }
  return entries;
}
