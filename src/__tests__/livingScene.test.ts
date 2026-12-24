import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { C } from '../catalog/parts';
import { createPlacedObject } from '../catalog/placement';
import { buildExportScene } from '../io/modelExport';
import { createEmptyProject } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { createSiteArea } from '../model/projectCommands';
import type { Floor, Project, Vec2 } from '../model/types';
import { FurnitureLibrary, SOLID_STAND_IN } from '../viewer3d/furniture';
import { LIVE, LiveScenery } from '../viewer3d/liveScenery';
import { buildPond, isPool, softShore } from '../viewer3d/pond';
import { RoomLight, bakeLight } from '../viewer3d/roomLight';
import { sceneGround } from '../viewer3d/terrainScene';
import { waterGeometry, waterMaterial } from '../viewer3d/water';
import { pointInPolygon, polygonArea } from '../utils/geometry';

const p = (x: number, y: number): Vec2 => ({ x, y });
const build = (id: string) =>
  new FurnitureLibrary().build([createPlacedObject(findCatalogItem(id), p(0, 0))], new Set()).children as THREE.InstancedMesh[];

describe('sun lounger', () => {
  const { parts, height } = findCatalogItem('lounger');
  const cushions = parts.filter((part) => part.color === '#d9cfbf');
  const pillow = parts.find((part) => part.color === C.pillow)!;
  /** Corners of a part seen from the side: along the lounger and up. */
  const side = ({ y, z, d, h, pitch = 0 }: (typeof parts)[number]) => {
    const a = (pitch * Math.PI) / 180;
    return [[-d / 2, -h / 2], [d / 2, -h / 2], [d / 2, h / 2], [-d / 2, h / 2]].map(([u, v]) =>
      p(y + u! * Math.cos(a) - v! * Math.sin(a), z + h / 2 + u! * Math.sin(a) + v! * Math.cos(a)));
  };

  it('has a cushion without a gap where the back begins, and a pillow that lies on it', () => {
    expect(cushions).toHaveLength(2);
    const [seat, back] = cushions as [(typeof parts)[number], (typeof parts)[number]];
    const seatEnd = seat.y - seat.d / 2, backEnd = Math.max(...side(back).map(({ x }) => x));
    expect(Math.abs(seatEnd - backEnd)).toBeLessThan(5);
    // The same tilt, and just as far above the cushion as both are thick
    expect(pillow.pitch).toBe(back.pitch);
    const a = ((90 - back.pitch!) * Math.PI) / 180;
    const off = (part: typeof pillow) => part.y * Math.sin(a) + (part.z + part.h / 2) * Math.cos(a);
    expect(off(pillow) - off(back)).toBeLessThanOrEqual((pillow.d + back.d) / 2);
    expect(off(pillow) - off(back)).toBeGreaterThan(back.d / 2);
  });

  it('stands on the ground and stays within its size', () => {
    const corners = parts.flatMap(side);
    expect(Math.min(...parts.map((part) => (part.pitch ? Infinity : part.z)))).toBeCloseTo(0, 5);
    expect(Math.max(...corners.map(({ y }) => y))).toBeLessThanOrEqual(height + 0.05);
  });
});

describe('fire', () => {
  it.each(['fire-bowl', 'fireplace-stove'])('burns in %s as moving flames over glowing wood', (id) => {
    const meshes = build(id);
    const flames = meshes.find((mesh) => (mesh.material as THREE.Material).name === 'flames')!;
    const embers = meshes.find((mesh) => (mesh.material as THREE.Material).name === 'embers')!;
    for (const mesh of [flames, embers]) {
      expect(mesh.userData[LIVE]).toBeGreaterThan(5);
      // Moving parts must never have a shadow drawn again
      expect(mesh.castShadow).toBe(false);
    }
    // The sheets turn to the eye: they need room on every side, or they vanish at the edge of the picture
    const { min, max } = flames.geometry.boundingBox!;
    const reach = Math.max(...Array.from({ length: flames.geometry.getAttribute('tongue').count }, (_, i) => flames.geometry.getAttribute('tongue').getX(i))) / 2;
    expect(max.x - min.x).toBeGreaterThanOrEqual(2 * reach - 1e-4);
    expect(max.z - min.z).toBeGreaterThanOrEqual(2 * reach - 1e-4);
  });

  it('throws sparks in the open, but not behind the glass of a stove', () => {
    const sparks = (id: string) => {
      const tongue = build(id).find((mesh) => (mesh.material as THREE.Material).name === 'flames')!.geometry.getAttribute('tongue');
      return Array.from({ length: tongue.count }, (_, i) => tongue.getW(i)).some((kind) => kind > 0);
    };
    expect(sparks('fire-bowl')).toBe(true);
    expect(sparks('fireplace-stove')).toBe(false);
  });

  it('keeps a plain shape for exported models', () => {
    const project = createEmptyProject();
    const floor = project.floors[0]!;
    const withFire: Project = { ...project, floors: [{ ...floor, objects: [createPlacedObject(findCatalogItem('fire-bowl'), p(0, 0))] }] };
    const solid = build('fire-bowl').find((mesh) => mesh.userData[SOLID_STAND_IN]);
    expect(solid).toBeDefined();
    const { scene, dispose } = buildExportScene(withFire, { garden: true, roof: true } as never);
    const materials: THREE.Material[] = [];
    scene.traverse((object) => {
      if (object instanceof THREE.Mesh) materials.push(...[object.material as THREE.Material].flat());
    });
    expect(materials.some((material) => material instanceof THREE.MeshStandardMaterial && material.userData.glow)).toBe(true);
    expect(materials.some((material) => material instanceof THREE.ShaderMaterial)).toBe(false);
    dispose();
  });
});

