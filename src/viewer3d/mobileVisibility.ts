import * as THREE from 'three';
import type { Floor } from '../model/types';
import { atticOf, roofAt } from '../model/attic';
import { roofWall } from '../model/roofWall';
import { computeWallOutlines } from '../model/wallOutlines';
import { wallPieces } from './wallPieces';
import { toWorld } from './meshBuilder';
import { pointInPolygon } from '../utils/geometry';

// For a convex solid patch, the eye and each edge form a half-space. A
// furnishing is hidden only if the entire world-space box lies strictly
// inside every half-space and on the far side of the patch. A centre ray
// would incorrectly hide things partially visible through doors or windows.
export class Occluder {
  private center = new THREE.Vector3();
  private face = new THREE.Plane();
  private sides: THREE.Plane[];
  private forward = true;
  constructor(
    private points: THREE.Vector3[],
    private oneSided = false,
  ) {
    for (const p of points) this.center.add(p);
    this.center.multiplyScalar(1 / points.length);
    this.sides = points.map(() => new THREE.Plane());
    this.face.setFromCoplanarPoints(points[0]!, points[1]!, points[2]!);
  }
  prepare(eye: THREE.Vector3, near: number) {
    const d = this.face.distanceToPoint(eye);
    // Leave the near plane and inside-wall cases to normal clipping.
    if (!Number.isFinite(d) || Math.abs(d) < near + 0.025 || (this.oneSided && d < 0)) return false;
    this.forward = d > 0;
    for (let i = 0; i < this.points.length; i++) {
      const plane = this.sides[i]!.setFromCoplanarPoints(eye, this.points[i]!, this.points[(i + 1) % this.points.length]!);
      const side = plane.distanceToPoint(this.center);
      if (!Number.isFinite(side) || Math.abs(side) < 0.001) return false;
      if (side < 0) plane.negate();
    }
    return true;
  }
  /** Whether it reaches into the room in front of the plane; `slack` (m) lets it begin inside the wall there. */
  isInFront(plane: THREE.Plane, slack: number) {
    let farthest = 0;
    for (const point of this.points) {
      const distance = plane.distanceToPoint(point);
      if (distance < -slack) return false;
      farthest = Math.max(farthest, distance);
    }
    return farthest > slack;
  }
  covers(box: THREE.Box3) {
    if (!inside(this.face, box, !this.forward)) return false;
    for (const side of this.sides) if (!inside(side, box, true)) return false;
    return true;
  }
}
function inside(plane: THREE.Plane, b: THREE.Box3, positive: boolean) {
  const n = plane.normal;
  const x = n.x > 0 === positive ? b.min.x : b.max.x;
  const y = n.y > 0 === positive ? b.min.y : b.max.y;
  const z = n.z > 0 === positive ? b.min.z : b.max.z;
  const d = x * n.x + y * n.y + z * n.z + plane.constant;
  return positive ? d > 0.012 : d < -0.012;
}

export function wallBlockers(floor: Floor) {
  const result: Occluder[] = [];
  const outlines = computeWallOutlines(floor.walls);
  const attic = atticOf(floor);
  for (const wall of floor.walls) {
    // The walls of a dormer are cut off along the slope
    if (roofWall(wall)) continue;
    const outline = outlines.get(wall.id);
    if (!outline) continue;
    for (const part of wallPieces(wall, outline, floor.openings)) {
      const [a, b, c, d] = part.footprint;
      const start = { x: (a.x + d.x) * 0.5, y: (a.y + d.y) * 0.5 },
        end = { x: (b.x + c.x) * 0.5, y: (b.y + c.y) * 0.5 };
      const low = floor.elevation + part.bottom,
        // Under a sloped roof a wall ends at the roof: count only what stands all along
        high = floor.elevation + (attic ? Math.min(part.top, ...part.footprint.map((p) => roofAt(attic, p))) : part.top);
      if (high <= low) continue;
      if ((end.x - start.x) * (wall.end.x - wall.start.x) + (end.y - start.y) * (wall.end.y - wall.start.y) <= 0) continue;
      result.push(new Occluder([toWorld(start, low), toWorld(end, low), toWorld(end, high), toWorld(start, high)]));
    }
  }
  return result;
}

