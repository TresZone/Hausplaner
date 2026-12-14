import { finishUrl, type FinishMap, type FabricSize } from './interior';
import * as THREE from 'three';
import type { SurfaceMaterial } from '../catalog/materials';
import { type PhotoFamily, type PhotoSize, PHOTO_TEXTURES, photoFamilyOf, photoRepeat, photoRoughness, photoTint, photoUrl } from '../catalog/photoTextures';
import { type AntiTilingLook, applyAntiTiling, type VariationLevel } from './antiTiling';
import { generateTexturePixels, type TextureSpec } from '../catalog/texturePixels';

/** Color, normal and roughness texture of one material. */
export interface TextureSet {
  readonly map: THREE.Texture;
  readonly normalMap: THREE.Texture;
  readonly roughnessMap: THREE.Texture;
}

/**
 * How a material shows its textures: `tint` is the material color (linear RGB) for a photo, which carries
 * the photo's own colors (null: white, the generated color map carries the color); the roughness map is
 * multiplied by `roughness`; one repeat of the texture covers `size` meters.
 */
export interface SurfaceLook {
  readonly tint: readonly [number, number, number] | null;
  readonly roughness: number;
  readonly size: number;
  /** Photos: how their repeats are hidden (see antiTiling.ts); null for generated textures. */
  readonly antiTiling: AntiTilingLook | null;
}

/** Strength of the large soft patches per photo, and the share of dry spots on lawns (see antiTiling.ts). */
const PATCHES: Readonly<Record<PhotoFamily, number>> = {
  grass: 0.16,
  asphalt: 0.08,
  paving: 0.08,
  sidewalk: 0.08,
  gravel: 0.08,
  soil: 0.1,
  plaster: 0.05,
  brick: 0.06,
  brickGrey: 0.06,
  concrete: 0.07,
  woodFloor: 0.04,
  parquet: 0.04,
  cladding: 0.06,
  decking: 0.06,
  roofTiles: 0.08,
  roofTilesGrey: 0.08,
  paint: 0.03,
  tiles: 0.03,
  marble: 0.03,
  carpet: 0.04,
  metalRoof: 0.04,
  stoneWall: 0.06,
};

/** Called with the textures of a surface and how to show them: first a placeholder, then the real ones. */
export type SurfaceListener = (set: TextureSet, look: SurfaceLook) => void;

interface PhotoEntry {
  state: 'loading' | 'ready' | 'failed';
  set: TextureSet | null;
  readonly waiting: Array<{ readonly owner: object; readonly surface: SurfaceMaterial; readonly size: number; readonly apply: SurfaceListener }>;
}

/** Look of the generated textures (the color map carries the color). */
export const generatedLook = (surface: SurfaceMaterial): SurfaceLook => ({ tint: null, roughness: 1, size: surface.repeat, antiTiling: null });

/**
 * Look of a material with the photo of its family. The textures repeat by the photo's own size (they are shared
 * by all materials of the family); a material with another size (60 cm tiles from a photo of 30 cm tiles) is
 * scaled in the shader.
 */
export function photoLook(surface: SurfaceMaterial, family: PhotoFamily, level: VariationLevel = 'full'): SurfaceLook {
  const photo = PHOTO_TEXTURES[family];
  return {
    tint: photoTint(family, surface.color),
    roughness: photoRoughness(family, surface.roughness),
    size: photo.size,
    antiTiling: {
      tiling: photo.tiling,
      textureSize: photo.size,
      repeatSize: photoRepeat(surface.id) ?? photo.size,
      patches: PATCHES[family],
      dry: family === 'grass' ? 0.45 : 0,
      level,
    },
  };
}

/** Called with the placeholder textures right away and again with the finished ones. */
export type TextureListener = (set: TextureSet) => void;

interface Entry {
  set: TextureSet;
  readonly listeners: Array<{ readonly owner: object; readonly apply: TextureListener; readonly fallback?: () => void }>;
}

const keyOf = (spec: TextureSpec, size: number) =>
  `${spec.pattern}|${spec.color}|${spec.accent ?? ''}|${spec.roughness}|${size}`;

