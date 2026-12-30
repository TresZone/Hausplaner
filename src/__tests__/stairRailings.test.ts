import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { createPlacedObject } from '../catalog/placement';
import { setStairRailing, type EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { parseProject, serializeProject } from '../io/projectJson';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import { floorsBottomUp, HANDRAIL_HEIGHT, stairRailings, stairSideRailings, stairwellRailings, stepTopAt } from '../model/stairs';
import { MODEL_VERSION, STAIR_RAILING_STYLES, type Floor, type Project, type StairRailingStyle } from '../model/types';
import { createMaterials } from '../viewer3d/materials';
import { buildRailings, GLASS_STAIR_DROP, railingRuns, sloped } from '../viewer3d/railings';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { buildFloor } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { buildWorld, moveWithCollisions, stairSideObstacles } from '../viewer3d/walk/physics';

const STAIR_IDS = ['stair-straight', 'stair-l-left', 'stair-l-right', 'stair-spiral'];

/** The sample house with the railing style of its stair changed. */
function sampleWithRailing(style: StairRailingStyle): Project {
  const project = createSampleProject();
  const [, ground] = floorsBottomUp(project);
  const floors = project.floors.map((floor) =>
    floor.id !== ground!.id
      ? floor
      : {
          ...floor,
          objects: floor.objects.map((object) =>
            findCatalogItem(object.catalogId).stair ? { ...object, railing: style === 'none' ? undefined : style } : object,
          ),
        },
  );
  return { ...project, floors };
}

/** A single stair standing free in an empty floor. */
function freeStair(catalogId: string, style: StairRailingStyle): Floor {
  const project = createSampleProject();
  const [, ground] = floorsBottomUp(project);
  const stair = { ...createPlacedObject(findCatalogItem(catalogId), { x: 0, y: 0 }), railing: style === 'none' ? undefined : style };
  return { ...ground!, walls: [], openings: [], rooms: [], objects: [stair] };
}

function sampleServices(project: Project): EditorServices {
  const [, ground] = floorsBottomUp(project);
  return { project: new ProjectStore(project), editor: new EditorStore(ground!.id) };
}

const context = () => ({
  materials: createMaterials(),
  surfaces: new SurfaceMaterials(new TextureCache(() => undefined)),
  furniture: new FurnitureLibrary(),
  mode: 'planning' as const,
  maxLamps: 0,
  lampsOn: false,
});

describe('stair railings', () => {
  it('every stair has railing lines that rise with its steps', () => {
    for (const id of STAIR_IDS) {
      const item = findCatalogItem(id);
      expect(item.stair!.railingSides.length).toBeGreaterThan(0);
      for (const side of item.stair!.railingSides) {
        expect(side.length).toBeGreaterThanOrEqual(2);
        for (let i = 1; i < side.length; i++) expect(side[i]!.z).toBeGreaterThanOrEqual(side[i - 1]!.z);
        // Bottom near the floor, top near the floor above
        expect(side[0]!.z).toBeLessThan(40);
        expect(side[side.length - 1]!.z).toBeGreaterThan(item.height - 40);
      }
    }
  });

  it('gives a free stair the chosen railing on every side and none without a style', () => {
    for (const id of STAIR_IDS) {
      expect(stairSideRailings(freeStair(id, 'none'))).toEqual([]);
      const sides = stairSideRailings(freeStair(id, 'glass'));
      expect(sides.length).toBe(findCatalogItem(id).stair!.railingSides.length);
      expect(sides.every((side) => side.kind === 'railing' && side.style === 'glass')).toBe(true);
    }
  });

  it('puts only a handrail on the side along a wall', () => {
    const [, ground] = floorsBottomUp(sampleWithRailing('bars'));
    const sides = stairSideRailings(ground!);
    // The sample stair runs along the middle wall: one free side with the railing, one wall handrail
    expect(sides.map((side) => side.kind).sort()).toEqual(['railing', 'wall']);
    expect(sides.every((side) => side.style === 'bars')).toBe(true);
    // Both run the whole length of the stair (375 cm) and climb to the upper floor
    for (const side of sides) {
      const first = side.points[0]!;
      const last = side.points[side.points.length - 1]!;
      expect(Math.hypot(last.x - first.x, last.y - first.y)).toBeGreaterThan(350);
      expect(last.z - first.z).toBeGreaterThan(200);
    }
  });

  it('gives the stairwell railing upstairs the style of the stair', () => {
    const project = sampleWithRailing('rods');
    const [, ground, upper] = floorsBottomUp(project);
    const railings = stairwellRailings(ground, upper!);
    expect(railings.length).toBe(stairRailings(ground, upper!).length);
    expect(railings.every((railing) => railing.style === 'rods')).toBe(true);
    const plain = stairwellRailings(floorsBottomUp(sampleWithRailing('none'))[1], upper!);
    expect(plain.every((railing) => railing.style === 'none')).toBe(true);
  });

  it('builds each style from its own parts (one mesh per material)', () => {
    const materials = createMaterials();
    const railingMaterials = { wood: materials.railingWood, white: materials.railingWhite, steel: materials.railingSteel, dark: materials.railing, glass: materials.railingGlass };
    const expected: Record<Exclude<StairRailingStyle, 'none'>, string[]> = {
      bars: ['stair-railing-white', 'stair-railing-wood'],
      steel: ['stair-railing-dark'],
      rods: ['stair-railing-steel'],
      glass: ['stair-railing-glass', 'stair-railing-steel'],
    };
    for (const style of ['bars', 'steel', 'rods', 'glass'] as const) {
      const sides = stairSideRailings(freeStair('stair-straight', style));
      const group = buildRailings(railingRuns(sides, []), railingMaterials);
      expect(group.children.map((child) => child.name).sort()).toEqual(expected[style]);
      // The railing stands on the stair: from the bottom step up to the handrail above the top step
      const box = new THREE.Box3().setFromObject(group);
      expect(box.min.y).toBeGreaterThanOrEqual(-0.001);
      expect(box.max.y * 100).toBeGreaterThan(findCatalogItem('stair-straight').height + HANDRAIL_HEIGHT - 10);
    }
  });

  it('fixes glass panels to the side of the steps instead of letting them float above the treads', () => {
    for (const id of STAIR_IDS) {
      const item = findCatalogItem(id);
      const tops = [...new Set(item.parts.filter((part) => part.shape === 'box').map((part) => part.z + part.h))].sort((a, b) => a - b);
      const riser = Math.max(...tops.map((top, i) => top - (tops[i - 1] ?? 0)));
      expect(GLASS_STAIR_DROP, id).toBeGreaterThan(riser);
    }
    // The panel reaches below the line of the step edges, but never below the floor
    const sides = stairSideRailings(freeStair('stair-straight', 'glass'));
    const materials = createMaterials();
    const group = buildRailings(railingRuns(sides, []), { wood: materials.railingWood, white: materials.railingWhite, steel: materials.railingSteel, dark: materials.railing, glass: materials.railingGlass });
    const glass = group.getObjectByName('stair-railing-glass') as THREE.Mesh;
    const box = new THREE.Box3().setFromObject(glass);
    expect(box.min.y).toBeGreaterThanOrEqual(0);
    const topZ = Math.max(...sides.flatMap((side) => side.points.map((point) => point.z)));
    const position = glass.geometry.getAttribute('position');
    let lowestAtTop = Infinity;
    for (let i = 0; i < position.count; i++) {
      if (position.getY(i) * 100 > topZ - GLASS_STAIR_DROP - 5 && position.getY(i) * 100 < topZ) lowestAtTop = Math.min(lowestAtTop, position.getY(i) * 100);
    }
    expect(lowestAtTop).toBeLessThanOrEqual(topZ - GLASS_STAIR_DROP + 0.5);
  });

  it('shows the railings in the 3D floor and keeps the plain stairwell railing without a style', () => {
    const plain = sampleWithRailing('none');
    const [, plainGround, plainUpper] = floorsBottomUp(plain);
    const plainLower = buildFloor(plainGround!, new Set(), context());
    expect(plainLower.getObjectByName('stair-railings')).toBeUndefined();
    const plainTop = buildFloor(plainUpper!, new Set(), context(), {
      floorAbove: false,
      floorHoles: [],
      ceilingHoles: [],
      railings: stairwellRailings(plainGround, plainUpper!),
    });
    expect(plainTop.getObjectByName('stair-railings')).toBeUndefined();

    const glass = sampleWithRailing('glass');
    const [, ground, upper] = floorsBottomUp(glass);
    expect(buildFloor(ground!, new Set(), context()).getObjectByName('stair-railings')).toBeDefined();
    const top = buildFloor(upper!, new Set(), context(), {
      floorAbove: false,
      floorHoles: [],
      ceilingHoles: [],
      railings: stairwellRailings(ground, upper!),
    });
    expect(top.getObjectByName('stair-railing-glass')).toBeDefined();
  });

  it('blocks the walk at a free side railing, not at the wall handrail', () => {
    const free = freeStair('stair-straight', 'none');
    expect(stairSideObstacles(free)).toEqual([]);
    const floor = freeStair('stair-straight', 'rods');
    const obstacles = stairSideObstacles(floor);
    expect(obstacles.length).toBeGreaterThan(5);
    // Walking sideways at floor level into the side of the stair's lower end stops at the railing
    const item = findCatalogItem('stair-straight');
    const halfWidth = item.width / 200;
    const start = { x: -halfWidth - 0.6, y: item.depth / 200 - 0.2 };
    const end = moveWithCollisions(start, { x: 1.2, y: 0 }, 0, obstacles);
    expect(end.x).toBeLessThan(-halfWidth);
    // In the sample house only the free side counts
    const [, ground] = floorsBottomUp(sampleWithRailing('rods'));
    const sides = stairSideRailings(ground!).filter((side) => side.kind === 'railing');
    expect(sides).toHaveLength(1);
    expect(buildWorld(sampleWithRailing('rods')).obstacles.length).toBeGreaterThan(buildWorld(sampleWithRailing('none')).obstacles.length);
  });

  it('can be set and undone, and leaves other objects alone', () => {
    const services = sampleServices(sampleWithRailing('none'));
    const ground = () => floorsBottomUp(services.project.project)[1]!;
    const stair = ground().objects.find((object) => findCatalogItem(object.catalogId).stair)!;
    const other = ground().objects.find((object) => !findCatalogItem(object.catalogId).stair)!;
    setStairRailing(services, [stair.id, other.id], 'bars');
    expect(ground().objects.find((object) => object.id === stair.id)!.railing).toBe('bars');
    expect(ground().objects.find((object) => object.id === other.id)!.railing).toBeUndefined();
    setStairRailing(services, [stair.id], 'none');
    expect(ground().objects.find((object) => object.id === stair.id)!.railing).toBeUndefined();
    services.project.undo();
    expect(ground().objects.find((object) => object.id === stair.id)!.railing).toBe('bars');
    services.project.undo();
    expect(ground().objects.find((object) => object.id === stair.id)!.railing).toBeUndefined();
  });
});

describe('railing in the project file (format version 4)', () => {
  it('keeps the chosen railing when saving and loading', () => {
    for (const style of STAIR_RAILING_STYLES) {
      const loaded = parseProject(serializeProject(sampleWithRailing(style)));
      const stair = floorsBottomUp(loaded)[1]!.objects.find((object) => findCatalogItem(object.catalogId).stair)!;
      expect(stair.railing).toBe(style === 'none' ? undefined : style);
    }
  });

  it('opens version 3 files (stairs without railing) and ignores unknown styles', () => {
    expect(MODEL_VERSION).toBeGreaterThanOrEqual(4);
    const data = JSON.parse(serializeProject(createSampleProject())) as {
      version: number;
      floors: Array<{ objects: Array<Record<string, unknown>> }>;
    };
    data.version = 3;
    const objects = data.floors.flatMap((floor) => floor.objects);
    const stair = objects.find((object) => findCatalogItem(object.catalogId as string).stair)!;
    stair.railing = 'gold';
    const sofa = objects.find((object) => !findCatalogItem(object.catalogId as string).stair)!;
    sofa.railing = 'glass';
    const project = parseProject(JSON.stringify(data));
    expect(project.version).toBe(MODEL_VERSION);
    const loaded = project.floors.flatMap((floor) => floor.objects);
    expect(loaded.find((object) => object.id === stair.id)!.railing).toBeUndefined();
    // Only stairs have a railing
    expect(loaded.find((object) => object.id === sofa.id)!.railing).toBeUndefined();
  });
});

describe('railing geometry', () => {
  it('turns every face of a sloped handrail outwards, so nothing shows through it', () => {
    // Handrails rising in all four plan directions (the plan is mirrored in the 3D world)
    const lines: Array<[{ x: number; y: number; z: number }, { x: number; y: number; z: number }]> = [
      [{ x: 0, y: 0, z: 0 }, { x: 200, y: 0, z: 150 }],
      [{ x: 0, y: 0, z: 0 }, { x: 0, y: 200, z: 150 }],
      [{ x: 0, y: 0, z: 0 }, { x: -200, y: 0, z: 150 }],
      [{ x: 0, y: 0, z: 0 }, { x: 0, y: -200, z: 150 }],
    ];
    for (const [a, b] of lines) {
      const geometry = sloped(a, b, 85, 90, 6);
      geometry.computeBoundingBox();
      const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
      const position = geometry.getAttribute('position');
      const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      for (let i = 0; i < position.count; i += 3) {
        corners.forEach((corner, k) => corner.fromBufferAttribute(position, i + k));
        const normal = new THREE.Triangle(corners[0], corners[1], corners[2]).getNormal(new THREE.Vector3());
        const middle = corners[0]!.clone().add(corners[1]!).add(corners[2]!).divideScalar(3);
        expect(normal.dot(middle.sub(center))).toBeGreaterThan(0);
      }
    }
  });
});

describe('wall handrail', () => {
  it('matches the railing of the stair: wood with wooden bars, steel otherwise', () => {
    const materials = createMaterials();
    const railingMaterials = { wood: materials.railingWood, white: materials.railingWhite, steel: materials.railingSteel, dark: materials.railing, glass: materials.railingGlass };
    const points = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 300, z: 250 }];
    const names = (style: 'bars' | 'rods' | 'glass') =>
      buildRailings([{ style, kind: 'wall', points }], railingMaterials).children.map((child) => child.name).sort();
    // Wood handrail on steel brackets
    expect(names('bars')).toEqual(['stair-railing-steel', 'stair-railing-wood']);
    expect(names('rods')).toEqual(['stair-railing-steel']);
    expect(names('glass')).toEqual(['stair-railing-steel']);
  });
});

