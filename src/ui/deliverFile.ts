import type { EditorServices } from '../editor2d/actions';
import { downloadBlob, type ExportFile } from '../io/download';

/**
 * Phones and tablets (and in-app previews such as the one in the Claude app) often ignore downloads
 * silently. There the file is shown in a sheet with "Teilen / Sichern" instead.
 */
export function prefersShareSheet(): boolean {
  return isAppleMobile(navigator) || window.matchMedia('(pointer: coarse)').matches;
}

/** iPhone or iPad (iPads report themselves as a Mac with a touch screen). */
export function isAppleMobile(device: { readonly userAgent: string; readonly platform?: string; readonly maxTouchPoints?: number }): boolean {
  return /iPad|iPhone|iPod/.test(device.userAgent) || (device.platform === 'MacIntel' && (device.maxTouchPoints ?? 0) > 1);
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
