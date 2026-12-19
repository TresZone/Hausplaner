import * as THREE from 'three';
import type { PaneSide } from '../catalog/windows';
import { CM } from './meshBuilder';
import type { DoorStates } from './walk/doors';
import type { Obstacle } from './walk/physics';

/** In the first part of the animation only the handle moves. */
export const SWING_START = .29;
export const sashId = (id: string, side: PaneSide) => 'casement:' + side + ':' + id;
export const isSash = (id: string) => id.startsWith('casement:');

interface Range {
  geometry: THREE.BufferGeometry;
  start: number;
  count: number;
  grip: boolean;
  position?: Float32Array;
  normal?: Float32Array;
}

const vector = new THREE.Vector3();
const localRay = new THREE.Ray();
const rotation = new THREE.Matrix4();
const handle = new THREE.Matrix4();

// The main frame, casements, and hardware still share a mesh per finish.
// Remember only the spans belonging to a moving part. Take a copy of the
// rest pose on first use, so closing always restores the original vertices.
const moving = new WeakMap<THREE.BufferGeometry, { leaf: WindowLeaf; grip: boolean }>();
export function bindWindowParts(geometries: THREE.BufferGeometry[], merged: THREE.BufferGeometry) {
  let start = 0;
  for (const part of geometries) {
    const tag = moving.get(part);
    const count = part.getAttribute('position').count;
    if (tag) tag.leaf.ranges.push({ geometry: merged, start, count, grip: tag.grip });
    start += count;
  }
}

function pose(range: Range, matrix: THREE.Matrix4) {
  const { geometry, start, count } = range;
  for (const key of ['position', 'normal'] as const) {
    const attr = geometry.getAttribute(key) as THREE.BufferAttribute;
    const rest = range[key] ??= (attr.array as Float32Array).slice(start * 3, (start + count) * 3);
    for (let i = 0; i < count; i++) {
      vector.fromArray(rest, i * 3);
      if (key === 'position') vector.applyMatrix4(matrix);
      else vector.transformDirection(matrix);
      attr.setXYZ(start + i, vector.x, vector.y, vector.z);
    }
    attr.addUpdateRange(start * 3, count * 3);
    attr.needsUpdate = true;
  }
  geometry.boundingSphere = geometry.boundingBox = null;
}

export class WindowLeaf {
  readonly ranges: Range[] = [];
  private readonly bounds: THREE.Box3;
  private readonly inverse: THREE.Matrix4;
  private readonly rest: THREE.Matrix4;
  private readonly frame: THREE.Matrix4;
  private readonly hinge: THREE.Vector3;
  private readonly spindle: THREE.Vector3;
  private readonly axis: THREE.Vector3;
  private readonly sign: number;
  private angle = 0;
  obstacle!: Obstacle;

  constructor(readonly id: string | null, readonly side: PaneSide, frame: THREE.Matrix4,
    elevation: number, x: number, w: number, h: number, depth: number, gripX: number, gripY: number) {
    this.sign = side === 'right' ? 1 : -1;
    this.hinge = new THREE.Vector3(x + this.sign * w / 2, 0, depth).multiplyScalar(CM).applyMatrix4(frame);
    this.spindle = new THREE.Vector3(gripX, gripY, depth).multiplyScalar(CM).applyMatrix4(frame);
    this.axis = new THREE.Vector3(0, 0, 1).transformDirection(frame);
    this.bounds = new THREE.Box3(
      new THREE.Vector3(x - w / 2, -h / 2, -3.4).multiplyScalar(CM),
      new THREE.Vector3(x + w / 2, h / 2, depth).multiplyScalar(CM),
    );
    this.frame = frame.clone();
    this.frame.elements[13] += elevation * CM;
    this.rest = this.frame.clone().invert();
    this.inverse = this.rest.clone();
    this.setBounds(this.frame);
  }

  part(g: THREE.BufferGeometry, grip = false) {
    if (this.id) moving.set(g, { leaf: this, grip });
    return g;
  }

