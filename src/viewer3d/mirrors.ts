import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { C } from '../catalog/parts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { partFinish } from '../catalog/catalog';
import type { CatalogItem } from '../catalog/types';
import { CM } from './meshBuilder';
import { Sightlines } from './sightlines';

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

/** One window's glass within its plane (m, from the middle of the plane). */
export interface GlassFace {
  x: number;
  readonly y: number;
  /** 0 while the casements of this window are open (they reflect on their own). */
  w: number;
  readonly h: number;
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
  reflector.userData.faces = faces.map((f): GlassFace => ({ x: (f.x - x) * CM, y: (f.z - z) * CM, w: f.w * CM, h: f.h * CM }));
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
  surface.userData.satin = metal;
  // Room for the soft edge around every sample (and the footprint of the mip level in steel).
  surface.userData.reflectionPadding = metal ? 64 : 5;
  surface.visible = false;
  // Sample the lower mip levels for satin steel. The captured room follows
  // the camera even when the light sources themselves are off screen.
  if (metal) {
    const texture = surface.getRenderTarget().texture;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
  }
  const material = surface.material as THREE.ShaderMaterial;
  material.transparent = true;
  material.depthWrite = false;
  material.blending = THREE.AdditiveBlending;
  // A lit strip is far brighter than the room around it: one bare sample per pixel shows its edge as a
  // staircase. Every sample is limited first, then a round, soft neighbourhood is averaged.
  const spread = metal ? '9.' : '1.15';
  material.fragmentShader = `
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    vec3 room(vec2 at) {
      vec3 light = textureLod(tDiffuse, at, ${metal ? '3.2' : '0.'}).rgb;
      return light * min(1., 2. / max(max(light.r, light.g), max(light.b, .001))); // dimmer, but the same colour
    }
    void main() {
      vec2 at = vUv.xy / vUv.w, texel = ${spread} / vec2(textureSize(tDiffuse, 0));
      vec3 sum = room(at) * .16;
      for (int i = 0; i < 6; i++) {
        float turn = float(i) * 1.0472;
        vec2 near = vec2(cos(turn), sin(turn)), far = vec2(cos(turn + .5236), sin(turn + .5236));
        sum += room(at + near * texel) * .09 + room(at + far * texel * 2.1) * .05;
      }
      gl_FragColor = vec4(sum, ${metal ? '0.29' : '0.135'});
    }`;
  return surface;
}

export interface MirrorSettings {
  readonly appliances?: boolean;
  /** How many planes of window glass reflect at the same time, besides the mirrors (none if left out). */
  readonly glazing?: number;
  /** Resolution of the reflections in window glass relative to the picture. */
  readonly glazingScale?: number;
  readonly daylight?: number;
  /** Seconds since the last picture, for soft transitions; left out (e.g. photos): no transitions. */
  readonly elapsed?: number;
  /** How many mirrors reflect at the same time (0 = none). */
  readonly count: number;
  /** Resolution of the reflection relative to the picture. */
  readonly scale: number;
  /**
   * Phones: only mirrors on the storey of the eye reflect. Through a stairwell one sees the mirror in the hall
   * below as a few pixels, but its reflection costs a whole second picture.
   */
  readonly sameStorey?: boolean;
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
  const transform = projectionWorld.multiplyMatrices(projectionView, reflector.matrixWorld);
  const pad = reflector.userData.reflectionPadding ?? 3;
  let left = width, right = 0, bottom = height, top = 0;
  const include = (point: THREE.Vector4) => {
    const x = (1 - point.x / point.w) * width * .5;
    const y = (1 + point.y / point.w) * height * .5;
    left = Math.min(left, x);
    bottom = Math.min(bottom, y);
    right = Math.max(right, x);
    top = Math.max(top, y);
  };
  if (reflector.userData.glazing) {
    // A row of windows often continues behind the eye: cut each pane off there instead of giving up
    for (const face of reflector.userData.faces as GlassFace[]) {
      if (!face.w) continue;
      for (let i = 0; i < 4; i++) {
        const [sx, sy] = CORNERS[i]!;
        corners[i]!.set(face.x + sx * face.w / 2, face.y + sy * face.h / 2, 0, 1).applyMatrix4(transform);
      }
      for (let i = 0; i < 4; i++) {
        const a = corners[i]!, b = corners[(i + 1) % 4]!;
        if (a.w >= EYE_PLANE) include(a);
        if (a.w >= EYE_PLANE !== b.w >= EYE_PLANE) include(vertex.lerpVectors(a, b, (EYE_PLANE - a.w) / (b.w - a.w)));
      }
    }
  } else {
    const position = reflector.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
      vertex.set(position.getX(i), position.getY(i), position.getZ(i), 1).applyMatrix4(transform);
      if (!(vertex.w > .001)) return;
      include(vertex);
    }
  }
  left = Math.max(0, Math.floor(left) - pad);
  bottom = Math.max(0, Math.floor(bottom) - pad);
  right = Math.min(width, Math.ceil(right) + pad);
  top = Math.min(height, Math.ceil(top) + pad);
  if (right <= left || top <= bottom) {
    if (reflector.userData.glazing) target.scissor.set(0, 0, 0, 0);
    return;
  }
  target.scissor.set(left, bottom, right - left, top - bottom);
  target.scissorTest = right - left < width || top - bottom < height;
}
const vertex = new THREE.Vector4();
const EYE_PLANE = 0.01;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
const corners = CORNERS.map(() => new THREE.Vector4());
const projectionWorld = new THREE.Matrix4();

