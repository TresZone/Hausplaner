import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { MAX_SOLID_TRIANGLES, SolidFirstRenderPass, SolidSurfaces, isSolid } from '../viewer3d/solidFirst';
import { DesktopResolution } from '../viewer3d/visitPreparation';

/** Turns the head once per frame for `frames` frames of `ms` each. */
function turn(resolution: DesktopResolution, eye: THREE.Camera, clock: { now: number }, frames: number, ms: number) {
  for (let i = 0; i < frames; i++) {
    clock.now += ms;
    eye.rotation.y += 0.01;
    eye.updateMatrix();
    resolution.update(eye, clock.now);
  }
}

describe('resolution on a PC while moving', () => {
  it('stays sharp on a fast PC', () => {
    const resolution = new DesktopResolution(), eye = new THREE.PerspectiveCamera(), clock = { now: 0 };
    turn(resolution, eye, clock, 300, 16.7);
    expect(resolution.current).toEqual({ picture: 1, occlusion: 1 });
    expect(resolution.exhausted).toBe(false);
  });

  it('saves pixels only while moving on a slow PC and is sharp again at rest', () => {
    const resolution = new DesktopResolution(), eye = new THREE.PerspectiveCamera(), clock = { now: 0 };
    turn(resolution, eye, clock, 12, 45);
    expect(resolution.current.occlusion).toBeLessThan(1);
    turn(resolution, eye, clock, 80, 45);
    expect(resolution.current.picture).toBeLessThan(0.7);
    expect(resolution.exhausted).toBe(true);
    expect(resolution.update(eye, clock.now + 60)).toBe(false);
    expect(resolution.update(eye, clock.now + 200)).toBe(true);
    expect(resolution.current).toEqual({ picture: 1, occlusion: 1 });
    // The next step starts light at once instead of stuttering first
    clock.now += 2000;
    turn(resolution, eye, clock, 1, 0);
    expect(resolution.current.picture).toBeLessThan(0.7);
  });

  it('tries more pixels again after a while, but does not swing back and forth', () => {
    const resolution = new DesktopResolution(), eye = new THREE.PerspectiveCamera(), clock = { now: 0 };
    turn(resolution, eye, clock, 100, 45);
    let changes = 0, before = resolution.current;
    // Fast with few pixels, slow with many: the typical weak graphics chip
    for (let i = 0; i < 3000; i++) {
      turn(resolution, eye, clock, 1, resolution.current.picture > 0.75 ? 34 : 12);
      if (resolution.current !== before) changes++;
      before = resolution.current;
    }
    expect(changes).toBeGreaterThan(1);
    expect(changes).toBeLessThan(16);
    expect(resolution.current.picture).toBeGreaterThan(0.65);
  });

  it('starts over after a change of the settings', () => {
    const resolution = new DesktopResolution(), eye = new THREE.PerspectiveCamera(), clock = { now: 0 };
    turn(resolution, eye, clock, 100, 45);
    resolution.reset();
    expect(resolution.current.picture).toBe(1);
    expect(resolution.moving).toBe(false);
  });
});

describe('solid surfaces first', () => {
  const wall = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());

  it('takes plain opaque surfaces only', () => {
    expect(isSolid(wall())).toBe(true);
    const changes: ((m: THREE.MeshStandardMaterial) => void)[] = [
      (m) => (m.transparent = true),
      (m) => (m.alphaTest = 0.5),
      (m) => (m.side = THREE.DoubleSide),
      (m) => (m.depthWrite = false),
      (m) => (m.polygonOffset = true),
      (m) => (m.userData.coverRange = {}),
    ];
    for (const change of changes) {
      const mesh = wall();
      change(mesh.material);
      expect(isSolid(mesh)).toBe(false);
    }
    const other = wall();
    other.layers.set(3);
    expect(isSolid(other)).toBe(false);
    const many = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), MAX_SOLID_TRIANGLES);
    expect(isSolid(many)).toBe(false);
  });

  it('follows the position, the instances and the visibility of the originals and forgets a replaced house', () => {
    const house = new THREE.Group(), door = wall(), chairs = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial(), 3);
    house.add(door, chairs, new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
    const solids = new SolidSurfaces();
    solids.collect(house);
    expect(solids.count).toBe(2);
    door.position.x = 4;
    door.visible = false;
    house.updateMatrixWorld();
    solids.sync();
    const [first, second] = solids.scene.children as [THREE.Mesh, THREE.InstancedMesh];
    expect(first.matrixWorld.elements[12]).toBe(4);
    expect(first.visible).toBe(false);
    expect(first.geometry).toBe(door.geometry);
    expect(second.instanceMatrix).toBe(chairs.instanceMatrix);
    solids.collect(new THREE.Group());
    expect(solids.count).toBe(0);
    solids.dispose();
  });

  it('draws the depth before the picture and leaves the renderer as it was', () => {
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), house = new THREE.Group();
    house.add(wall());
    const pass = new SolidFirstRenderPass(scene, camera), solids = new SolidSurfaces();
    const drawn: unknown[] = [];
    const renderer = { autoClear: true, clear: vi.fn(), setRenderTarget: vi.fn(), render: (what: unknown) => drawn.push(what) };
    const render = () => pass.render(renderer as never, null as never, null as never);
    render();
    solids.collect(house);
    pass.solids = solids;
    render();
    expect(drawn).toEqual([scene, solids.scene, scene]);
    expect(renderer.autoClear).toBe(true);
    expect(renderer.clear).toHaveBeenCalledTimes(2);
  });
});