// Use the actual split surfaces around a stairwell, never the outer bounds
// of the room. Skip concave, degenerate or perforated surfaces.
function slab(mesh: THREE.Mesh, up: boolean) {
  if (!(mesh.geometry instanceof THREE.ShapeGeometry)) return;
  const shape = mesh.geometry.parameters.shapes;
  if (Array.isArray(shape) || shape.holes.length) return;
  const vertices = mesh.geometry.getAttribute('position');
  if (vertices.count < 3 || vertices.count > 32) return;
  const points = Array.from({ length: vertices.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld),
  );
  const cross = new THREE.Vector3(),
    e = new THREE.Vector3(),
    delta = new THREE.Vector3();
  let sign = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    e.subVectors(points[(i + 1) % points.length]!, a);
    for (const b of points) {
      const turn = cross.crossVectors(e, delta.subVectors(b, a)).y;
      if (Math.abs(turn) < 1e-8) continue;
      if (sign && turn * sign < 0) return;
      sign = Math.sign(turn);
    }
  }
  if (!sign) return;
  if (sign > 0 !== up) points.reverse();
  return new Occluder(points, true);
}

/** Edges closer together than this (m) count as one: rooms end where the walls begin. */
const SAME_EDGE = 0.012;
/** Smallest side (m) and number of the rectangles that stand for the floor of a storey. */
const SLAB_MIN = 0.7;
const SLAB_MOST = 18;

/**
 * The largest rectangles (min x, min z, max x, max z) that the given areas cover together. They may overlap: a
 * hall around a stairwell and a hatch has many pieces, and what lies below is seldom hidden by one of them alone.
 */
export function solidRectangles(areas: readonly (readonly { x: number; y: number }[])[]): [number, number, number, number][] {
  const lines = (values: number[]) => values.sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1]! > SAME_EDGE);
  const xs = lines(areas.flatMap((area) => area.map((p) => p.x)));
  const ys = lines(areas.flatMap((area) => area.map((p) => p.y)));
  const inset = SAME_EDGE * 1.5;
  // Every corner lies on a grid line: a cell whose corners and middle lie in one area is covered by it
  const solid = ys.slice(1).map((y1, j) => xs.slice(1).map((x1, i) => {
    const x0 = xs[i]!, y0 = ys[j]!;
    if (x1 - x0 < 2 * inset || y1 - y0 < 2 * inset) return false;
    const spots = [[x0 + inset, y0 + inset], [x1 - inset, y0 + inset], [x1 - inset, y1 - inset], [x0 + inset, y1 - inset], [(x0 + x1) / 2, (y0 + y1) / 2]];
    return areas.some((area) => spots.every(([x, y]) => pointInPolygon({ x: x!, y: y! }, area)));
  }));
  const found: { box: [number, number, number, number]; area: number }[] = [];
  for (let top = 0; top < solid.length; top++) {
    const open = solid[top]!.slice();
    for (let bottom = top; bottom < solid.length; bottom++) {
      for (let i = 0; i < open.length; i++) open[i] &&= solid[bottom]![i]!;
      for (let from = 0; from < open.length; from++) {
        if (!open[from]) continue;
        let to = from;
        while (open[to + 1]) to++;
        const whole = (row: boolean[] | undefined) => !!row && row.slice(from, to + 1).every(Boolean);
        const box: [number, number, number, number] = [xs[from]!, ys[top]!, xs[to + 1]!, ys[bottom + 1]!];
        const width = box[2] - box[0], depth = box[3] - box[1];
        // Not if one more row fits: then the larger one is found, too
        if (!whole(solid[top - 1]) && !whole(solid[bottom + 1]) && width > SLAB_MIN && depth > SLAB_MIN) found.push({ box, area: width * depth });
        from = to;
      }
    }
  }
  return found.sort((a, b) => b.area - a.area).slice(0, SLAB_MOST).map(({ box }) => box);
}