/** Mirrors farther away than this (m) are not worth a reflection. */
const MAX_DISTANCE = 25;
/** A mirror whose middle is this much (m) above or below the eye hangs on another storey. */
const STOREY_APART = 1.8;

/** Reflections in window glass become faint between these distances (m). */
const GLASS_FADE_START = 15;
const GLASS_FADE_END = 23;
/** Seconds until a reflection in window glass has its full strength. */
const GLASS_FADE_SECONDS = 0.35;
/** Longest side of a reflection in window glass (px): enough for a 1440p screen, bounded for 4K ones. */
const MAX_GLASS_PIXELS = 2560;
/** Glass that already reflects counts as this much nearer, so two walls never take turns. */
const KEEP_BONUS = 0.75;
/** Longest side of the reflection in the glass of an oven (px). Only the part behind the glass is drawn. */
const MAX_OVEN_PIXELS = 1920;
/** Smallest size of an appliance front that reflects, relative to the height of the picture. */
const MIN_APPLIANCE_SHARE = 0.06;
/** Glass of which less than this is in the picture (px) is not worth a reflection. */
const MIN_GLASS_PIXELS = 10;
/** Sight lines checked per picture for a pane while the eye moves; the verdict stays until all were tried. */
const SIGHT_CHECKS = 2;
/** Where to look for a free line of sight on a pane: its middle, then close to its corners. */
const SIGHT_SAMPLES = [[0, 0], [-0.45, -0.42], [0.45, 0.42], [-0.45, 0.42], [0.45, -0.42]] as const;

/** Shared by the panes that replace each other: a window in its wall and its opened casements. */
export interface GlassState {
  /** 0 = no reflection, 1 = full strength. */
  fade: number;
  /** It was in the picture last time. */
  inView: boolean;
}
export const glassState = (): GlassState => ({ fade: 0, inView: false });

interface Candidate {
  readonly reflector: Reflector;
  readonly distance: number;
  /** The lowest ones reflect. */
  readonly rank: number;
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
  /** The point of each pane to check next (the one that was visible last time), and whether it is in sight. */
  private readonly sightings = new WeakMap<Reflector, { next: number; missed: number; seen: boolean }>();
  /** Vertical scale of the camera's projection. */
  private zoom = 1;
  private readonly sphere = new THREE.Sphere();
  private readonly sample = new THREE.Vector3();
  private readonly position = new THREE.Vector3();
  private readonly normal = new THREE.Vector3();
  private readonly toCamera = new THREE.Vector3();
  private readonly cameraPosition = new THREE.Vector3();

  /** A reflection is still appearing or disappearing: draw another picture. */
  fading = false;

  constructor(private readonly sight = new Sightlines()) {}