describe('moving scenery', () => {
  const scene = () => {
    const root = new THREE.Group();
    const material = waterMaterial();
    const near = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    near.userData[LIVE] = 10;
    near.position.z = -5;
    root.add(near);
    const scenery = new LiveScenery();
    scenery.collect(root);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
    camera.updateMatrixWorld();
    return { scenery, camera, near, material };
  };

  it('only counts what is near, in the picture and not behind a wall', () => {
    const { scenery, camera, near } = scene();
    expect(scenery.inSight(camera)).toEqual([near]);
    expect(scenery.inSight(camera, () => true)).toEqual([]);
    camera.rotation.y = Math.PI;
    camera.updateMatrixWorld();
    expect(scenery.inSight(camera)).toEqual([]);
    camera.rotation.y = 0;
    camera.position.z = 20;
    camera.updateMatrixWorld();
    expect(scenery.inSight(camera)).toEqual([]);
  });

  it('passes one time on to all of it', () => {
    const { scenery, material } = scene();
    scenery.advance(4200);
    expect((material.userData.clock as { value: number }).value).toBeCloseTo(4.2);
  });

  it('asks for 30 pictures a second, and for fewer where each one takes long', () => {
    const pictures = (frame: (drawn: boolean) => number) => {
      const scenery = new LiveScenery();
      let time = 0, drawn = false, count = 0;
      while (time < 4000) {
        time += frame(drawn);
        drawn = scenery.due(time);
        if (drawn) count++;
      }
      return count / 4;
    };
    expect(pictures(() => 1000 / 60)).toBeCloseTo(30, 0);
    // Each picture takes a tenth of a second: at least half of the time stays free for the first step
    expect(pictures((drawn) => (drawn ? 100 : 1000 / 60))).toBeLessThan(6);
  });
});

describe('ponds and pools', () => {
  const pond = [p(900, -620), p(1080, -680), p(1260, -620), p(1300, -470), p(1150, -380), p(950, -420)];
  const pool = [p(0, 0), p(500, 0), p(500, 300), p(0, 300)];

  it('tells a pool from a pond, also turned in the plan', () => {
    expect(isPool(pool)).toBe(true);
    const turn = ({ x, y }: Vec2) => p(x * 0.8 - y * 0.6, x * 0.6 + y * 0.8);
    expect(isPool(pool.map(turn))).toBe(true);
    expect(isPool(pond)).toBe(false);
  });

  it('gives a pond a rounded shore inside the drawn outline', () => {
    const shore = softShore(pond);
    expect(shore.length).toBeGreaterThan(40);
    const middle = p(1110, -530);
    for (const point of shore) expect(pointInPolygon(p(point.x + (middle.x - point.x) * 0.01, point.y + (middle.y - point.y) * 0.01), pond)).toBe(true);
    // No corner is left: each step turns by a few degrees only
    shore.forEach((b, i) => {
      const a = shore[(i + shore.length - 1) % shore.length]!, c = shore[(i + 1) % shore.length]!;
      const angle = Math.atan2((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y));
      expect(Math.abs(angle)).toBeLessThan(0.35);
    });
    expect(polygonArea(shore)).toBeGreaterThan(polygonArea(pond) * 0.8);
  });

  it.each([['a pool', pool], ['an L-shaped pool', [p(0, 0), p(600, 0), p(600, 200), p(300, 200), p(300, 500), p(0, 500)]], ['a pond', softShore(pond)]])(
    'covers %s without holes and knows the way to the shore', (_name, outline) => {
      const geometry = waterGeometry(outline, false, () => 0);
      const position = geometry.getAttribute('position'), basin = geometry.getAttribute('basin');
      let area = 0, deepest = 0;
      const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      for (let i = 0; i < position.count; i += 3) {
        a.fromBufferAttribute(position, i); b.fromBufferAttribute(position, i + 1); c.fromBufferAttribute(position, i + 2);
        const up = b.sub(a).cross(c.sub(a)).y / 2;
        // All triangles look up, or they would be missing from above
        expect(up).toBeGreaterThan(-1e-9);
        area += up;
      }
      for (let i = 0; i < basin.count; i++) deepest = Math.max(deepest, basin.getX(i));
      expect(area * 10_000).toBeCloseTo(polygonArea(outline), -2);
      expect(deepest).toBeGreaterThan(0.9);
    });

  it('keeps the water level in a sloping garden and digs the ground around it', () => {
    const sample = createSampleProject();
    const water = sample.site.areas.find((area) => area.kind === 'water')!;
    const ground = sceneGround(sample)!;
    const heights = water.polygon.map((point) => ground.heightAt(point));
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.5);
    // Further away the slope is as drawn
    expect(ground.heightAt(p(1100, -90))).toBeCloseTo(ground.surface.heightAt(p(1100, -90)), 3);
    expect(sceneGround({ ...sample, site: { ...sample.site, areas: [] } })!.heightAt(water.polygon[1]!)).toBeGreaterThan(heights[1]! + 5);
    const { water: surface, shore } = buildPond(water.polygon, (point) => ground.heightAt(point), 0.5);
    surface.computeBoundingBox();
    shore.computeBoundingBox();
    expect(surface.boundingBox!.max.y - surface.boundingBox!.min.y).toBeLessThan(0.001);
    // Stones and reeds: enough for a shore, little enough for a phone
    expect(shore.getAttribute('position').count / 3).toBeGreaterThan(1000);
    expect(shore.getAttribute('position').count / 3).toBeLessThan(40_000);
  });

  it('looks the same each time it is built', () => {
    const flat = () => 0;
    const [one, two] = [buildPond(pond, flat, 0), buildPond(pond, flat, 0)];
    expect(one.shore.getAttribute('position').array).toEqual(two.shore.getAttribute('position').array);
    expect(createSiteArea('water', pond).kind).toBe('water');
  });
});

