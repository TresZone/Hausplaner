import { describe, expect, it } from 'vitest';
import { CATALOG } from '../catalog/catalog';
import { createPlacedObject } from '../catalog/placement';
import { partBounds } from '../catalog/shapes';
import { createEmptyProject } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { findCatalogItem } from '../catalog/catalog';
import { PLAYER, buildObstacles, buildWorld, isFree, moveWithCollisions, worldGround } from '../viewer3d/walk/physics';

/** Everything of `id` that stops somebody walking on the floor. */
function blocking(id: string) {
  const object = createPlacedObject(findCatalogItem(id), { x: 0, y: 0 });
  return buildObstacles({ ...createEmptyProject().floors[0]!, objects: [object] })
    .filter((o) => o.top > PLAYER.stepHeight && o.bottom < PLAYER.height);
}

describe('leaning parts as obstacles', () => {
  it('one walks below an awning and a glass canopy', () => {
    expect(blocking('awning')).toEqual([]);
    expect(blocking('canopy-glass')).toEqual([]);
  });

  it('the cloth of a low awning blocks where it hangs, not where it would stand upright', () => {
    const item = findCatalogItem('awning');
    const low = { ...createPlacedObject(item, { x: 0, y: 0 }), elevation: 100 };
    const obstacles = buildObstacles({ ...createEmptyProject().floors[0]!, objects: [low] });
    const bounds = item.parts.filter((part) => part.pitch).map(partBounds);
    const front = Math.max(...bounds.map((b) => b.max[1])) / 100;
    const lowest = Math.min(...item.parts.map((part) => partBounds(part).min[2])) / 100;
    // Along the whole depth of the cloth, up to its front edge
    expect(isFree({ x: 0, y: front - 0.1 }, obstacles)).toBe(false);
    expect(isFree({ x: 0, y: -0.3 }, obstacles)).toBe(false);
    expect(isFree({ x: 0, y: front + 0.5 }, obstacles)).toBe(true);
    expect(Math.min(...obstacles.map((o) => o.bottom))).toBeCloseTo(1 + lowest, 1);
  });

  it('nothing in the catalog blocks the way beyond its own outline', () => {
    for (const item of CATALOG.filter((entry) => entry.collision === 'parts' && !entry.foldable)) {
      const object = { ...createPlacedObject(item, { x: 0, y: 0 }), elevation: 0 };
      const bounds = item.parts.map(partBounds);
      const lowest = Math.min(...bounds.map((b) => b.min[2])) / 100;
      const highest = Math.max(...bounds.map((b) => b.max[2])) / 100;
      for (const o of buildObstacles({ ...createEmptyProject().floors[0]!, objects: [object] })) {
        expect(o.bottom, item.id).toBeGreaterThanOrEqual(lowest - 0.01);
        expect(o.top, item.id).toBeLessThanOrEqual(highest + 0.01);
      }
    }
  });
});

describe('terrace of the sample house', () => {
  const world = buildWorld(createSampleProject());
  const ground = worldGround(world);

  it('leads from the lift-and-slide door below the awning onto the lawn', () => {
    const start = { x: 15.6, y: 6.4 };
    const feet = ground(start, 0);
    // Up to the chairs, along the open side to the grill and on to the lawn beside the garden room
    let position = moveWithCollisions(start, { x: 1.8, y: 0 }, feet, world.obstacles);
    expect(position.x).toBeCloseTo(17.4, 1);
    position = moveWithCollisions(position, { x: 0, y: -0.9 }, feet, world.obstacles);
    position = moveWithCollisions(position, { x: 2.2, y: 0 }, feet, world.obstacles);
    position = moveWithCollisions(position, { x: 0, y: -2.5 }, feet, world.obstacles);
    expect(position.x).toBeCloseTo(19.6, 1);
    expect(position.y).toBeLessThan(3.5);
  });
});
