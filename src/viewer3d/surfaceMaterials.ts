import * as THREE from 'three';
import { type FabricSize, finishMap, surfaceFinishes } from './interior';
import { C } from '../catalog/parts';
import { applyFinishDetail } from './finishDetails';
import { applyAntiTiling } from './antiTiling';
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

/** `outdoor`: a wall outside that stands over a room (dormers). It gets a material of its own, without the light of that room. */
export type SurfaceUsage = 'wall' | 'floor' | 'ceiling' | 'ground' | 'outdoor';

/**
 * Three.js materials for the surface materials of walls, floors and ceilings.
 * "Planung": plain colors (fast, like before). "Realistisch": physically based materials with generated
 * color, normal and roughness textures. Materials are shared by all surfaces with the same material.
 */
export class SurfaceMaterials {
  private readonly cache = new Map<string, THREE.MeshStandardMaterial>();
  private mode: RenderMode = 'planning';
  private textureSize = 512;
  private visitSize: FabricSize | undefined;
  private photoSize: PhotoSize = 512;
  /** Brightness of the ceiling's self-illumination (it only gets light from below). */
  private ceilingGlow = 0.55;

  constructor(private readonly textures: TextureCache) {}

  configure(mode: RenderMode, textureSize: number, photoSize: PhotoSize = 512, visitSize?: FabricSize): void {
    if (mode === this.mode && textureSize === this.textureSize && photoSize === this.photoSize && visitSize === this.visitSize) return;
    this.clear();
    this.mode = mode;
    this.textureSize = textureSize;
    this.photoSize = photoSize;
    this.visitSize = visitSize;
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

  /** The visit on a device that can show finer models (not a phone or tablet). */
  get visitingFine() {
    return (this.visitSize ?? 0) > 512;
  }

  get visiting() {
    return this.visitSize !== undefined;
  }

  get(id: string | undefined, fallbackId: string, usage: SurfaceUsage): THREE.MeshStandardMaterial {
    const surface = findSurfaceMaterial(id, fallbackId);
    const key = `${surface.id}|${usage}`;
    let material = this.cache.get(key);
    if (!material) {
      material = this.mode === 'planning' ? this.plain(surface, usage) : this.realistic(surface, usage);
      material.name = key;
      if (usage === 'outdoor') material.userData['outdoor'] = true;
      this.cache.set(key, material);
    }
    return material;
  }

  /**
   * Door leaf and frame. Satin lacquer gets a neutral microtexture during visits. Wood has a tinted grain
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
    if (this.visitSize && !finish.wood) applyFinishDetail(material, 'lacquer', finish.color, this.textures);
    if (this.mode === 'realistic' && finish.wood) {
      const owner = material;
      const fallback = () =>
        this.textures.use(
          { pattern: 'woodGrain', color: '#ffffff', roughness: finish.roughness },
          Math.min(this.textureSize, 256),
          owner,
          (set) => {
            owner.map = set.map;
            owner.normalMap = set.normalMap;
            owner.roughnessMap = set.roughnessMap;
            owner.roughness = 1;
            for (const texture of [set.map, set.normalMap, set.roughnessMap]) texture.repeat.set(1 / 0.6, 1 / 0.6);
          },
        );
      const veneer = finishMap('wood', finish.id === 'walnut' ? C.darkWood : finish.color);
      if (this.visitSize && veneer) {
        this.textures.useFinish(
          veneer,
          this.visitSize,
          owner,
          (set) => {
            owner.map = set.map;
            owner.normalMap = set.normalMap;
            owner.roughnessMap = set.roughnessMap;
            owner.normalScale.setScalar(veneer.bump);
            owner.color.set(finish.color).multiplyScalar(1.7);
            owner.roughness = finish.roughness * 1.65;
            owner.needsUpdate = true;
          },
          fallback,
        );
      } else fallback();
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
    const wood = surface.pattern === 'wood' || surface.pattern === 'herringbone';
    const glossy = !(this.visitSize && surface.group === 'garden') && (surface.pattern === 'tiles' || surface.pattern === 'marble' || wood);
    const finish = this.visitSize ? surfaceFinishes[surface.id] : undefined;
    const material: THREE.MeshStandardMaterial =
      glossy && usage === 'floor'
        ? new THREE.MeshPhysicalMaterial({ clearcoat: wood ? 0.25 : 0.5, clearcoatRoughness: 0.25 })
        : new THREE.MeshStandardMaterial();
    material.color.set('#ffffff'); // the color map carries the color
    material.roughness = 1; // multiplied with the roughness map
    material.metalness = 0;
    if (surface.pattern === 'herringbone') material.normalScale.setScalar(1.55);
    if (usage === 'ceiling') {
      material.side = THREE.FrontSide; // the ceiling geometry faces down
      material.emissive.set('#8c8a84');
      material.emissiveIntensity = this.ceilingEmissive();
    }
    const fallback = () =>
      this.textures.useSurface(surface, this.textureSize, this.photoSize, material, (set, look) => {
        const gardenRepeat = surface.id === 'grass' ? 1.16 : surface.id === 'garden-gravel' ? 1.32 : null;
        applySurfaceTextures(material, set, this.visitSize && gardenRepeat && look.antiTiling
          ? { ...look, antiTiling: { ...look.antiTiling, repeatSize: gardenRepeat } } : look);
        if (!this.visitSize) return;
        // Reduce the washed-out sky reflection on the soil below the blades.
        if (surface.id === 'grass') {
          material.color.multiply(new THREE.Color(.343, .425, .398));
          material.normalScale.setScalar(1.38);
          material.envMapIntensity = .22;
        } else if (surface.group === 'garden') {
          const loose = surface.id === 'garden-gravel' || surface.id === 'garden-soil';
          material.color.multiplyScalar(surface.id === 'garden-gravel' ? .34 : .86);
          material.normalScale.setScalar(loose ? 1.65 : 1.14);
          material.envMapIntensity = .48;
        }
      });
    if (finish && this.visitSize) {
      const carpet = surface.pattern === 'carpet';
      if (material instanceof THREE.MeshPhysicalMaterial) {
        material.clearcoat = wood ? 0.34 : 0.42;
        material.clearcoatRoughness = wood ? 0.31 : 0.16;
      }
      this.textures.useFinish(
        finish,
        this.visitSize,
        material,
        (set) => {
          material.map = set.map;
          material.normalMap = set.normalMap;
          material.roughnessMap = set.roughnessMap;
          material.color.set(surface.color).multiplyScalar(surface.pattern === 'marble' ? 1.58 : 1.72);
          material.roughness = finish.roughness;
          material.normalScale.setScalar(finish.bump);
          applyAntiTiling(material, {
            tiling: carpet ? 'free' : 'grid',
            ...(carpet ? {} : { layout: wood ? 'boards' : 'veins' }),
            textureSize: finish.repeat,
            repeatSize: finish.repeat,
            patches: carpet ? 0.12 : 0.056,
            dry: 0,
            level: this.textures.variation,
          });
        },
        () => {
          material.normalScale.setScalar(1);
          fallback();
        },
      );
    } else if (this.visitSize && surface.group !== 'garden' && (surface.pattern === 'tiles' || surface.pattern === 'paint')) {
      // One shared neutral texture for all wall finishes. Tint at material level.
      const tile = surface.pattern === 'tiles';
      const spec = tile
        ? { ...surface, pattern: 'porcelain' as const }
        : { pattern: 'eggshell' as const, color: '#ffffff', roughness: 0.83 };
      const repeat = tile ? surface.repeat : 0.55;
      if (!tile) material.color.set(surface.color);
      if (tile && material instanceof THREE.MeshPhysicalMaterial) {
        material.clearcoat = 0.21;
        material.clearcoatRoughness = 0.29;
      }
      this.textures.use(spec, tile ? Math.min(this.textureSize, 512) : 256, material, (set) => {
        material.map = set.map;
        material.normalMap = set.normalMap;
        material.roughnessMap = set.roughnessMap;
        for (const map of [set.map, set.normalMap, set.roughnessMap]) map.repeat.setScalar(1 / repeat);
      });
    } else fallback();
    return material;
  }
}
