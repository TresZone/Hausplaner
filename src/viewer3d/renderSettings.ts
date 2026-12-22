/** How the 3D view looks. Only the display changes; the project model stays the same. */
export type RenderMode = 'planning' | 'realistic';

/** Quality of the realistic view. "auto" picks a level from the device and lowers it when frames get slow. */
export type QualitySetting = 'auto' | 'low' | 'medium' | 'high';
export type QualityLevel = Exclude<QualitySetting, 'auto'>;

/** Lamps: switched on automatically when it gets dark, always on, or off. */
export type LampMode = 'auto' | 'on' | 'off';

export interface QualityProfile {
  readonly pixelRatio: number;
  /** Resolution while walking: the walk redraws every frame, so it gets a little less (phones stay smooth). */
  readonly walkPixelRatio: number;
  /** Edge smoothing of the realistic view (samples per pixel, 0 = off). Costly on phones and laptop graphics. */
  readonly antialiasSamples: number;
  readonly shadowMapSize: number;
  /** Blur radius of the soft sun shadows. */
  readonly shadowRadius: number;
  readonly ambientOcclusion: boolean;
  /**
   * Resolution of the ambient occlusion relative to the image (0.5 = half width and height, a quarter of the
   * work). The darkening in corners is soft anyway, so half resolution is hardly visible.
   */
  readonly ambientOcclusionScale: number;
  /** Samples per pixel of the ambient occlusion and of its smoothing. */
  readonly ambientOcclusionSamples: number;
  readonly bloom: boolean;
  /** Size of the generated textures in pixels. */
  readonly textureSize: number;
  /** Rounded edges and cushions on furniture. */
  readonly detailedFurniture: boolean;
  /**
   * At most this many lamps give light (each light costs rendering time for every pixel). The graphics chip
   * may allow fewer (see lampBudget in lampChoice.ts), phones and tablets get at most LOW_MEMORY_MAX_LAMPS.
   */
  readonly maxLamps: number;
  /** Shadow map size per lamp. */
  readonly lampShadowSize: number;
  readonly anisotropy: number;
  /** Pixel size of the photo textures (package 8): 1024 only at the highest level, never on phones. */
  readonly photoSize: 512 | 1024;
  /**
   * Mirrors that reflect for real at the same time (see viewer3d/mirrors.ts): each one draws the scene once
   * more. 0 = mirrors only shine. Phones and tablets get at most LOW_MEMORY_MAX_MIRRORS.
   */
  readonly mirrors: number;
  /** Resolution of a mirror's reflection relative to the picture. */
  readonly mirrorScale: number;
  /** Planes of window glass that reflect at the same time, besides the mirrors (visit on PCs only). */
  readonly glazing: number;
  /** Resolution of the reflections in window glass relative to the picture. */
  readonly glazingScale: number;
}

/**
 * The quality levels. What costs the most: every lamp with shadows is evaluated for every pixel, so
 * lamps cost the most at night; ambient occlusion is the most expensive effect; resolutions above 2× the
 * CSS pixels (phones have 3×) cost a lot and are hardly visible in a 3D scene.
 */
export const QUALITY_PROFILES: Record<QualityLevel, QualityProfile> = {
  low: {
    pixelRatio: 1.25, walkPixelRatio: 1, antialiasSamples: 2, shadowMapSize: 1024, shadowRadius: 2,
    ambientOcclusion: false, ambientOcclusionScale: 0.5, ambientOcclusionSamples: 8, bloom: false,
    textureSize: 256, detailedFurniture: false, maxLamps: 3, lampShadowSize: 256, anisotropy: 2, photoSize: 512,
    mirrors: 0, mirrorScale: 0.4, glazing: 0, glazingScale: 0.5,
  },
  medium: {
    pixelRatio: 1.5, walkPixelRatio: 1.25, antialiasSamples: 4, shadowMapSize: 2048, shadowRadius: 4,
    // AO at 3/4 resolution: at half resolution thin creases (toilet seat on the bowl) became dotted lines
    ambientOcclusion: true, ambientOcclusionScale: 0.75, ambientOcclusionSamples: 8, bloom: true,
    textureSize: 512, detailedFurniture: true, maxLamps: 4, lampShadowSize: 512, anisotropy: 4, photoSize: 512,
    mirrors: 1, mirrorScale: 0.45, glazing: 0, glazingScale: 0.5,
  },
  high: {
    pixelRatio: 2, walkPixelRatio: 1.5, antialiasSamples: 4, shadowMapSize: 2048, shadowRadius: 5,
    ambientOcclusion: true, ambientOcclusionScale: 1, ambientOcclusionSamples: 12, bloom: true,
    // Enough lamps for a whole floor: on PCs with a graphics card the lamps cost far less than the effects
    textureSize: 512, detailedFurniture: true, maxLamps: 20, lampShadowSize: 512, anisotropy: 8, photoSize: 1024,
    mirrors: 3, mirrorScale: 0.6, glazing: 3, glazingScale: 0.8,
  },
};

/**
 * Lamps with light on phones and tablets, whatever the level: every lamp's shadow cube needs graphics memory
 * (6 × 512² texels), and their browsers reload the page when the graphics need too much.
 */
