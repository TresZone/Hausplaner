import * as THREE from 'three';
import type { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { createMaterials } from '../viewer3d/materials';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { createReflector, MirrorReflections, type MirrorSettings } from '../viewer3d/mirrors';
import { buildFloor } from '../viewer3d/sceneBuilder';
import { Sightlines } from '../viewer3d/sightlines';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { windowReflections } from '../viewer3d/windowReflections';

const settings: MirrorSettings = { width: 1600, height: 900, count: 2, scale: 1, glazing: 4, perPicture: 1 };

/** Stands in for the graphics card: notes which reflections are drawn. */
function pictures(scene: THREE.Scene, camera: THREE.PerspectiveCamera, mirrors: MirrorReflections) {
  let target: THREE.WebGLRenderTarget | null = null;
  const drawn: THREE.WebGLRenderTarget[] = [];
  const renderer = {
    xr: { enabled: false }, shadowMap: { autoUpdate: false }, autoClear: true,
    state: { buffers: { depth: { setMask: () => undefined } }, viewport: () => undefined },
    getRenderTarget: () => target,
    setRenderTarget: (next: THREE.WebGLRenderTarget | null) => { target = next; },
    render: () => { if (target) drawn.push(target); },
  } as unknown as THREE.WebGLRenderer;
  /** Draws one picture and returns the reflections drawn for it. */
  return (options: Partial<MirrorSettings> = {}): Reflector[] => {
    drawn.length = 0;
    mirrors.update(camera, { ...settings, ...options });
    const active = mirrors.active;
    for (const r of active) r.onBeforeRender(renderer, scene, camera, r.geometry, r.material as THREE.Material, null!);
    return active.filter((r) => drawn.includes(r.getRenderTarget()));
  };
}

/** A room of 6 × 6 m with a window in two walls and a mirror. */
function room(withMirror: boolean) {
  const walls = [createWall({ x: 0, y: 0 }, { x: 600, y: 0 }), createWall({ x: 600, y: 0 }, { x: 600, y: 600 })];
  const openings = walls.map((wall) => createOpening('window', wall.id, 300, { width: 160, height: 130, sillHeight: 90 }));
  const scene = new THREE.Scene();
  scene.add(windowReflections({ ...createEmptyProject().floors[0]!, walls, openings }));
  const mirror = createReflector({ shape: 'rect', x: 300, y: 10, z: 155, w: 60, h: 60 });
  if (withMirror) scene.add(mirror);
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.04, 100);
  camera.position.set(1, 1.6, 5);
  camera.lookAt(5, 1.5, 1);
  const mirrors = new MirrorReflections();
  mirrors.collect(scene);
  return { scene, camera, mirrors, mirror, picture: pictures(scene, camera, mirrors) };
}

