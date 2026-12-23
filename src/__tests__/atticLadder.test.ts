import { describe, expect, it } from 'vitest';
import houseExample from '../../docs/beispiel-haus-komplett.hausplan.json?raw';
import { parseProject } from '../io/projectJson';
import { buildingProject, isLoft } from '../model/building';
import type { Project } from '../model/types';
import { FoldStates, LADDER_SECONDS, foldableObstacles, targetFoldable } from '../viewer3d/walk/folding';
import { hatchGround, ladderUnder, openLadders, standsOnHatch, walkStep } from '../viewer3d/walk/ladder';
import { type BodyState, buildWorld, eyeHeight, isFree, worldGround } from '../viewer3d/walk/physics';
import { atticHouse, placed, topFloor } from './atticHouse';

/** Ladder in the middle of the attic: hinge at x = 4 m, foot towards +x. */
const LADDER = placed('attic-ladder', 475, 400, 270);

function walker(project: Project) {
  const house = buildingProject(project);
  const world = buildWorld(house);
  const states = new FoldStates();
  const ladders = world.ladders ?? [];
  const id = topFloor(project).objects.find((o) => o.catalogId === 'attic-ladder')!.id;
  states.sync(id, false, LADDER_SECONDS);
  const ground = hatchGround(worldGround(world), ladders, states);
  const base = topFloor(project).elevation / 100;
  let body: BodyState = { position: { x: 6.6, y: 4 }, feet: base, velocityY: 0, onGround: true };
  return {
    house, world, states, ladders, id, ground, base,
    get body() { return body; },
    put: (x: number, y: number, feet: number) => { body = { position: { x, y }, feet, velocityY: 0, onGround: true }; },
    go: (x: number, y: number, seconds: number, run = false) => {
      const heights: number[] = [];
      for (let t = 0; t < seconds; t += 1 / 60) {
        const obstacles = [...world.obstacles, ...foldableObstacles(world.foldables ?? [], states)];
        body = walkStep(body, { direction: { x, y }, run, jump: false }, obstacles, 1 / 60, ground, openLadders(ladders, states));
        heights.push(body.feet);
      }
      return heights;
    },
  };
}

