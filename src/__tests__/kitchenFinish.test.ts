import { describe, expect, it } from 'vitest';
import { groundFloor } from '../model/cellar';
import { CATALOG, findCatalogItem } from '../catalog/catalog';
import {
  collections,
  designItem,
  designPart,
  isFront,
  isKitchenUnit,
  readDesign,
  resolveSample,
  zoneOf,
} from '../catalog/design';
import { objectItem } from '../catalog/objectItem';
import { C } from '../catalog/parts';
import type { CatalogItem } from '../catalog/types';
import { createSampleProject } from '../model/sampleProject';
import type { FurnitureDesign, FurnitureStyle } from '../model/types';
import { designedModel } from '../viewer3d/designModels';

const units = CATALOG.filter((item) => isKitchenUnit(item) && item.parts.some((part) => isFront(item, part)));
const look = (item: CatalogItem, visit: boolean) => designedModel(item, item.parts, visit, false).map((part) => designPart(item, part));

/** Colours of the cabinet surfaces that stand where the catalogue has its door and drawer fronts. */
function frontColors(item: CatalogItem, visit: boolean): Set<string> {
  const fronts = item.parts.filter((part) => isFront(item, part));
  const colors = new Set<string>();
  for (const part of designedModel(item, item.parts, visit, false)) {
    const zone = zoneOf(item, part);
    const middle = part.z + part.h / 2;
    const onFront = fronts.some(
      (f) => Math.abs(f.x - part.x) <= f.w / 2 && Math.abs(f.y - part.y) <= f.d / 2 && middle >= f.z && middle <= f.z + f.h,
    );
    if (onFront && (zone === 'body' || zone === 'upper')) colors.add(designPart(item, part).color);
  }
  return colors;
}

describe('kitchen fronts', () => {
  it('covers the whole range of units', () => {
    expect(units.length).toBeGreaterThan(8);
    expect(units.map((item) => item.id)).toEqual(expect.arrayContaining(['kitchen-base', 'kitchen-corner', 'kitchen-island', 'tall-oven']));
  });

  it('shows units without a design in the visit exactly in their catalogue colour', () => {
    for (const item of units) expect([item.id, ...frontColors(item, true)]).toEqual([item.id, C.offWhite]);
  });

  it('gives every unit of a kitchen the same front for a design', () => {
    for (const style of Object.keys(collections) as FurnitureStyle[]) {
      const { color } = resolveSample(collections[style].colors.body, 'body');
      for (const raw of units) {
        const item = designItem(raw, readDesign(raw, { style } satisfies FurnitureDesign));
        for (const visit of [false, true]) expect([style, item.id, visit, ...frontColors(item, visit)]).toEqual([style, item.id, visit, color]);
      }
    }
  });

  it('keeps the fluted walnut island as part of the Atelier collection', () => {
    const plain = findCatalogItem('kitchen-island');
    expect(look(plain, true).some((part) => part.color === C.walnut)).toBe(false);
    const atelier = designItem(plain, { style: 'atelier' });
    expect(look(atelier, true).some((part) => part.color === C.walnut)).toBe(true);
  });

  it('equips the example house with matching explicit designs', () => {
    const kitchen = groundFloor(createSampleProject())!.objects.filter((o) => {
      const item = objectItem(o);
      return isKitchenUnit(item) && item.parts.some((part) => isFront(item, part));
    });
    expect(kitchen.length).toBeGreaterThan(5);
    const base = new Set<string>(), tall = new Set<string>();
    for (const object of kitchen) {
      const item = objectItem(object);
      expect(object.design).toEqual(readDesign(findCatalogItem(object.catalogId), object.design));
      const veneer = ['wall-cabinet', 'tall-oven', 'kitchen-island'].includes(object.catalogId);
      for (const color of frontColors(item, true)) (veneer ? tall : base).add(color);
      expect(item.parts.some((part) => zoneOf(item, part) !== undefined)).toBe(true);
    }
    expect([...base]).toEqual([resolveSample('sand', 'body').color]);
    expect([...tall]).toEqual([C.walnut]);
  });
});