  /** Finds the reflectors in the scene after it was built. */
  collect(root: THREE.Object3D): void {
    const found: Reflector[] = [];
    this.sight.collect(root);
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

  // Test architectural occlusion before spending another scene pass. In a
  // two-storey house a mirror behind the ceiling often wins on distance alone.
  private inSight(reflector: Reflector): boolean {
    const points: number[][] = reflector.userData.sightPoints ?? [[0, 0]];
    return points.some((point) => this.sees(reflector, point[0]!, point[1]!));
  }

  private sees(reflector: Reflector, x: number, y: number): boolean {
    return this.sight.isFree(this.cameraPosition, this.sample.set(x, y, 0).applyMatrix4(reflector.matrixWorld));
  }

  /** How much of the picture's height the surface would fill if seen straight on. */
  private pictureShare(reflector: Reflector, distance: number): number {
    const { geometry } = reflector;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    return (Math.min(max.x - min.x, max.y - min.y) * this.zoom) / (2 * distance);
  }

  /** Distance (m) to the nearest pane of the plane that is in the picture (Infinity: none is). */
  private nearestGlass(reflector: Reflector): number {
    let nearest = Infinity;
    for (const face of reflector.userData.faces as GlassFace[]) {
      if (!this.isFaceInView(reflector, face)) continue;
      nearest = Math.min(nearest, this.sphere.center.distanceTo(this.cameraPosition));
    }
    return nearest;
  }

  private isFaceInView(reflector: Reflector, face: GlassFace): boolean {
    if (!face.w) return false;
    this.sphere.center.set(face.x, face.y, 0).applyMatrix4(reflector.matrixWorld);
    this.sphere.radius = Math.hypot(face.w, face.h) / 2;
    return this.frustum.intersectsSphere(this.sphere);
  }

  /**
   * Whether any part of the glass in the picture can be seen past the walls. Sight lines cost time, so
   * unless `thorough` only a few are checked per picture: a pane that comes into sight appears a moment later.
   */
  private isGlassInSight(reflector: Reflector, thorough: boolean): boolean {
    const faces = reflector.userData.faces as GlassFace[];
    const check = (index: number) => {
      const face = faces[Math.floor(index / SIGHT_SAMPLES.length)]!;
      const [x, y] = SIGHT_SAMPLES[index % SIGHT_SAMPLES.length]!;
      return this.isFaceInView(reflector, face) && this.sees(reflector, face.x + x * face.w, face.y + y * face.h);
    };
    const count = faces.length * SIGHT_SAMPLES.length;
    const sighting = this.sightings.get(reflector) ?? { next: 0, missed: 0, seen: false };
    this.sightings.set(reflector, sighting);
    for (let i = thorough ? count : SIGHT_CHECKS; i > 0; i--) {
      if (check(sighting.next)) {
        sighting.missed = 0;
        return (sighting.seen = true);
      }
      sighting.next = (sighting.next + 1) % count;
      sighting.missed += 1;
    }
    if (thorough || sighting.missed >= count) sighting.seen = false;
    return sighting.seen;
  }

  /** Switches the reflections on for the nearest mirrors in view (call once before each frame). */
  update(camera: THREE.Camera, settings: MirrorSettings): void {
    this.frame += 1;
    this.fading = false;
    if ((settings.count <= 0 && !settings.glazing) || this.reflectors.length === 0) {
      this.disable();
      return;
    }
    camera.updateMatrixWorld();
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix);
    this.cameraPosition.setFromMatrixPosition(camera.matrixWorld);
    this.zoom = camera.projectionMatrix.elements[5]!;
    this.sight.refresh();
    const mirrors: Candidate[] = [];
    const glass: Candidate[] = [];
    for (const reflector of this.reflectors) {
      const isGlass = !!reflector.userData.glazing;
      const wasActive = reflector.visible;
      reflector.visible = false;
      if (reflector.userData.appliance && !settings.appliances) continue;
      if (isGlass && (!settings.glazing || reflector.userData.emptyGlazing)) continue;
      if (!reflector.parent || !isShown(reflector.parent)) continue;
      reflector.updateWorldMatrix(true, false);
      this.position.setFromMatrixPosition(reflector.matrixWorld);
      this.normal.set(0, 0, 1).transformDirection(reflector.matrixWorld);
      this.toCamera.subVectors(this.cameraPosition, this.position);
      if (this.toCamera.dot(this.normal) <= 0) continue;
      if (settings.sameStorey && Math.abs(this.toCamera.y) > STOREY_APART) continue;
      if (isGlass) {
        const distance = this.nearestGlass(reflector);
        if (distance < GLASS_FADE_END) glass.push({ reflector, distance, rank: distance * (wasActive ? KEEP_BONUS : 1) });
        continue;
      }
      const distance = this.toCamera.length();
      if (distance > MAX_DISTANCE || !this.frustum.intersectsObject(reflector)) continue;
      // Ordinary mirrors keep priority within the same render budget.
      // A faint gleam on a few pixels is not worth a whole pass
      if (reflector.userData.appliance && (distance > 9 || this.pictureShare(reflector, distance) < MIN_APPLIANCE_SHARE)) continue;
      mirrors.push({ reflector, distance, rank: distance + (reflector.userData.appliance ? MAX_DISTANCE : 0) });
    }
    const width = Math.max(1, Math.round(settings.width * settings.scale));
    const height = Math.max(1, Math.round(settings.height * settings.scale));
    let remaining = settings.count;
    for (const { reflector } of mirrors.sort((a, b) => a.rank - b.rank)) {
      if (remaining <= 0) break;
      if (!this.inSight(reflector)) continue;
      remaining--;
      if (reflector.userData.appliance) this.activate(reflector, settings.width, settings.height, applianceScale(reflector, settings));
      else this.activate(reflector, width, height, 1);
    }
    this.updateGlass(glass, settings);
    // A house can have dozens of windows. Reclaim inactive targets after a
    // short grace period instead of retaining a full-size buffer per pane.
    for (const reflector of this.reflectors) {
      if (!reflector.visible && this.frame - (this.lastUpdate.get(reflector) ?? 0) > 45) {
        const target = reflector.getRenderTarget();
        if (target.width > 1 || target.height > 1) target.setSize(1, 1);
      }
    }
  }

