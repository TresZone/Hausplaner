import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFloor, createSampleFloor } from '../model/factory';
import { bakeLight, cachedLight } from '../viewer3d/roomLight';
import { floorContact } from '../viewer3d/floorContact';
import { prepareVisitLight } from '../viewer3d/visitLight';
import type { LightRequest, LightResult } from '../viewer3d/visitLight.worker';

class TestWorker {
  static latest: TestWorker;
  constructor() {
    TestWorker.latest = this;
  }
  onmessage!: (event: { data: LightResult }) => void;
  onmessageerror!: () => void;
  postMessage = vi.fn<(request: LightRequest) => void>();
  terminate = vi.fn();
}

afterEach(() => vi.unstubAllGlobals());

describe('lighting during 3D entry', () => {
  it('uses the transferred fields for the original floor and skips warm floors on re-entry', () => {
    vi.stubGlobal('Worker', TestWorker);
    const floor = createSampleFloor(createFloor('EG'));
    const steps = prepareVisitLight([floor], 16, []);
    expect(steps.next().value).toBe(0);
    const worker = TestWorker.latest;
    const { resolution, size } = worker.postMessage.mock.calls[0]![0];
    const copy = structuredClone(floor);
    const field = bakeLight(copy, size);
    const contact = floorContact(copy, field.area, resolution);
    const data = structuredClone({ field, contact });
    worker.onmessage({ data });
    expect(steps.next().done).toBe(true);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(bakeLight(floor, size)).toBe(data.field);
    expect(data.field.area.toArray()).toEqual(field.area.toArray());
    expect(floorContact(floor, field.area, resolution)).toBe(data.contact);
    expect(prepareVisitLight([floor], size, []).next().done).toBe(true);
    expect(TestWorker.latest).toBe(worker);
    expect(cachedLight(floor, size * 2, [])).toBeUndefined();
  });

  it('stops work on cancellation, and leaves uncached floors for the synchronous fallback on errors', () => {
    vi.stubGlobal('Worker', TestWorker);
    const floor = createSampleFloor(createFloor('EG'));
    const first = prepareVisitLight([floor], 16, []);
    first.next();
    first.return(undefined);
    expect(TestWorker.latest.terminate).toHaveBeenCalledOnce();
    const retry = prepareVisitLight([floor], 16, []);
    retry.next();
    TestWorker.latest.onmessageerror();
    expect(retry.next().done).toBe(true);
    expect(TestWorker.latest.terminate).toHaveBeenCalledOnce();
    expect(cachedLight(floor, 16, [])).toBeUndefined();
    expect(bakeLight(floor, 16).pixels.length).toBe(16 * 16 * 4);
  });
});
