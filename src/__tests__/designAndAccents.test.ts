import * as THREE from 'three';
import { describe, it, expect } from 'vitest';
import { groundFloor } from '../model/cellar';
import { catalogBase, readDesign, designPart, zoneOf, samples } from '../catalog/design';
import { channelsFor, defaultCove, defaultLed, readCove, readIndirect } from '../catalog/accents';
import { captureDesign, matchDesigns, readLibrary } from '../catalog/designLibrary';
import { CATALOG, findCatalogItem } from '../catalog/catalog';
import { objectItem } from '../catalog/objectItem';
import { createPlacedObject } from '../catalog/placement';
import { planParts } from '../catalog/symbol';
import { createEmptyProject, createWall } from '../model/factory';
import type { PlacedObject, FurnitureDesign, Room } from '../model/types';
import { createSampleProject } from '../model/sampleProject';
import { ProjectStore } from '../model/projectStore';
import { EditorStore } from '../editor2d/editorState';
import { activeFloor, type EditorServices, setFurnitureDesign } from '../editor2d/actions';
import { applyCaptured, changeCove, changeLeds, changeLibrary } from '../editor2d/finishes';
import { parseProject, serializeProject } from '../io/projectJson';
import { projectFileV17 } from '../io/projectFile';
import { accentLines, ceilingInset, mountedLights } from '../viewer3d/accentLines';
import { RoomLight } from '../viewer3d/roomLight';
import { packLines, AccentField } from '../viewer3d/accentField';
import { designedModel } from '../viewer3d/designModels';
import { withSplash } from '../viewer3d/furnitureOptions';
import { FurnitureLibrary, lampPositions } from '../viewer3d/furniture';
import { ledMeshes } from '../viewer3d/ledMeshes';
import { snapshot } from '../viewer3d/architecturePhoto';
import { pointInPolygon } from '../utils/geometry';

