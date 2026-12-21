import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { C } from '../catalog/parts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { partFinish } from '../catalog/catalog';
import type { CatalogItem } from '../catalog/types';
import { CM } from './meshBuilder';

/**
 * Real mirrors for the "Realistisch" view. Every mirror plane of a piece of furniture gets a flat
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

/** Coplanar panels share a camera and render target. Keep the actual silhouettes
 * (including seams) and centre the plane for distance and frustum selection. */
export function mirrorPlanes(faces: readonly MirrorFace[]): Reflector[] {
  const groups = new Map<number, MirrorFace[]>();
  for (const face of faces) {
    const group = groups.get(face.y) ?? [];
    group.push(face);
    groups.set(face.y, group);
  }
  return Array.from(groups.values(), (group) => createReflector(group[0]!, group.slice(1)));
}

export function createReflector(face: MirrorFace, others: readonly MirrorFace[] = []): Reflector {
  const faces = [face, ...others];
  const x = faces.reduce((sum, f) => sum + f.x, 0) / faces.length;
  const z = faces.reduce((sum, f) => sum + f.z, 0) / faces.length;
  const panels = faces.map((f) => {
    const panel =
      f.shape === 'round'
        ? new THREE.CircleGeometry(0.5, 48).scale(f.w * CM, f.h * CM, 1)
        : new THREE.PlaneGeometry(f.w * CM, f.h * CM);
    return panel.translate((f.x - x) * CM, (f.z - z) * CM, 0);
  });
  const geometry = panels.length === 1 ? panels[0]! : mergeGeometries(panels);
  if (panels.length > 1) for (const part of panels) part.dispose();
  // The texture size is set by MirrorReflections when the mirror is used; until then it stays tiny
  const reflector = new Reflector(geometry, { textureWidth: 1, textureHeight: 1, color: MIRROR_TINT, multisample: 0 });
  // Plan y is the three.js z axis: the plane's normal (+z) points to the item's front
  reflector.position.set(x * CM, z * CM, face.y * CM);
  reflector.name = 'mirror';
  reflector.userData.sightPoints = faces.map((f) => [(f.x - x) * CM, (f.z - z) * CM]);
  reflector.visible = false;
  reflector.userData[MIRROR_REFLECTOR] = true;
  return reflector;
}

// All panes in one tower share a plane and therefore one scene pass. The
// underlying enamel and racks stay visible through the faint glass reflection.
export function applianceReflection(item: CatalogItem): Reflector | undefined {
  if (!['stove', 'tall-oven', 'kitchen-row', 'fridge', 'fridge-side-by-side'].includes(item.id.split(/[+|]/)[0]!)) return;
  const metal = item.id.startsWith('fridge');
  const fronts = item.parts.filter((p) => p.color === (metal ? C.fridgeDoor : C.darkGlass));
  const first = fronts[0];
  if (!first) return;
  const z = first.z + first.h / 2;
  const parts = fronts.map((p) =>
    new THREE.PlaneGeometry((p.w - 0.6) * CM, (p.h - 0.6) * CM).translate((p.x - first.x) * CM, (p.z + p.h / 2 - z) * CM, 0),
  );
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  if (!geometry) return;
  const surface = new Reflector(geometry, { textureWidth: 1, textureHeight: 1, multisample: 0 });
  surface.position.set(first.x * CM, z * CM, (first.y + first.d / 2 + (metal ? 0.06 : 0.23)) * CM);
  surface.userData[MIRROR_REFLECTOR] = true;
  surface.userData.appliance = true;
  // Leave the full bilinear footprint of the coarsest sampled mip level.
  surface.userData.reflectionPadding = metal ? 64 : 5;
  surface.visible = false;
  // Sample the lower mip levels for satin steel. The captured room follows
  // the camera even when the light sources themselves are off screen.
  const texture = surface.getRenderTarget().texture;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  const material = surface.material as THREE.ShaderMaterial;
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.AdditiveBlending;
  material.fragmentShader = `
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    void main() {
      vec3 room=textureLod(tDiffuse, vUv.xy/vUv.w, ${metal ? '4.2' : '0.85'}).rgb;
      gl_FragColor=vec4(min(room,vec3(2.)),${metal ? '0.29' : '0.135'});
    }`;
  return surface;
}

export interface MirrorSettings {
  readonly appliances?: boolean;
  readonly glazing?: boolean;
  readonly daylight?: number;
  /** How many mirrors reflect at the same time (0 = none). */
  readonly count: number;
  /** Resolution of the reflection relative to the picture. */
  readonly scale: number;
  /** Size of the picture in pixels. */
  readonly width: number;
  readonly height: number;
}

/**
 * A planar reflection is sampled only inside its projected outline. Keep
 * the full pixel density but restrict drawing to that part of the target.
 * Reflector mirrors horizontal clip coordinates. A surface crossing the
 * eye plane must fall back to the full view (division by w is unbounded).
 */