export const LOW_MEMORY_MAX_LAMPS = 6;

/** Mirrors that reflect at the same time on phones and tablets, whatever the level (each one is a whole extra picture). */
export const LOW_MEMORY_MAX_MIRRORS = 1;

/** Settings for a photo: rendered once, so it may take as long as it needs. */
export const PHOTO_PROFILE: QualityProfile = {
  ...QUALITY_PROFILES.high,
  shadowMapSize: 4096,
  ambientOcclusionSamples: 16,
  // As many lamps as "Hoch" with finer shadows; 1024 px cubes for 20 lamps would need about 500 MB
  maxLamps: QUALITY_PROFILES.high.maxLamps,
  lampShadowSize: 768,
  // Rendered once: every mirror in view may reflect, in full resolution
  mirrors: 8,
  mirrorScale: 1,
  glazing: 6,
  glazingScale: 1,
};

/**
 * Photo settings for phones and tablets. Their browsers give a page far less memory than a PC and simply
 * close and reload it when the graphics need too much (the start screen appears again). The big shadow
 * maps of the PC photo (sun 4096 px, 20 lamps with 768 px cubes: about 350 MB on their own) are left out;
 * the image stays sharp and soft-shadowed like the "Hoch" level.
 */
export const PHOTO_PROFILE_LOW_MEMORY: QualityProfile = {
  ...QUALITY_PROFILES.high,
  ambientOcclusionSamples: 16,
  maxLamps: LOW_MEMORY_MAX_LAMPS,
  mirrors: 2,
  mirrorScale: 0.75,
  glazing: 0,
};

/** Photo settings for the device: the full photo profile on PCs, the lighter one on phones and tablets. */
export function photoProfile(lowMemory: boolean): QualityProfile {
  return lowMemory ? PHOTO_PROFILE_LOW_MEMORY : PHOTO_PROFILE;
}

/**
 * Most pixels a photo may render at once. Every rendered pixel needs about 150–200 bytes of graphics memory
 * (image with edge smoothing, depth, effect buffers). PCs: up to 4096 × 4096. Phones and tablets: about
 * 1.5 times what the live 3D view already uses there, which they handle safely.
 */
export const PHOTO_MAX_RENDER_PIXELS = 4096 * 4096;
export const PHOTO_MAX_RENDER_PIXELS_LOW_MEMORY = 2_000_000;

export interface PhotoRenderPlan {
  /** Size of the finished image. */
  readonly width: number;
  readonly height: number;
  /** Size that is rendered and then scaled down to the image size (smoother edges). */
  readonly renderWidth: number;
  readonly renderHeight: number;
}

/**
 * Sizes for a photo of `width` × `height` pixels: rendered at up to twice the size for smooth edges, but
 * never more than the pixel budget of the device and the largest texture the graphics chip allows. When
 * even the image itself is over the budget, the image gets smaller (same aspect ratio).
 */
export function photoRenderPlan(
  width: number,
  height: number,
  options: { readonly maxTextureSize: number; readonly lowMemory: boolean },
): PhotoRenderPlan {
  const maxPixels = options.lowMemory ? PHOTO_MAX_RENDER_PIXELS_LOW_MEMORY : PHOTO_MAX_RENDER_PIXELS;
  const maxSide = Math.max(1, Math.min(options.maxTextureSize, options.lowMemory ? 4096 : 8192));
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));
  const limit = (w: number, h: number) => Math.min(Math.sqrt(maxPixels / (w * h)), maxSide / Math.max(w, h));
  const shrink = Math.min(1, limit(safeWidth, safeHeight));
  const outWidth = Math.max(1, Math.floor(safeWidth * shrink));
  const outHeight = Math.max(1, Math.floor(safeHeight * shrink));
  const supersample = Math.max(1, Math.min(2, limit(outWidth, outHeight)));
  return {
    width: outWidth,
    height: outHeight,
    renderWidth: Math.max(outWidth, Math.floor(outWidth * supersample)),
    renderHeight: Math.max(outHeight, Math.floor(outHeight * supersample)),
  };
}

export const ULTRA_PROFILE: QualityProfile = {
  ...QUALITY_PROFILES.high,
  shadowMapSize: 4096, shadowRadius: 6, ambientOcclusionSamples: 16,
  mirrorScale: 1, glazing: 4, glazingScale: 1, walkPixelRatio: 1.75, anisotropy: 12,
};

export const QUALITY_ORDER: readonly QualityLevel[] = ['high', 'medium', 'low'];

/**
 * Graphics built into the processor (most laptops, phones, tablets) share memory with the CPU and are much
 * slower than a graphics card, so "Auto" starts one level lower there. The browser names the chip; if it
 * does not, nothing is assumed.
 */
export function isIntegratedGraphics(rendererName: string): boolean {
  if (/\barc\b/i.test(rendererName)) return false; // Intel's graphics cards
  return /intel|iris|uhd graphics|hd graphics|vega \d|radeon\(tm\) graphics|radeon graphics|mali|adreno|powervr|apple gpu|swiftshader|llvmpipe|software/i.test(
    rendererName,
  );
}
