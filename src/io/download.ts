/** A finished export: the file and its suggested name. */
export interface ExportFile {
  readonly blob: Blob;
  readonly name: string;
}

/** Lets the browser download a file (the "Save" step of every export). */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Some browsers (iOS Safari) read the file a little later
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Project name made safe for a file name (letters, digits, spaces, _ and -). */
export function safeFileName(name: string, fallback = 'Hausplan'): string {
  return name.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || fallback;
}
