import type { QualityLevel, QualitySetting } from '../renderSettings';

/**
 * Whether VR can be offered, and how good it can look. VR needs a secure page (https or localhost) and a
 * browser with WebXR that finds a headset: the Meta Quest browser itself, or Chrome / Edge on a PC with the
 * Meta Quest Link app (cable or Air Link).
 */

export async function isVRSupported(): Promise<boolean> {
  const xr = typeof navigator !== 'undefined' ? navigator.xr : undefined;
  if (!xr || (typeof window !== 'undefined' && !window.isSecureContext)) return false;
  try {
    return await xr.isSessionSupported('immersive-vr');
  } catch {
    return false;
  }
}

/** The browser runs on the headset itself (phone-class graphics), not on a PC that streams to it. */
export function isStandaloneHeadset(userAgent: string): boolean {
  return /OculusBrowser|Quest|Pico|Wolvic/i.test(userAgent);
}

export interface VRRenderPlan {
  /** Quality level in VR. */
  readonly quality: QualityLevel;
  /** Resolution relative to what the headset recommends (1 = its own choice). */
  readonly framebufferScale: number;
  /** Lower resolution at the edges of the lenses, where the eye sees little sharply (0 = off … 1 = strong). */
  readonly foveation: number;
}

const ORDER: readonly QualityLevel[] = ['low', 'medium', 'high'];
const atMost = (level: QualityLevel, limit: QualityLevel): QualityLevel =>
  ORDER.indexOf(level) > ORDER.indexOf(limit) ? limit : level;

/**
 * VR draws two images at 72–120 frames per second, and every missed frame shows as stutter in the headset.
 * On the headset itself: "Niedrig" with "Auto", at most "Mittel" when chosen, plus foveation. On a PC with
 * a graphics card the chosen level stays, and "Hoch" draws a little sharper than the headset's default.
 */
export function vrRenderPlan(userAgent: string, setting: QualitySetting, current: QualityLevel): VRRenderPlan {
  if (isStandaloneHeadset(userAgent)) {
    return { quality: setting === 'auto' ? 'low' : atMost(setting, 'medium'), framebufferScale: 1, foveation: 1 };
  }
  return { quality: current, framebufferScale: current === 'high' ? 1.2 : 1, foveation: 0 };
}

/** Frames further apart than this (ms) in VR count as slow: the headset shows 72–120 frames per second. */
export const VR_SLOW_FRAME_MS = 20;