describe('attic ladder', () => {
  it('leads into a loft of its own and up there on foot', () => {
    const w = walker(atticHouse({ inner: false, objects: [LADDER] }));
    const loft = w.house.floors.find(isLoft)!;
    expect(w.ladders).toHaveLength(1);
    const heights = w.go(-1, 0, 6);
    // Evenly up without jumps, then over the edge of the hatch and on across the loft
    for (let i = 1; i < heights.length; i++) expect(Math.abs(heights[i]! - heights[i - 1]!)).toBeLessThan(0.06);
    expect(w.body.feet).toBeCloseTo(loft.elevation / 100, 3);
    expect(w.body.position.x).toBeLessThan(3.8);
  });

  it('carries on the steps and leads down again', () => {
    const w = walker(atticHouse({ inner: false, objects: [LADDER] }));
    w.go(-1, 0, 2);
    const half = w.body.feet;
    expect(ladderUnder(w.ladders, w.body.position, half)).not.toBeNull();
    w.go(0, 0, 1);
    expect(w.body.feet).toBeCloseTo(half, 6);
    w.go(-1, 0, 4);
    const heights = w.go(1, 0, 7);
    for (let i = 1; i < heights.length; i++) expect(Math.abs(heights[i]! - heights[i - 1]!)).toBeLessThan(0.06);
    expect(w.body.feet).toBeCloseTo(w.base, 3);
    expect(w.body.position.x).toBeGreaterThan(5.6);
  });

  it('works in every direction it can be placed', () => {
    for (const rotation of [0, 90, 180, 270, 30]) {
      const w = walker(atticHouse({ inner: false, objects: [placed('attic-ladder', 500, 400, rotation)] }));
      const { hinge, out, run } = w.ladders[0]!;
      w.put(hinge.x + out.x * (run + 0.6), hinge.y + out.y * (run + 0.6), w.base);
      w.go(-out.x, -out.y, 5);
      expect(w.body.feet, `rotation ${rotation}`).toBeCloseTo(w.ladders[0]!.upper, 3);
    }
  });

  it('gets past the lamp under the ridge and keeps the eyes away from the slopes (big example house)', () => {
    const w = walker(parseProject(houseExample));
    const { hinge, out, run, upper } = w.ladders[0]!;
    w.put(hinge.x + out.x * (run + 0.6), hinge.y + out.y * (run + 0.6), w.base);
    for (let i = 0; i < 50 && w.body.feet < upper; i++) w.go(-out.x, -out.y, 0.1);
    expect(w.body.feet).toBeCloseTo(upper, 3);
    const { position, feet } = w.body;
    const eyes = feet + eyeHeight(w.world.roof, position, feet);
    for (const [x, y] of [[0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]] as const) {
      expect(w.world.roof!({ x: position.x + x, y: position.y + y }, feet)).toBeGreaterThan(eyes + 0.05);
    }
  });

  it('is a closed hatch when folded: out of the way below, walkable above', () => {
    const w = walker(atticHouse({ inner: false, objects: [LADDER] }));
    w.states.toggle(w.id);
    for (let t = 0; t < LADDER_SECONDS + 0.2; t += 0.05) w.states.step(0.05);
    expect(w.states.share(w.id)).toBe(1);
    w.go(-1, 0, 3);
    expect(w.body.feet).toBeCloseTo(w.base, 6);
    expect(w.body.position.x).toBeLessThan(4);
    // Upstairs over the lid
    const { hinge, out, upper } = w.ladders[0]!;
    w.put(hinge.x - out.x * 0.5, hinge.y - out.y * 0.5, upper);
    w.go(out.x, out.y, 0.6);
    expect(w.body.feet).toBeCloseTo(upper, 6);
    expect(standsOnHatch(w.ladders[0]!, w.body.position, w.body.feet)).toBe(true);
  });

  it('folds slowly and can be pointed at from below and from the loft', () => {
    const w = walker(atticHouse({ inner: false, objects: [LADDER] }));
    const { hinge, out, run, upper } = w.ladders[0]!;
    const foldables = w.world.foldables!;
    // Yaw 0 looks towards −y; here towards the ladder
    const towards = Math.atan2(out.x, out.y);
    const foot = { x: hinge.x + out.x * (run + 0.7), y: hinge.y + out.y * (run + 0.7) };
    expect(targetFoldable(foldables, w.states, foot, w.base, towards)?.id).toBe(w.id);
    const edge = { x: hinge.x - out.x * 0.4, y: hinge.y - out.y * 0.4 };
    expect(targetFoldable(foldables, w.states, edge, upper, towards + Math.PI)?.id).toBe(w.id);
    w.states.toggle(w.id);
    w.states.step(1);
    expect(w.states.share(w.id)).toBeCloseTo(1 / LADDER_SECONDS, 6);
    expect(openLadders(w.ladders, w.states)).toHaveLength(0);
  });

  it('leads nowhere without a pitched roof or a floor above', () => {
    const project = atticHouse({ inner: false, objects: [LADDER] });
    const flat = { ...project, floors: project.floors.map((floor) => ({ ...floor, roof: undefined })) } as Project;
    expect(buildWorld(buildingProject(flat)).ladders).toHaveLength(0);
  });
});

describe('walking under a sloped roof', () => {
  it('ducks towards the knee wall and stops where it is too low', () => {
    const w = walker(atticHouse({ inner: false, roof: { knee: 60 }, objects: [LADDER] }));
    w.put(8, 4, w.base);
    w.go(0, 1, 5);
    const y = w.body.position.y;
    expect(y).toBeGreaterThan(6);
    expect(y).toBeLessThan(7.2);
    const eyes = eyeHeight(w.world.roof, w.body.position, w.base);
    expect(eyes).toBeLessThan(1.4);
    expect(eyes).toBeGreaterThan(0.9);
    expect(eyeHeight(w.world.roof, { x: 8, y: 4 }, w.base)).toBe(1.65);
  });

  it('lets one stand in a dormer', () => {
    const roof = { knee: 60 };
    const without = walker(atticHouse({ inner: false, roof, objects: [LADDER] }));
    const dormer = walker(atticHouse({ inner: false, roof, objects: [LADDER], elements: [['dormer-shed', 800, 700]] }));
    for (const w of [without, dormer]) {
      w.put(8, 4, w.base);
      w.go(0, 1, 5);
    }
    expect(dormer.body.position.y).toBeGreaterThan(without.body.position.y + 0.3);
    expect(isFree(dormer.body.position, dormer.world.obstacles, dormer.base)).toBe(true);
  });
});
