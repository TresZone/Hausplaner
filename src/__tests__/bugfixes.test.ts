import { describe, expect, it, vi } from 'vitest';
import { CATALOG, findCatalogItem } from '../catalog/catalog';
import { solidFootprint } from '../catalog/collisionShape';
import { supportsDetail } from '../catalog/design';
import { createPlacedObject } from '../catalog/placement';
import { createEmptyProject, createSampleFloor } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import type { Floor, Project } from '../model/types';
import { type EditorServices, nudgeSelection } from '../editor2d/actions';
import { EditorStore, toolChoice } from '../editor2d/editorState';
import { fitText } from '../editor2d/textLayout';
import { ProjectStore } from '../model/projectStore';
import { createMaterials } from '../viewer3d/materials';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { buildFloor } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { buildObstacles, isFree } from '../viewer3d/walk/physics';

const baseFloor = (): Floor => createEmptyProject().floors[0]!;

const context = () => {
  const textures = new TextureCache();
  const surfaces = new SurfaceMaterials(textures);
  surfaces.configure('realistic', 64);
  const furniture = new FurnitureLibrary(textures);
  furniture.configure({ mode: 'realistic', textureSize: 64, detailed: true });
  return { materials: createMaterials(), surfaces, furniture, mode: 'realistic' as const, maxLamps: 0, lampsOn: false };
};

describe('floor-to-ceiling windows', () => {
  it('get a floor strip in the wall opening, so the lawn does not show through', () => {
    const base = createSampleFloor(baseFloor());
    const window = base.openings.find((o) => o.kind === 'window')!;
    const names = (floor: Floor) => {
      const list: string[] = [];
      buildFloor(floor, new Set(), context()).traverse((object) => list.push(object.name));
      return list;
    };
    expect(base.rooms.length).toBeGreaterThan(0);
    // A window with a sill: the wall below closes the opening
    expect(names(base)).not.toContain(`door-threshold:${window.id}`);
    const floorLevel = { ...base, openings: base.openings.map((o) => (o.id === window.id ? { ...o, sillHeight: 0, height: 220 } : o)) };
    expect(names(floorLevel)).toContain(`door-threshold:${window.id}`);
  });
});

describe('walking around L-shaped furniture', () => {
  it('a corner sofa only blocks where it stands, not in front of its short side', () => {
    const item = findCatalogItem('corner-sofa');
    expect(solidFootprint(item)).not.toBeNull();
    const sofa = createPlacedObject(item, { x: 0, y: 0 });
    const obstacles = buildObstacles({ ...baseFloor(), objects: [sofa] });
    // Size 260 × 180 cm: the long back runs along y = −90, the chaise on the right (x > 38) reaches the front.
    // In front of the left seats (x = −80, y = 70 cm) there is room to walk.
    expect(isFree({ x: -0.8, y: 0.75 }, obstacles)).toBe(true);
    // On the seats and on the chaise it is blocked
    expect(isFree({ x: -0.6, y: -0.4 }, obstacles)).toBe(false);
    expect(isFree({ x: 0.85, y: 0.6 }, obstacles)).toBe(false);
  });

  it('keeps the whole box for ordinary furniture', () => {
    expect(solidFootprint(findCatalogItem('sofa-3'))).toBeNull();
    expect(solidFootprint(findCatalogItem('coffee-table'))).toBeNull();
  });

  it('follows the mirrored corner sofa', () => {
    const sofa = { ...createPlacedObject(findCatalogItem('corner-sofa'), { x: 0, y: 0 }), mirrored: true };
    const obstacles = buildObstacles({ ...baseFloor(), objects: [sofa] });
    expect(isFree({ x: 0.8, y: 0.75 }, obstacles)).toBe(true);
    expect(isFree({ x: -0.85, y: 0.6 }, obstacles)).toBe(false);
  });
});

describe('choosing a tool while only 3D is visible', () => {
  it('shows the plan for drawing tools (the garden button did nothing in 3D)', () => {
    expect(toolChoice('3d', 'site', true)).toEqual({ tool: 'site', viewMode: '2d' });
    expect(toolChoice('3d', 'wall', false)).toEqual({ tool: 'wall', viewMode: 'split' });
    expect(toolChoice('3d', 'furniture', true)).toEqual({ tool: 'furniture' });
    expect(toolChoice('2d', 'site', true)).toEqual({ tool: 'site' });
  });
});

