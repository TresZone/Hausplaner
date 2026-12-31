import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject, localToPlan } from '../catalog/placement';
import { findCatalogItem } from '../catalog/catalog';
import { CUSTOM_STAIR_ID, DEFAULT_STAIR_CONFIG } from '../catalog/stairs';
import { createEmptyProject } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { isStair, partCorners, shownStair, stairSideRailings } from '../model/stairs';
import type { Floor, PlacedObject, StairConfig, StairRailingStyle } from '../model/types';
import { pointInPolygon } from '../utils/geometry';
import { modelParts } from '../viewer3d/modelParts';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { glassStretches } from '../viewer3d/railings';

const stair = (id: string, railing: StairRailingStyle, more: Partial<PlacedObject> = {}): PlacedObject =>
  ({ ...createPlacedObject(findCatalogItem(id), { x: 300, y: 200 }), rotation: 30, railing, ...more });
const made = (config: Partial<StairConfig>) => (railing: StairRailingStyle) => stair(CUSTOM_STAIR_ID, railing, { stair: { ...DEFAULT_STAIR_CONFIG, ...config } });
const STAIRS: Record<string, (railing: StairRailingStyle) => PlacedObject> = {
  straight: (railing) => stair('stair-straight', railing),
  mirrored: (railing) => stair('stair-l-left', railing, { mirrored: true }),
  l: (railing) => stair('stair-l-right', railing),
  spiral: (railing) => stair('stair-spiral', railing),
  open: made({ construction: 'open', landingAfter: 0 }),
  openL: made({ shape: 'l', construction: 'open' }),
  openU: made({ shape: 'u', construction: 'open', gap: 60 }),
  narrowU: made({ shape: 'u', turn: 'right', gap: 0 }),
  storage: made({ construction: 'storage', landingAfter: 0 }),
};
const floorWith = (...objects: PlacedObject[]): Floor => ({ ...createEmptyProject().floors[0]!, objects });

describe('stairs with a glass railing', () => {
  it.each(Object.keys(STAIRS))('%s: no step sticks out through the glass', (name) => {
    const object = STAIRS[name]!('glass');
    const floor = floorWith(object);
    const shown = shownStair(objectItem(object), object, floor);
    const steps = shown.parts.filter((part) => part.shape === 'box' && part.finish === 'wood')
      .map((part) => partCorners(part).map((corner) => localToPlan(object, corner)));
    let glass = 0;
    for (const side of stairSideRailings(floor)) for (const { a, b, stands } of glassStretches(side.points, side.steps)) {
      // Only the short piece across the front of a U landing stands on it
      if (stands) {
        expect(name).toMatch(/U$/);
        continue;
      }
      const length = Math.hypot(b.x - a.x, b.y - a.y), n = { x: -(b.y - a.y) / length, y: (b.x - a.x) / length };
      glass += length;
      for (let cm = 0; cm <= length; cm += 1) for (const across of [-0.6, 0.6]) {
        const p = { x: a.x + ((b.x - a.x) * cm) / length + n.x * across, y: a.y + ((b.y - a.y) * cm) / length + n.y * across };
        expect(steps.some((step) => pointInPolygon(p, step)), `${name} at ${cm} cm`).toBe(false);
      }
    }
    expect(glass).toBeGreaterThan(300);
  });

  it('ends the steps close to the glass, only on free sides', () => {
    const [, ground] = createSampleProject().floors;
    const object = { ...ground!.objects.find(isStair)!, railing: 'glass' as const };
    const item = objectItem(object);
    const width = (parts: typeof item.parts) => Math.max(...parts.filter((part) => part.finish === 'wood').map((part) => part.w));
    // Glass 4 cm inside the edge and 2 cm from there to the steps; the other side runs along a wall
    expect(width(item.parts) - width(shownStair(item, object, ground).parts)).toBeCloseTo(6);
    const free = { ...ground!, walls: [], openings: [] };
    expect(width(item.parts) - width(shownStair(item, object, free).parts)).toBeCloseTo(12);
    expect(shownStair(item, object, ground).id).not.toBe(shownStair(item, object, free).id);
  });

  it('leaves the stair alone with other railings', () => {
    for (const make of Object.values(STAIRS)) for (const style of ['none', 'bars', 'steel', 'rods'] as const) {
      const object = make(style), item = objectItem(object);
      expect(shownStair(item, object, floorWith(object))).toBe(item);
    }
  });

  it('keeps the steel and the storage door inside the glass, in the simple view and in the visit', () => {
    for (const name of ['open', 'storage']) {
      const object = { ...STAIRS[name]!('glass'), rotation: 0, position: { x: 0, y: 0 } };
      const shown = shownStair(objectItem(object), object, floorWith(object));
      const line = objectItem(object).width / 2 - 4;
      for (const parts of [shown.parts, modelParts(shown, shown.parts, true)])
        for (const part of parts) if (part.finish !== 'metal') expect(Math.abs(part.x) + part.w / 2, name).toBeLessThan(line + 0.5);
    }
  });

  it('draws the narrower stair and never two models under one name', () => {
    const glass = { ...STAIRS.open!('glass'), rotation: 0 }, steel = { ...glass, id: 'other', railing: 'steel' as const };
    const library = new FurnitureLibrary();
    const group = library.build([glass, steel], new Set(), floorWith(glass, steel));
    const widths = group.children.map((child) => {
      const mesh = child as THREE.InstancedMesh;
      mesh.geometry.computeBoundingBox();
      return Math.round((mesh.geometry.boundingBox!.max.x - mesh.geometry.boundingBox!.min.x) * 100);
    });
    expect(Math.max(...widths) - Math.min(...widths)).toBe(12);
  });
});