const piece = (id: string, options: Partial<PlacedObject> = {}): PlacedObject => ({
  ...createPlacedObject(findCatalogItem(id), { x: 0, y: 0 }),
  ...options,
});
const floorOf = (...objects: PlacedObject[]) => ({ ...createEmptyProject().floors[0]!, objects });
const setup = (): EditorServices => {
  // Without the template the example house brings along
  const { designs: _designs, ...project } = createSampleProject();
  return { project: new ProjectStore(project), editor: new EditorStore(groundFloor(project)!.id) };
};
const geometry = (id: string, design: FurnitureDesign) => {
  const c = objectItem(piece(id, { design }));
  return designedModel(c, c.parts, true, false);
};
describe('Reusable designs and independent details', () => {
  it('names, renames and removes saved collections independently from live items and supports undo', () => {
    const s = setup();
    const chairs = [piece('chair-cantilever', { design: { style: 'loft' } }), piece('chair-cantilever', { design: { style: 'coast' } })];
    expect(changeLibrary(s, '  Wohnen  ', chairs)).toBe(true);
    expect(changeLibrary(s, 'Wohnen', chairs)).toBe(false);
    expect(changeLibrary(s, 'Abend', undefined, 'Wohnen')).toBe(true);
    const saved = parseProject(serializeProject(s.project.project)).designs!;
    expect(saved[0]!.name).toBe('Abend');
    expect(saved[0]!.entries).toEqual(captureDesign(chairs));
    const targets = activeFloor(s).objects.filter((o) => o.catalogId === 'chair-cantilever');
    expect(applyCaptured(s, targets, saved[0]!.entries)).toBe(targets.length);
    expect(
      activeFloor(s)
        .objects.filter((o) => o.catalogId === 'chair-cantilever')
        .map((o) => o.design?.style),
    ).toEqual(targets.map((_, i) => (i % 2 ? 'coast' : 'loft')));
    s.project.undo();
    expect(activeFloor(s).objects.filter((o) => o.catalogId === 'chair-cantilever')).toEqual(targets);
    changeLibrary(s, 'Abend', undefined, 'Abend', true);
    expect(s.project.project.designs).toBeUndefined();
    s.project.undo();
    expect(s.project.project.designs).toEqual(saved);
  });
  it('transfers matching surfaces only and ignores unrelated or malformed clipboard entries', () => {
    const source = piece('kitchen-base', { design: { body: 'sage', splash: 'oak', handles: 'rail' } });
    const dest = piece('wall-cabinet'),
      chair = piece('rug', { design: { textile: 'linen' } });
    const result = matchDesigns(captureDesign([source]), [dest, chair]);
    expect(result.get(dest.id)?.design).toEqual({ upper: 'sage', handles: 'rail' });
    expect(result.has(chair.id)).toBe(false);
    expect(readLibrary([{}, null, { name: 'invalid', entries: [{ catalogId: 'absent' }] }])).toBeUndefined();
  });
  it('never applies a base finish to a wall cabinet in the same selection', () => {
    const s = setup();
    const base = activeFloor(s).objects.find((o) => o.catalogId === 'kitchen-base')!;
    const wall = activeFloor(s).objects.find((o) => o.catalogId === 'wall-cabinet')!;
    const ids = [base.id, wall.id];
    const current = (id: string) => activeFloor(s).objects.find((o) => o.id === id)!.design;
    const before = current(wall.id);
    setFurnitureDesign(s, ids, { body: 'pine' });
    expect(current(wall.id)).toEqual(before);
    setFurnitureDesign(s, ids, { upper: 'sage' });
    expect(current(wall.id)).toEqual({ ...before, upper: 'sage' });
    expect(current(base.id)?.body).toBe('pine');
    expect(current(base.id)?.upper).toBeUndefined();
  });
  it('keeps upper and lower doors distinct even in one compact fitted kitchen', () => {
    const c = objectItem(piece('kitchen-row', { design: { upper: 'sage', body: 'oak' } }));
    for (const z of ['body', 'upper'] as const) {
      const parts = c.parts.filter((p) => zoneOf(c, p) === z);
      expect(parts.length).toBeGreaterThan(1);
      expect(parts.every((p) => designPart(c, p).color === (z === 'body' ? samples.oak.color : samples.sage.color))).toBe(
        true,
      );
    }
    const p = {
      ...createEmptyProject(),
      floors: [
        floorOf(piece('kitchen-row', { design: { body: 'ocean' } }), piece('wall-cabinet', { design: { body: 'sage' } })),
      ],
      version: 18,
    };
    expect(parseProject(JSON.stringify(p)).floors[0]!.objects.map((o) => o.design)).toEqual([
      { body: 'ocean', upper: 'ocean' },
      { upper: 'sage' },
    ]);
  });
  it('does not drop the oven and fridge pulls when removing cabinet hardware', () => {
    const row = geometry('kitchen-row', { handles: 'push' });
    // Standard fridge pulls become round rails with separate mounts in the visit.
    expect(row.filter((p) => p.x === -144 && p.w === 1.18).map((p) => p.h)).toEqual([50, 30]);
    expect(row.filter((p) => p.x === 80 && p.w === 1.18).map((p) => p.h)).toEqual([44]);
    expect(row.some((p) => p.pull)).toBe(false);
    const c = objectItem(piece('kitchen-base', { design: { handles: 'push' } }));
    expect(planParts(c).some((p) => p.pull)).toBe(false);
    for (const handles of ['button', 'rail', 'bridge'] as const) {
      const pulls = geometry('kitchen-island', { handles, style: 'atelier' }).filter((p) => p.pull);
      expect(pulls.length).toBeGreaterThan(8);
      expect(geometry('kitchen-island-flush', { handles }).some((p) => p.pull)).toBe(true);
    }
  });
  it('fits splashbacks under window sills and returns them around mirrored corners', () => {
    const f = groundFloor(createSampleProject())!;
    const sink = f.objects.find((o) => o.catalogId === 'kitchen-sink')!;
    const tiles = withSplash(objectItem(sink), { ...sink, design: { splash: 'tile' } }, f).parts.filter(
      (p) => p.zone === 'fixed',
    );
    expect(tiles.length).toBeGreaterThan(2);
    expect(tiles.every((p) => p.z + p.h <= 110)).toBe(true);
    for (const splash of ['tile', 'oak', 'marble', 'glass'] as const) {
      const o = piece('kitchen-corner', { mirrored: true, design: { splash } });
      const c = withSplash(objectItem(o), o);
      expect(c.parts.some((p) => p.zone === 'fixed' && p.x > 50 && p.d > 5)).toBe(true);
    }
  });
  it('builds different physical feet and cushions, preserving catalog dimensions and sit anchors', () => {
    const id = 'sofa-3',
      raw = findCatalogItem(id);
    const positions = new Set<number>();
    for (const padding of ['cloud', 'box', 'tuft'] as const) {
      const c = objectItem(piece(id, { design: { padding, legs: 'brass' } }));
      expect(c.seats).toEqual(raw.seats);
      expect(c.height).toBe(raw.height);
      const model = designedModel(c, c.parts, true, true);
      expect(model.filter((p) => p.z === 0 && p.zone === 'fixed')).toHaveLength(4);
      const g = model.find((p) => p.mesh && p.w > 35 && p.z >= 32 && p.z < 35)!.mesh!();
      g.computeBoundingBox();
      positions.add(g.boundingBox!.max.y);
      g.dispose();
    }
    expect(positions.size).toBe(3);
    expect(
      readDesign(findCatalogItem('fridge'), { legs: 'brass', padding: 'box', handles: 'push', splash: 'glass' }),
    ).toBeUndefined();
  });
  it('never applies an unrelated detail or loses a saved lighting channel on style changes', () => {
    const s = setup(),
      o = activeFloor(s).objects.find((a) => a.catalogId === 'kitchen-base')!;
    setFurnitureDesign(s, [o.id], { style: 'country', legs: 'round', handles: 'push' }, true);
    const current = activeFloor(s).objects.find((a) => a.id === o.id)!;
    expect(current.design).toEqual({ style: 'country', handles: 'push' });
    expect(current.indirect).toEqual(o.indirect);
  });
});