describe('labels in the plan', () => {
  // About 0.55 × font size per character, like a system font
  const measure = (text: string, size: number) => text.length * size * 0.55;

  it('wraps long labels instead of squeezing them', () => {
    const block = fitText('Wärmepumpe Innengerät', 80, 60, measure, { size: 13, minSize: 8 })!;
    expect(block.lines.length).toBeGreaterThan(1);
    for (const line of block.lines) expect(measure(line, block.size)).toBeLessThanOrEqual(80);
  });

  it('splits a single long word with a hyphen', () => {
    const block = fitText('Hauswirtschaftsraum', 70, 60, measure, { size: 13, minSize: 10 })!;
    expect(block.lines.length).toBeGreaterThan(1);
    expect(block.lines[0]!.endsWith('-')).toBe(true);
    expect(block.lines.join('').replace(/-/g, '')).toBe('Hauswirtschaftsraum');
  });

  it('keeps short labels on one line at full size and leaves out labels that cannot fit', () => {
    expect(fitText('Bad', 100, 30, measure, { size: 13, minSize: 8 })).toMatchObject({ lines: ['Bad'], size: 13 });
    expect(fitText('Abstellraum unter der Treppe', 20, 10, measure, { size: 13, minSize: 8 })).toBeNull();
  });
});

describe('fine moving and turning', () => {
  it('arrow keys move furniture and walls by a few centimeters, as one undo step', () => {
    const project = createEmptyProject();
    const floor = createSampleFloor(project.floors[0]!);
    const sofa = createPlacedObject(findCatalogItem('sofa-3'), { x: 100, y: 100 });
    const start: Project = { ...project, floors: [{ ...floor, objects: [sofa] }] };
    const services: EditorServices = { project: new ProjectStore(start), editor: new EditorStore(floor.id) };
    const wall = floor.walls[0]!;
    services.editor.set({ selectedIds: [sofa.id, wall.id] });
    nudgeSelection(services, { x: 1, y: 0 });
    nudgeSelection(services, { x: 0, y: 10 });
    const after = services.project.project.floors[0]!;
    expect(after.objects[0]!.position).toEqual({ x: 101, y: 110 });
    const moved = after.walls.find((w) => w.id === wall.id)!;
    expect(moved.start).toEqual({ x: wall.start.x + 1, y: wall.start.y + 10 });
    services.project.undo();
    expect(services.project.project.floors[0]!.objects[0]!.position).toEqual({ x: 100, y: 100 });
  });
});

describe('merged furniture', () => {
  it.each([
    ['planning', false, undefined],
    ['realistic', false, undefined],
    ['realistic', true, undefined],
    ['realistic', true, 512],
  ] as const)('keeps every part of every piece (%s, detailed %s, finish %s)', (mode, detailed, finishSize) => {
    // Three.js reports parts it cannot merge and drops the whole group: legs or cushions would be missing
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const furniture = new FurnitureLibrary();
    furniture.configure({ mode, textureSize: 64, detailed, ...(finishSize ? { finishSize } : {}) });
    const pieces = [
      ...CATALOG.map((item) => createPlacedObject(item, { x: 0, y: 0 })),
      // A padded seat is shaded, the frame it shares its fabric with is not
      ...CATALOG.filter((item) => supportsDetail(item, 'padding')).flatMap((item) =>
        (['box', 'cloud', 'tuft'] as const).map((padding) => ({ ...createPlacedObject(item, { x: 0, y: 0 }), design: { padding } }))),
      ...createSampleProject().floors.flatMap((floor) => floor.objects),
    ];
    const broken = new Set<string>();
    for (const piece of pieces) {
      errors.mockClear();
      furniture.build([piece], new Set());
      if (errors.mock.calls.length > 0) broken.add(`${piece.catalogId} ${JSON.stringify(piece.design ?? {})}`);
    }
    furniture.dispose();
    errors.mockRestore();
    expect([...broken]).toEqual([]);
    // Builds the whole catalog: over 5 s on a slow or busy machine
  }, 30_000);
});
