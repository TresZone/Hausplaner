import type { EditorServices } from '../editor2d/actions';
import { downloadBlob, type ExportFile } from '../io/download';

/**
 * Phones and tablets (and in-app previews such as the one in the Claude app) often ignore downloads
 * silently. There the file is shown in a sheet with "Teilen / Sichern" instead.
 */
export function prefersShareSheet(): boolean {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios || window.matchMedia('(pointer: coarse)').matches;
}

/**
 * Hands a finished file to the user: a direct download on computers, the "Datei ist fertig" sheet on
 * touch devices. Returns true if the file was downloaded right away.
 */
export function deliverFile(services: EditorServices, file: ExportFile): boolean {
  if (prefersShareSheet()) {
    services.editor.set({ readyFile: file });
    return false;
  }
  downloadBlob(file.blob, file.name);
  return true;
}

/** Data URL → file (the photo is created as a data URL). */
export async function dataUrlFile(url: string, name: string): Promise<ExportFile> {
  const blob = await (await fetch(url)).blob();
  return { blob, name };
}
