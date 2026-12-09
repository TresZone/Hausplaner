import * as THREE from 'three';
/** Look of a door, frame or window frame: lacquer in a color, or wood with grain. */
export interface FinishLook {
  /** Identifies the look in the material cache. */
  readonly id: string;
  readonly color: string;
  readonly roughness: number;
  readonly wood?: boolean;
}
import { findSurfaceMaterial, type SurfaceMaterial } from '../catalog/materials';
import type { RenderMode } from './renderSettings';
import type { PhotoSize } from '../catalog/photoTextures';
import { applySurfaceTextures, type TextureCache } from './textureCache';

export type SurfaceUsage = 'wall' | 'floor' | 'ceiling';

/**
 * Three.js materials for the surface materials of walls, floors and ceilings.
 * "Planung": plain colors (fast, like before). "Realistisch": physically based materials with generated
 * color, normal and roughness textures. Materials are shared by all surfaces with the same material.
 */
export class SurfaceMaterials {
  private readonly cache = new Map<string, THREE.MeshStandardMaterial>();
  private mode: RenderMode = 'planning';
  private textureSize = 512;
  private photoSize: PhotoSize = 512;
  /** Brightness of the ceiling's self-illumination (it only gets light from below). */
  private ceilingGlow = 0.55;

  constructor(private readonly textures: TextureCache) {}

  configure(mode: RenderMode, textureSize: number, photoSize: PhotoSize = 512): void {
    if (mode === this.mode && textureSize === this.textureSize && photoSize === this.photoSize) return;
    this.clear();
    this.mode = mode;
    this.textureSize = textureSize;
    this.photoSize = photoSize;
  }

  /** Ceilings glow a little in daylight so rooms do not look gloomy; at night the lamps take over. */
  setCeilingGlow(value: number): void {
    this.ceilingGlow = value;
    for (const [key, material] of this.cache) {
      if (key.endsWith('|ceiling')) material.emissiveIntensity = this.ceilingEmissive();
    }
  }

  private ceilingEmissive(): number {
    return this.mode === 'realistic' ? this.ceilingGlow * 0.35 : this.ceilingGlow;
  }

  get(id: string | undefined, fallbackId: string, usage: SurfaceUsage): THREE.MeshStandardMaterial {
    const surface = findSurfaceMaterial(id, fallbackId);
    const key = `${surface.id}|${usage}`;
    let material = this.cache.get(key);
    if (!material) {
      material = this.mode === 'planning' ? this.plain(surface, usage) : this.realistic(surface, usage);
      material.name = key;
      this.cache.set(key, material);
    }
    return material;
  }

  /**
   * Door leaf and frame. Lacquer is smooth and needs no texture; wood gets a fine, tinted grain
   * running up the door (see viewer3d/doors.ts for the texture coordinates).
   */
  door(finish: FinishLook): THREE.MeshStandardMaterial {
    const key = `door-${finish.id}|door`;
    let material = this.cache.get(key);
    if (material) return material;
    material = new THREE.MeshStandardMaterial({
      color: finish.color,
      roughness: this.mode === 'planning' ? 0.7 : finish.roughness,
      metalness: 0,
    });
    material.name = key;
    if (this.mode === 'realistic' && finish.wood) {
      const owner = material;
      this.textures.use({ pattern: 'woodGrain', color: '#ffffff', roughness: finish.roughness }, Math.min(this.textureSize, 256), owner, (set) => {
        owner.map = set.map;
        owner.normalMap = set.normalMap;
        owner.roughnessMap = set.roughnessMap;
        owner.roughness = 1;
        for (const texture of [set.map, set.normalMap, set.roughnessMap]) texture.repeat.set(1 / 0.6, 1 / 0.6);
      });
    }
    this.cache.set(key, material);
    return material;
  }

  dispose(): void {
    this.clear();
  }

  private clear(): void {
    for (const material of this.cache.values()) {
      this.textures.release(material);
      material.dispose();
    }
    this.cache.clear();
  }

  private plain(surface: SurfaceMaterial, usage: SurfaceUsage): THREE.MeshStandardMaterial {
    if (usage === 'ceiling') {
      return new THREE.MeshStandardMaterial({
        color: surface.color,
        roughness: 0.95,
        side: THREE.FrontSide, // faces down: solid from inside, see-through from above (doll's house view)
        emissive: '#9a978f',
        emissiveIntensity: this.ceilingEmissive(),
      });
    }
    return new THREE.MeshStandardMaterial({ color: surface.color, roughness: usage === 'floor' ? 0.75 : 0.9 });
  }

  private realistic(surface: SurfaceMaterial, usage: SurfaceUsage): THREE.MeshStandardMaterial {
    const glossy = surface.pattern === 'tiles' || surface.pattern === 'marble' || surface.pattern === 'wood';
    const material: THREE.MeshStandardMaterial =
      glossy && usage === 'floor'
        ? new THREE.MeshPhysicalMaterial({ clearcoat: surface.pattern === 'wood' ? 0.25 : 0.5, clearcoatRoughness: 0.25 })
        : new THREE.MeshStandardMaterial();
    material.color.set('#ffffff'); // the color map carries the color
    material.roughness = 1; // multiplied with the roughness map
    material.metalness = 0;
    if (usage === 'ceiling') {
      material.side = THREE.FrontSide; // the ceiling geometry faces down
      material.emissive.set('#8c8a84');
      material.emissiveIntensity = this.ceilingEmissive();
    }
    // Photo of the material's family where there is one, else generated textures (see TextureCache.useSurface)
    this.textures.useSurface(surface, this.textureSize, this.photoSize, material, (set, look) =>
      applySurfaceTextures(material, set, look),
    );
    return material;
  }
}
