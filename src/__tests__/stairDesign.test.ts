import { describe, expect, it } from 'vitest';
import { availableZones, designPart, readDesign, sampleFor, samples } from '../catalog/design';
import { findCatalogItem } from '../catalog/catalog';
import { objectItem } from '../catalog/objectItem';
import { planParts } from '../catalog/symbol';
import { CUSTOM_STAIR_ID, STEEL_COLOR } from '../catalog/stairs';
import { stairSideRailings } from '../model/stairs';
import { MODEL_VERSION, type FurnitureDesign, type PlacedObject, type StairConfig } from '../model/types';
import { createEmptyProject } from '../model/factory';
import { parseProject, serializeProject } from '../io/projectJson';
import { projectFileV17 } from '../io/projectFile';
import { designedModel } from '../viewer3d/designModels';

const stair = (catalogId: string, design?: FurnitureDesign, config?: Partial<StairConfig>): PlacedObject => ({
  id: 'object_stair', catalogId, position: { x: 200, y: 200 }, elevation: 0, rotation: 0, scale: { x: 1, y: 1, z: 1 },
  ...(design ? { design } : {}),
  ...(catalogId === CUSTOM_STAIR_ID ? { stair: { shape: 'straight', turn: 'left', width: 100, risers: 16, tread: 26, landingAfter: 0, landingDepth: 100, gap: 10, ...config } } : {}),
});
/** Colors of the finished model, in the visit or in the planning view. */
const colors = (object: PlacedObject, visit = true) => {
  const item = objectItem(object);
  return new Set(designedModel(item, item.parts, visit, true).map((part) => designPart(item, part).color));
};
const withStair = (object: PlacedObject) => {
  const project = createEmptyProject();
  const [floor, ...rest] = project.floors;
  return { ...project, floors: [{ ...floor!, objects: [object] }, ...rest] };
};

describe('wood and colors of stairs', () => {
  it('offers the surfaces a stair really has', () => {
    const zones = (object: PlacedObject) => availableZones(objectItem(object));
    expect(zones(stair('stair-straight'))).toEqual(['body', 'top']);
    expect(zones(stair('stair-spiral'))).toEqual(['top', 'trim']);
    expect(zones(stair(CUSTOM_STAIR_ID, undefined, { construction: 'open' }))).toEqual(['top', 'trim']);
    expect(zones(stair(CUSTOM_STAIR_ID, undefined, { construction: 'storage' }))).toEqual(['body', 'top']);
    // The attic ladder and the open void are in the same category but keep their look
    expect(availableZones(findCatalogItem('attic-ladder'))).toEqual([]);
    expect(availableZones(findCatalogItem('open-void'))).toEqual([]);
  });

  it.each(['stair-straight', 'stair-l-left', 'stair-l-right'])('colors treads and sides of %s in both views', (id) => {
    const object = stair(id, { top: 'walnut', body: 'sage' });
    for (const visit of [true, false]) expect(colors(object, visit)).toEqual(new Set([samples.walnut.color, samples.sage.color]));
  });

  it('colors the steel of open and spiral stairs', () => {
    for (const object of [stair('stair-spiral', { trim: 'pearl' }), stair(CUSTOM_STAIR_ID, { trim: 'pearl' }, { construction: 'open' })]) {
      for (const visit of [true, false]) {
        expect(colors(object, visit)).toContain(samples.pearl.color);
        expect(colors(object, visit)).not.toContain(STEEL_COLOR);
      }
    }
  });

  it('paints the storage door like the sides', () => {
    const found = colors(stair(CUSTOM_STAIR_ID, { body: '#335577' }, { construction: 'storage' }));
    expect(found).toContain('#335577');
    expect(found).not.toContain('#f4f2ed');
  });

  it('keeps every step where it was in the planning view', () => {
    const plain = objectItem(stair('stair-l-left')), painted = objectItem(stair('stair-l-left', { body: 'sage' }));
    const tops = (item: typeof plain) => [...new Set(designedModel(item, item.parts, false, true).filter((p) => item !== painted || p.zone !== 'body').map((p) => Math.round(p.z + p.h)))];
    expect(tops(painted)).toEqual(tops(plain));
    // Walking uses the catalog blocks
    expect(painted.parts).toBe(plain.parts);
  });

  it('shows the chosen treads in the plan', () => {
    expect(planParts(objectItem(stair('stair-straight', { top: 'smoked' })))[0]!.color).toBe(samples.smoked.color);
  });

  it('leaves the model alone without a design', () => {
    const item = objectItem(stair('stair-straight'));
    expect(designedModel(item, item.parts, false, true)).toBe(item.parts);
  });

  it('gives styles their own set for stairs', () => {
    const item = findCatalogItem('stair-straight');
    expect(sampleFor({ style: 'nordic' }, 'top', item)).toBe('ash');
    expect(sampleFor({ style: 'nordic' }, 'top', findCatalogItem('dining-table'))).toBe('marble');
  });

  it('lets a wooden handrail follow the wood of the treads', () => {
    const woods = (design?: FurnitureDesign) => new Set(stairSideRailings(withStair({ ...stair('stair-straight', design), railing: 'bars' }).floors[0]!).map((side) => side.wood));
    expect(woods({ top: 'walnut' })).toEqual(new Set([samples.walnut.color]));
    expect(woods({ top: 'marble' })).toEqual(new Set([undefined]));
    expect(woods()).toEqual(new Set([undefined]));
  });
});

describe('stairs with a design in files (format 24)', () => {
  const design = { top: 'walnut', trim: 'pearl' } as const;

  it('survives saving and loading', () => {
    const object = stair(CUSTOM_STAIR_ID, design, { construction: 'open' });
    const read = parseProject(serializeProject(withStair(object)));
    expect(read.version).toBe(MODEL_VERSION);
    expect(read.floors[0]!.objects[0]!.design).toEqual(design);
  });

  it('opens files of format 23 unchanged', () => {
    const old = { ...withStair(stair('stair-straight')), format: 'hausplaner', version: 23 };
    const read = parseProject(JSON.stringify(old));
    expect(read.version).toBe(MODEL_VERSION);
    expect(read.floors[0]!.objects[0]).toEqual(old.floors[0]!.objects[0]);
  });

  it('ignores surfaces a stair does not have', () => {
    expect(readDesign(findCatalogItem('stair-straight'), { top: 'oak', trim: 'brass', textile: 'linen', body: 'nope' })).toEqual({ top: 'oak' });
  });

  it('leaves the design out of the copy for the main version', async () => {
    const copy = JSON.parse(await projectFileV17(withStair(stair('stair-straight', { top: 'walnut' }))).blob.text());
    expect(copy.floors[0].objects[0].design).toBeUndefined();
  });
});
