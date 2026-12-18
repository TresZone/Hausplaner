import { Vector4 } from 'three';
import type { Floor } from '../model/types';
import { cachedLight, contactResolution, lightFloors, storeLight } from './roomLight';
import { storeFloorContact } from './floorContact';
import type { LightRequest, LightResult } from './visitLight.worker';

/**
 * Warm the usual per-floor cache off the UI thread during a visit. The normal
 * RoomLight.prepare path still handles cached floors, offline single-file builds
 * and any missing floors if the worker fails. No partially lit scene is drawn.
 */
export function* prepareVisitLight(floors: readonly Floor[], size: number, shadowIds: readonly string[]) {
  if (import.meta.env.MODE === 'single' || typeof Worker === 'undefined') return;
  const ordered = lightFloors(floors);
  const missing = ordered.filter((floor) => !cachedLight(floor, size, shadowIds));
  if (!missing.length) return;
  const resolution = contactResolution(size, ordered.length);

  let worker: Worker | undefined;
  let completed = 0;
  let failed = false;
  let lastResult = performance.now();
  try {
    worker = new Worker(new URL('./visitLight.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<LightResult>) => {
      const floor = missing[completed];
      if (!floor) return;
      // Structured cloning keeps numbers but drops Vector4's prototype.
      data.field.area = new Vector4().copy(data.field.area);
      storeLight(floor, size, shadowIds, data.field);
      storeFloorContact(floor, resolution, data.contact);
      completed++;
      lastResult = performance.now();
    };
    worker.onerror = (event) => {
      event.preventDefault();
      failed = true;
    };
    worker.onmessageerror = () => {
      failed = true;
    };
    worker.postMessage({ floors: missing, size, resolution, shadowIds } satisfies LightRequest);
    while (!failed && completed < missing.length && performance.now() - lastResult < 15_000) {
      yield completed / missing.length;
    }
  } catch {
    // Module workers can be disabled or a project may contain uncloneable data.
  } finally {
    worker?.terminate();
  }
}