describe('railing bars on the steps', () => {
  it('stands every bar on the step below it, the rear bar of a step too', () => {
    const materials = createMaterials();
    const railingMaterials = { wood: materials.railingWood, white: materials.railingWhite, steel: materials.railingSteel, dark: materials.railing, glass: materials.railingGlass };
    for (const id of STAIR_IDS) {
      const sides = stairSideRailings(freeStair(id, 'bars'));
      const group = buildRailings(railingRuns(sides, []), railingMaterials);
      const bars = group.getObjectByName('stair-railing-white') as THREE.Mesh;
      const position = bars.geometry.getAttribute('position');
      const steps = sides.flatMap((side) => side.steps);
      let floating = 0;
      let count = 0;
      // Each bar is one box of 36 vertices (non-indexed)
      for (let start = 0; start < position.count; start += 36) {
        let minY = Infinity;
        let x = 0;
        let z = 0;
        for (let i = start; i < start + 36; i++) {
          minY = Math.min(minY, position.getY(i));
          x += position.getX(i) / 36;
          z += position.getZ(i) / 36;
        }
        const bottom = minY * 100;
        const tread = stepTopAt(steps, { x: x * 100, y: z * 100 }, NaN);
        count += 1;
        expect(tread, `${id}: a bar outside the steps`).not.toBeNaN();
        if (Math.abs(bottom - tread) > 0.01) floating += 1;
      }
      expect(count, id).toBeGreaterThan(10);
      expect(floating, id).toBe(0);
    }
  });
});
