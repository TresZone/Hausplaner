import { QUALITY_PROFILES, type QualityLevel, type QualitySetting } from '../renderSettings';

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
  /** Most lamps with light and shadows (each one is computed for every pixel of both eyes). */
  readonly maxLamps: number;
}

/**
 * Lamps with light in VR on a PC. "Hoch" on the screen allows up to 20 (as many as the graphics chip has
 * texture slots for, often 11), but in VR every lamp shadow is computed for two large images 90 times a
 * second, and every lamp makes the shader programs bigger. The shaders compile behind the loading screen,
 * and the lights follow the player through the house, so the nearest lamps light the room; the others
 * still glow.
 */
export const VR_MAX_LAMPS_PC = 8;
/** Lamps with light in VR on the headset itself (phone-class graphics). */
export const VR_MAX_LAMPS_STANDALONE = 3;

const ORDER: readonly QualityLevel[] = ['low', 'medium', 'high'];
const atMost = (level: QualityLevel, limit: QualityLevel): QualityLevel =>
  ORDER.indexOf(level) > ORDER.indexOf(limit) ? limit : level;

/**
 * VR draws two images at 72–120 frames per second, and every missed frame shows as stutter in the headset.
 * On the headset itself: "Niedrig" with "Auto", at most "Mittel" when chosen, plus foveation. On a PC with
 * a graphics card the chosen level stays, at the headset's own resolution and with at most VR_MAX_LAMPS_PC lamps.
 */
export function vrRenderPlan(userAgent: string, setting: QualitySetting, current: QualityLevel): VRRenderPlan {
  if (isStandaloneHeadset(userAgent)) {
    const quality = setting === 'auto' ? 'low' : atMost(setting, 'medium');
    return { quality, framebufferScale: 1, foveation: 1, maxLamps: Math.min(QUALITY_PROFILES[quality].maxLamps, VR_MAX_LAMPS_STANDALONE) };
  }
  // The headset's own resolution: streaming apps (Virtual Desktop, Quest Link) already pick a sharp one,
  // and more pixels on top made every frame of the realistic look much slower
  return { quality: current, framebufferScale: 1, foveation: 0, maxLamps: Math.min(QUALITY_PROFILES[current].maxLamps, VR_MAX_LAMPS_PC) };
}

/** Frames further apart than this (ms) in VR count as slow: the headset shows 72–120 frames per second. */
export const VR_SLOW_FRAME_MS = 20;

/**
 * Whether three.js may draw VR through a WebXR "projection layer" (the newer way) or must use the classic
 * XRWebGLLayer.
 *
 * Chrome and Edge on Windows (Virtual Desktop, Quest Link, SteamVR) offer `createProjectionLayer`, but do
 * not grant the session the 'layers' feature. A projection layer then never gets a picture to the headset:
 * the headset stays black and after a while shows "Seite reagiert nicht", while the page on the PC keeps
 * working (Chromium bugs 470685252 and 579302690; three.js uses the layer whenever the method exists). So
 * the projection layer is only used when the session really has 'layers', or in a headset's own browser,
 * where it works (and keeps the lens-edge foveation).
 */
export function useProjectionLayer(enabledFeatures: readonly string[] | undefined, userAgent: string): boolean {
  return (enabledFeatures?.includes('layers') ?? false) || isStandaloneHeadset(userAgent);
}

/** The prototype three.js looks at to decide on projection layers (only the part used here). */
export interface ProjectionLayerHost {
  createProjectionLayer?: unknown;
}

/**
 * Runs `start` (three.js's setSession) while `createProjectionLayer` is hidden from `host`, so three.js
 * falls back to the classic XRWebGLLayer. three.js has no setting for this: it checks
 * `'createProjectionLayer' in XRWebGLBinding.prototype` while the session starts. The method is put back
 * right after, whatever happens.
 */
export async function withClassicLayer<T>(host: ProjectionLayerHost | undefined, start: () => Promise<T>): Promise<T> {
  const descriptor = host ? Object.getOwnPropertyDescriptor(host, 'createProjectionLayer') : undefined;
  if (!host || !descriptor?.configurable) return start();
  delete host.createProjectionLayer;
  try {
    return await start();
  } finally {
    Object.defineProperty(host, 'createProjectionLayer', descriptor);
  }
}

/** XRWebGLBinding.prototype of this browser, if it has one. */
export function xrBindingPrototype(): ProjectionLayerHost | undefined {
  const binding = (globalThis as { XRWebGLBinding?: { prototype: ProjectionLayerHost } }).XRWebGLBinding;
  return binding?.prototype;
}

/** Seconds without a head position before the PC shows hints (the headset may be off or the runtime stuck). */
export const VR_NO_TRACKING_HINT_S = 15;

/** How often (ms) the PC checks whether the headset still asks for frames. */
export const VR_WATCHDOG_INTERVAL_MS = 1000;
/** No frame for this long (ms): the headset is asleep or lost its picture; the PC card says so. */
export const VR_PAUSE_HINT_MS = 3000;
/**
 * No frame for this long (ms) on a PC: the session is ended, so VR can be started again cleanly. With
 * Virtual Desktop or Quest Link a session rarely comes back once the headset slept, and its picture stays black.
 */
export const VR_STUCK_END_MS = 30000;
/** How long (ms) to wait for the browser to confirm the end of a session before cleaning up anyway. */
export const VR_END_TIMEOUT_MS = 2000;
/** Size of the picture on the monitor relative to the page (the headset's own picture stays as it is). */
export const VR_MIRROR_SCALE = 0.75;

/**
 * What to do when the headset has not asked for a frame for `silentMs`. In a headset's own browser the
 * session wakes up again by itself, so it is never ended there.
 */
export function vrStall(silentMs: number, standalone: boolean): { paused: boolean; end: boolean } {
  return { paused: silentMs >= VR_PAUSE_HINT_MS, end: !standalone && silentMs >= VR_STUCK_END_MS };
}
