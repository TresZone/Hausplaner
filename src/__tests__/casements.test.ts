import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { windowPanes } from '../catalog/windows';
import { setOpeningProperties } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { parseProject, serializeProject } from '../io/projectJson';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import { ProjectStore } from '../model/projectStore';
import type { WindowMode } from '../model/types';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { createMaterials } from '../viewer3d/materials';
import { buildFloor, disposeGroup } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { DoorStates } from '../viewer3d/walk/doors';
import { WindowMotion, sashId } from '../viewer3d/windowMotion';
import { windowReflections } from '../viewer3d/windowReflections';

function sample(windowMode?: WindowMode, width = 160, partition = false) {
  const wall = createWall({ x: 0, y: 0 }, { x: 400, y: 0 }, { thickness: 24 });
  const opening = { ...createOpening('window', wall.id, 200, { width, height: 130, sillHeight: 90 }), windowMode };
  const walls = [wall];
  if (partition) walls.push(createWall({ x: 0, y: 60 }, { x: 200, y: 60 }));
  const floor = { ...createEmptyProject().floors[0]!, elevation: 275, walls, openings: [opening] };
  const materials = createMaterials(), surfaces = new SurfaceMaterials(new TextureCache()), furniture = new FurnitureLibrary();
  vi.spyOn(surfaces, 'visiting', 'get').mockReturnValue(true);
  const group = buildFloor(floor, new Set(), { materials, surfaces, furniture, mode: 'realistic', maxLamps: 0, lampsOn: false });
  const reflections = windowReflections(floor);
  group.add(reflections);
  const states = new DoorStates(), motion = new WindowMotion();
  motion.collect(group, states);
  const toggle = (id: string) => {
    states.toggle(id);
    states.step(.7);
    motion.apply(states);
  };
  const pick = (x: number, y = 4.3) => motion.pick(new THREE.Ray(new THREE.Vector3(x, y, 1.5), new THREE.Vector3(0, 0, -1)), 2.1);
  const glass = group.getObjectByName('window-glass:' + opening.id) as THREE.Mesh;
  const handles = group.children.find(o => (o as THREE.Mesh).material === materials.doorHandle);
  return { motion, toggle, pick, glass, handles, id: opening.id, reflections,
    dispose: () => { disposeGroup(group); furniture.dispose(); } };
}

describe('windows in the house', () => {
  it('lets both leaves of existing windows swing independently and moves the reflection of the opened side from the wall to the leaf', () => {
    const { motion, toggle, pick, glass, id, reflections, dispose } = sample();
    const left = sashId(id, 'left'), right = sashId(id, 'right');
    expect(pick(1.6)?.id).toBe(left);
    expect(pick(2.4)?.id).toBe(right);
    expect(pick(1.6, 1.55)).toBeNull();
    const position = glass.geometry.getAttribute('position');
    const before = position.array.slice();
    const panes = reflections.children.filter(p => p.name === 'glazing') as THREE.Mesh[];
    const leaves = reflections.children.filter(p => p.name === 'glazing-leaf');
    const [front, back] = panes.map(p => p.geometry.getAttribute('position')) as [THREE.BufferAttribute, THREE.BufferAttribute];
    const onLeaves = () => leaves.filter(p => !p.userData.emptyGlazing).length;
    expect(leaves).toHaveLength(4); // two casements, two faces
    expect(onLeaves()).toBe(0);
    const width = front.getX(1);
    toggle(left);
    expect(front.getX(0)).toBe(0);
    expect(front.getX(1)).toBe(width);
    expect(back.getX(1)).toBe(0);
    expect(back.getX(0)).toBe(-width);
    expect(onLeaves()).toBe(2);
    expect(new THREE.Box3().setFromObject(glass).max.z).toBeGreaterThan(.6);
    expect(position.array.slice(before.length / 2)).toEqual(before.slice(before.length / 2));
    expect(motion.obstacles()[0]!.polygon.some(p => p.y > .6)).toBe(true);
    expect(pick(1.6)?.id).toBe(left); // can close an edge-on leaf
    toggle(right);
    expect(panes.every(p => p.userData.emptyGlazing)).toBe(true);
    expect(onLeaves()).toBe(4);
    toggle(left);
    expect(front.getX(0)).toBe(-width);
    expect(front.getX(1)).toBe(0);
    toggle(right);
    expect(front.getX(1)).toBe(width);
    expect(position.array).toEqual(before);
    expect(onLeaves()).toBe(0);
    dispose();
  });

  it.each(['left', 'right'] as const)('keeps only the %s casement operable', mode => {
    const { pick, handles, dispose } = sample(mode);
    expect(pick(1.6)?.side).toBe(mode === 'left' ? 'left' : undefined);
    expect(pick(2.4)?.side).toBe(mode === 'right' ? 'right' : undefined);
    const bounds = new THREE.Box3().setFromObject(handles!);
    expect(mode === 'left' ? bounds.max.x < 2 : bounds.min.x > 2).toBe(true);
    dispose();
  });

  it.each([90, 160])('uses one continuous fixed pane without handles at %i cm', width => {
    const { motion, pick, handles, dispose } = sample('fixed', width);
    expect(motion.obstacles()).toHaveLength(1);
    expect(handles).toBeUndefined();
    expect(pick(2)).toBeNull();
    dispose();
  });

  it('does not open a window through a partition', () => {
    const { pick, dispose } = sample('openable', 160, true);
    expect(pick(1.6)).toBeNull();
    expect(pick(2.4)?.side).toBe('right');
    dispose();
  });

  it('retains the selection on undo, export and resize, with a single active sash at 110 cm', () => {
    const plan = createEmptyProject(), wall = createWall({ x: 0, y: 0 }, { x: 600, y: 0 });
    const openings = [150, 450].map(offset => createOpening('window', wall.id, offset, { width: 160, height: 130, sillHeight: 90 }));
    const floor = { ...plan.floors[0]!, walls: [wall], openings };
    const project = new ProjectStore({ ...plan, floors: [floor] });
    const services = { project, editor: new EditorStore(floor.id) };
    const ids = openings.map(o => o.id);
    const saved = () => parseProject(serializeProject(project.project)).floors[0]!.openings;
    expect(setOpeningProperties(services, ids, { windowMode: 'right' })).toBe(true);
    expect(saved().map(o => o.windowMode)).toEqual(['right', 'right']);
    project.undo();
    expect(saved().every(o => o.windowMode === undefined)).toBe(true);
    project.redo();
    setOpeningProperties(services, ids, { width: 110 });
    expect(windowPanes(saved()[0]!)).toEqual([{ side: 'single', opens: true }]);
    setOpeningProperties(services, ids, { width: 151 });
    expect(windowPanes(saved()[1]!)).toEqual([{ side: 'left', opens: false }, { side: 'right', opens: true }]);
    expect(parseProject(serializeProject(project.project).replaceAll('"right"', '"invalid"')).floors[0]!.openings[0]!.windowMode).toBeUndefined();
  });
});