describe('reflections take turns', () => {
  it('draws one per picture while walking, each of them again and again', () => {
    const { camera, mirrors, picture } = room(true);
    const counts = new Map<Reflector, number>();
    for (let i = 0; i < 3; i++) picture();
    expect(mirrors.active).toHaveLength(3);
    for (let i = 0; i < 30; i++) {
      camera.position.x += 0.01;
      const drawn = picture();
      expect(drawn).toHaveLength(1);
      counts.set(drawn[0]!, (counts.get(drawn[0]!) ?? 0) + 1);
    }
    expect([...counts.values()]).toEqual([10, 10, 10]);
  });

  it('shows no window reflection before it was drawn once', () => {
    const { mirrors, picture } = room(false);
    const drawn = picture();
    expect(drawn).toHaveLength(1);
    expect(mirrors.active).toEqual(drawn);
    expect(mirrors.pending).toBe(true);
    picture();
    expect(mirrors.active).toHaveLength(2);
  });

  it('asks for pictures until all of them show what is there now, then rests', () => {
    const { mirrors, camera, picture } = room(true);
    const settle = () => {
      let count = 1;
      picture();
      while (mirrors.pending && count < 20) { picture(); count++; }
      return count;
    };
    settle();
    expect(mirrors.pending).toBe(false);
    camera.position.x += 0.01;
    expect(settle()).toBe(3);
    // A door moved: the eye rests, but everything has to be drawn again
    mirrors.invalidate();
    expect(settle()).toBe(3);
    picture();
    expect(mirrors.pending).toBe(false);
  });

  it('never leaves an empty strip in a real mirror when the head turns', () => {
    const { camera, mirror, picture } = room(true);
    const matrix = (mirror.material as THREE.ShaderMaterial).uniforms['textureMatrix']!.value as THREE.Matrix4;
    const point = new THREE.Vector4(), seen = new THREE.Vector3();
    let area = new THREE.Vector4();
    let skipped = 0;
    // Until the mirror has left the picture on one side and come back
    for (let i = 0; i < 164; i++) {
      if (i >= 4) camera.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), i < 84 ? 0.02 : -0.02);
      const drawn = picture();
      if (!mirror.visible) continue;
      if (!drawn.includes(mirror)) skipped++;
      const { scissor, scissorTest, width, height } = mirror.getRenderTarget();
      if (drawn.includes(mirror)) area = scissorTest ? scissor.clone() : new THREE.Vector4(0, 0, width, height);
      for (let x = -0.3; x <= 0.3; x += 0.05) {
        seen.set(x, 0, 0).applyMatrix4(mirror.matrixWorld).project(camera);
        if (Math.abs(seen.x) > 1 || Math.abs(seen.y) > 1) continue;
        point.set(x, 0, 0, 1).applyMatrix4(matrix);
        const px = (point.x / point.w) * width;
        expect(px).toBeGreaterThanOrEqual(area.x - 2);
        expect(px).toBeLessThanOrEqual(area.x + area.z + 2);
      }
    }
    // Turning alone does not cost a drawing per picture
    expect(skipped).toBeGreaterThan(20);
  });

  it('keeps the picture on the glass while the resolution changes, until its turn', () => {
    const { mirrors, camera, picture } = room(false);
    for (let i = 0; i < 4; i++) picture();
    camera.position.x += 0.01;
    picture({ width: 1200, height: 675 });
    expect(mirrors.active).toHaveLength(2);
    expect(mirrors.active.map((r) => r.getRenderTarget().width).sort()).toEqual([1200, 1600]);
  });

  it('photos draw all of them at once', () => {
    const { picture } = room(true);
    expect(picture({ perPicture: undefined })).toHaveLength(3);
    expect(picture({ perPicture: undefined })).toHaveLength(3);
  });
});

describe('sight lines through the sample house', () => {
  it('find the same walls and ceilings as testing every triangle', () => {
    const textures = new TextureCache(), furniture = new FurnitureLibrary(textures), surfaces = new SurfaceMaterials(textures);
    const house = new THREE.Group();
    for (const floor of createSampleProject().floors) {
      const group = buildFloor(floor, new Set(), { materials: createMaterials(), surfaces, furniture, mode: 'planning', maxLamps: 0, lampsOn: false });
      group.position.y = floor.elevation / 100;
      house.add(group);
    }
    const sight = new Sightlines();
    sight.collect(house);
    const barriers: THREE.Object3D[] = [];
    house.traverse((object) => { if (/^(walls$|room-(ceiling|floor):)/.test(object.name)) barriers.push(object); });
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const spot = () => new THREE.Vector3(random() * 24 - 4, random() * 6 - 1, random() * 14 - 2);
    const ray = new THREE.Raycaster();
    let free = 0;
    for (let i = 0; i < 400; i++) {
      const from = spot(), to = spot();
      ray.set(from, to.clone().sub(from).normalize());
      ray.far = from.distanceTo(to) - 0.04;
      const expected = ray.intersectObjects(barriers, false).length === 0;
      if (expected) free++;
      expect(sight.isFree(from, to)).toBe(expected);
    }
    expect(free).toBeGreaterThan(20);
    expect(free).toBeLessThan(380);
  });
});
