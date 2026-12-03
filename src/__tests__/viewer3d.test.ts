import { describe, expect, it } from 'vitest';
import { createEmptyProject, createOpening, createSampleFloor, createWall } from '../model/factory';
import { computeWallOutlines } from '../model/wallOutlines';
import { createMaterials } from '../viewer3d/materials';
import { buildFloor } from '../viewer3d/sceneBuilder';
import { FurnitureLibrary } from '../viewer3d/furniture';
import type { RenderMode } from '../viewer3d/renderSettings';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { wallPieces } from '../viewer3d/wallPieces';

const wall = createWall({ x: 0, y: 0 }, { x: 400, y: 0 }, { thickness: 24, height: 250 });
const outline = computeWallOutlines([wall]).get(wall.id)!;

describe('wall pieces', () => {
  it('keeps a wall without openings in one piece', () => {
    expect(wallPieces(wall, outline, [])).toHaveLength(1);
  });

  it('cuts a window into left, sill, lintel and right part', () => {
    const window = createOpening('window', wall.id, 200, { width: 100, height: 120, sillHeight: 90 });
    const pieces = wallPieces(wall, outline, [window]);
    expect(pieces.map((p) => [p.bottom, p.top])).toEqual([
      [0, 250],
      [0, 90],
      [210, 250],
      [0, 250],
    ]);
  });

  it('has no sill below a door and no lintel when the door is as high as the wall', () => {
    const door = createOpening('door', wall.id, 100, { width: 90, height: 250, sillHeight: 0 });
    expect(wallPieces(wall, outline, [door])).toHaveLength(2);
  });
});

function sceneContext(mode: RenderMode, lampsOn = false) {
  const textures = new TextureCache();
  const surfaces = new SurfaceMaterials(textures);
  surfaces.configure(mode, 64);
  const furniture = new FurnitureLibrary(textures);
  furniture.configure({ mode, textureSize: 64, detailed: mode === 'realistic' });
  return { materials: createMaterials(), surfaces, furniture, mode, maxLamps: 8, lampsOn };
}

describe('scene builder', () => {
  it('creates walls, floors, ceilings and openings for the example plan', () => {
    const floor = createSampleFloor(createEmptyProject().floors[0]!);
    const group = buildFloor(floor, new Set(), sceneContext('planning'));
    const names = group.children.map((child) => child.name.split(':')[0]);
    expect(names.filter((n) => n === 'room-floor')).toHaveLength(4);
    expect(names.filter((n) => n === 'room-ceiling')).toHaveLength(4);
    expect(names.filter((n) => n === 'door-leaf')).toHaveLength(4);
    expect(names.filter((n) => n === 'window-glass')).toHaveLength(5);
    expect(names).toContain('walls');
    expect(names).toContain('window-frames');
  });
});
