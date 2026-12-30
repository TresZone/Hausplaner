import * as THREE from 'three';
import { cutHoles } from './groundHoles';
import { GROUND_OFFSET, type GroundGrid, drapeGeometry } from './terrainScene';
import type { Vec2 } from '../model/types';
import { CM } from './meshBuilder';

/**
 * The aerial photo of the real plot on the 3D ground: a flat picture between the endless lawn and the garden
 * areas. Its edges fade into the lawn, so there is no hard border where the photo ends.
 */

/** Height of the photo (cm): above the ground plane (−3), below streets (−2.4) and garden areas (−2). */
export const AERIAL_LEVEL = -2.8;
/** Part of the photo's width that fades into the lawn at each edge. */
export const AERIAL_FADE = 0.12;

/** Corners of the photo in the plan (cm). */
export interface AerialCorners {
  readonly nw: Vec2;
  readonly ne: Vec2;
  readonly se: Vec2;
  readonly sw: Vec2;
}

/** Flat rectangle through the four corners; texture coordinates put the photo's top (north) at nw/ne. */
export function aerialGeometry(corners: AerialCorners): THREE.BufferGeometry {
  const y = AERIAL_LEVEL * CM;
  const at = (p: Vec2) => [p.x * CM, y, p.y * CM];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([...at(corners.nw), ...at(corners.ne), ...at(corners.se), ...at(corners.sw)], 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  // Counter-clockwise seen from above (+y), whichever way the plan is turned
  const ccw = isCounterClockwiseFromAbove(corners);
  geometry.setIndex(ccw ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]);
  return geometry;
}

/**
 * The 3D scene puts plan (x, y) at (x, z). The normal of the triangle nw → ne → se then points up (+y) when the
 * 2D cross product of its edges in plan coordinates is negative.
 */
function isCounterClockwiseFromAbove({ nw, ne, se }: AerialCorners): boolean {
  const cross = (ne.x - nw.x) * (se.y - nw.y) - (ne.y - nw.y) * (se.x - nw.x);
  return cross < 0;
}

/** Copy of the photo whose edges fade to transparent (browser only). */
export function fadedPhoto(image: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.drawImage(image, 0, 0, width, height);
  ctx.globalCompositeOperation = 'destination-in';
  const fade = (gradient: CanvasGradient) => {
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(AERIAL_FADE, 'rgba(0,0,0,1)');
    gradient.addColorStop(1 - AERIAL_FADE, 'rgba(0,0,0,1)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    return gradient;
  };
  ctx.fillStyle = fade(ctx.createLinearGradient(0, 0, width, 0));
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = fade(ctx.createLinearGradient(0, 0, 0, height));
  ctx.fillRect(0, 0, width, height);
  return canvas;
}

/** The photo on the ground: one mesh that is updated when another photo is loaded or the plan is turned. */
export class AerialGround {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private texture: THREE.Texture | null = null;
  private imageKey: string | null = null;

  constructor() {
    const material = new THREE.MeshStandardMaterial({
      // The photo already holds the light of its sunny day: a little darker, so the 3D sun does not bleach it
      color: '#e4e4e4',
      roughness: 1,
      metalness: 0,
      transparent: true,
      depthWrite: false,
      envMapIntensity: 0.3,
      polygonOffset: true,
      polygonOffsetFactor: 0.5,
      polygonOffsetUnits: 2,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.name = 'aerial-photo';
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    // Drawn right after the ground, before the (opaque) garden areas lying on it
    this.mesh.renderOrder = -1;
  }

  /**
   * Shows the photo at the given corners; null hides it. `makeTexture` turns the photo into a texture (tests pass
   * their own; the browser fades the edges, see fadedPhoto).
   */
  update(
    photo: { readonly key: string; readonly image: CanvasImageSource; readonly width: number; readonly height: number } | null,
    corners: AerialCorners | null,
    anisotropy: number,
    makeTexture: (image: CanvasImageSource, width: number, height: number) => THREE.Texture = browserTexture,
    ground: GroundGrid | null = null,
    holes: readonly (readonly Vec2[])[] = [],
  ): void {
    if (!photo || !corners) {
      this.mesh.visible = false;
      return;
    }
    if (photo.key !== this.imageKey) {
      this.texture?.dispose();
      this.texture = makeTexture(photo.image, photo.width, photo.height);
      this.texture.colorSpace = THREE.SRGBColorSpace;
      this.texture.anisotropy = anisotropy;
      this.mesh.material.map = this.texture;
      this.mesh.material.needsUpdate = true;
      this.imageKey = photo.key;
    } else if (this.texture && this.texture.anisotropy !== anisotropy) {
      this.texture.anisotropy = anisotropy;
      this.texture.needsUpdate = true;
    }
    this.mesh.geometry.dispose();
    const flat = aerialGeometry(corners);
    if (ground) {
      // On a slope (format 12) the photo lies on the ground, just above it
      this.mesh.geometry = drapeGeometry(flat, ground, GROUND_OFFSET + 2);
      flat.dispose();
    } else this.mesh.geometry = flat;
    if (holes.length > 0) {
      const whole = this.mesh.geometry;
      this.mesh.geometry = cutHoles(whole, holes);
      if (whole !== this.mesh.geometry) whole.dispose();
    }
    this.mesh.visible = true;
  }

  dispose(): void {
    this.texture?.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const browserTexture = (image: CanvasImageSource, width: number, height: number): THREE.Texture =>
  new THREE.CanvasTexture(fadedPhoto(image, width, height));
