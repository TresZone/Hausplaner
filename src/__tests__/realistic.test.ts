import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  colorMaterialId,
  DEFAULT_MATERIALS,
  findSurfaceMaterial,
  SPECIAL_MATERIALS,
  SURFACE_MATERIALS,
} from '../catalog/materials';
import { CATALOG } from '../catalog/catalog';
import { generateTexturePixels, type TexturePattern } from '../catalog/texturePixels';
import {
  setFacadeMaterial,
  setLampBrightness,
  setRoomSurfaceMaterial,
  setRoomWallsMaterial,
  setWallSideMaterial,
  type EditorServices,
} from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { parseProject, serializeProject } from '../io/projectJson';
import { movePoints } from '../model/commands';
import { createEmptyProject, createSampleFloor } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { wallSideRooms } from '../model/surfaces';
import type { Floor } from '../model/types';
import { daylightAt, formatTime } from '../viewer3d/daylight';
import { FurnitureLibrary, lampPositions } from '../viewer3d/furniture';
import { createMaterials } from '../viewer3d/materials';
import { QUALITY_ORDER, QUALITY_PROFILES } from '../viewer3d/renderSettings';
import { buildFloor, SHADOW_HULL_LAYER, spotShadowNormalBias, spotShadowSize } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';

function sampleServices(): EditorServices {
  const project = createEmptyProject();
  const floor = createSampleFloor(project.floors[0]!);
  const withSample = { ...project, floors: [floor] };
  return { project: new ProjectStore(withSample), editor: new EditorStore(floor.id) };
}

const floorOf = (services: EditorServices): Floor => services.project.project.floors[0]!;

describe('procedural textures', () => {
  const patterns: TexturePattern[] = [
    ...new Set([...SURFACE_MATERIALS.map((m) => m.pattern), 'grass', 'roofTiles', 'woodGrain', 'fabric', 'leather', 'brushed', 'plant'] as TexturePattern[]),
  ];

  it.each(patterns)('%s has the right size and tiles without a seam', (pattern) => {
    const size = 32;
    const pixels = generateTexturePixels({ pattern, color: '#a08060', accent: '#ffffff', roughness: 0.6 }, size);
    for (const data of [pixels.color, pixels.normal, pixels.roughness]) expect(data).toHaveLength(size * size * 4);
    // The step from the last column back to the first must look like any other step between neighbors
    const lum = (x: number, y: number) => {
      const i = (y * size + x) * 4;
      return pixels.color[i]! + pixels.color[i + 1]! + pixels.color[i + 2]!;
    };
    // Mean step across each column boundary; joints (tiles, bricks) make some boundaries larger
    const step = (a: number, b: number) => {
      let sum = 0;
      for (let y = 0; y < size; y++) sum += Math.abs(lum(a, y) - lum(b, y));
      return sum / size;
    };
    const inner = Array.from({ length: size - 1 }, (_, x) => step(x, x + 1));
    expect(step(size - 1, 0)).toBeLessThanOrEqual(Math.max(...inner) + 6);
  });

  it('is deterministic', () => {
    const spec = SURFACE_MATERIALS.find((m) => m.id === 'oak-parquet')!;
    expect(generateTexturePixels(spec, 16).color).toEqual(generateTexturePixels(spec, 16).color);
  });
});

