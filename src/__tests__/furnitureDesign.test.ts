import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { groundFloor } from '../model/cellar';
import { CATALOG, findCatalogItem } from '../catalog/catalog';
import {
  availableZones,
  choices,
  collections,
  designItem,
  designPart,
  readDesign,
  sampleFor,
  samples,
  zoneOf,
} from '../catalog/design';
import { kitchenJoins } from '../catalog/kitchenRuns';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject } from '../catalog/placement';
import { planParts } from '../catalog/symbol';
import {
  type EditorServices,
  duplicateObjects,
  kitchenSelection,
  placeCatalogItem,
  setFurnitureDesign,
} from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { projectFileV17 } from '../io/projectFile';
import { parseProject, serializeProject } from '../io/projectJson';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { createSampleProject } from '../model/sampleProject';
import type { FurnitureStyle } from '../model/types';
import { visitParts } from '../viewer3d/appliances';
import { designedModel } from '../viewer3d/designModels';
import { FurnitureLibrary, OBJECT_IDS } from '../viewer3d/furniture';
import { tailoredParts } from '../viewer3d/textiles';

const services = (project = createEmptyProject()): EditorServices => ({
  project: new ProjectStore(project),
  editor: new EditorStore(groundFloor(project)!.id),
});
const placed = (id: string, x = 0) => createPlacedObject(findCatalogItem(id), { x, y: 0 });
const cabinet = findCatalogItem('kitchen-base');