export function clipReflection(reflector: Reflector, projectionView: THREE.Matrix4) {
  const target = reflector.getRenderTarget();
  target.scissorTest = false;
  const { width, height } = target;
  target.scissor.set(0, 0, width, height);
  const position = reflector.geometry.getAttribute('position');
  const transform = projectionWorld.multiplyMatrices(projectionView, reflector.matrixWorld);
  const pad = reflector.userData.reflectionPadding ?? 3;
  let left = width, right = 0, bottom = height, top = 0;
  for (let i = 0; i < position.count; i++) {
    vertex.set(position.getX(i), position.getY(i), position.getZ(i), 1).applyMatrix4(transform);
    if (!(vertex.w > .001)) return;
    const x = (1 - vertex.x / vertex.w) * width * .5;
    const y = (1 + vertex.y / vertex.w) * height * .5;
    left = Math.min(left, x);
    bottom = Math.min(bottom, y);
    right = Math.max(right, x);
    top = Math.max(top, y);
  }
  left = Math.max(0, Math.floor(left) - pad);
  bottom = Math.max(0, Math.floor(bottom) - pad);
  right = Math.min(width, Math.ceil(right) + pad);
  top = Math.min(height, Math.ceil(top) + pad);
  if (right <= left || top <= bottom) return;
  target.scissor.set(left, bottom, right - left, top - bottom);
  target.scissorTest = right - left < width || top - bottom < height;
}
const vertex = new THREE.Vector4();
const projectionWorld = new THREE.Matrix4();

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
  private readonly ray = new THREE.Raycaster();
  private readonly barriers: THREE.Mesh[] = [];
  private readonly hits: THREE.Intersection[] = [];
  private readonly sample = new THREE.Vector3();
  private readonly position = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly toCamera = new THREE.Vector3();
  private readonly cameraPosition = new THREE.Vector3();

  /** Finds the reflectors in the scene after it was built. */
  collect(root: THREE.Object3D): void {
    const found: Reflector[] = [];
    this.barriers.length = 0;
    root.traverse((object) => {
      if (
        object instanceof THREE.Mesh &&
        (object.name === 'walls' || object.name.startsWith('room-ceiling:') || object.name.startsWith('room-floor:'))
      )
        this.barriers.push(object);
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

  // Test architectural occlusion before spending another scene pass. In a
  // two-storey house a mirror behind the ceiling often wins on distance alone.
  private inSight(reflector: Reflector): boolean {
    if (!this.barriers.length) return true;
    const points: number[][] = reflector.userData.sightPoints ?? [[0, 0]];
    const ray = this.ray;
    ray.ray.origin.copy(this.cameraPosition);
    for (const point of points) {
      this.sample.set(point[0]!, point[1]!, 0).applyMatrix4(reflector.matrixWorld);
      ray.ray.direction.subVectors(this.sample, this.cameraPosition);
      ray.far = ray.ray.direction.length() - 0.04;
      ray.ray.direction.normalize();
      this.hits.length = 0;
      ray.intersectObjects(this.barriers, false, this.hits);
      if (!this.hits.length) return true;
    }
    return false;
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
    for (const barrier of this.barriers) barrier.updateWorldMatrix(true, false);
    for (const reflector of this.reflectors) {
      reflector.visible = false;
      if (reflector.userData.appliance && !settings.appliances) continue;
      if (reflector.userData.glazing && (!settings.glazing || reflector.userData.emptyGlazing)) continue;
      if (!reflector.parent || !isShown(reflector.parent)) continue;
      reflector.updateWorldMatrix(true, false);
      this.position.setFromMatrixPosition(reflector.matrixWorld);
      this.normal.set(0, 0, 1).transformDirection(reflector.matrixWorld);
      this.toCamera.subVectors(this.cameraPosition, this.position);
      const distance = this.toCamera.length();
      if (distance > MAX_DISTANCE || this.toCamera.dot(this.normal) <= 0) continue;
      if (!this.frustum.intersectsObject(reflector)) continue;
      // Ordinary mirrors keep priority within the same render budget.
      if (reflector.userData.appliance && distance > 9) continue;
      if (reflector.userData.glazing && distance > 14) continue;
      const rank = reflector.userData.glazing ? 1 : reflector.userData.appliance ? 2 : 0;
      candidates.push({ reflector, distance: distance + rank * MAX_DISTANCE });
    }
    candidates.sort((a, b) => a.distance - b.distance);
    const width = Math.max(1, Math.round(settings.width * settings.scale));
    const height = Math.max(1, Math.round(settings.height * settings.scale));
    let remaining = settings.count;
    let glazing = false;
    for (const { reflector } of candidates) {
      if (!remaining) break;
      if (glazing && reflector.userData.glazing) continue;
      if (!this.inSight(reflector)) continue;
      if (reflector.userData.glazing) {
        glazing = true;
        const material = reflector.material as THREE.ShaderMaterial;
        material.uniforms['daylight']!.value = settings.daylight ?? 0;
      }
      remaining--;
      const target = reflector.getRenderTarget();
      const scale = reflector.userData.glazing || reflector.userData.appliance ? Math.min(0.6, 1024 / Math.max(width, height)) : 1;
      target.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
      if (settings.glazing) clipReflection(reflector, this.matrix);
      else target.scissorTest = false;
      reflector.visible = true;
    }
    // A house can have dozens of windows. Reclaim inactive targets after a
    // short grace period instead of retaining a full-size buffer per pane.
    for (const reflector of this.reflectors) {
      if (!reflector.visible && this.frame - (this.lastUpdate.get(reflector) ?? 0) > 45) {
        const target = reflector.getRenderTarget();
        if (target.width > 1 || target.height > 1) target.setSize(1, 1);
      }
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
