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
  readonly shadowMapSize: number;
  /** Blur radius of the soft sun shadows. */
  readonly shadowRadius: number;
  readonly ambientOcclusion: boolean;
  readonly bloom: boolean;
  /** Size of the generated textures in pixels. */
  readonly textureSize: number;
  /** Rounded edges and cushions on furniture. */
  readonly detailedFurniture: boolean;
  /** At most this many lamps give light (each light costs rendering time). */
  readonly maxLamps: number;
  /** Shadow map size per lamp. */
  readonly lampShadowSize: number;
  readonly anisotropy: number;
}

export const QUALITY_PROFILES: Record<QualityLevel, QualityProfile> = {
  low: {
    pixelRatio: 1.25, walkPixelRatio: 1, shadowMapSize: 1024, shadowRadius: 2, ambientOcclusion: false, bloom: false,
    textureSize: 256, detailedFurniture: false, maxLamps: 3, lampShadowSize: 256, anisotropy: 2,
  },
  medium: {
    pixelRatio: 2, walkPixelRatio: 1.5, shadowMapSize: 2048, shadowRadius: 4, ambientOcclusion: true, bloom: true,
    textureSize: 512, detailedFurniture: true, maxLamps: 6, lampShadowSize: 512, anisotropy: 4,
  },
  high: {
    pixelRatio: 3, walkPixelRatio: 2, shadowMapSize: 4096, shadowRadius: 5, ambientOcclusion: true, bloom: true,
    textureSize: 512, detailedFurniture: true, maxLamps: 8, lampShadowSize: 1024, anisotropy: 8,
  },
};

export const QUALITY_ORDER: readonly QualityLevel[] = ['high', 'medium', 'low'];
