import { describe, expect, it } from 'vitest';
import { parseProject, serializeProject } from '../io/projectJson';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import { detectRooms, reconcileRooms } from '../model/rooms';
import type { Floor, Opening, Project, Wall } from '../model/types';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { createMaterials } from '../viewer3d/materials';
import { type FloorLayout, type SceneContext, buildFloor } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { trimGeometry } from '../viewer3d/trim';
import { buildDoors, buildObstacles, moveWithCollisions } from '../viewer3d/walk/physics';

/** Things modern houses have (format 23): open passages, facade fields, balconies, blinds, cellars … */

function context(): SceneContext {
  const textures = new TextureCache();
  return { materials: createMaterials(), surfaces: new SurfaceMaterials(textures), furniture: new FurnitureLibrary(), mode: 'planning', maxLamps: 0, lampsOn: false };
}
const build = (floor: Floor, layout?: FloorLayout) => buildFloor(floor, new Set(), context(), layout);

/** Two rooms side by side (6 × 4 m), a wall in between at x = 300. */
function twoRooms(opening?: Partial<Opening>): Floor {
  const outer = { thickness: 30, height: 250 };
  const corner = [{ x: 0, y: 0 }, { x: 600, y: 0 }, { x: 600, y: 400 }, { x: 0, y: 400 }];
  const walls: Wall[] = corner.map((start, i) => createWall(start, corner[(i + 1) % 4]!, outer));
  const middle = createWall({ x: 300, y: 0 }, { x: 300, y: 400 }, { thickness: 12, height: 250 });
  walls.push(middle);
  const openings = opening ? [{ ...createOpening('door', middle.id, 200, { width: 120, height: 210, sillHeight: 0 }), ...opening }] : [];
  return { ...createEmptyProject().floors[0]!, walls, openings, rooms: reconcileRooms([], detectRooms(walls)) };
}
const projectWith = (floor: Floor): Project => ({ ...createEmptyProject(), floors: [floor] });
const reload = (floor: Floor): Floor => parseProject(serializeProject(projectWith(floor))).floors[0]!;

describe('open passages', () => {
  it('are saved, keep both rooms and never get a door leaf', () => {
    const floor = reload(twoRooms({ doorStyle: 'passage' }));
    expect(floor.openings[0]!.doorStyle).toBe('passage');
    expect(floor.rooms).toHaveLength(2);
    const names: string[] = [];
    build(floor).traverse((object) => names.push(object.name));
    expect(names.filter((name) => /^door:|door-frames|door-pivot/.test(name))).toEqual([]);
  });

  it('can be walked through and have nothing to open', () => {
    const floor = twoRooms({ doorStyle: 'passage' });
    expect(buildDoors(floor)).toEqual([]);
    const end = moveWithCollisions({ x: 2, y: 2 }, { x: 2, y: 0 }, 0, buildObstacles(floor));
    expect(end.x).toBeCloseTo(4, 1);
  });

  it('let the skirting run right up to the edge', () => {
    const strip = (style: Opening['doorStyle']) => {
      const geometry = trimGeometry(twoRooms({ doorStyle: style }))!;
      const position = geometry.getAttribute('position');
      let edge = 0;
      for (let i = 0; i < position.count; i++) {
        // Along the wall in the middle, before the opening (z 1.4 m)
        if (Math.abs(position.getX(i) - 3) < 0.09 && position.getZ(i) < 2) edge = Math.max(edge, position.getZ(i));
      }
      return edge;
    };
    expect(strip('passage')).toBeCloseTo(1.4, 3);
    expect(strip('flat')).toBeCloseTo(1.35, 3);
  });
});