describe('Design & Farben', () => {
  it('keeps the original and separates the same cabinet with different finishes', () => {
    const object = placed('kitchen-base');
    expect(objectItem(object)).toBe(cabinet);
    const styled = objectItem({ ...object, design: { style: 'country' } });
    expect(styled).toBe(objectItem({ ...object, design: { style: 'country' } }));
    expect(styled).not.toBe(objectItem({ ...object, design: { style: 'country', top: 'stone' } }));
    expect(planParts(styled).find((p) => p.role === 'worktop')).toMatchObject({ color: samples.oak.color, finish: 'wood' });
    expect(objectItem(object)).toBe(cabinet);
    expect(styled.parts).toBe(cabinet.parts);
  });
  it('exposes working controls for every kitchen unit and furniture category in all five collections', () => {
    for (const c of CATALOG) {
      if (c.stair || c.roofElement || c.platform?.kind === 'void' || c.category === 'placeholder' || ['tree', 'shrub', 'hedge', 'hedge-low'].includes(c.id)) continue;
      const zones = availableZones(c);
      expect(zones.length, c.id).toBeGreaterThan(0);
      for (const style of Object.keys(collections) as FurnitureStyle[]) {
        const d = readDesign(c, { style });
        const item = designItem(c, d);
        const model = designedModel(item, tailoredParts(item, visitParts(item)), true, false);
        const active = new Set(model.filter((p) => designPart(item, p) !== p).map((p) => zoneOf(item, p)));
        for (const z of zones) {
          expect(active.has(z), [c.id, style, z].join(' ')).toBe(true);
          expect(choices(c, z)).toContain(sampleFor(d, z, c));
        }
      }
    }
  });
  it('keeps leaves, water, glass and light emitters intact and limits leather to seats', () => {
    for (const id of ['plant-monstera', 'pool-round', 'wall-cabinet-glass', 'pendant-lamp']) {
      const c = designItem(findCatalogItem(id), { style: 'loft' });
      expect(
        c.parts.some((p) => designPart(c, p) === p),
        id,
      ).toBe(true);
      for (const p of c.parts) if (p.glow || (p.opacity ?? 1) < 1) expect(designPart(c, p)).toBe(p);
    }
    expect(sampleFor({ style: 'loft' }, 'textile', findCatalogItem('rug'))).toBe('tweed');
    expect(sampleFor({ style: 'loft' }, 'textile', findCatalogItem('sofa-3'))).toBe('leather');
  });
  it('discards unknown names, malformed values, redundant defaults and unsuitable finishes', () => {
    expect(
      readDesign(cabinet, { style: 'constructor', top: '__proto__', body: '#eeeeeee', textile: 'linen', trim: 'oak' }),
    ).toBeUndefined();
    expect(readDesign(cabinet, { style: 'country', body: 'sage', profile: 'frame', top: '#DaCA98', trim: 'steel' })).toEqual(
      { style: 'country', top: '#daca98', trim: 'steel' },
    );
    expect(readDesign(findCatalogItem('rug'), { profile: 'fluted', textile: 'hide' })).toBeUndefined();
  });
  it('changes real front geometry, including the side panel in mirrored corners', () => {
    const model = (profile: 'plain' | 'frame' | 'fluted') => {
      const c = objectItem({ ...placed('kitchen-corner'), mirrored: true, design: { profile } });
      return designedModel(c, c.parts, false, false);
    };
    expect(model('frame').length).toBeGreaterThan(model('plain').length);
    const ribs = model('fluted').filter((p) => p.mesh && p.zone === 'body');
    expect(ribs.some((p) => p.w < p.d)).toBe(true);
    for (const rib of ribs) {
      const geometry = rib.mesh!();
      const position = geometry.getAttribute('position');
      expect(position.count).toBeGreaterThan(12);
      expect(position.array.every(Number.isFinite)).toBe(true);
      geometry.dispose();
    }
  });
  it('joins worktops by finish independently of cabinet fronts', () => {
    const left = { ...placed('kitchen-base'), design: { top: 'walnut', body: 'sage' } };
    const right = { ...placed('kitchen-base', 60), design: { top: 'walnut', body: 'pearl' } };
    expect(kitchenJoins([left, right]).surfaces.find((s) => s.role === 'worktop')).toMatchObject({
      color: samples.walnut.color,
      finish: 'wood',
    });
    expect(kitchenJoins([left, { ...right, design: { top: 'marble' } }]).surfaces.some((s) => s.role === 'worktop')).toBe(
      false,
    );
  });
  it('keeps instancing for matching designs and a distinct model for other finishes', () => {
    const lib = new FurnitureLibrary();
    const chairs = ['sage', 'sage', 'pearl'].map((body, i) => ({ ...placed('chair', i * 75), design: { body } }));
    const meshes = lib
      .build(chairs, new Set())
      .children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
    expect(new Set(meshes.map((m) => m.count))).toEqual(new Set([1, 2]));
    for (const mesh of meshes)
      expect(mesh.userData[OBJECT_IDS]).toEqual((mesh.count === 2 ? chairs.slice(0, 2) : chairs.slice(2)).map((c) => c.id));
    lib.dispose();
  });
  it('reclaims discarded color variants without disposing the current instanced model', () => {
    const lib = new FurnitureLibrary();
    const make = (i: number) =>
      lib.build([{ ...placed('kitchen-base'), design: { body: '#1122' + i.toString(16) } }], new Set());
    const old = make(16);
    const previous = old.children[0] as THREE.InstancedMesh;
    let disposed = false;
    previous.geometry.addEventListener('dispose', () => {
      disposed = true;
    });
    for (let i = 17; i < 31; i++) make(i);
    const active = make(31);
    const current = active.children[0] as THREE.InstancedMesh;
    let activeDisposed = false;
    current.geometry.addEventListener('dispose', () => {
      activeDisposed = true;
    });
    lib.trimDesigns(active);
    expect(disposed).toBe(true);
    expect(activeDisposed).toBe(false);
    expect((make(31).children[0] as THREE.InstancedMesh).geometry).toBe(current.geometry);
    lib.dispose();
  });
  it('selects only the kitchen in the example room, excluding separate appliances and seats', () => {
    const floor = groundFloor(createSampleProject())!;
    const island = floor.objects.find((o) => o.catalogId === 'kitchen-island')!;
    const scope = kitchenSelection(floor, [island])!;
    expect(scope.inRoom).toBe(true);
    const units = floor.objects.filter((o) => scope.ids.includes(o.id));
    expect(units).toContain(island);
    expect(units.find((o) => o.catalogId === 'kitchen-sink')).toBeDefined();
    expect(units.filter((o) => o.catalogId === 'fridge')).toHaveLength(1);
    expect(units.some((o) => o.catalogId === 'bar-stool')).toBe(false);
    expect(
      kitchenSelection(
        floor,
        floor.objects.filter((o) => o.catalogId === 'fridge'),
      ),
    ).toBeUndefined();
    expect(kitchenSelection({ ...floor, rooms: [] }, [island])!.ids.length).toBeGreaterThan(scope.ids.length);
  });
  it('edits a group in one history step, preserves individual overrides and supports reset and duplicate', () => {
    const s = services();
    const a = placeCatalogItem(s, 'kitchen-base', { x: 0, y: 0 }),
      b = placeCatalogItem(s, 'fridge', { x: 160, y: 0 });
    const ids = [a.id, b.id];
    const current = () => s.project.project.floors[0]!.objects.map((o) => o.design);
    setFurnitureDesign(s, [a.id], { top: 'oak' });
    setFurnitureDesign(s, ids, { trim: 'brass' });
    expect(current()).toEqual([{ top: 'oak', trim: 'brass' }, { trim: 'brass' }]);
    setFurnitureDesign(s, ids, { style: 'coast' }, true);
    expect(current()).toEqual([{ style: 'coast' }, { style: 'coast' }]);
    s.project.undo();
    expect(current()).toEqual([{ top: 'oak', trim: 'brass' }, { trim: 'brass' }]);
    duplicateObjects(s, [a.id]);
    expect(current()[2]).toEqual(current()[0]);
    setFurnitureDesign(s, ids, {}, true);
    expect(current()).toEqual([undefined, undefined, { top: 'oak', trim: 'brass' }]);
  });
  it('round-trips an individual design and exports an independent v17 copy', async () => {
    const s = services();
    const id = placeCatalogItem(s, 'wall-table', { x: 0, y: 0 }).id;
    const design = { style: 'loft', top: '#928141' } as const;
    setFurnitureDesign(s, [id], design);
    const project = s.project.project;
    const table = parseProject(serializeProject(project)).floors[0]!.objects[0]!;
    expect(table.design).toEqual(design);
    expect(planParts(objectItem({ ...table, folded: true })).some((p) => p.color === design.top)).toBe(true);
    const copy = projectFileV17(project);
    const data = await copy.blob.text();
    expect(copy.name).toMatch(/-v17\.hausplan\.json$/);
    expect(JSON.parse(data).version).toBe(17);
    expect(parseProject(data).floors[0]!.objects[0]!.design).toBeUndefined();
    expect(project.floors[0]!.objects[0]!.design).toEqual(design);
  });
});