function dataTexture(data: Uint8Array, size: number, srgb: boolean, mipmaps: boolean, anisotropy: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
  if (mipmaps) {
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.anisotropy = anisotropy;
  }
  texture.needsUpdate = true;
  return texture;
}

function placeholderSet(spec: TextureSpec): TextureSet {
  const base = Number.parseInt(spec.color.replace('#', ''), 16);
  const detail = spec.pattern === 'woodGrain' || spec.pattern === 'fabric' || spec.pattern === 'leather' || spec.pattern === 'brushed' || spec.pattern === 'plant';
  const color = detail ? [235, 235, 235] : [(base >> 16) & 255, (base >> 8) & 255, base & 255];
  const roughness = Math.round(spec.roughness * 255);
  return {
    map: dataTexture(new Uint8Array([...color, 255]), 1, true, false, 1),
    normalMap: dataTexture(new Uint8Array([128, 128, 255, 255]), 1, false, false, 1),
    roughnessMap: dataTexture(new Uint8Array([roughness, roughness, roughness, 255]), 1, false, false, 1),
  };
}

/** Loads one image file as a texture; rejects when the file cannot be loaded (offline, single HTML file). */
export type ImageTextureLoader = (url: string) => Promise<THREE.Texture>;

// The optional portable demo has a local image dictionary, parsed only on first use.
let embedded: Record<string, string> | undefined;
const hasEmbedded = () => typeof document !== 'undefined' && document.getElementById('house-textures');
const photosPossible = () => typeof Image !== 'undefined' && typeof location !== 'undefined'
  && (location.protocol !== 'file:' || !!hasEmbedded());

const loadImageTexture: ImageTextureLoader = async (url) => {
  const block = hasEmbedded();
  if (block) {
    embedded ??= JSON.parse(block.textContent ?? '{}') as Record<string, string>;
    if (!embedded[url]) throw Error('Missing local texture');
    url = embedded[url]!;
  }
  // An unresponsive network should never leave the entry screen hanging.
  return new Promise((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(Error('Texture timeout'));
    }, 20000);
    new THREE.TextureLoader().loadAsync(url).then(texture => {
      clearTimeout(timer);
      if (expired) texture.dispose();
      else resolve(texture);
    }, error => {
      clearTimeout(timer);
      reject(error);
    });
  });
};

const disposeSet = (set: TextureSet) => {
  set.map.dispose();
  set.normalMap.dispose();
  set.roughnessMap.dispose();
};

/**
 * Creates the procedural textures in the background: a material first gets single-color placeholder textures,
 * the real ones are generated in later idle moments (one at a time), so switching to "Realistisch"
 * never freezes the page. `onReady` is called after each finished texture so the viewer renders again.
 */
export class TextureCache {
  private readonly entries = new Map<string, Entry>();
  private readonly queue: Array<() => void> = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly photos = new Map<string, PhotoEntry>();
  private readonly placeholders = new Map<string, TextureSet>();
  private readonly finishes = new Map<string, Entry>();
  get pending(): number { return this.queue.length + this.loadingPhotos; }

  /** One shared triplet per finish, regardless of the number of pieces or their colours. */
  useFinish(look: FinishMap, size: FabricSize, owner: object, apply: TextureListener, fallback: () => void): void {
    if (!this.photosEnabled) return fallback();
    const key = finishUrl(look, size, 'color');
    let entry = this.finishes.get(key);
    if (!entry) {
      const created: Entry = { set: placeholderSet({ pattern: 'fabric', color: '#ffffff', roughness: 0.6 }), listeners: [] };
      this.finishes.set(key, created);
      entry = created;
      this.loadingPhotos++;
      void Promise.allSettled(['color', 'normal', 'rough'].map(kind => this.loadImage(finishUrl(look, size, kind))))
        .then(results => {
          const loaded = results.flatMap(r => r.status === 'fulfilled' ? [r.value] : []);
          if (this.disposed || !this.finishes.has(key) || this.finishes.get(key) !== created || loaded.length !== 3) {
            for (const texture of loaded) texture.dispose();
            if (!this.disposed && this.finishes.get(key) === created) {
              this.finishes.delete(key);
              for (const listener of created.listeners) listener.fallback?.();
              disposeSet(created.set);
            }
            return;
          }
          for (const t of loaded) {
            t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.repeat.setScalar(1 / look.repeat);
            t.anisotropy = this.anisotropy;
            t.colorSpace = t === loaded[0] ? THREE.SRGBColorSpace : THREE.NoColorSpace;
            t.needsUpdate = true;
          }
          disposeSet(created.set);
          created.set = {map: loaded[0]!, normalMap: loaded[1]!, roughnessMap: loaded[2]!};
          for (const listener of created.listeners) listener.apply(created.set);
        }).finally(() => { this.loadingPhotos--; if (!this.disposed) this.onReady(); });
    }
    entry.listeners.push({owner, apply, fallback});
    apply(entry.set);
  }