describe('furniture surfaces', () => {
  it('has no two differently colored faces or lids on the same plane (they would flicker)', () => {
    const problems: string[] = [];
    for (const item of CATALOG) {
      // Tilted or turned parts are left out: their faces are not axis-aligned
      const boxes = item.parts.filter((part) => (part.shape === 'box' || part.shape === 'cylinder') && !part.pitch && !part.rotation);
      const lo = (p: (typeof boxes)[number]) => [p.x - p.w / 2, p.y - p.d / 2, p.z];
      const hi = (p: (typeof boxes)[number]) => [p.x + p.w / 2, p.y + p.d / 2, p.z + p.h];
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]!;
          const b = boxes[j]!;
          if (a.color === b.color) continue;
          for (let axis = 0; axis < 3; axis++) {
            // Round parts only have flat lids (top and bottom)
            if (axis !== 2 && (a.shape !== 'box' || b.shape !== 'box')) continue;
            const others = [0, 1, 2].filter((k) => k !== axis);
            const overlap = others.every((k) => Math.min(hi(a)[k]!, hi(b)[k]!) - Math.max(lo(a)[k]!, lo(b)[k]!) > 0.5);
            if (!overlap) continue;
            // Visible faces: all sides and tops (bottoms rest on something)
            const faces = axis === 2 ? [[hi(a)[2]!, hi(b)[2]!]] : [[lo(a)[axis]!, lo(b)[axis]!], [hi(a)[axis]!, hi(b)[axis]!]];
            if (faces.some(([fa, fb]) => Math.abs(fa! - fb!) < 0.01)) problems.push(`${item.id} ${i}/${j}`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });
});

describe('surface materials', () => {
  it('resolves presets, free colors and unknown ids', () => {
    expect(findSurfaceMaterial('tiles-white', DEFAULT_MATERIALS.wall).id).toBe('tiles-white');
    expect(findSurfaceMaterial(undefined, DEFAULT_MATERIALS.floor).id).toBe(DEFAULT_MATERIALS.floor);
    expect(findSurfaceMaterial('does-not-exist', DEFAULT_MATERIALS.wall).id).toBe(DEFAULT_MATERIALS.wall);
    const custom = findSurfaceMaterial(colorMaterialId('#AABBCC'), DEFAULT_MATERIALS.wall);
    expect(custom.color).toBe('#aabbcc');
    expect(findSurfaceMaterial('color:nonsense', DEFAULT_MATERIALS.wall).id).toBe(DEFAULT_MATERIALS.wall);
  });

  it('finds the room on each side of a wall', () => {
    const floor = floorOf(sampleServices());
    const counts = floor.walls.map((wall) => {
      const sides = wallSideRooms(wall, floor.rooms);
      return Number(!!sides.left) + Number(!!sides.right);
    });
    // Outer walls have one room inside, inner walls a room on both sides
    expect(counts.filter((n) => n === 1).length).toBeGreaterThanOrEqual(4);
    expect(counts.filter((n) => n === 2).length).toBeGreaterThanOrEqual(2);
    expect(counts.every((n) => n >= 1)).toBe(true);
  });

  it('sets wall sides, room surfaces and facade with undo', () => {
    const services = sampleServices();
    const floor = floorOf(services);
    const wall = floor.walls[0]!;
    setWallSideMaterial(services, [wall.id], 'left', 'brick-red');
    expect(floorOf(services).walls[0]?.materialLeftId).toBe('brick-red');
    setWallSideMaterial(services, [wall.id], 'left', null);
    expect('materialLeftId' in floorOf(services).walls[0]!).toBe(false);
    services.project.undo();
    expect(floorOf(services).walls[0]?.materialLeftId).toBe('brick-red');

    const bath = floor.rooms.find((room) => room.name === 'Bad')!;
    setRoomSurfaceMaterial(services, bath.id, 'floor', 'marble');
    expect(floorOf(services).rooms.find((r) => r.id === bath.id)?.floorMaterialId).toBe('marble');

    setRoomWallsMaterial(services, bath.id, 'paint-terracotta');
    const after = floorOf(services);
    for (const w of after.walls) {
      const sides = wallSideRooms(w, after.rooms);
      if (sides.left?.id === bath.id) expect(w.materialLeftId).toBe('paint-terracotta');
      if (sides.right?.id === bath.id) expect(w.materialRightId).toBe('paint-terracotta');
    }

    setFacadeMaterial(services, 'brick-light');
    const facade = floorOf(services);
    for (const w of facade.walls) {
      const sides = wallSideRooms(w, facade.rooms);
      if (!sides.left) expect(w.materialLeftId).toBe('brick-light');
      if (!sides.right) expect(w.materialRightId).toBe('brick-light');
    }
  });

  it('keeps room materials when walls move and after saving and loading', () => {
    const services = sampleServices();
    const floor = floorOf(services);
    const bath = floor.rooms.find((room) => room.name === 'Bad')!;
    expect(bath.floorMaterialId).toBe('tiles-anthracite');
    const corner = floor.walls[0]!.start;
    services.project.execute(movePoints(floor, [{ from: corner, to: { x: corner.x, y: corner.y - 20 } }]));
    expect(floorOf(services).rooms.find((r) => r.name === 'Bad')?.floorMaterialId).toBe('tiles-anthracite');

    const loaded = parseProject(serializeProject(services.project.project)).floors[0]!;
    expect(loaded.rooms.map((r) => r.floorMaterialId)).toEqual(floorOf(services).rooms.map((r) => r.floorMaterialId));
    expect(loaded.walls.map((w) => [w.materialLeftId, w.materialRightId])).toEqual(
      floorOf(services).walls.map((w) => [w.materialLeftId, w.materialRightId]),
    );
  });
});

describe('daylight', () => {
  it('follows the sun through the day', () => {
    expect(daylightAt(13).elevation).toBeGreaterThan(daylightAt(9).elevation);
    expect(daylightAt(13).elevation).toBeGreaterThan(daylightAt(18).elevation);
    expect(daylightAt(3).dark).toBe(true);
    expect(daylightAt(23).dark).toBe(true);
    expect(daylightAt(12).dark).toBe(false);
    expect(daylightAt(12).daylight).toBeCloseTo(1, 1);
    expect(daylightAt(2).sunIntensity).toBeLessThan(0.01);
    // Morning sun in the east (+x), evening sun in the west (−x)
    expect(daylightAt(8).direction.x).toBeGreaterThan(0);
    expect(daylightAt(18).direction.x).toBeLessThan(0);
    expect(formatTime(7.25)).toBe('07:15');
  });
});

describe('realistic scene', () => {
  function context(mode: 'planning' | 'realistic', lampsOn: boolean, maxLamps = 8) {
    const textures = new TextureCache();
    const surfaces = new SurfaceMaterials(textures);
    surfaces.configure(mode, 32);
    const furniture = new FurnitureLibrary(textures);
    furniture.configure({ mode, textureSize: 32, detailed: mode === 'realistic' });
    return { materials: createMaterials(), surfaces, furniture, mode, maxLamps, lampsOn };
  }

  it('finds the light sources of lamps', () => {
    const floor = floorOf(sampleServices());
    const lamps = lampPositions(floor.objects);
    expect(lamps.length).toBeGreaterThan(0);
    for (const lamp of lamps) {
      expect(lamp.position.y).toBeGreaterThan(0);
      expect(lamp.position.y).toBeLessThan(3);
    }
  });

  it('adds lamp lights only in the realistic view when they are on', () => {
    const floor = floorOf(sampleServices());
    const lights = (group: THREE.Group) => group.children.filter((child) => child instanceof THREE.PointLight);
    expect(lights(buildFloor(floor, new Set(), context('planning', true)))).toHaveLength(0);
    expect(lights(buildFloor(floor, new Set(), context('realistic', false)))).toHaveLength(0);
    const lit = lights(buildFloor(floor, new Set(), context('realistic', true, 2)));
    expect(lit.length).toBeGreaterThan(0);
    expect(lit.length).toBeLessThanOrEqual(2);
  });

  it('uses textured materials for walls and floors in the realistic view', () => {
    const floor = floorOf(sampleServices());
    const group = buildFloor(floor, new Set(), context('realistic', false));
    const walls = group.children.find((child) => child.name === 'walls') as THREE.Mesh;
    const list = walls.material as THREE.MeshStandardMaterial[];
    expect(list.some((material) => material.map)).toBe(true);
    const roomFloors = group.children.filter((child) => child.name.startsWith('room-floor')) as THREE.Mesh[];
    expect(roomFloors).toHaveLength(4);
    expect(roomFloors.every((mesh) => (mesh.material as THREE.MeshStandardMaterial).map)).toBe(true);
    const planning = buildFloor(floor, new Set(), context('planning', false));
    const planningWalls = planning.children.find((child) => child.name === 'walls') as THREE.Mesh;
    expect((planningWalls.material as THREE.MeshStandardMaterial[]).every((material) => !material.map)).toBe(true);
  });

  it('has quality levels from low to high', () => {
    expect(QUALITY_ORDER).toEqual(['high', 'medium', 'low']);
    expect(QUALITY_PROFILES.low.ambientOcclusion).toBe(false);
    expect(QUALITY_PROFILES.high.shadowMapSize).toBeGreaterThan(QUALITY_PROFILES.low.shadowMapSize);
  });

  it('has grass and roof tiles as special materials', () => {
    expect(SPECIAL_MATERIALS.grass.pattern).toBe('grass');
    expect(SPECIAL_MATERIALS.roofTiles.pattern).toBe('roofTiles');
  });
});

describe('detailed furniture', () => {
  it('builds every catalog item with all its parts in the detailed realistic look', () => {
    const textures = new TextureCache();
    const furniture = new FurnitureLibrary(textures);
    furniture.configure({ mode: 'realistic', textureSize: 32, detailed: true });
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    try {
      const objects = CATALOG.map((item, i) => ({
        id: `o${i}`, catalogId: item.id, position: { x: i * 300, y: 0 }, rotation: 0, elevation: 0, scale: { x: 1, y: 1, z: 1 },
      }));
      furniture.build(objects as never, new Set());
    } finally {
      console.error = original;
    }
    expect(errors).toEqual([]);
  });
});

describe('lamp light', () => {
  function realisticContext() {
    const textures = new TextureCache();
    const surfaces = new SurfaceMaterials(textures);
    surfaces.configure('realistic', 32);
    const furniture = new FurnitureLibrary(textures);
    furniture.configure({ mode: 'realistic', textureSize: 32, detailed: false });
    return { materials: createMaterials(), surfaces, furniture, mode: 'realistic' as const, maxLamps: 8, lampsOn: true };
  }

  it('casts shadows from lamps so walls block their light, and glass receives them', () => {
    const floor = floorOf(sampleServices());
    const group = buildFloor(floor, new Set(), realisticContext());
    const lights = group.children.filter(
      (child): child is THREE.PointLight | THREE.SpotLight => child instanceof THREE.PointLight || child instanceof THREE.SpotLight,
    );
    expect(lights.length).toBeGreaterThan(0);
    expect(lights.every((light) => light.castShadow && light.shadow.camera.layers.isEnabled(SHADOW_HULL_LAYER))).toBe(true);
    // Pendant lamp: shade open only at the bottom, so its light is a downward cone with a soft edge
    const pendant = floor.objects.find((object) => object.catalogId === 'pendant-lamp')!;
    const pendantLight = group.getObjectByName(`lamp:${pendant.id}`);
    expect(pendantLight).toBeInstanceOf(THREE.SpotLight);
    const spot = pendantLight as THREE.SpotLight;
    expect(spot.target.position.y).toBeLessThan(spot.position.y);
    // ...with a finer shadow map than the lamps' cube maps and a normal bias that matches its texels
    expect(spot.shadow.mapSize.x).toBe(spotShadowSize(512));
    expect(spot.shadow.normalBias).toBeCloseTo(spotShadowNormalBias(55, spotShadowSize(512)), 6);
    // Walls are drawn without shadows; the closed, invisible hull casts them
    const walls = group.children.find((child) => child.name === 'walls') as THREE.Mesh;
    expect(walls.castShadow).toBe(false);
    const hull = group.children.find((child) => child.name === 'shadow-hull') as THREE.Mesh;
    expect(hull.castShadow).toBe(true);
    expect(hull.layers.isEnabled(0)).toBe(false);
    expect(hull.layers.isEnabled(SHADOW_HULL_LAYER)).toBe(true);
    hull.geometry.computeBoundingBox();
    const box = hull.geometry.boundingBox!;
    const ceiling = Math.max(...floor.walls.map((w) => w.height)) / 100;
    expect(box.min.y).toBeLessThan(-0.1); // reaches below the floor
    // ...and just above the ceiling: enough to close the seam, but not so much that it shades the wall tops
    expect(box.max.y).toBeGreaterThan(ceiling + 0.002);
    expect(box.max.y).toBeLessThan(ceiling + 0.02);
    // ...and past the outer walls' ends
    const minX = Math.min(...floor.walls.flatMap((w) => [w.start.x, w.end.x])) / 100;
    expect(box.min.x).toBeLessThan(minX - 0.1);
    const glass = group.children.filter((child) => child.name.startsWith('window-glass')) as THREE.Mesh[];
    expect(glass.every((mesh) => mesh.receiveShadow && !mesh.castShadow)).toBe(true);
    // The lamp's own shade must not block its light
    const lampMeshes = group.children.filter((child) => child.name.endsWith('lamp')) as THREE.Mesh[];
    expect(lampMeshes.every((mesh) => !mesh.castShadow)).toBe(true);
  });

  it('ceiling lamps: point light with a fine cube shadow map, an invisible cap keeps the ceiling dark', () => {
    const base = floorOf(sampleServices());
    const ceilingLamp = { ...base.objects.find((object) => object.catalogId === 'pendant-lamp')!, id: 'ceiling', catalogId: 'ceiling-lamp', elevation: 238 };
    const floor = { ...base, objects: [...base.objects, ceilingLamp] };
    const group = buildFloor(floor, new Set(), realisticContext());
    const light = group.getObjectByName('lamp:ceiling') as THREE.PointLight;
    expect(light).toBeInstanceOf(THREE.PointLight);
    const cap = group.getObjectByName('lamp-shade:ceiling') as THREE.Mesh;
    expect(cap).toBeInstanceOf(THREE.Mesh);
    expect(cap.position.distanceTo(light.position)).toBeLessThan(1e-6);
    expect(cap.castShadow).toBe(true);
    expect((cap.material as THREE.Material).side).toBe(THREE.DoubleSide);
    expect(cap.layers.isEnabled(0)).toBe(false); // invisible
    expect(cap.layers.isEnabled(SHADOW_HULL_LAYER)).toBe(false); // the sun and other lamps do not see it
    expect(light.shadow.camera.layers.test(cap.layers)).toBe(true); // its own lamp does
    const others = group.children.filter(
      (child): child is THREE.PointLight | THREE.SpotLight => (child instanceof THREE.PointLight || child instanceof THREE.SpotLight) && child !== light,
    );
    expect(others.length).toBeGreaterThan(0);
    expect(others.every((other) => !other.shadow.camera.layers.test(cap.layers))).toBe(true);
    // Floor lamps with fabric shades shine all around: no cap
    const floorLamp = floor.objects.find((object) => object.catalogId === 'floor-lamp');
    if (floorLamp) expect(group.getObjectByName(`lamp-shade:${floorLamp.id}`)).toBeUndefined();
  });

  it('scales lamp light with the brightness setting; 0 switches the lamp off', () => {
    const services = sampleServices();
    const floor = floorOf(services);
    const lamp = floor.objects.find((object) => lampPositions([object]).length > 0)!;
    const base = lampPositions([lamp])[0]!.intensity;
    setLampBrightness(services, [lamp.id], 1.5, 'drag');
    setLampBrightness(services, [lamp.id], 2, 'drag');
    const brighter = floorOf(services).objects.find((o) => o.id === lamp.id)!;
    expect(brighter.brightness).toBe(2);
    expect(lampPositions([brighter])[0]!.intensity).toBeCloseTo(base * 2);
    services.project.undo(); // one slider drag = one undo step
    expect(floorOf(services).objects.find((o) => o.id === lamp.id)!.brightness).toBeUndefined();

    setLampBrightness(services, [lamp.id], 0);
    const group = buildFloor(floorOf(services), new Set(), realisticContext());
    expect(group.children.some((child) => child.name === `lamp:${lamp.id}`)).toBe(false);

    const loaded = parseProject(serializeProject(services.project.project)).floors[0]!;
    expect(loaded.objects.find((o) => o.id === lamp.id)?.brightness).toBe(0);
  });
});
