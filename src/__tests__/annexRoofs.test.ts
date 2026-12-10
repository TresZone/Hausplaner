import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { type EditorServices, setAnnexRoof } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { parseProject, serializeProject } from '../io/projectJson';
import { annexParts, annexRoofDefaults, annexRoofOf, annexRoofSite, partAt, sideOverhangs } from '../model/buildingParts';
import { createEmptyProject, createWall } from '../model/factory';
import { rotatePlan } from '../model/projectCommands';
import { ProjectStore } from '../model/projectStore';
import { detectRooms, reconcileRooms } from '../model/rooms';
import { facePoint, solarLayout } from '../model/solar';
import { floorAbove } from '../model/stairs';
import { MODEL_VERSION, type AnnexRoof, type Floor, type Project, type Roof, type Vec2, type Wall } from '../model/types';
import { AppContext } from '../ui/AppContext';
import { PropertiesPanel } from '../ui/PropertiesPanel';
import { AnnexRoofLinks, AnnexRoofSettings, namedParts } from '../ui/RoofSettings';
import { createMaterials } from '../viewer3d/materials';
import { buildFloorRoof } from '../viewer3d/roofBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';

/**
 * Own roofs for single-storey parts (format 15): a two-storey house 10 × 8 m with a granny flat 5 × 5 m on its
 * right (east) side that has no floor above.
 */

const wall = (a: Vec2, b: Vec2, thickness = 30): Wall => createWall(a, b, { thickness, height: 255 });
const loop = (points: readonly Vec2[]): Wall[] => points.map((p, i) => wall(p, points[(i + 1) % points.length]!));
const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

function floorWith(walls: Wall[], elevation: number, extra: Partial<Floor> = {}): Floor {
  const base = createEmptyProject().floors[0]!;
  return { ...base, id: `floor-${elevation}`, name: elevation === 0 ? 'Erdgeschoss' : 'Obergeschoss', elevation, height: 280, walls, rooms: reconcileRooms([], detectRooms(walls)), ...extra };
}

function house(extra: Partial<Floor> = {}): Project {
  const groundWalls = [
    ...loop(rect(0, 0, 1000, 800)),
    wall({ x: 1000, y: 100 }, { x: 1500, y: 100 }),
    wall({ x: 1500, y: 100 }, { x: 1500, y: 600 }),
    wall({ x: 1500, y: 600 }, { x: 1000, y: 600 }),
  ];
  const ground = floorWith(groundWalls, 0, extra);
  const upper = floorWith(loop(rect(0, 0, 1000, 800)), 280, { roof: { kind: 'gable', pitch: 35, overhang: 50, ridge: 'x' } });
  return { ...createEmptyProject(), floors: [ground, upper] };
}

const surfaces = () => new SurfaceMaterials(new TextureCache(() => undefined));
const shed: Roof = { kind: 'shed', pitch: 10, overhang: 30, ridge: 'y' };

