import { describe, expect, it } from 'vitest';
import { type EditorServices, setViewRotation, shiftFloor } from '../editor2d/actions';
import { twistTurn, TWIST_START } from '../editor2d/EditorController';
import { EditorStore } from '../editor2d/editorState';
import { angleDelta, screenToWorld, snapViewRotation, worldToScreen } from '../editor2d/viewport';
import { createEmptyProject, createFloor, createWall } from '../model/factory';
import { DEFAULT_ROOF, moveFloor } from '../model/projectCommands';
import { ProjectStore } from '../model/projectStore';
import type { Floor, Project } from '../model/types';

describe('turning the plan view by hand', () => {
  it('snaps to right angles when close and keeps other angles', () => {
    expect(snapViewRotation(2)).toBe(0);
    expect(snapViewRotation(357)).toBe(0);
    expect(snapViewRotation(93)).toBe(90);
    expect(snapViewRotation(-90)).toBe(270);
    expect(snapViewRotation(45)).toBe(45);
    expect(snapViewRotation(123.456)).toBe(123.5);
  });

  it('measures turns across 0° the short way', () => {
    expect(angleDelta(350, 10)).toBe(20);
    expect(angleDelta(10, 350)).toBe(-20);
    expect(angleDelta(-170, 170)).toBe(-20);
  });

  it('only turns with two fingers once the twist is clear, then smoothly from 0', () => {
    expect(twistTurn(TWIST_START - 1)).toBe(0);
    expect(twistTurn(-(TWIST_START - 1))).toBe(0);
    expect(twistTurn(TWIST_START + 5)).toBe(5);
    expect(twistTurn(-(TWIST_START + 5))).toBe(-5);
  });

  it('turns around the middle of the plan and keeps the point there', () => {
    const project = createEmptyProject('Test', 'offline');
    const editor = new EditorStore(project.floors[0]!.id);
    editor.set({ viewportWidth: 800, viewportHeight: 600 });
    const services: EditorServices = { project: new ProjectStore(project), editor };
    const middle = { x: 400, y: 300 };
    const before = screenToWorld(editor.get().view, middle);
    setViewRotation(services, 30);
    const view = editor.get().view;
    expect(view.rotation).toBe(30);
    const after = worldToScreen(view, before);
    expect(after.x).toBeCloseTo(400);
    expect(after.y).toBeCloseTo(300);
    setViewRotation(services, 0);
    expect(editor.get().view.rotation).toBeUndefined();
  });
});

/** Three floors: ground floor with a wall, upper floor with a custom name, attic with the roof. */
function threeFloors(): Project {
  const empty = createEmptyProject('Test', 'offline');
  const ground: Floor = { ...empty.floors[0]!, name: 'Erdgeschoss', height: 300, walls: [createWall({ x: 0, y: 0 }, { x: 500, y: 0 })] };
  const upper: Floor = { ...createFloor('Obergeschoss', 300), height: 260 };
  const attic: Floor = { ...createFloor('Dachgeschoss', 560), height: 250, roof: DEFAULT_ROOF };
  return { ...empty, floors: [ground, upper, attic] };
}

describe('swapping floors', () => {
  it('moves a floor up with everything on it; level names and the roof stay on their level', () => {
    const project = threeFloors();
    const [ground, upper] = project.floors as [Floor, Floor, Floor];
    const command = moveFloor(project, ground.id, 'up')!;
    const result = command.apply(project);
    const moved = result.floors.find((floor) => floor.id === ground.id)!;
    const other = result.floors.find((floor) => floor.id === upper.id)!;
    // The former ground floor (with its wall and its 300 cm height) is now the upper floor
    expect(moved.walls).toHaveLength(1);
    expect(moved.height).toBe(300);
    expect(moved.name).toBe('Obergeschoss');
    expect(moved.elevation).toBe(260);
    expect(other.name).toBe('Erdgeschoss');
    expect(other.elevation).toBe(0);
    // The attic sits on top of both, still with the roof
    const attic = result.floors.find((floor) => floor.name === 'Dachgeschoss')!;
    expect(attic.elevation).toBe(560);
    expect(attic.roof).toEqual(DEFAULT_ROOF);
    expect(command.revert(result)).toEqual(project);
  });

  it('keeps the roof on the top level when the top floor moves down', () => {
    const project = threeFloors();
    const attic = project.floors[2]!;
    const result = moveFloor(project, attic.id, 'down')!.apply(project);
    const sorted = [...result.floors].sort((a, b) => a.elevation - b.elevation);
    expect(sorted.map((floor) => floor.name)).toEqual(['Erdgeschoss', 'Obergeschoss', 'Dachgeschoss']);
    expect(sorted[2]!.roof).toEqual(DEFAULT_ROOF);
    expect(sorted[1]!.roof).toBeUndefined();
    // The attic's content (height 250) is now in the middle
    expect(sorted[1]!.id).toBe(attic.id);
    expect(sorted[1]!.height).toBe(250);
    expect(sorted[2]!.elevation).toBe(300 + 250);
  });

  it('moves custom names with the floor and refuses to leave the house', () => {
    const base = threeFloors();
    const project = { ...base, floors: base.floors.map((floor, i) => (i === 1 ? { ...floor, name: 'Wohnung Oma' } : floor)) };
    const upper = project.floors[1]!;
    const result = moveFloor(project, upper.id, 'down')!.apply(project);
    expect(result.floors.find((floor) => floor.id === upper.id)!.name).toBe('Wohnung Oma');
    expect(result.floors.find((floor) => floor.id === upper.id)!.elevation).toBe(0);
    expect(moveFloor(project, project.floors[0]!.id, 'down')).toBeNull();
    expect(moveFloor(project, project.floors[2]!.id, 'up')).toBeNull();
  });

  it('swaps in one undo step and keeps editing the same floor', () => {
    const project = threeFloors();
    const editor = new EditorStore(project.floors[0]!.id);
    const services: EditorServices = { project: new ProjectStore(project), editor };
    expect(shiftFloor(services, project.floors[0]!.id, 'up')).toBe('Obergeschoss');
    expect(editor.get().activeFloorId).toBe(project.floors[0]!.id);
    services.project.undo();
    expect(services.project.project.floors).toEqual(project.floors);
  });
});