  private activate(reflector: Reflector, width: number, height: number, scale: number): void {
    const target = reflector.getRenderTarget();
    target.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    clipReflection(reflector, this.matrix);
    reflector.visible = true;
  }

  /**
   * Window glass: the nearest planes reflect. A reflection never jumps on or off in the middle of the
   * picture: it fades, also when a nearer window takes its place. Only what comes in from the edge of the
   * picture (turning the head) is complete at once.
   */
  private updateGlass(candidates: Candidate[], settings: MirrorSettings): void {
    const step = settings.elapsed === undefined ? Infinity : settings.elapsed / GLASS_FADE_SECONDS;
    const inPicture = new Set<GlassState>();
    let remaining = settings.glazing ?? 0;
    const width = settings.width * (settings.glazingScale ?? settings.scale);
    const height = settings.height * (settings.glazingScale ?? settings.scale);
    const scale = Math.min(1, MAX_GLASS_PIXELS / Math.max(width, height));
    for (const { reflector, distance } of candidates.sort((a, b) => a.rank - b.rank)) {
      const state = reflector.userData.glass as GlassState;
      inPicture.add(state);
      if (remaining <= 0 && (state.fade <= 0 || step === Infinity)) {
        state.inView = true;
        continue;
      }
      if (!this.isGlassInSight(reflector, step === Infinity || !state.inView)) {
        state.fade = 0;
        state.inView = true;
        continue;
      }
      this.activate(reflector, width, height, scale);
      reflector.visible = false;
      const { scissor } = reflector.getRenderTarget();
      if (Math.min(scissor.z, scissor.w) < MIN_GLASS_PIXELS) continue;
      const wanted = remaining > 0;
      remaining--;
      state.fade = !state.inView && wanted ? 1 : THREE.MathUtils.clamp(state.fade + (wanted ? step : -step), 0, 1);
      state.inView = true;
      if (state.fade !== (wanted ? 1 : 0)) this.fading = true;
      if (state.fade <= 0) continue;
      reflector.visible = true;
      const { uniforms } = reflector.material as THREE.ShaderMaterial;
      uniforms['daylight']!.value = settings.daylight ?? 0;
      uniforms['strength']!.value = state.fade * (1 - THREE.MathUtils.smoothstep(distance, GLASS_FADE_START, GLASS_FADE_END));
      const target = reflector.getRenderTarget();
      (uniforms['texel']!.value as THREE.Vector2).set(1 / target.width, 1 / target.height);
    }
    for (const { userData } of this.reflectors) {
      const state = userData.glass as GlassState | undefined;
      if (!state || inPicture.has(state)) continue;
      state.fade = 0;
      state.inView = false;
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
      // Seen in another reflection, window glass would show its own one from the wrong place
      const hidden = this.reflectors.filter((other) => other !== reflector && other.visible && other.userData.glazing);
      for (const other of hidden) other.visible = false;
      try {
        render.call(reflector, renderer, scene, camera, geometry, material, group);
      } finally {
        for (const other of hidden) other.visible = true;
        this.busy = false;
      }
    };
  }
}

/**
 * Dark glass shows clear edges and needs the pixels of the picture itself. Satin steel blurs the room
 * anyway: a fraction of them is enough.
 */
function applianceScale(reflector: Reflector, { width, height, scale }: MirrorSettings): number {
  const longest = Math.max(width, height);
  return reflector.userData.satin ? Math.min(0.6 * scale, 1024 / longest) : Math.min(1, MAX_OVEN_PIXELS / longest);
}

/** Whether the object and all its parents are visible. */
function isShown(object: THREE.Object3D): boolean {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) if (!current.visible) return false;
  return true;
}
