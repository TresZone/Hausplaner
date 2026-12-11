import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CATALOG, findCatalogItem, matchesSearch, UNKNOWN_ITEM } from '../catalog/catalog';
import { cornerShelf, openShelf } from '../catalog/items/living';
import { wallTable } from '../catalog/items/kitchen';
import { openCornerWardrobe, openWardrobe } from '../catalog/items/sleeping';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject } from '../catalog/placement';
import type { Part } from '../catalog/types';
import { type EditorServices, placeCatalogItem, setOpenSides, toggleObjects } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { parseProject, serializeProject } from '../io/projectJson';
import { updateObjects } from '../model/commands';
import { createEmptyProject } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import { MODEL_VERSION, type Project } from '../model/types';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { MIRROR_REFLECTOR, MirrorReflections, mirrorFaces } from '../viewer3d/mirrors';
import { LOW_MEMORY_MAX_MIRRORS, PHOTO_PROFILE, QUALITY_PROFILES } from '../viewer3d/renderSettings';

const services = (project: Project = createEmptyProject()): EditorServices => ({
  project: new ProjectStore(project),
  editor: new EditorStore(project.floors[0]!.id),
});
const objectsOf = (s: EditorServices) => s.project.project.floors[0]!.objects;
const search = (query: string) => CATALOG.filter((item) => matchesSearch(item, query)).map((item) => item.id);

describe('new furniture (December wishes)', () => {
  it('has the wished items in the catalog', () => {
    for (const id of [
      'wall-table', 'wall-table-folded', 'bicycle', 'e-bike', 'fridge-side-by-side', 'fridge-french-door', 'heat-pump',
      'heat-pump-indoor', 'heat-pump-indoor-wall', 'hot-water-tank', 'ventilation-unit', 'ventilation-valve',
      'ventilation-wall', 'washbasin', 'washbasin-vanity', 'wardrobe-open', 'wardrobe-open-white', 'wardrobe-open-corner',
      'shelf-corner', 'shelf-corner-oak',
    ]) {
      expect(findCatalogItem(id), id).not.toBe(UNKNOWN_ITEM);
    }
  });

  it('finds items by other words and ignores spaces and hyphens in the search', () => {
    // "Side by Side" did not find the "Side-by-Side-Kühlschrank" before
    expect(search('side by side')).toContain('fridge-side-by-side');
    expect(search('Dachbodentreppe')).toContain('attic-ladder');
    expect(search('Bodentreppe')).toContain('attic-ladder');
    expect(search('KWL')).toContain('ventilation-unit');
    expect(search('Klapptisch')).toEqual(expect.arrayContaining(['wall-table', 'wall-table-folded']));
    expect(search('Fahrrad')).toEqual(expect.arrayContaining(['bicycle', 'e-bike']));
    expect(search('Waschbecken')).toEqual(expect.arrayContaining(['washbasin', 'washbasin-vanity']));
    expect(search('Kleiderstange')).toContain('wardrobe-open');
    expect(search('Wärmepumpe')).toEqual(expect.arrayContaining(['heat-pump', 'heat-pump-indoor']));
    expect(search('')).toHaveLength(CATALOG.length);
  });
});

