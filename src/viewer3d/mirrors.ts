import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { partFinish } from '../catalog/catalog';
import type { CatalogItem } from '../catalog/types';
import { CM } from './meshBuilder';

/**
 * Real mirrors for the "Realistisch" view. Every mirror surface of a piece of furniture gets a flat
 * reflector just in front of it: it draws the scene a second time from the mirrored camera into a texture.
 * That costs about one more (smaller) picture per mirror, so only the nearest few mirrors that face the
 * camera reflect for real (count and resolution follow the quality level); the others, and every mirror in
 * VR, keep the shiny surface that only shows the sky and the room light.
 */

/** Flat mirror surface of a catalog item (local item coordinates in cm, front faces +y). */
export interface MirrorFace {
  readonly shape: 'rect' | 'round';
  /** Middle of the surface. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Size along x (width) and z (height). */
  readonly w: number;
  readonly h: number;
}

/** Gap between the reflector and the mirror part, so they never share a plane (cm). */
const FACE_GAP = 0.05;

const faceCache = new WeakMap<CatalogItem, MirrorFace[]>();

/**
 * The flat mirror surfaces of an item: upright boxes and discs (cylinders laid on their side) with the
 * mirror finish, facing the front. Tilted or turned mirror parts are left out (they keep the shiny look).
 */
export function mirrorFaces(item: CatalogItem): MirrorFace[] {
  const cached = faceCache.get(item);
  if (cached) return cached;
  const faces: MirrorFace[] = [];
  for (const part of item.parts) {
    if (partFinish(part) !== 'mirror' || part.rotation) continue;
    if (part.shape === 'box' && !part.pitch) {
      faces.push({ shape: 'rect', x: part.x, y: part.y + part.d / 2 + FACE_GAP, z: part.z + part.h / 2, w: part.w, h: part.h });
    } else if (part.shape === 'cylinder' && Math.abs(part.pitch ?? 0) === 90) {
      // Laid on its side: the thickness (h) runs along y, the round face looks to the front
      faces.push({ shape: 'round', x: part.x, y: part.y + part.h / 2 + FACE_GAP, z: part.z + part.h / 2, w: part.w, h: part.d });
    }
  }
  faceCache.set(item, faces);
  return faces;
}

/** userData key on reflector meshes. */
export const MIRROR_REFLECTOR = 'mirrorReflector';

/** Slightly darker than neutral grey (the overlay blend of three.js keeps colors at 0x7f7f7f). */
const MIRROR_TINT = 0x7b7e80;

/** Reflector for one mirror face, in the item's local coordinates (meters, three.js axes). */
export function createReflector(face: MirrorFace): Reflector {
  const geometry =
    face.shape === 'round'
      ? new THREE.CircleGeometry(0.5, 48).scale(face.w * CM, face.h * CM, 1)
      : new THREE.PlaneGeometry(face.w * CM, face.h * CM);
  // The texture size is set by MirrorReflections when the mirror is used; until then it stays tiny
  const reflector = new Reflector(geometry, { textureWidth: 1, textureHeight: 1, color: MIRROR_TINT, multisample: 0 });
  // Plan y is the three.js z axis: the plane's normal (+z) points to the item's front
  reflector.position.set(face.x * CM, face.z * CM, face.y * CM);
  reflector.name = 'mirror';
  reflector.visible = false;
  reflector.userData[MIRROR_REFLECTOR] = true;
  return reflector;
}

export interface MirrorSettings {
  /** How many mirrors reflect at the same time (0 = none). */
  readonly count: number;
  /** Resolution of the reflection relative to the picture. */
  readonly scale: number;
  /** Size of the picture in pixels. */
  readonly width: number;
  readonly height: number;
}

/** Mirrors farther away than this (m) are not worth a reflection. */
const MAX_DISTANCE = 25;

interface Candidate {
  readonly reflector: Reflector;
  readonly distance: number;
}

/**
 * Chooses every frame which mirrors reflect and keeps each reflection to one update per frame: the
 * ambient occlusion draws the scene again, and a mirror seen in another mirror would otherwise start a
 * reflection inside the reflection.
 */
export class MirrorReflections {
  private reflectors: Reflector[] = [];
  private readonly wrapped = new WeakSet<Reflector>();
  private readonly lastUpdate = new WeakMap<Reflector, number>();
  private frame = 0;
  private busy = false;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly toCamera = new THREE.Vector3();
  private readonly cameraPosition = new THREE.Vector3();

  /** Finds the reflectors in the scene after it was built. */
  collect(root: THREE.Object3D): void {
    const found: Reflector[] = [];
    root.traverse((object) => {
      if (object.userData[MIRROR_REFLECTOR]) found.push(object as Reflector);
    });
    for (const reflector of found) this.wrap(reflector);
    this.reflectors = found;
  }

  get count(): number {
    return this.reflectors.length;
  }

  /** Mirrors that reflect in the next frame. */
  get active(): Reflector[] {
    return this.reflectors.filter((reflector) => reflector.visible);
  }

  /** Switches the reflections on for the nearest mirrors in view (call once before each frame). */
  update(camera: THREE.Camera, settings: MirrorSettings): void {
    this.frame += 1;
    if (settings.count <= 0 || this.reflectors.length === 0) {
      this.disable();
      return;
    }
    camera.updateMatrixWorld();
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    this.cameraPosition.setFromMatrixPosition(camera.matrixWorld);
    const candidates: Candidate[] = [];
    for (const reflector of this.reflectors) {
      reflector.visible = false;
      if (!reflector.parent || !isShown(reflector.parent)) continue;
      reflector.updateWorldMatrix(true, false);
      this.position.setFromMatrixPosition(reflector.matrixWorld);
      this.normal.set(0, 0, 1).transformDirection(reflector.matrixWorld);
      this.toCamera.subVectors(this.cameraPosition, this.position);
      const distance = this.toCamera.length();
      if (distance > MAX_DISTANCE || this.toCamera.dot(this.normal) <= 0) continue;
      if (!this.frustum.intersectsObject(reflector)) continue;
      candidates.push({ reflector, distance });
    }
    candidates.sort((a, b) => a.distance - b.distance);
    const width = Math.max(1, Math.round(settings.width * settings.scale));
    const height = Math.max(1, Math.round(settings.height * settings.scale));
    for (const { reflector } of candidates.slice(0, settings.count)) {
      const target = reflector.getRenderTarget();
      if (target.width !== width || target.height !== height) target.setSize(width, height);
      reflector.visible = true;
    }
  }

  /** No reflections (planning view, VR): the mirrors keep their shiny surface. */
  disable(): void {
    for (const reflector of this.reflectors) reflector.visible = false;
  }

  /** Frees the textures of reflectors that are no longer in the scene. */
  release(root: THREE.Object3D): void {
    root.traverse((object) => {
      if (object.userData[MIRROR_REFLECTOR]) (object as Reflector).dispose();
    });
  }

  private wrap(reflector: Reflector): void {
    if (this.wrapped.has(reflector)) return;
    this.wrapped.add(reflector);
    const render = reflector.onBeforeRender;
    reflector.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
      // Once per frame, and never inside another mirror's reflection (that one shows last frame's picture)
      if (this.busy || this.lastUpdate.get(reflector) === this.frame) return;
      this.lastUpdate.set(reflector, this.frame);
      this.busy = true;
      try {
        render.call(reflector, renderer, scene, camera, geometry, material, group);
      } finally {
        this.busy = false;
      }
    };
  }
}

/** Whether the object and all its parents are visible. */
function isShown(object: THREE.Object3D): boolean {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) if (!current.visible) return false;
  return true;
}
