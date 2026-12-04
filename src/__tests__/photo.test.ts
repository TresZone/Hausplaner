import { describe, expect, it } from 'vitest';
import { photoSize } from '../ui/ViewControls';
import {
  PHOTO_MAX_RENDER_PIXELS,
  PHOTO_MAX_RENDER_PIXELS_LOW_MEMORY,
  PHOTO_PROFILE,
  PHOTO_PROFILE_LOW_MEMORY,
  QUALITY_PROFILES,
  photoProfile,
  photoRenderPlan,
} from '../viewer3d/renderSettings';

/** Approximate graphics memory of the big shadow maps of a profile (bytes): sun map plus lamp cube maps. */
function shadowMapBytes(profile: typeof PHOTO_PROFILE): number {
  const sun = profile.shadowMapSize ** 2 * 4;
  const lamps = profile.maxLamps * 6 * profile.lampShadowSize ** 2 * 4;
  return sun + lamps;
}

describe('photo on phones (bug: the page reloaded when the photo mode opened on an iPhone)', () => {
  // Cause: a phone photo of 1600 px was rendered at twice the size (e.g. 1782 × 3200 = 5.7 million pixels)
  // with the PC shadow maps. That needed around 1 GB of graphics memory, so iOS closed and reloaded the page.
  it('renders at most the phone pixel budget for every photo format', () => {
    const viewSizes: Array<[number, number]> = [
      [390, 700], // iPhone portrait
      [844, 340], // iPhone landscape
      [1024, 1300], // iPad portrait
    ];
    for (const [viewWidth, viewHeight] of viewSizes) {
      for (const format of ['view', '16:9', '4:3', '1:1'] as const) {
        const size = photoSize(format, viewWidth, viewHeight, true);
        const plan = photoRenderPlan(size.width, size.height, { maxTextureSize: 16384, lowMemory: true });
        expect(plan.renderWidth * plan.renderHeight).toBeLessThanOrEqual(PHOTO_MAX_RENDER_PIXELS_LOW_MEMORY);
        expect(plan.renderWidth).toBeGreaterThanOrEqual(plan.width);
        expect(plan.renderHeight).toBeGreaterThanOrEqual(plan.height);
        // Still a useful photo, with the aspect ratio of the format
        expect(Math.max(plan.width, plan.height)).toBeGreaterThanOrEqual(1200);
        expect(plan.width / plan.height).toBeCloseTo(size.width / size.height, 2);
      }
    }
  });

  it('keeps the phone photo size when it fits and only uses the rest for smoother edges', () => {
    const plan = photoRenderPlan(1600, 900, { maxTextureSize: 16384, lowMemory: true });
    expect(plan).toMatchObject({ width: 1600, height: 900 });
    expect(plan.renderWidth).toBeGreaterThan(1600);
    expect(plan.renderWidth * plan.renderHeight).toBeLessThanOrEqual(PHOTO_MAX_RENDER_PIXELS_LOW_MEMORY);
  });

  it('shrinks a phone photo that is larger than the budget instead of crashing', () => {
    const plan = photoRenderPlan(1600, 1600, { maxTextureSize: 16384, lowMemory: true });
    expect(plan.width).toBe(plan.height);
    expect(plan.width).toBeLessThan(1600);
    expect(plan.renderWidth).toBe(plan.width); // no room left for supersampling
  });

  it('uses much smaller shadow maps for the phone photo than for the PC photo', () => {
    expect(photoProfile(true)).toBe(PHOTO_PROFILE_LOW_MEMORY);
    expect(photoProfile(false)).toBe(PHOTO_PROFILE);
    expect(PHOTO_PROFILE_LOW_MEMORY.shadowMapSize).toBeLessThanOrEqual(QUALITY_PROFILES.high.shadowMapSize);
    expect(PHOTO_PROFILE_LOW_MEMORY.lampShadowSize).toBeLessThanOrEqual(QUALITY_PROFILES.high.lampShadowSize);
    expect(PHOTO_PROFILE_LOW_MEMORY.maxLamps).toBeLessThanOrEqual(QUALITY_PROFILES.high.maxLamps);
    expect(shadowMapBytes(PHOTO_PROFILE_LOW_MEMORY)).toBeLessThan(64 * 1024 * 1024);
    expect(shadowMapBytes(PHOTO_PROFILE)).toBeGreaterThan(4 * shadowMapBytes(PHOTO_PROFILE_LOW_MEMORY));
  });
});

describe('photo on PCs', () => {
  it('still renders a 16:9 photo at twice the size for smooth edges', () => {
    const plan = photoRenderPlan(2560, 1440, { maxTextureSize: 16384, lowMemory: false });
    expect(plan).toEqual({ width: 2560, height: 1440, renderWidth: 5120, renderHeight: 2880 });
  });

  it('never renders more than the PC budget or the largest texture of the graphics chip', () => {
    const square = photoRenderPlan(2560, 2560, { maxTextureSize: 16384, lowMemory: false });
    expect(square.width).toBe(2560);
    expect(square.renderWidth * square.renderHeight).toBeLessThanOrEqual(PHOTO_MAX_RENDER_PIXELS);
    const smallChip = photoRenderPlan(2560, 1440, { maxTextureSize: 4096, lowMemory: false });
    expect(Math.max(smallChip.renderWidth, smallChip.renderHeight)).toBeLessThanOrEqual(4096);
    expect(smallChip.width).toBe(2560);
  });

  it('copes with odd sizes', () => {
    const plan = photoRenderPlan(0, -5, { maxTextureSize: 16384, lowMemory: true });
    expect(plan.width).toBeGreaterThanOrEqual(1);
    expect(plan.height).toBeGreaterThanOrEqual(1);
  });
});