/** The floor of a storey as one: its rooms and the walls between them, without stairwells and hatches. */
function storeyFloor(floor: Floor, meshes: readonly THREE.Mesh[]): Occluder[] {
  const point = new THREE.Vector3();
  const areas = meshes.flatMap((mesh) => {
    if (!(mesh.geometry instanceof THREE.ShapeGeometry)) return [];
    const shape = mesh.geometry.parameters.shapes;
    if (Array.isArray(shape) || shape.holes.length) return [];
    // The shape lies in x/y and was turned to the ground (see roomFloor in sceneBuilder.ts)
    return [shape.getPoints().map((p) => {
      point.set(p.x, 0, -p.y).applyMatrix4(mesh.matrixWorld);
      return { x: point.x, y: point.z };
    })];
  });
  if (areas.length < 2) return [];
  const walls = [...computeWallOutlines(floor.walls.filter((wall) => !roofWall(wall))).values()];
  for (const outline of walls) areas.push(outline.map((p) => ({ x: p.x / 100, y: p.y / 100 })));
  const y = floor.elevation / 100;
  return solidRectangles(areas).map(([x0, z0, x1, z1]) =>
    new Occluder([new THREE.Vector3(x0, y, z0), new THREE.Vector3(x0, y, z1), new THREE.Vector3(x1, y, z1), new THREE.Vector3(x1, y, z0)], true));
}

/** Half the thickness of a thick outer wall (m): inner walls are measured up to its middle. */
const WALL_SLACK = 0.3;

export class MobileVisibility {
  private patches: Occluder[] = [];
  private active: Occluder[] = [];
  private reflectedActive: Occluder[] = [];
  private reflectedEye = new THREE.Vector3();
  private targets: { mesh: THREE.Mesh; boxes: THREE.Box3[] }[] = [];
  private hidden: THREE.Mesh[] = [];
  private reflectedHidden: THREE.Mesh[] = [];
  private crop = new THREE.Matrix4();
  private frustum = new THREE.Frustum();
  private matrix = new THREE.Matrix4();

  collect(content: THREE.Object3D, floors: readonly Floor[], ground?: THREE.Object3D) {
    this.clear();
    ground?.updateWorldMatrix(true, true);
    for (const tile of ground?.children ?? []) {
      if (!(tile instanceof THREE.Mesh) || !tile.geometry.boundingBox) continue;
      this.targets.push({ mesh: tile, boxes: [tile.geometry.boundingBox.clone().applyMatrix4(tile.matrixWorld)] });
    }
    this.patches = floors.flatMap(wallBlockers);
    content.updateWorldMatrix(true, true);
    const roomFloors = new Map<number, THREE.Mesh[]>();
    content.traverseVisible((mesh) => {
      if (!(mesh instanceof THREE.Mesh)) return;
      if (mesh instanceof THREE.InstancedMesh && mesh.name.startsWith('furniture:') && mesh.parent?.name === 'furniture') {
        // One box per piece: three trees around the house are seldom in sight together
        const { geometry } = mesh;
        if (!geometry.boundingBox) geometry.computeBoundingBox();
        if (mesh.count && !geometry.boundingBox!.isEmpty()) {
          const boxes = Array.from({ length: mesh.count }, (_, i) => {
            mesh.getMatrixAt(i, this.matrix);
            return geometry.boundingBox!.clone().applyMatrix4(this.matrix.premultiply(mesh.matrixWorld));
          });
          this.targets.push({ mesh, boxes });
        }
      } else if (mesh.name.startsWith('room-floor:') || mesh.name.startsWith('room-ceiling:')) {
        const isFloor = mesh.name.startsWith('room-floor:');
        const patch = slab(mesh, isFloor);
        if (patch) this.patches.push(patch);
        if (isFloor) {
          const level = Math.round(mesh.getWorldPosition(new THREE.Vector3()).y * 10);
          roomFloors.set(level, [...(roomFloors.get(level) ?? []), mesh]);
        }
      }
    });
    for (const floor of floors) {
      // Below the ground floor there is nothing to hide
      if (floor.elevation > 0) this.patches.push(...storeyFloor(floor, roomFloors.get(Math.round(floor.elevation / 10)) ?? []));
    }
  }