  trimFinishes(): void {
    for (const [key, entry] of this.finishes) if (!entry.listeners.length) {
      disposeSet(entry.set);
      this.finishes.delete(key);
    }
  }

  private loadingPhotos = 0;
  private disposed = false;
  anisotropy = 4;
  /** How much of the anti-tiling the photos get (see antiTiling.ts): all of it, or only the soft patches. */
  variation: VariationLevel = 'full';
  /** Use the photo textures where a material has one (see catalog/photoTextures.ts). */
  photosEnabled = photosPossible();

  constructor(
    private readonly onReady: () => void = () => undefined,
    private readonly loadImage: ImageTextureLoader = loadImageTexture,
  ) {}

  /**
   * Textures of a surface material: the photo of its family when it has one (loaded once, in the background;
   * a plain placeholder in its color meanwhile), otherwise – and when the photo cannot be loaded – the
   * generated ones of `size` pixels.
   */
  useSurface(surface: SurfaceMaterial, size: number, photoSize: PhotoSize, owner: object, apply: SurfaceListener): void {
    const family = this.photosEnabled ? photoFamilyOf(surface.id) : undefined;
    if (!family) {
      this.use(surface, size, owner, (set) => apply(set, generatedLook(surface)));
      return;
    }
    const key = `${family}|${photoSize}`;
    let entry = this.photos.get(key);
    if (!entry) {
      const created: PhotoEntry = { state: 'loading', set: null, waiting: [] };
      entry = created;
      this.photos.set(key, created);
      void this.loadPhoto(created, family, photoSize);
    }
    if (entry.state === 'ready' && entry.set) {
      apply(entry.set, photoLook(surface, family, this.variation));
    } else if (entry.state === 'failed') {
      this.use(surface, size, owner, (set) => apply(set, generatedLook(surface)));
    } else {
      entry.waiting.push({ owner, surface, size, apply });
      apply(this.placeholder(surface), generatedLook(surface));
    }
  }

  private placeholder(surface: SurfaceMaterial): TextureSet {
    const key = `${surface.color}|${surface.roughness}`;
    let set = this.placeholders.get(key);
    if (!set) {
      set = placeholderSet({ pattern: 'plaster', color: surface.color, roughness: surface.roughness });
      this.placeholders.set(key, set);
    }
    return set;
  }

  private async loadPhoto(entry: PhotoEntry, family: PhotoFamily, size: PhotoSize): Promise<void> {
    this.loadingPhotos++;
    try {
      const [map, normalMap, roughnessMap] = await Promise.all(
        (['color', 'normal', 'rough'] as const).map((kind) => this.loadImage(photoUrl(family, kind, size))),
      );
      if (this.disposed) {
        for (const texture of [map, normalMap, roughnessMap]) texture?.dispose();
        return;
      }
      for (const texture of [map!, normalMap!, roughnessMap!]) {
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = this.anisotropy;
        texture.colorSpace = texture === map ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        texture.needsUpdate = true;
      }
      entry.set = { map: map!, normalMap: normalMap!, roughnessMap: roughnessMap! };
      entry.state = 'ready';
      for (const listener of entry.waiting) listener.apply(entry.set, photoLook(listener.surface, family, this.variation));
    } catch {
      // Not reachable (offline before the first use, single HTML file): the generated textures instead
      entry.state = 'failed';
      if (!this.disposed) {
        for (const listener of entry.waiting) {
          this.use(listener.surface, listener.size, listener.owner, (set) => listener.apply(set, generatedLook(listener.surface)));
        }
      }
    } finally {
      entry.waiting.length = 0;
      this.loadingPhotos--;
      if (!this.disposed) this.onReady();
    }
  }

