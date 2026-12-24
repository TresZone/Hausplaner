import type { Floor } from '../model/types';
import { bakeLight } from './roomLight';
import { floorContact } from './floorContact';

export interface LightRequest {
  floors: readonly Floor[];
  size: number;
  resolution: number;
  shadowIds: readonly string[];
}
export type LightResult = { field: ReturnType<typeof bakeLight>; contact: Uint8Array };

// Send each storey as soon as it is ready. Transferring the pixel buffers avoids
// copying the full atlas twice on a phone. Each worker handles just one visit.
self.onmessage = ({ data: { floors, size, resolution, shadowIds } }: MessageEvent<LightRequest>) => {
  for (const floor of floors) {
    const field = bakeLight(floor, size, shadowIds);
    const contact = floorContact(floor, field.area, resolution);
    const panels = [contact, field.pixels, field.direction, ...field.direct, ...field.diffuse, field.strips, field.surface];
    self.postMessage({ field, contact } satisfies LightResult, { transfer: panels.map((panel) => panel.buffer) });
  }
};
