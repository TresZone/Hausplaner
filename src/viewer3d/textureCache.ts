import * as THREE from 'three';
import { generateTexturePixels, type TextureSpec } from '../catalog/texturePixels';

/** Color, normal and roughness texture of one material. */
export interface TextureSet {
  readonly map: THREE.DataTexture;
  readonly normalMap: THREE.DataTexture;
  readonly roughnessMap: THREE.DataTexture;
}

/** Called with the placeholder textures right away and again with the finished ones. */
export type TextureListener = (set: TextureSet) => void;

interface Entry {
  set: TextureSet;
  readonly listeners: Array<{ readonly owner: object; readonly apply: TextureListener }>;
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
  private disposed = false;
  anisotropy = 4;

  constructor(private readonly onReady: () => void = () => undefined) {}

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
    for (const entry of this.entries.values()) {
      for (let i = entry.listeners.length - 1; i >= 0; i--) {
        if (entry.listeners[i]!.owner === owner) entry.listeners.splice(i, 1);
      }
    }
  }

  /** True while textures are still being generated. */
  get busy(): boolean {
    return this.queue.length > 0;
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