describe('Linear lighting', () => {
  it('handles every supported object and checks finite coordinates, orientation and reach', () => {
    for (const c of CATALOG) {
      for (const key of channelsFor(c.id)) {
        const o = piece(c.id, {
          indirect: { [key]: defaultLed },
          rotation: 37,
          mirrored: true,
          scale: { x: 1.17, y: 0.8, z: 1.2 },
        });
        const strips = accentLines(floorOf(o));
        expect(strips.length, c.id).toBeGreaterThan(0);
        for (const strip of strips) {
          expect([...strip.a, ...strip.b, ...strip.axis, ...strip.barrier].every(Number.isFinite), c.id).toBe(true);
          expect(strip.axis.length()).toBeCloseTo(1);
          expect(strip.b.clone().sub(strip.a).dot(strip.axis)).toBeCloseTo(0);
        }
      }
    }
  });
  it('uses the front edge of every stair step and follows mirrored and custom flights', () => {
    for (const id of ['stair-straight', 'stair-l-left', 'stair-l-right', 'stair-spiral', 'stair-custom']) {
      const o = piece(id, { indirect: { step: defaultLed } });
      const steps = accentLines(floorOf(o));
      expect(steps.length, id).toBeGreaterThan(8);
      expect(steps.every((line, i) => !i || line.a.y > steps[i - 1]!.a.y)).toBe(true);
    }
  });
  it('keeps the mattress and sleeping anchors above the recessed base without projecting legs', () => {
    for (const id of ['boxspring-bed', 'double-bed', 'single-bed']) {
      const bed = piece(id, { indirect: { base: defaultLed } });
      const item = objectItem(bed);
      expect(catalogBase(item)).toBe(id);
      expect(item.seats).toEqual(findCatalogItem(id).seats);
      expect(item.parts.some((p) => p.z === 0 && p.d < 10 && p.w < 10)).toBe(false);
      expect(accentLines(floorOf(bed))).toHaveLength(4);
    }
  });
  it('matches colored geometry to dimension changes and omits the original warm light for a tuned strip', () => {
    const o = piece('led-task', {
      rotation: 90,
      elevation: 140,
      scale: { x: 2, y: 1, z: 1 },
      indirect: { strip: { color: '#0000ff', power: 1.3 } },
    });
    const [line] = accentLines(floorOf(o));
    expect(line!.a.distanceTo(line!.b)).toBeCloseTo(1.176);
    expect(line!.a.x).toBeCloseTo(line!.b.x);
    expect(line!.color.b).toBe(1);
    expect(line!.color.r).toBe(0);
    expect(lampPositions([o])).toHaveLength(0);
  });
  it('places a continuous cove inside a concave room in either winding', () => {
    const polygon = [
      [0, 0],
      [400, 0],
      [400, 200],
      [200, 200],
      [200, 360],
      [0, 360],
    ].map(([x, y]) => ({ x: x!, y: y! }));
    for (const vertices of [polygon, [...polygon].reverse()]) {
      const room: Room = { name: 'L', id: 'r', polygon: vertices, cove: defaultCove };
      const inset = ceilingInset(room);
      expect(inset).toHaveLength(6);
      expect(inset.every((point) => pointInPolygon(point, room.polygon))).toBe(true);
    }
    const f = groundFloor(createSampleProject())!;
    const adjusted = mountedLights(f);
    expect(adjusted.objects.some((o, i) => o.elevation < f.objects[i]!.elevation)).toBe(true);
    expect(mountedLights(f)).toBe(adjusted);
  });
  it.each([1, 1.2])('hangs every lamp from the suspended ceiling, canopy included (height x %f)', (z) => {
    const looks: [string, FurnitureDesign?][] = [['ceiling-lamp'], ['spot-rail'], ['ventilation-valve'], ['pendant-lamp'], ['globe-brass'],
      ...(['nordic', 'loft', 'country', 'atelier', 'coast'] as const).map((style): [string, FurnitureDesign] => ['pendant-lamp', { style }])];
    const polygon = [[0, 0], [400, 0], [400, 400], [0, 400]].map(([x, y]) => ({ x: x!, y: y! }));
    const heights = (group: THREE.Object3D) => {
      const { min, max } = new THREE.Box3().setFromObject(group, true);
      return [min.y * 100, max.y * 100] as const;
    };
    for (const finishSize of [undefined, 512] as const)
      for (const [id, design] of looks)
        for (const drop of [8, 13, 35]) {
          const item = findCatalogItem(id);
          const lamp = piece(id, { position: { x: 200, y: 200 }, scale: { x: 1, y: 1, z }, elevation: 250 - item.height * z, ...(design ? { design } : {}) });
          const room: Room = { name: 'R', id: 'r', polygon, cove: { ...defaultCove, drop } };
          const floor = { ...floorOf(lamp), walls: [createWall(polygon[0]!, polygon[1]!)], rooms: [room] };
          const furniture = new FurnitureLibrary();
          furniture.configure({ mode: 'realistic', textureSize: 64, detailed: false, ...(finishSize ? { finishSize } : {}) });
          const [shade] = heights(furniture.build([lamp], new Set(), floor));
          const [bottom, top] = heights(furniture.build(mountedLights(floor).objects, new Set(), floor));
          const name = `${id} ${design?.style ?? ''} ${drop} ${finishSize ?? ''}`;
          expect(top, name).toBeCloseTo(250 - drop, 0);
          // The shade of a pendant lamp stays where it was planned; the others come down as a whole
          expect(bottom, name).toBeCloseTo(['pendant-lamp', 'globe-brass'].includes(id) ? shade : shade - drop, 0);
          furniture.dispose();
        }
  });
  it('leaves lamps next to the panel at the ceiling and never pushes a canopy into its shade', () => {
    const polygon = [[0, 0], [400, 0], [400, 400], [0, 400]].map(([x, y]) => ({ x: x!, y: y! }));
    const room: Room = { name: 'R', id: 'r', polygon, cove: { ...defaultCove, drop: 35 } };
    const beside = piece('pendant-lamp', { position: { x: 5, y: 200 }, elevation: 160 });
    const high = piece('globe-brass', { position: { x: 200, y: 200 }, elevation: 190 });
    const floor = { ...floorOf(beside, high), walls: [createWall(polygon[0]!, polygon[1]!)], rooms: [room] };
    const [first, second] = mountedLights(floor).objects;
    expect(first).toBe(beside);
    expect(second!.elevation + objectItem(second!).height).toBeCloseTo(215);
    expect(objectItem(second!).height).toBe(76 - 35);
    expect(objectItem(high).height).toBe(76);
  });
  it('batches strip lighting in one re-usable field at the correct floor height', () => {
    const o = piece('tv-board', { indirect: { base: defaultLed, back: defaultLed } });
    const f = { ...floorOf(o), elevation: 290 };
    const field = new AccentField();
    field.prepare([f]);
    const texture = field.uniforms.ledCells.value!;
    expect(texture).toBeInstanceOf(THREE.DataTexture);
    expect(field.uniforms.ledOrigin.value.y).toBeGreaterThan(2);
    field.prepare([f]);
    expect(field.uniforms.ledCells.value).toBe(texture);
    let freed = false;
    texture.addEventListener('dispose', () => {
      freed = true;
    });
    field.prepare([]);
    expect(freed).toBe(true);
    expect(packLines([floorOf()])).toBeUndefined();
    field.dispose();
  });
  it('keeps the LED sampler reserved across lamp switches and cached split-view shaders', () => {
    const floor = floorOf(piece('tv-board', { indirect: { back: defaultLed } }));
    const lighting = new RoomLight();
    const material = new THREE.MeshStandardMaterial();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    const compile = () => {
      const shader = { uniforms: {}, fragmentShader: '#include <aomap_fragment>' } as Parameters<typeof material.onBeforeCompile>[0];
      material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
      return shader.uniforms;
    };
    lighting.prepareLines([floor], true);
    lighting.attach(mesh);
    const uniforms = compile();
    const sampler = uniforms.ledCells!.value;
    expect(sampler).toBeInstanceOf(THREE.DataTexture);
    const key = material.customProgramCacheKey();
    for (const on of [true, false, false, true]) {
      lighting.update(on ? 0 : 1, on);
      lighting.prepareLines([floor], true);
      lighting.attach(mesh);
      expect(material.customProgramCacheKey()).toBe(key);
      expect(uniforms.ledOn!.value).toBe(on);
      expect(uniforms.ledCells!.value).toBe(sampler);
    }
    lighting.prepareLines([floor], false);
    lighting.attach(mesh);
    expect(compile().ledCells!.value).toBe(sampler);
    lighting.dispose();
    mesh.geometry.dispose();
    material.dispose();
  });
  it('makes actual area lights for photos, including only switched-on emitters', () => {
    const f = floorOf(piece('mirror-cabinet', { indirect: { back: defaultLed } }));
    for (const on of [true, false]) {
      const scene = new THREE.Scene();
      scene.add(...ledMeshes(f, on));
      const still = snapshot(scene, new THREE.PerspectiveCamera());
      expect(still.children.filter((x) => x instanceof THREE.RectAreaLight)).toHaveLength(on ? 4 : 0);
    }
  });
  it('round-trips edits and designs, validates colors and strips extensions from legacy copies', async () => {
    const s = setup(),
      f = activeFloor(s),
      room = f.rooms.find((r) => r.cove)!;
    changeCove(s, room.id, { ...defaultCove, gap: 20 });
    expect(activeFloor(s).rooms.find((r) => r.id === room.id)?.cove?.gap).toBe(20);
    s.project.undo();
    expect(activeFloor(s).rooms.find((r) => r.id === room.id)?.cove).toEqual(room.cove);
    changeLeds(s, f.objects, 'base', { color: '#bead09' });
    changeLibrary(
      s,
      'Beispiel',
      f.objects.filter((o) => o.catalogId === 'kitchen-base'),
    );
    const imported = parseProject(serializeProject(s.project.project));
    expect(groundFloor(imported)!.objects.find((o) => o.catalogId === 'kitchen-base')!.indirect?.base?.color).toBe('#bead09');
    expect(groundFloor(imported)!.rooms.find((r) => r.cove)?.cove).toEqual(room.cove);
    const legacy = await projectFileV17(s.project.project).blob.text();
    expect(legacy).not.toMatch(/"(cove|design|indirect|designs)":/);
    expect(parseProject(legacy).floors).toHaveLength(3);
    expect(readIndirect('chair', { step: defaultLed })).toBeUndefined();
    expect(readCove({ color: 'bad', power: 1 })).toBeUndefined();
    expect(readCove({ ...defaultLed, power: 5, drop: 60, gap: 1 })).toEqual({ ...defaultLed, power: 2, drop: 35, gap: 8 });
  });
});