  /** Registers a material (owner) for a texture; `apply` puts the textures into the material. */
  use(spec: TextureSpec, size: number, owner: object, apply: TextureListener): void {
    const key = keyOf(spec, size);
    let entry = this.entries.get(key);
    if (!entry) {
      const created: Entry = { set: placeholderSet(spec), listeners: [] };
      entry = created;
      this.entries.set(key, created);
      this.queue.push(() => this.fill(created, spec, size));
      this.schedule();
    }
    entry.listeners.push({ owner, apply });
    apply(entry.set);
  }

  /** Forgets the listeners of a disposed material. */
  release(owner: object): void {
    for (const entry of this.photos.values()) {
      for (let i = entry.waiting.length - 1; i >= 0; i--) {
        if (entry.waiting[i]!.owner === owner) entry.waiting.splice(i, 1);
      }
    }
    for (const entry of [...this.entries.values(), ...this.finishes.values()]) {
      for (let i = entry.listeners.length - 1; i >= 0; i--) {
        if (entry.listeners[i]!.owner === owner) entry.listeners.splice(i, 1);
      }
    }
  }

  /** True while textures are still being generated. */
  get busy(): boolean {
    return this.queue.length > 0 || this.loadingPhotos > 0;
  }

  /** Generates all pending textures right away (before taking a photo). */
  flush(): void {
    while (this.queue.length > 0) this.queue.shift()?.();
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) clearTimeout(this.timer);
    for (const entry of this.entries.values()) disposeSet(entry.set);
    this.entries.clear();
    for (const entry of this.finishes.values()) disposeSet(entry.set);
    this.finishes.clear();
    for (const entry of this.photos.values()) if (entry.set) disposeSet(entry.set);
    this.photos.clear();
    for (const set of this.placeholders.values()) disposeSet(set);
    this.placeholders.clear();
    this.queue.length = 0;
  }

  private schedule(): void {
    if (this.timer !== null || this.disposed) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.queue.shift()?.();
      if (this.queue.length > 0) this.schedule();
      this.onReady();
    }, 16);
  }

  private fill(entry: Entry, spec: TextureSpec, size: number): void {
    if (this.disposed) return;
    const pixels = generateTexturePixels(spec, size);
    const bytes = (data: Uint8ClampedArray) => new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const previous = entry.set;
    entry.set = {
      map: dataTexture(bytes(pixels.color), size, true, true, this.anisotropy),
      normalMap: dataTexture(bytes(pixels.normal), size, false, true, this.anisotropy),
      roughnessMap: dataTexture(bytes(pixels.roughness), size, false, true, this.anisotropy),
    };
    for (const listener of entry.listeners) listener.apply(entry.set);
    disposeSet(previous);
  }
}

/**
 * Puts the textures of a surface into a material. The placeholder textures exist from the start, so swapping
 * them needs no shader rebuild. Photos are tinted by the material color; generated color maps carry the color.
 */
export function applySurfaceTextures(material: THREE.MeshStandardMaterial, set: TextureSet, look: SurfaceLook): void {
  material.map = set.map;
  material.normalMap = set.normalMap;
  material.roughnessMap = set.roughnessMap;
  if (look.tint) material.color.setRGB(look.tint[0], look.tint[1], look.tint[2], THREE.LinearSRGBColorSpace);
  else material.color.set('#ffffff');
  // Generated maps already hold the material's roughness; photos have their own, scaled to it
  material.roughness = look.tint ? look.roughness : 1;
  const repeat = 1 / look.size;
  for (const texture of [set.map, set.normalMap, set.roughnessMap]) texture.repeat.set(repeat, repeat);
  applyAntiTiling(material, look.antiTiling);
}
