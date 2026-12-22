import { type Camera, type Object3D, Mesh, type MeshStandardMaterial, Quaternion, type Texture, Vector3 } from 'three';

const channels = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap', 'emissiveMap', 'alphaMap'] as const;

/** A decoded image can still stall the first walk when it is first bound.
 * Include rooms behind the camera, skip GPU-owned targets, upload shared maps once. */
export function visitTextures(root: Object3D): Set<Texture> {
  const textures = new Set<Texture>();
  const materials = new Set<MeshStandardMaterial>();
  root.traverseVisible((object) => {
    if (!(object instanceof Mesh)) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (materials.has(material)) continue;
      materials.add(material);
      for (const key of channels) {
        const texture = material[key] as Texture | undefined;
        if (texture?.image && !texture.isRenderTargetTexture) textures.add(texture);
      }
    }
  });
  return textures;
}

/** Keep input and collision running at display refresh. After one last frame
 * for inter-reflections a stationary desktop eye can reuse the canvas. */
export class DesktopWalkFrames {
  private eye = new Vector3(Infinity, Infinity, Infinity);
  private look = new Quaternion();
  private settle = false;

  update(camera: Camera, dirty: boolean): boolean {
    if (dirty || camera.position.distanceToSquared(this.eye) > 1e-12 ||
      1 - Math.abs(camera.quaternion.dot(this.look)) > 1e-12) {
      this.eye.copy(camera.position);
      this.look.copy(camera.quaternion);
      this.settle = true;
      return true;
    }
    if (!this.settle) return false;
    this.settle = false;
    return true;
  }
}

/** Share of the full resolution (per side) for the picture and for its soft corner shadows. */
export interface Sharpness {
  readonly picture: number;
  readonly occlusion: number;
}

export const FULL_SHARPNESS: Sharpness = { picture: 1, occlusion: 1 };

/** The corner shadows give way first: halving them is hardly visible in motion. */
const SHARPNESS: readonly Sharpness[] = [
  FULL_SHARPNESS,
  { picture: 1, occlusion: 0.5 },
  { picture: 0.85, occlusion: 0.5 },
  { picture: 0.7, occlusion: 0.5 },
  { picture: 0.58, occlusion: 0.5 },
];
/** Time between two pictures (ms) that counts as slow, and as fast enough to try more pixels. */
const SLOW_MS = 24;
const FAST_MS = 18.5;
/** Slow pictures (on balance) before a step down; very slow ones count three times. */
const SLOW_LIMIT = 6;
/** Fast pictures in a row before a step up; doubles whenever that turned out to be too much. */
const FAST_LIMIT = 90;
const LONGEST_FAST_LIMIT = 1440;
const REST_MS = 180;

/**
 * Keeps moving through the house smooth on PCs: if the graphics card cannot keep up, the picture gets fewer
 * pixels while the view moves. At rest it is always drawn in full resolution.
 */
export class DesktopResolution {
  private readonly eye = new Vector3();
  private readonly look = new Quaternion();
  private started = false;
  private lastMotion = -Infinity;
  private step = 0;
  private slow = 0;
  private fast = 0;
  private fastLimit = FAST_LIMIT;
  private sinceStepUp = Infinity;
  /** The view moved within the last moment. */
  moving = false;

  /** Resolution for the next picture. */
  get current(): Sharpness {
    return SHARPNESS[this.moving ? this.step : 0]!;
  }

  /** Still too slow with the fewest pixels: only a lower quality level helps. */
  get exhausted(): boolean {
    return this.moving && this.step === SHARPNESS.length - 1;
  }

  reset(): void {
    this.started = this.moving = false;
    this.lastMotion = -Infinity;
    this.step = this.slow = this.fast = 0;
    this.fastLimit = FAST_LIMIT;
    this.sinceStepUp = Infinity;
  }

  /** Call once per frame before drawing; returns true when the resolution changed. */
  update(camera: Camera, now: number): boolean {
    const before = this.current;
    const moved = !this.started || camera.position.distanceToSquared(this.eye) > 1e-12 || 1 - Math.abs(camera.quaternion.dot(this.look)) > 1e-12;
    if (moved) {
      this.eye.copy(camera.position);
      this.look.copy(camera.quaternion);
      if (this.moving) this.judge(now - this.lastMotion);
      this.moving = this.started;
      this.started = true;
      this.lastMotion = now;
    } else if (this.moving && now - this.lastMotion >= REST_MS) this.moving = false;
    return this.current !== before;
  }

  private judge(interval: number): void {
    // A pause of the browser says nothing about the graphics card
    if (interval <= 0 || interval > 1000) return;
    this.sinceStepUp++;
    this.slow = interval > SLOW_MS ? this.slow + (interval > 2 * SLOW_MS ? 3 : 1) : Math.max(0, this.slow - 1);
    this.fast = interval < FAST_MS ? this.fast + 1 : 0;
    if (this.slow >= SLOW_LIMIT && this.step < SHARPNESS.length - 1) {
      if (this.sinceStepUp < this.fastLimit) this.fastLimit = Math.min(2 * this.fastLimit, LONGEST_FAST_LIMIT);
      this.step++;
      this.slow = this.fast = 0;
    } else if (this.fast >= this.fastLimit && this.step > 0) {
      this.step--;
      this.sinceStepUp = this.slow = this.fast = 0;
    }
  }
}
