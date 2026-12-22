import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import { clipReflection, createReflector, MirrorReflections, type MirrorSettings } from '../viewer3d/mirrors';
import { createMaterials, keepShadeBehindGlass } from '../viewer3d/materials';
import { floorWindows, sashId, WindowLeaf, WindowMotion } from '../viewer3d/windowMotion';
import { windowReflections } from '../viewer3d/windowReflections';
import { DoorStates } from '../viewer3d/walk/doors';

const settings: MirrorSettings = { width: 1920, height: 1080, count: 3, scale: 0.6, glazing: 3 };
const base = createEmptyProject().floors[0]!;

/** A room of 6 × 6 m with a window in the wall at the back and, with two walls, one in the wall on the right. */
function room(count = 1) {
  const walls = [createWall({ x: 0, y: 0 }, { x: 600, y: 0 }), createWall({ x: 600, y: 0 }, { x: 600, y: 600 })].slice(0, count);
  const openings = walls.map((wall) => createOpening('window', wall.id, 300, { width: 160, height: 130, sillHeight: 90 }));
  const scene = new THREE.Scene();
  const panes = windowReflections({ ...base, walls, openings });
  scene.add(panes);
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.04, 100);
  return { scene, panes, camera, openings };
}
const strength = (pane: THREE.Object3D) =>
  ((pane as THREE.Mesh).material as THREE.ShaderMaterial).uniforms['strength']!.value as number;

function barrier(scene: THREE.Scene, size: [number, number, number], at: [number, number, number]) {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial());
  wall.name = 'walls';
  wall.position.set(...at);
  scene.add(wall);
  return wall;
}

