/**
 * Minimal PDF writer: every page shows one full-page image (the rendered plan sheet).
 * No library needed; the image is stored either losslessly (Flate, sharp lines and text)
 * or as JPEG (fallback when the browser cannot compress).
 */

/** 1 mm in PDF points (1 pt = 1/72 inch). */
export const PT_PER_MM = 72 / 25.4;

export interface PdfImage {
  /** Image size in pixels. */
  readonly width: number;
  readonly height: number;
  /** 'flate': zlib-compressed RGB bytes; 'jpeg': a complete JPEG file. */
  readonly encoding: 'flate' | 'jpeg';
  readonly data: Uint8Array;
}

export interface PdfPage {
  /** Page size in millimeters. */
  readonly widthMm: number;
  readonly heightMm: number;
  /** Covers the whole page. */
  readonly image: PdfImage;
}

export interface PdfInfo {
  readonly title: string;
  readonly creationDate?: Date;
}

const encoder = new TextEncoder();

/** PDF text string in UTF-16 (so umlauts in titles work). */
function textString(text: string): string {
  let hex = 'FEFF';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

function pdfDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

const num = (value: number) => (Math.round(value * 100) / 100).toString();

/** Builds the PDF file. Objects: 1 catalog, 2 page tree, 3 info, then per page: page, content, image. */
export function createPdf(pages: readonly PdfPage[], info: PdfInfo): Uint8Array {
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const write = (part: string | Uint8Array) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const begin = (id: number) => {
    offsets[id] = length;
    write(`${id} 0 obj\n`);
  };

  // Header with a binary comment, so transfer programs treat the file as binary
  write('%PDF-1.4\n%âãÏÓ\n');
  const pageIds = pages.map((_, index) => 4 + index * 3);

  begin(1);
  write('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  begin(2);
  write(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);
  begin(3);
  write(
    `<< /Title ${textString(info.title)} /Producer ${textString('Hausplaner')} /CreationDate (${pdfDate(info.creationDate ?? new Date())}) >>\nendobj\n`,
  );

  pages.forEach((page, index) => {
    const pageId = pageIds[index]!;
    const contentId = pageId + 1;
    const imageId = pageId + 2;
    const width = page.widthMm * PT_PER_MM;
    const height = page.heightMm * PT_PER_MM;
    begin(pageId);
    write(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(width)} ${num(height)}] ` +
        `/Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    const content = `q ${num(width)} 0 0 ${num(height)} 0 0 cm /Im0 Do Q\n`;
    begin(contentId);
    write(`<< /Length ${encoder.encode(content).length} >>\nstream\n${content}endstream\nendobj\n`);
    const image = page.image;
    const filter = image.encoding === 'jpeg' ? '/DCTDecode' : '/FlateDecode';
    begin(imageId);
    write(
      `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter ${filter} /Length ${image.data.length} >>\nstream\n`,
    );
    write(image.data);
    write('\nendstream\nendobj\n');
  });

  const objectCount = 4 + pages.length * 3;
  const xref = length;
  let table = `xref\n0 ${objectCount}\n0000000000 65535 f \n`;
  for (let id = 1; id < objectCount; id++) table += `${String(offsets[id] ?? 0).padStart(10, '0')} 00000 n \n`;
  write(table);
  write(`trailer\n<< /Size ${objectCount} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const result = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) {
    result.set(chunk, position);
    position += chunk.length;
  }
  return result;
}

/** zlib-compresses bytes with the browser's built-in CompressionStream (null if not available). */
export async function deflate(data: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** RGB bytes (without alpha) of RGBA canvas pixels. */
export function rgbBytes(rgba: Uint8ClampedArray): Uint8Array {
  const rgb = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    rgb[j] = rgba[i]!;
    rgb[j + 1] = rgba[i + 1]!;
    rgb[j + 2] = rgba[i + 2]!;
  }
  return rgb;
}