  private setBounds(matrix: THREE.Matrix4) {
    const { min, max } = this.bounds;
    const corners = [[min.x, min.z], [max.x, min.z], [max.x, max.z], [min.x, max.z]];
    this.obstacle = {
      bottom: matrix.elements[13] + min.y, top: matrix.elements[13] + max.y,
      polygon: corners.map(([x, z]) => {
        vector.set(x!, 0, z!).applyMatrix4(matrix);
        return { x: vector.x, y: vector.z };
      }),
    };
  }

  apply(angle: number) {
    if (!this.id || this.angle === angle) return;
    this.angle = angle;
    // Unlock first, then swing into the room. Reverse that sequence on closing.
    const swing = this.sign * THREE.MathUtils.smoothstep(angle, SWING_START, Math.PI / 2) * Math.PI / 2;
    const turn = this.sign * THREE.MathUtils.smoothstep(angle, 0, .34) * Math.PI / 2;
    rotation.makeRotationY(swing);
    rotation.setPosition(vector.copy(this.hinge).applyMatrix4(rotation).negate().add(this.hinge));
    handle.makeRotationAxis(this.axis, turn);
    handle.setPosition(vector.copy(this.spindle).applyMatrix4(handle).negate().add(this.spindle));
    handle.premultiply(rotation);
    for (const range of this.ranges) pose(range, range.grip ? handle : rotation);
    this.inverse.multiplyMatrices(rotation, this.frame);
    this.setBounds(this.inverse);
    this.inverse.invert();
  }

  // Also allow aiming through the original opening to close a leaf edge-on.
  distance(ray: THREE.Ray) {
    const closed = this.hit(ray, this.rest);
    return this.angle ? Math.min(this.hit(ray, this.inverse), closed) : closed;
  }

  private hit(ray: THREE.Ray, inverse: THREE.Matrix4) {
    localRay.copy(ray).applyMatrix4(inverse);
    return localRay.intersectBox(this.bounds, vector) ? vector.distanceTo(localRay.origin) : Infinity;
  }
}

export const floorWindows = new WeakMap<THREE.Object3D, WindowLeaf[]>();
export const glazingUpdates = new WeakMap<THREE.Object3D, (states: DoorStates) => void>();

export class WindowMotion {
  private leaves: WindowLeaf[] = [];
  private reflections: ((states: DoorStates) => void)[] = [];
  private blockers: Obstacle[] = [];
  private walls: THREE.Object3D[] = [];
  private sight = new THREE.Raycaster();
  private ray = new THREE.Ray();

  collect(content: THREE.Object3D, states: DoorStates) {
    this.leaves = [];
    this.reflections = [];
    this.walls = [];
    content.traverse(object => {
      if (object.name === 'walls') {
        object.updateWorldMatrix(true, false);
        this.walls.push(object);
      }
      const leaves = floorWindows.get(object);
      if (leaves) this.leaves.push(...leaves);
      const update = glazingUpdates.get(object);
      if (update) this.reflections.push(update);
    });
    for (const leaf of this.leaves) if (leaf.id) states.ensure(leaf.id, false);
    this.apply(states);
  }

  apply(states: DoorStates) {
    for (const leaf of this.leaves) if (leaf.id) leaf.apply(states.angle(leaf.id));
    this.blockers = this.leaves.map(leaf => leaf.obstacle);
    for (const update of this.reflections) update(states);
  }

  pick(ray: THREE.Ray, reach: number) {
    let best: WindowLeaf | null = null;
    for (const leaf of this.leaves) {
      const d = leaf.distance(ray);
      if (d < reach) { best = leaf; reach = d; }
    }
    // A fixed pane or a partition in front of a window must block the action.
    if (!best?.id) return null;
    this.sight.ray.copy(ray);
    this.sight.far = reach;
    return this.sight.intersectObjects(this.walls, false).length ? null : best;
  }

  target(camera: THREE.Camera) {
    camera.getWorldPosition(this.ray.origin);
    camera.getWorldDirection(this.ray.direction);
    return this.pick(this.ray, 2.1);
  }

  obstacles() {
    return this.blockers;
  }
}