describe('parts of a house without a floor above', () => {
  it('finds the granny flat next to the two-storey house', () => {
    const [ground, upper] = house().floors;
    const parts = annexParts(ground!, upper!);
    expect(parts).toHaveLength(1);
    const [flat] = parts;
    expect(flat!.anchor.x).toBeGreaterThan(1000);
    expect(flat!.anchor.x).toBeLessThan(1500);
    // The room inside the walls: 4,7 × 4,7 m
    expect(flat!.area / 10_000).toBeCloseTo(4.7 * 4.7, 0);
    // The upper floor has nothing uncovered above it
    expect(annexParts(upper!, upper!)).toHaveLength(0);
  });

  it('roofs the rectangle over the part and its outer walls, without overhang towards the house', () => {
    const [ground, upper] = house().floors;
    const [part] = annexParts(ground!, upper!);
    const site = annexRoofSite(ground!, upper!, part!, shed)!;
    // Towards the house it ends at the outer face of the upper floor's wall (1015), elsewhere at the outer wall faces
    expect(site.bounds.minX).toBeGreaterThan(1010);
    expect(site.bounds.minX).toBeLessThanOrEqual(1016);
    expect(site.bounds.maxX).toBeCloseTo(1515, 0);
    expect(site.bounds.minY).toBeCloseTo(85, 0);
    expect(site.bounds.maxY).toBeCloseTo(615, 0);
    expect(site.attached).toEqual(['minX']);
    // On top of the walls, which reach up to the next floor
    expect(site.base).toBe(280);
    expect(sideOverhangs(shed, site)).toEqual({ minX: 0, maxX: 30, minY: 30, maxY: 30 });
  });

  it('leans a new shed roof against the house and runs a gable away from it', () => {
    const [ground, upper] = house().floors;
    const site = annexRoofSite(ground!, upper!, annexParts(ground!, upper!)[0]!, shed);
    // Ridge along y, high side at the smaller x: at the house
    expect(annexRoofDefaults(site, 'shed')).toEqual({ ridge: 'y' });
    expect(annexRoofDefaults(site, 'gable')).toEqual({ ridge: 'x' });
    expect(annexRoofDefaults(null, 'shed')).toEqual({ ridge: 'x' });
  });

  it('builds the own roof in 3D instead of the plain flat roof', () => {
    const plain = house();
    const anchor = annexParts(plain.floors[0]!, plain.floors[1]!)[0]!.anchor;
    const project = house({ annexRoofs: [{ ...shed, at: anchor }] });
    const [ground, upper] = project.floors;
    const group = buildFloorRoof(ground!, upper!, surfaces(), createMaterials().fascia)!;
    const box = new THREE.Box3().setFromObject(group);
    // Nothing over the two-storey part, 30 cm overhang on the free sides
    expect(box.min.x).toBeGreaterThan(10.1);
    expect(box.max.x).toBeCloseTo(15.45, 1);
    // The plain flat roof is gone (its parapet would stand on the walls)
    expect(group.getObjectByName('roof-gables')).toBeDefined();
    // The shed roof is highest at the house
    const covering = group.getObjectsByProperty('name', 'roof-covering')[0] as THREE.Mesh;
    const high = new THREE.Raycaster(new THREE.Vector3(10.3, 20, 3.5), new THREE.Vector3(0, -1, 0)).intersectObject(covering)[0]!;
    const low = new THREE.Raycaster(new THREE.Vector3(15, 20, 3.5), new THREE.Vector3(0, -1, 0)).intersectObject(covering)[0]!;
    expect(high.point.y).toBeGreaterThan(low.point.y + 0.5);
    // Without an own roof the part gets the plain flat roof as before
    const before = buildFloorRoof(plain.floors[0]!, plain.floors[1]!, surfaces(), createMaterials().fascia)!;
    expect(new THREE.Box3().setFromObject(before).max.x).toBeLessThan(15.2);
  });

  it('carries solar modules, also on racks on a flat roof', () => {
    const project = house();
    const [ground, upper] = project.floors;
    const part = annexParts(ground!, upper!)[0]!;
    const flat: Roof = { kind: 'flat', pitch: 0, overhang: 0, ridge: 'x', solar: { faces: ['a'], module: { length: 172, width: 113, watts: 430 }, portrait: false, margin: 50, mount: 'south' } };
    const site = annexRoofSite(ground!, upper!, part, flat);
    const layout = solarLayout(ground!, flat, 0, site);
    expect(layout.count).toBeGreaterThan(2);
    expect(layout.faces[0]!.rack?.tilt).toBe(15);
    // Every module lies on the part, not on the two-storey house
    for (const module of layout.faces[0]!.modules) expect(facePoint(layout.faces[0]!.face, module.along, module.up).x).toBeGreaterThan(1015);
    // And in 3D on top of the part's roof
    const withSolar = { ...ground!, annexRoofs: [{ ...flat, at: part.anchor }] };
    const group = buildFloorRoof(withSolar, upper!, surfaces(), createMaterials().fascia, { glass: new THREE.MeshBasicMaterial(), frame: new THREE.MeshBasicMaterial() })!;
    expect(group.getObjectByName('solar-racks')).toBeDefined();
  });
});