describe('reflections in window glass', () => {
  it('counts as a surface for the soft corner shadows, so the garden leaves no dots in the reflection', () => {
    const materials = createMaterials();
    keepShadeBehindGlass(materials, true);
    expect([materials.visitGlass.depthWrite, materials.visitFrosted.depthWrite]).toEqual([true, true]);
    // The reflection lies in front of the glass and is drawn after it
    const { panes } = room();
    expect(panes.children.every((pane) => pane.renderOrder > 0 && Math.abs(pane.position.z) > 0.005)).toBe(true);
    keepShadeBehindGlass(materials, false);
    expect(materials.visitGlass.depthWrite).toBe(false);
  });

  it('shows every window wall in view at once, besides the mirrors', () => {
    const { scene, camera } = room(2);
    const mirror = createReflector({ shape: 'rect', x: 300, y: 10, z: 155, w: 60, h: 60 });
    scene.add(mirror);
    camera.position.set(1, 1.6, 5);
    camera.lookAt(5, 1.5, 1);
    const mirrors = new MirrorReflections();
    mirrors.collect(scene);
    mirrors.update(camera, { ...settings, count: 1 });
    expect(mirrors.active.filter((r) => r.userData.glazing)).toHaveLength(2);
    expect(mirrors.active).toContain(mirror);
    mirrors.update(camera, { ...settings, glazing: 1 });
    expect(mirrors.active.filter((r) => r.userData.glazing)).toHaveLength(1);
    mirrors.release(scene);
  });

  it('is there as soon as a corner of the glass can be seen, not only its middle', () => {
    const { scene, camera } = room();
    camera.position.set(3, 1.6, 5);
    camera.lookAt(3, 1.5, 0);
    // Covers the glass up to 20 cm beyond its middle
    barrier(scene, [4, 4, 0.1], [1.2, 1.5, 0.5]);
    const mirrors = new MirrorReflections();
    mirrors.collect(scene);
    mirrors.update(camera, settings);
    expect(mirrors.active).toHaveLength(1);
    mirrors.release(scene);
  });

  it('skips glass of which only a sliver is in the picture', () => {
    const { scene, camera } = room();
    const mirrors = new MirrorReflections();
    mirrors.collect(scene);
    camera.position.set(3, 1.6, 3);
    let sliver = 0;
    // Turn away until the last bit of the window leaves the picture
    for (let angle = 0; angle < Math.PI; angle += 0.004) {
      camera.rotation.y = angle;
      mirrors.update(camera, settings);
      const target = mirrors.active[0]?.getRenderTarget();
      if (target) sliver = target.scissor.z;
    }
    expect(sliver).toBeGreaterThan(8);
    expect(sliver).toBeLessThan(60);
    mirrors.release(scene);
  });

  it('leaves out appliances that are only a few pixels large', () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.04, 100);
    const oven = createReflector({ shape: 'rect', x: 0, y: 0, z: 0, w: 60, h: 45 });
    oven.userData.appliance = true;
    scene.add(oven);
    const mirrors = new MirrorReflections();
    mirrors.collect(scene);
    const at = (z: number) => {
      camera.position.set(0, 0, z);
      mirrors.update(camera, { ...settings, appliances: true });
      return mirrors.active.length;
    };
    expect([at(2), at(8)]).toEqual([1, 0]);
    mirrors.release(scene);
  });

  it('is as fine as the picture', () => {
    const { scene, camera } = room();
    camera.position.set(3, 1.6, 4);
    camera.lookAt(3, 1.5, 0);
    const mirrors = new MirrorReflections();
    mirrors.collect(scene);
    mirrors.update(camera, { ...settings, glazingScale: 1 });
    expect(mirrors.active[0]!.getRenderTarget().width).toBe(1920);
    mirrors.release(scene);
  });

  it('fades in where it appears in the middle of the view, but is complete when the head turns to it', () => {
    const { scene, camera } = room();
    const mirrors = new MirrorReflections();
    const wall = barrier(scene, [6, 4, 0.1], [3, 1.5, 0.5]);
    const step = () => mirrors.update(camera, { ...settings, elapsed: 0.05 });
    camera.position.set(3, 1.6, 4);
    camera.lookAt(3, 1.5, 0);
    mirrors.collect(scene);
    step();
    expect(mirrors.active).toHaveLength(0);
    wall.position.x = 30;
    step();
    const pane = mirrors.active[0]!;
    expect(strength(pane)).toBeGreaterThan(0);
    expect(strength(pane)).toBeLessThan(0.5);
    expect(mirrors.fading).toBe(true);
    for (let i = 0; i < 12; i++) step();
    expect(strength(pane)).toBe(1);
    expect(mirrors.fading).toBe(false);
    // Look away and back: it comes in from the edge of the picture
    camera.lookAt(3, 1.5, 9);
    step();
    expect(mirrors.active).toHaveLength(0);
    camera.lookAt(3, 1.5, 0);
    step();
    expect(strength(mirrors.active[0]!)).toBe(1);
    mirrors.release(scene);
  });

  it('becomes faint with the distance instead of ending at a line', () => {
    const { scene, camera } = room();
    const mirrors = new MirrorReflections();
    mirrors.collect(scene);
    const at = (z: number) => {
      camera.position.set(3, 1.6, z);
      camera.lookAt(3, 1.5, 0);
      mirrors.update(camera, settings);
      const pane = mirrors.active[0];
      return pane ? strength(pane) : 0;
    };
    expect(at(14)).toBe(1);
    expect(at(19)).toBeGreaterThan(0.05);
    expect(at(19)).toBeLessThan(0.95);
    expect(at(24)).toBe(0);
    mirrors.release(scene);
  });

  it('draws only the part of the picture with glass, even next to a long row of windows', () => {
    const wall = createWall({ x: 0, y: 0 }, { x: 1200, y: 0 });
    const openings = [150, 1000].map((x) => createOpening('window', wall.id, x, { width: 120, height: 130, sillHeight: 90 }));
    const panes = windowReflections({ ...base, walls: [wall], openings });
    const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.04, 100);
    // One window behind the shoulder, the other one ahead
    camera.position.set(4, 1.6, 1);
    camera.lookAt(10, 1.5, 0);
    camera.updateMatrixWorld();
    panes.updateMatrixWorld(true);
    const pane = panes.children[0] as ReturnType<typeof createReflector>;
    const target = pane.getRenderTarget();
    target.setSize(1600, 900);
    clipReflection(pane, new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    expect(target.scissorTest).toBe(true);
    expect(target.scissor.z * target.scissor.w).toBeLessThan(1600 * 900 * 0.2);
  });

  it('stays on an opening casement and turns with it', () => {
    const { scene, panes, camera, openings } = room();
    const id = sashId(openings[0]!.id, 'left');
    // The left half of the window: 220–300 cm, its hinge at 220 cm
    const frame = new THREE.Matrix4().makeTranslation(3, 1.55, 0);
    floorWindows.set(panes, [
      new WindowLeaf(id, 'left', frame, 0, -40, 80, 130, 4, -4, 0),
      new WindowLeaf(sashId(openings[0]!.id, 'right'), 'right', frame, 0, 40, 80, 130, 4, 4, 0),
    ]);
    const states = new DoorStates(), motion = new WindowMotion(), mirrors = new MirrorReflections();
    motion.collect(scene, states);
    mirrors.collect(scene);
    camera.position.set(3, 1.6, 3);
    camera.lookAt(3, 1.5, 0);
    const step = (dt: number) => {
      states.step(dt);
      motion.apply(states);
      mirrors.update(camera, { ...settings, elapsed: 0.016 });
      return mirrors.active.filter((r) => r.userData.glazing);
    };
    const closed = step(0);
    expect(closed).toHaveLength(1);
    expect(strength(closed[0]!)).toBe(1);
    states.toggle(id);
    const opening = step(0.35);
    expect(opening).toHaveLength(2);
    const swinging = opening.find((r) => r !== closed[0])!;
    // Takes over at full strength: nothing disappears in the moment the leaf starts to move
    expect(strength(swinging)).toBe(1);
    const normal = new THREE.Vector3(0, 0, 1).transformDirection(swinging.matrixWorld);
    expect(normal.z).toBeGreaterThan(0.1);
    expect(normal.z).toBeLessThan(0.98);
    // The leaf keeps its hinge at 220 cm
    const box = new THREE.Box3().setFromObject(swinging);
    expect(Math.min(Math.abs(box.min.x - 2.2), Math.abs(box.max.x - 2.2))).toBeLessThan(0.12);
    states.toggle(id);
    step(1);
    const again = step(0);
    expect(again).toEqual(closed);
    expect(strength(again[0]!)).toBe(1);
    mirrors.release(scene);
  });
});