describe('wall table that folds up and down', () => {
  it('switches between open and folded with the same size, place and turn, and undoes it', () => {
    const open = findCatalogItem('wall-table');
    const folded = findCatalogItem('wall-table-folded');
    expect(open.toggle?.id).toBe(folded.id);
    expect(folded.toggle?.id).toBe(open.id);
    expect([folded.width, folded.depth, folded.height]).toEqual([open.width, open.depth, open.height]);

    const s = services();
    const placed = placeCatalogItem(s, 'wall-table', { x: 100, y: 200 });
    // Resized to 120 × 80 cm and turned
    const floor = s.project.project.floors[0]!;
    s.project.execute(updateObjects(floor, new Map([[placed.id, { scale: { x: 1.5, y: 80 / 60, z: 1 }, rotation: 90 }]])));
    toggleObjects(s, [placed.id]);
    const after = objectsOf(s)[0]!;
    expect(after).toMatchObject({ catalogId: 'wall-table-folded', position: placed.position, rotation: 90, scale: { x: 1.5, y: 80 / 60, z: 1 } });
    toggleObjects(s, [placed.id]);
    expect(objectsOf(s)[0]!.catalogId).toBe('wall-table');
    s.project.undo();
    expect(objectsOf(s)[0]!.catalogId).toBe('wall-table-folded');
  });

  it('has a leg at the front when open and hangs flat at the wall when folded, at any size', () => {
    for (const size of [{ width: 80, depth: 60, height: 75 }, { width: 140, depth: 90, height: 75 }]) {
      const open = wallTable(size, false);
      const top = open.find((part) => part.w === size.width && part.h === 3)!;
      expect(top.z + top.h).toBeCloseTo(size.height);
      expect(top.y + top.d / 2).toBeCloseTo(size.depth / 2);
      const leg = open.find((part) => part.shape === 'cylinder' && part.h > 50)!;
      expect(leg.y).toBeGreaterThan(size.depth / 2 - 15);
      const folded = wallTable(size, true);
      for (const part of folded) {
        expect(part.y + part.d / 2).toBeLessThan(-size.depth / 2 + 10);
        expect(part.z).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

/** Side panels: full-height parts at the outer left or right edge. */
function sidePanels(parts: readonly Part[], width: number, height: number): { left: boolean; right: boolean } {
  const tall = parts.filter((part) => part.h >= height - 0.01 && part.w <= 3.01);
  return {
    left: tall.some((part) => part.x - part.w / 2 <= -width / 2 + 0.01),
    right: tall.some((part) => part.x + part.w / 2 >= width / 2 - 0.01),
  };
}

describe('shelves without side panels (format 16)', () => {
  it('leaves out the chosen side panels and lets the boards reach the edge', () => {
    const size = { width: 120, depth: 35, height: 180 };
    expect(sidePanels(openShelf(size, '#fff'), 120, 180)).toEqual({ left: true, right: true });
    expect(sidePanels(openShelf({ ...size, openLeft: true }, '#fff'), 120, 180)).toEqual({ left: false, right: true });
    expect(sidePanels(openShelf({ ...size, openRight: true }, '#fff'), 120, 180)).toEqual({ left: true, right: false });
    const boards = openShelf({ ...size, openLeft: true, openRight: true }, '#fff').filter((part) => part.h === 3);
    for (const board of boards) expect(board.w).toBeCloseTo(120);

    const wardrobe = { width: 160, depth: 55, height: 210 };
    expect(sidePanels(openWardrobe(wardrobe, '#fff'), 160, 210)).toEqual({ left: true, right: true });
    expect(sidePanels(openWardrobe({ ...wardrobe, openRight: true }, '#fff'), 160, 210)).toEqual({ left: true, right: false });
  });

  it('builds corner units with boards that run through the corner', () => {
    const shelf = cornerShelf({ width: 100, depth: 100, height: 180 }, '#fff');
    // No upright panel inside the corner: only the two back panels at the walls and the two arm ends
    const uprights = shelf.filter((part) => part.h === 180);
    expect(uprights).toHaveLength(4);
    const open = cornerShelf({ width: 100, depth: 100, height: 180, openLeft: true, openRight: true }, '#fff');
    expect(open.filter((part) => part.h === 180)).toHaveLength(2);
    expect(openCornerWardrobe({ width: 170, depth: 170, height: 210 }, '#fff').length).toBeGreaterThan(20);
  });

  it('keeps left and right as seen from the front on mirrored objects', () => {
    const shelf = createPlacedObject(findCatalogItem('shelf-open'), { x: 0, y: 0 });
    const plain = objectItem({ ...shelf, openSides: 'left' });
    const mirrored = objectItem({ ...shelf, openSides: 'left', mirrored: true });
    expect(sidePanels(plain.parts, 80, 180)).toEqual({ left: false, right: true });
    expect(sidePanels(mirrored.parts, 80, 180)).toEqual({ left: false, right: true });
    // Items without side panels to leave out ignore the value
    const sofa = createPlacedObject(findCatalogItem('sofa-3'), { x: 0, y: 0 });
    expect(objectItem({ ...sofa, openSides: 'both' })).toBe(objectItem(sofa));
  });

  it('sets the side panels with undo and keeps them when saving and loading', () => {
    const s = services();
    const shelf = placeCatalogItem(s, 'shelf-open', { x: 0, y: 0 });
    const sofa = placeCatalogItem(s, 'sofa-3', { x: 300, y: 0 });
    setOpenSides(s, [shelf.id, sofa.id], 'right');
    expect(objectsOf(s).find((o) => o.id === shelf.id)?.openSides).toBe('right');
    expect(objectsOf(s).find((o) => o.id === sofa.id)?.openSides).toBeUndefined();
    const loaded = parseProject(serializeProject(s.project.project));
    expect(loaded.floors[0]!.objects.find((o) => o.id === shelf.id)?.openSides).toBe('right');
    setOpenSides(s, [shelf.id], null);
    expect(objectsOf(s).find((o) => o.id === shelf.id)?.openSides).toBeUndefined();
    s.project.undo();
    expect(objectsOf(s).find((o) => o.id === shelf.id)?.openSides).toBe('right');
  });

  it('reads files of format 15 and ignores unknown side values', () => {
    expect(MODEL_VERSION).toBe(16);
    const project = createEmptyProject();
    const data = JSON.parse(serializeProject(project));
    data.version = 15;
    data.floors[0].objects = [
      { id: 'a', catalogId: 'shelf-open', position: { x: 0, y: 0 } },
      { id: 'b', catalogId: 'shelf-open', position: { x: 100, y: 0 }, openSides: 'middle' },
      { id: 'c', catalogId: 'chair', position: { x: 200, y: 0 }, openSides: 'left' },
    ];
    const objects = parseProject(JSON.stringify(data)).floors[0]!.objects;
    expect(objects).toHaveLength(3);
    for (const object of objects) expect(object.openSides).toBeUndefined();
  });
});

describe('real mirrors in the realistic view', () => {
  it('finds the flat mirror surfaces of the catalog items, facing the front', () => {
    const mirror = findCatalogItem('mirror');
    const faces = mirrorFaces(mirror);
    expect(faces).toHaveLength(1);
    const glass = mirror.parts.find((part) => part.color === '#d9e4ea')!;
    expect(faces[0]).toMatchObject({ shape: 'rect', w: glass.w, h: glass.h });
    expect(faces[0]!.y).toBeGreaterThan(glass.y + glass.d / 2);
    expect(mirrorFaces(findCatalogItem('mirror-round'))[0]?.shape).toBe('round');
    expect(mirrorFaces(findCatalogItem('mirror-cabinet'))).toHaveLength(2);
    expect(mirrorFaces(findCatalogItem('wardrobe-sliding'))).toHaveLength(1);
    expect(mirrorFaces(findCatalogItem('sofa-3'))).toHaveLength(0);
  });

  const mirrorScene = (reflections: boolean) => {
    const library = new FurnitureLibrary();
    library.configure({ mode: 'realistic', textureSize: 64, detailed: false, reflections });
    const objects = [0, 1, 2].map((i) => ({ ...createPlacedObject(findCatalogItem('mirror'), { x: i * 200, y: 0 }), elevation: 20 }));
    const group = library.build(objects, new Set());
    const scene = new THREE.Scene();
    scene.add(group);
    scene.updateMatrixWorld(true);
    return { scene, group, library };
  };
  const reflectors = (root: THREE.Object3D) => {
    const found: THREE.Object3D[] = [];
    root.traverse((object) => object.userData[MIRROR_REFLECTOR] && found.push(object));
    return found;
  };

  it('adds reflectors only when reflections are wanted (not in exported models)', () => {
    expect(reflectors(mirrorScene(true).group)).toHaveLength(3);
    expect(reflectors(mirrorScene(false).group)).toHaveLength(0);
  });

  it('lets only the nearest mirrors that face the camera reflect, as many as allowed', () => {
    const { scene } = mirrorScene(true);
    const mirrors = new MirrorReflections();
    mirrors.collect(scene);
    expect(mirrors.count).toBe(3);
    const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 100);
    const settings = { count: 1, scale: 0.5, width: 800, height: 600 };
    // In front of the first mirror (plan +y is three.js +z), looking at it
    camera.position.set(0, 1, 2.5);
    camera.lookAt(0, 1, 0);
    mirrors.update(camera, settings);
    expect(mirrors.active).toHaveLength(1);
    expect(mirrors.active[0]!.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(0);
    expect(mirrors.active[0]!.getRenderTarget().width).toBe(400);
    mirrors.update(camera, { ...settings, count: 3 });
    expect(mirrors.active.length).toBeGreaterThanOrEqual(2);
    // Behind the mirrors: none faces the camera
    camera.position.set(0, 1, -2.5);
    camera.lookAt(0, 1, 0);
    mirrors.update(camera, { ...settings, count: 3 });
    expect(mirrors.active).toHaveLength(0);
    // Quality "Niedrig" and VR: no reflections
    camera.position.set(0, 1, 2.5);
    camera.lookAt(0, 1, 0);
    mirrors.update(camera, { ...settings, count: 0 });
    expect(mirrors.active).toHaveLength(0);
  });

  it('keeps the reflections cheap: none on "Niedrig", few elsewhere, more only for a photo', () => {
    expect(QUALITY_PROFILES.low.mirrors).toBe(0);
    expect(QUALITY_PROFILES.medium.mirrors).toBeLessThanOrEqual(1);
    expect(QUALITY_PROFILES.high.mirrors).toBeLessThanOrEqual(3);
    expect(LOW_MEMORY_MAX_MIRRORS).toBeLessThanOrEqual(1);
    expect(PHOTO_PROFILE.mirrors).toBeGreaterThanOrEqual(QUALITY_PROFILES.high.mirrors);
    for (const profile of Object.values(QUALITY_PROFILES)) expect(profile.mirrorScale).toBeLessThanOrEqual(0.6);
  });
});