describe('light strips as the only light', () => {
  const square = (x: number): Vec2[] => [p(x, 0), p(x + 500, 0), p(x + 500, 400), p(x, 400)];
  const base = createEmptyProject().floors[0]!;
  const wall = (id: string, start: Vec2, end: Vec2) => ({ id, start, end, thickness: 10, height: 250 });
  const cove = { color: '#ffb46b', power: 1, gap: 12, drop: 12 };
  const house = (setting: object | undefined): Floor => ({
    ...base,
    walls: [wall('a', p(0, 0), p(1020, 0)), wall('b', p(0, 400), p(1020, 400))] as never,
    rooms: [{ id: 'lit', name: 'Lit', polygon: square(0), ...(setting ? { cove: setting } : {}) }, { id: 'dark', name: 'Dark', polygon: square(520) }] as never,
    openings: [], objects: [],
  });
  const at = (field: ReturnType<typeof bakeLight>, x: number, y: number, size = 64) => {
    const u = Math.floor((x / 100 - field.area.x) * field.area.z * size), v = Math.floor((y / 100 - field.area.y) * field.area.w * size);
    return Array.from(field.strips.slice(4 * (v * size + u), 4 * (v * size + u) + 4));
  };

  it('light the whole room, up to its middle, and not the one next door', () => {
    const field = bakeLight(house(cove), 64);
    const [red, green, blue, above] = at(field, 250, 200) as [number, number, number, number];
    expect(red).toBeGreaterThan(90);
    // In their own colour, and from above
    expect(red).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(blue);
    expect(above).toBe(255);
    expect(at(field, 770, 200)).toEqual([0, 0, 0, 0]);
    expect(at(bakeLight(house(undefined), 64), 250, 200)).toEqual([0, 0, 0, 0]);
  });

  it('give less light when they are turned down', () => {
    const [bright, dim] = [1, 0.3].map((power) => at(bakeLight(house({ ...cove, power }), 64), 250, 200)[0]!);
    expect(dim).toBeLessThan(bright! * 0.75);
    expect(dim).toBeGreaterThan(20);
  });

  it('also on furniture: a strip under a bed or on a sideboard adds to the room', () => {
    const lamp = { ...createPlacedObject(findCatalogItem('sideboard'), p(250, 40)), indirect: { base: { color: '#ffffff', power: 1 } } };
    const strips = at(bakeLight({ ...house(undefined), objects: [lamp] }, 64), 250, 150);
    expect(strips[0]).toBeGreaterThan(3);
    expect(strips[3]).toBe(0);
  });

  it('reach the shader of the walls', () => {
    const light = new RoomLight();
    light.prepare([house(cove)], 64);
    const material = new THREE.MeshStandardMaterial();
    light.attach(new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), material)));
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader: '', fragmentShader: '#include <aomap_fragment>' };
    material.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain('stripLight');
    const { image } = shader.uniforms.hpField!.value as THREE.DataTexture;
    expect(image.width % 64).toBe(0);
    // Outside things that share the plan with the room below stay without
    const outside = new THREE.MeshStandardMaterial();
    outside.userData.outdoor = true;
    const before = outside.onBeforeCompile;
    light.attach(new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), outside)));
    expect(outside.onBeforeCompile).toBe(before);
    light.dispose();
  });
});
