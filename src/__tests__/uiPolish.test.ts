import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { dimensionedWalls, INNER_DIMENSION_SCALE } from '../editor2d/renderer';
import { createSampleProject } from '../model/sampleProject';
import { floorsBottomUp } from '../model/stairs';
import { wallSideRooms } from '../model/surfaces';
import { LayoutSketch } from '../ui/LayoutChoice';
import { withSheetAbove } from '../ui/Tour';
import { areaTools, LAYOUTS } from '../ui/workAreas';

const ground = floorsBottomUp(createSampleProject())[0]!;
const isInner = (id: string) => {
  const wall = ground.walls.find((entry) => entry.id === id)!;
  const sides = wallSideRooms(wall, ground.rooms);
  return sides.left !== null && sides.right !== null;
};
const input = (extra: { selectedIds?: ReadonlySet<string>; hoverId?: string | null; innerDimensions?: boolean } = {}) => ({
  walls: ground.walls,
  rooms: ground.rooms,
  selectedIds: extra.selectedIds ?? new Set<string>(),
  hoverId: extra.hoverId ?? null,
  innerDimensions: extra.innerDimensions,
});

describe('dimension lines on a small plan (phone screenshot: "10,00 m" through the rooms)', () => {
  const innerWalls = ground.walls.filter((wall) => isInner(wall.id));

  it('the sample house has inner walls to test with', () => {
    expect(innerWalls.length).toBeGreaterThan(0);
  });

  it('hides inner wall lengths when zoomed out, keeps the outer ones', () => {
    const shown = dimensionedWalls({ scale: INNER_DIMENSION_SCALE / 2 }, input());
    expect(shown.some((wall) => isInner(wall.id))).toBe(false);
    expect(shown.length).toBe(ground.walls.length - innerWalls.length);
  });

  it('shows inner wall lengths when zoomed in, for printed plans and for a selected or hovered wall', () => {
    expect(dimensionedWalls({ scale: INNER_DIMENSION_SCALE }, input())).toHaveLength(ground.walls.length);
    expect(dimensionedWalls({ scale: 0.1 }, input({ innerDimensions: true }))).toHaveLength(ground.walls.length);
    const picked = innerWalls[0]!;
    expect(dimensionedWalls({ scale: 0.1 }, input({ selectedIds: new Set([picked.id]) })).map((wall) => wall.id)).toContain(picked.id);
    expect(dimensionedWalls({ scale: 0.1 }, input({ hoverId: picked.id })).map((wall) => wall.id)).toContain(picked.id);
  });

  it('puts outer walls first, so their labels win where labels would overlap', () => {
    const shown = dimensionedWalls({ scale: 1 }, input());
    const firstInner = shown.findIndex((wall) => isInner(wall.id));
    expect(shown.slice(firstInner).every((wall) => isInner(wall.id))).toBe(true);
  });
});

describe('tool icons', () => {
  it('plants and height have their own icons instead of the sparkle of "Automatisch"', () => {
    const garden = [...areaTools('garden'), ...areaTools('plot')];
    const plants = garden.find((tool) => tool.id === 'plants');
    const height = garden.find((tool) => tool.id === 'height');
    expect(plants?.icon).toBe('sprout');
    expect(height?.icon).toBe('terrain');
  });
});

describe('choice of the layout on phones', () => {
  it('every layout has its own text for phones that does not talk about desktop bars', () => {
    for (const layout of LAYOUTS) {
      expect(layout.phoneText.length).toBeGreaterThan(20);
      expect(layout.phoneText).not.toBe(layout.text);
      expect(layout.phoneText).toMatch(/[Uu]nten/);
    }
  });

  it('draws a phone instead of a desktop screen', () => {
    const phone = renderToStaticMarkup(createElement(LayoutSketch, { layout: 'areas', phone: true }));
    const desktop = renderToStaticMarkup(createElement(LayoutSketch, { layout: 'areas' }));
    expect(phone).not.toBe(desktop);
    expect(phone).toContain('<svg');
  });
});

describe('tutorial card above the panel on phones', () => {
  const sheet = { left: 0, top: 560, width: 390, height: 140 };

  it('takes the collapsed panel into the anchor when the target is the bar below it', () => {
    const bar = { left: 0, top: 640, width: 390, height: 60 };
    expect(withSheetAbove(bar, sheet)).toEqual({ left: 0, top: 560, width: 390, height: 140 });
  });

  it('leaves targets above the panel and missing panels alone', () => {
    const toolbar = { left: 0, top: 60, width: 390, height: 50 };
    expect(withSheetAbove(toolbar, sheet)).toBe(toolbar);
    const bar = { left: 0, top: 640, width: 390, height: 60 };
    expect(withSheetAbove(bar, null)).toBe(bar);
    expect(withSheetAbove(bar, { ...sheet, height: 0 })).toBe(bar);
  });
});