describe('file format 15', () => {
  it('saves and reads the own roofs of parts; unusable ones are left out', () => {
    const anchor = { x: 1250, y: 350 };
    const project = house({ annexRoofs: [{ ...shed, at: anchor }] });
    const read = parseProject(serializeProject(project));
    expect(read.version).toBe(MODEL_VERSION);
    expect(MODEL_VERSION).toBeGreaterThanOrEqual(15);
    expect(read.floors[0]!.annexRoofs).toEqual([{ ...shed, at: anchor }]);
    const data = JSON.parse(serializeProject(project)) as { floors: Array<{ annexRoofs?: unknown[] }> };
    data.floors[0]!.annexRoofs = [{ kind: 'flat' }, 'nonsense', { kind: 'gable', at: { x: 1300, y: 300 } }];
    const repaired = parseProject(JSON.stringify(data));
    expect(repaired.floors[0]!.annexRoofs).toHaveLength(1);
    expect(repaired.floors[0]!.annexRoofs![0]!.at).toEqual({ x: 1300, y: 300 });
  });

  it('opens format 14 files unchanged: parts keep the plain flat roof', () => {
    const data = JSON.parse(serializeProject(house())) as { version: number };
    data.version = 14;
    const read = parseProject(JSON.stringify(data));
    expect(read.version).toBe(MODEL_VERSION);
    expect(read.floors[0]!.annexRoofs).toBeUndefined();
  });

  it('keeps the roof with its part when the plan is turned', () => {
    const project = house();
    const anchor = annexParts(project.floors[0]!, project.floors[1]!)[0]!.anchor;
    const withRoof = { ...project, floors: [{ ...project.floors[0]!, annexRoofs: [{ ...shed, at: anchor }] }, project.floors[1]!] };
    const store = new ProjectStore(withRoof);
    store.execute(rotatePlan(withRoof, 90));
    const [ground, upper] = store.project.floors;
    const roof = ground!.annexRoofs![0]!;
    // A quarter turn: the ridge turns with the plan
    expect(roof.ridge).toBe('x');
    const part = partAt(annexParts(ground!, upper!), roof.at);
    expect(part).toBeDefined();
    expect(annexRoofOf(ground!, part!)).toBe(roof);
  });
});

describe('panel "Dach" for parts', () => {
  const services = (project: Project): EditorServices => ({ project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) });

  it('names the part after its side of the house', () => {
    const [part] = namedParts(house());
    expect(part!.name).toBe('Anbau Ost');
    expect(part!.floor.name).toBe('Erdgeschoss');
    expect(part!.roof).toBeUndefined();
  });

  it('sets, changes and removes the roof of a part with undo', () => {
    const app = services(house());
    const ground = () => app.project.project.floors[0]!;
    const above = floorAbove(app.project.project, ground())!;
    const part = annexParts(ground(), above)[0]!;
    setAnnexRoof(app, ground().id, part.anchor, shed);
    expect(ground().annexRoofs).toEqual([{ ...shed, at: part.anchor }]);
    setAnnexRoof(app, ground().id, part.anchor, { ...shed, pitch: 12 });
    expect(ground().annexRoofs).toHaveLength(1);
    expect(ground().annexRoofs![0]!.pitch).toBe(12);
    setAnnexRoof(app, ground().id, part.anchor, null);
    expect(ground().annexRoofs).toBeUndefined();
    app.project.undo();
    expect((ground().annexRoofs as AnnexRoof[])[0]!.pitch).toBe(12);
  });

  it('shows the roof of the part on its floor and a link on the top floor', () => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    const app = services(house());
    const render = () => renderToStaticMarkup(createElement(AppContext.Provider, { value: app }, createElement(PropertiesPanel)));
    const ground = render();
    expect(ground).toContain('Dach des Anbaus');
    expect(ground).toContain('Schlichtes Flachdach');
    // Opened: the roof kinds, "Keins" is the plain flat roof here
    const group = renderToStaticMarkup(createElement(AnnexRoofSettings, { services: app, floor: app.project.project.floors[0]! }));
    expect(group).toContain('Anbau Ost');
    expect(group).toContain('Schlicht');
    expect(group).toContain('Sattel');
    app.editor.set({ activeFloorId: app.project.project.floors[1]!.id });
    expect(render()).toContain('data-group="roof"');
    const top = renderToStaticMarkup(createElement(AnnexRoofLinks, { services: app }));
    expect(top).toContain('Anbauten');
    expect(top).toContain('Dach einstellen');
    vi.unstubAllGlobals();
  });
});