  /** Whether a wall or floor hid the box in the last picture. */
  hides(box: THREE.Box3): boolean {
    return this.active.some((patch) => patch.covers(box));
  }

  clear() {
    this.restore();
    this.patches.length = this.active.length = this.reflectedActive.length = this.targets.length = 0;
  }
  private restore() {
    for (const mesh of this.hidden) mesh.visible = true;
    this.hidden.length = 0;
  }

  /** Grass patches are replaced as the player walks. Read the current
   * children directly so that recycling a patch cannot leave stale boxes. */
  private filter(garden: THREE.Group | undefined, reflected: boolean) {
    const patches = reflected ? this.reflectedActive : this.active;
    const seen = (box: THREE.Box3) => this.frustum.intersectsBox(box) && !patches.some((patch) => patch.covers(box));
    const hide = (mesh: THREE.Mesh, boxes: readonly THREE.Box3[]) => {
      if (!mesh.visible || boxes.some(seen)) return;
      (reflected ? this.reflectedHidden : this.hidden).push(mesh);
      mesh.visible = false;
    };
    for (const { mesh, boxes } of this.targets) hide(mesh, boxes);
    if (garden) for (const mesh of garden.children) {
      if (mesh instanceof THREE.InstancedMesh && mesh.name === 'garden-turf' && mesh.boundingBox) hide(mesh, [mesh.boundingBox]);
    }
  }

  /** The mirrored eye looks through its own wall and whatever is behind that one: only walls on the
   * visible side of the glass hide something. The near plane of a reflection is the glass itself. */
  private selectReflected(view: THREE.Camera) {
    const glass = this.frustum.planes[5]!;
    this.reflectedEye.setFromMatrixPosition(view.matrixWorld);
    this.reflectedActive.length = 0;
    for (const patch of this.patches) {
      if (patch.isInFront(glass, WALL_SLACK) && patch.prepare(this.reflectedEye, 0)) this.reflectedActive.push(patch);
    }
  }

  private restoreReflection() {
    for (const mesh of this.reflectedHidden) mesh.visible = true;
    this.reflectedHidden.length = 0;
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, draw: () => void, garden?: THREE.Group) {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.active.length = 0;
    for (const patch of this.patches) if (patch.prepare(camera.position, camera.near)) this.active.push(patch);
    this.filter(garden, false);
    // Each reflection has its own camera and scissor rectangle. Clip its
    // geometry to the same rectangle before Three builds the nested draw
    // list, then restore the main view for the ambient occlusion pass.
    const before = scene.onBeforeRender, after = scene.onAfterRender;
    scene.onBeforeRender = (...args) => {
      const view = args[2];
      if (view !== camera) {
        for (const mesh of this.hidden) mesh.visible = true;
        const target = args[0].getRenderTarget();
        if (target) {
          this.matrix.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse);
          if (target.scissorTest) {
            const {x, y, z: w, w: h} = target.scissor;
            const sx = target.width / w, sy = target.height / h;
            this.crop.makeScale(sx, sy, 1).setPosition(sx - 1 - 2 * x / w, sy - 1 - 2 * y / h, 0);
            this.matrix.premultiply(this.crop);
          }
          this.frustum.setFromProjectionMatrix(this.matrix);
          this.selectReflected(view);
          this.filter(garden, true);
        }
      }
      before.apply(scene, args);
    };
    scene.onAfterRender = (...args) => {
      if (args[2] !== camera) {
        this.restoreReflection();
        for (const mesh of this.hidden) mesh.visible = false;
      }
      after.apply(scene, args);
    };
    try {
      draw();
    } finally {
      scene.onBeforeRender = before;
      scene.onAfterRender = after;
      this.restoreReflection();
      this.restore();
    }
  }
}
