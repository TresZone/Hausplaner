import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { findCatalogItem } from '../catalog/catalog';
import { foldPart, hingeShare } from '../catalog/folding';
import { objectSize } from '../catalog/placement';
import { partFinish } from '../catalog/parts';
import type { Part } from '../catalog/types';
import { atticOf, atticShape, ceilingPieces, DORMER_WALL, RAFTER_DEPTH, RIDGE_BEAM, roofAt, roofSlopes, slopeHeight } from '../model/attic';
import { buildingProject, isLoft } from '../model/building';
import { newRoofElement } from '../model/roofElements';
import { createSampleProject } from '../model/sampleProject';
import { floorsBottomUp, stairwellRailings } from '../model/stairs';
import { addCeilingSlab, dormerSills } from '../viewer3d/atticScene';
import { DoorShadowWatch } from '../viewer3d/doorShadows';
import { PostProcessing } from '../viewer3d/postProcessing';
import { LiveScenery } from '../viewer3d/liveScenery';
import { LiveLampShadows } from '../viewer3d/liveShadows';
import { FurnitureLibrary } from '../viewer3d/furniture';
import { createMaterials, disposeMaterials } from '../viewer3d/materials';
import { buildFloor } from '../viewer3d/sceneBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { MeshBuilder } from '../viewer3d/meshBuilder';
import { MobilePost } from '../viewer3d/mobilePost';
import { MobileFrames } from '../viewer3d/mobileView';
import { TextureCache } from '../viewer3d/textureCache';
import { Viewer3D } from '../viewer3d/Viewer3D';
import { DesktopWalkFrames } from '../viewer3d/visitPreparation';
import { FoldStates, LADDER_SECONDS } from '../viewer3d/walk/folding';
import { buildWorld, isFree } from '../viewer3d/walk/physics';
import { ATTIC_ROOF, atticHouse, placed, topFloor } from './atticHouse';

/** What stood out on a walk through the example house: each of these was visible in the 3D view. */

describe('dormers', () => {
  const kinds = ['dormer-gable', 'dormer-shed', 'dormer-flat'] as const;

  it('have a level window board from the frame to the inner face of the knee wall', () => {
    for (const kind of kinds) {
      const house = buildingProject(atticHouse({ inner: false, elements: [[kind, 500, 790]] }));
      const floor = house.floors.find((entry) => atticOf(entry) && !isLoft(entry))!;
      const attic = atticOf(floor)!;
      const dormer = attic.dormers[0]!;
      const slope = roofSlopes(floor)[1]!;
      expect(dormer.reveal, kind).toBeGreaterThan(DORMER_WALL);
      // The wall under the board ends below it everywhere: nothing sloped is left to see
      expect(dormer.window!.sill, kind).toBeGreaterThan(slopeHeight(slope, slope.wall) + 2);
      const geometry = dormerSills(floor, attic)!;
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox!;
      expect(max.y, kind).toBeCloseTo(dormer.window!.sill / 100, 3);
      expect(max.y - min.y, kind).toBeLessThan(0.04);
      // From the frame over the outer wall and a little into the room
      expect(min.z, kind).toBeLessThan((800 - slope.wall) / 100 - 0.02);
      expect(max.z, kind).toBeGreaterThanOrEqual((dormer.front[0].y - DORMER_WALL) / 100);
    }
  });

  it('stand outside: the light of the room below them never shows on their outer walls', () => {
    for (const kind of kinds) {
      const house = buildingProject(atticHouse({ inner: false, elements: [[kind, 500, 790]] }));
      const floor = house.floors.find((entry) => atticOf(entry) && !isLoft(entry))!;
      const [front] = atticOf(floor)!.dormers[0]!.front;
      const materials = createMaterials();
      const built = buildFloor(floor, new Set(), {
        materials, surfaces: new SurfaceMaterials(new TextureCache()), furniture: new FurnitureLibrary(), mode: 'realistic', maxLamps: 0, lampsOn: false,
      }, { floorAbove: true, floorHoles: [], ceilingHoles: [], roofShown: true });
      const walls = built.getObjectByName('walls') as THREE.Mesh<THREE.BufferGeometry, THREE.Material[]>;
      const position = walls.geometry.getAttribute('position'), index = walls.geometry.index;
      const plane = front.y / 100;
      const outdoor = { outside: new Set<boolean>(), inside: new Set<boolean>() };
      for (const { start, count, materialIndex } of walls.geometry.groups) {
        for (let i = start; i < start + count; i += 3) {
          const corners = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i + k) : i + k));
          // The upright faces of the dormer's front wall: in the plane of its front, and one wall further in
          // (between the side walls: what lies behind their ends cannot be seen)
          const half = Math.abs(front.x - 500) / 100, wall = DORMER_WALL / 100;
          for (const [side, at, width] of [['outside', plane, half], ['inside', plane - wall, half - wall]] as const) {
            const within = corners.every(({ x }) => Math.abs(x - 5) <= width + 1e-3);
            if (within && corners.every(({ z }) => Math.abs(z - at) < 1e-3)) outdoor[side].add(walls.material[materialIndex!]!.userData.outdoor === true);
          }
        }
      }
      expect([...outdoor.outside], kind).toEqual([true]);
      expect([...outdoor.inside], kind).toEqual([false]);
      disposeMaterials(materials);
    }
  });

  it('have a window board without holes, also in a room with corners', () => {
    const floor = buildingProject(createSampleProject()).floors.find((entry) => atticOf(entry) && !isLoft(entry))!;
    const boards = new THREE.Mesh(dormerSills(floor, atticOf(floor)!)!);
    const down = new THREE.Vector3(0, -1, 0);
    // Landing (between the walls at x = 389 and 691) and bathroom; from the frame to the front edge of the board
    for (let x = 395; x <= 685; x += 10) {
      for (const y of [979, 985, 995, 1003]) expect(new THREE.Raycaster(new THREE.Vector3(x / 100, 3, y / 100), down).intersectObject(boards), `${x}/${y}`).not.toHaveLength(0);
    }
    for (let x = 505; x <= 735; x += 10) {
      for (const y of [-3, 5, 15, 21]) expect(new THREE.Raycaster(new THREE.Vector3(x / 100, 3, y / 100), down).intersectObject(boards), `${x}/${y}`).not.toHaveLength(0);
    }
  });

  it('keep their window where the board would leave no room for it', () => {
    const project = atticHouse({ inner: false, elements: [['dormer-flat', 500, 790]] });
    const floor = topFloor(project);
    const object = floor.objects[0]!;
    const depth = 90;
    const low = { ...object, position: { x: 500, y: 800 - depth / 2 }, scale: { ...object.scale, y: depth / findCatalogItem(object.catalogId).depth } };
    expect(atticShape({ ...floor, objects: [low] })!.dormers[0]!.window).not.toBeNull();
  });

  it('with a flat roof carry the flat ceiling on up to the window, without a step', () => {
    for (const pitch of [30, 38, 45, 52]) {
      const floor = topFloor(atticHouse({ inner: false, roof: { ...ATTIC_ROOF, pitch } }));
      const dormer = newRoofElement(floor, 'dormer-flat', { x: 500, y: 790 })!;
      const attic = atticShape({ ...floor, objects: [dormer] })!;
      const { position } = dormer;
      const { width, depth } = objectSize(dormer);
      const back = position.y - depth / 2;
      const front = position.y + depth / 2;
      const inside = [{ x: 500 - width / 2 + 15, y: back }, { x: 500 + width / 2 - 15, y: back }, { x: 500 + width / 2 - 15, y: front }, { x: 500 - width / 2 + 15, y: front }];
      expect(ceilingPieces(attic, inside).filter((piece) => !piece.flat), `pitch ${pitch}`).toHaveLength(0);
    }
  });

  it('let no sun through the joint of ceiling and wall', () => {
    // The sun's shadow map records faces that look away from it. Its bias reaches 2–3 cm past them
    const builder = new MeshBuilder();
    const polygon = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }];
    addCeilingSlab(builder, { polygon, plane: { a: 0, b: 0.1, c: 230 }, flat: false }, 0.2, 14);
    const mesh = new THREE.Mesh(builder.build(), new THREE.MeshBasicMaterial({ side: THREE.BackSide }));
    const hit = new THREE.Raycaster(new THREE.Vector3(2, 10, 1.5), new THREE.Vector3(0, -1, 0)).intersectObject(mesh)[0]!;
    expect(hit.point.y * 100 - (230 + 15)).toBeGreaterThan(5);
  });
});

describe('stairwell', () => {
  it('has a railing on the stretch of a side where the wall beside it has not begun yet', () => {
    const [ground, upper] = floorsBottomUp(createSampleProject()).slice(-2);
    const east = stairwellRailings(ground, upper).map(({ segment }) => segment).filter(([a, b]) => a.x > 680 && b.x > 680);
    expect(east).toHaveLength(1);
    const ys = east[0]!.map((p) => p.y).sort((a, b) => a - b);
    // From the front edge of the stairwell to the guest room's wall (12 cm thick, middle at y = 650)
    expect(ys[0]).toBeCloseTo(559, 0);
    expect(ys[1]).toBeGreaterThan(630);
    expect(ys[1]).toBeLessThan(652);
  });
});

describe('walk-in shower', () => {
  it('is closed by glass on the long side and at the end with the shower head', () => {
    const panes = findCatalogItem('shower-walkin').parts.filter((part) => part.opacity !== undefined && part.h > 150);
    expect(panes).toHaveLength(2);
    const [front, side] = panes.sort((a, b) => b.w - a.w);
    expect(front!.y).toBeGreaterThan(40);
    expect(side!.x).toBeLessThan(-65);
    // The corner is closed
    expect(side!.y + side!.d / 2).toBeGreaterThan(front!.y - front!.d);
    expect(front!.x - front!.w / 2).toBeLessThan(side!.x + side!.w);
  });

  it('stands clear of the slope in the example house', () => {
    const floor = floorsBottomUp(createSampleProject()).at(-1)!;
    const attic = atticShape(floor)!;
    const shower = floor.objects.find((object) => object.catalogId === 'shower-walkin')!;
    const { height } = objectSize(shower);
    // The glass begins at the end under the slope: panes and rails fit below the lining there
    const low = shower.position.y - objectSize(shower).width / 2;
    expect(roofAt(attic, { x: shower.position.x, y: low })).toBeGreaterThan(height + 3);
  });

  it('can be entered from the bathroom door without squeezing past the tub', () => {
    const project = buildingProject(createSampleProject());
    const floor = project.floors.find((entry) => atticOf(entry) && !isLoft(entry))!;
    const { obstacles } = buildWorld(project);
    const shower = floor.objects.find((object) => object.catalogId === 'shower-walkin')!;
    const feet = floor.elevation / 100;
    // Steps of 5 cm; a hand's breadth to spare on every side, or it feels blocked with a thumb on the joystick
    const spare = 0.05, step = 0.05;
    const roomy = (x: number, y: number) =>
      [[0, 0], [spare, 0], [-spare, 0], [0, spare], [0, -spare]].every(([dx, dy]) => isFree({ x: x + dx!, y: y + dy! }, obstacles, feet));
    const start: [number, number] = [100, 78]; // in front of the door, in steps
    const target = { x: Math.round(shower.position.x / 100 / step), y: Math.round(shower.position.y / 100 / step) };
    expect(roomy(start[0] * step, start[1] * step)).toBe(true);
    const seen = new Set([start.join()]);
    const queue = [start];
    for (const [i, j] of queue) {
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]] as [number, number][]) {
        // Stay in the bathroom
        if (seen.has(`${a},${b}`) || a * step < 3.9 || a * step > 8 || b * step < 0 || b * step > 4.1 || !roomy(a * step, b * step)) continue;
        seen.add(`${a},${b}`);
        queue.push([a, b]);
      }
    }
    expect(seen.has(`${target.x},${target.y}`)).toBe(true);
  });
});

describe('lamp in the loft', () => {
  it('hangs free below the ridge beam', () => {
    const project = atticHouse({ inner: false, objects: [placed('attic-ladder', 475, 400, 270)] });
    for (const house of [project, createSampleProject()]) {
      const loft = buildingProject(house).floors.find(isLoft)!;
      const lamp = loft.objects.find((object) => object.catalogId === 'ceiling-lamp')!;
      const { width, height } = objectSize(lamp);
      const attic = atticOf(loft)!;
      const top = lamp.elevation + height;
      // The beam reaches below the rafters at the ridge; the lamp touches its underside
      expect(top).toBeLessThanOrEqual(attic.ridge - RAFTER_DEPTH - RIDGE_BEAM + 0.01);
      expect(top).toBeGreaterThan(attic.ridge - RAFTER_DEPTH - RIDGE_BEAM - 1);
      for (const side of [-1, 1]) {
        expect(top).toBeLessThan(roofAt(attic, { x: lamp.position.x, y: lamp.position.y + (side * width) / 2 }) - RAFTER_DEPTH);
      }
    }
  });
});

describe('attic ladder', () => {
  const parts = findCatalogItem('attic-ladder').parts;
  const steel = parts.filter((part) => partFinish(part) === 'steel' && part.fold);

  it('has steel hinges at both joints, half of each on either section', () => {
    const sections = new Map<number, Part[]>();
    for (const part of steel) sections.set(part.fold!.hinges.length, [...(sections.get(part.fold!.hinges.length) ?? []), part]);
    for (const hinges of [1, 2, 3]) expect(sections.get(hinges)?.length ?? 0).toBeGreaterThanOrEqual(4);
  });

  it('has no gaps between the sections', () => {
    const rails = parts.filter((part) => part.fold && part.w < 3 && part.h > 50).sort((a, b) => b.z - a.z);
    expect(rails).toHaveLength(6);
    // Neighbouring rails on one side: distance of their middles = half of each length
    for (const side of [-1, 1]) {
      const own = rails.filter((part) => Math.sign(part.x) === side);
      for (let i = 0; i < 2; i++) {
        const middle = (part: Part) => part.z + part.h / 2;
        const apart = Math.hypot(own[i]!.y - own[i + 1]!.y, middle(own[i]!) - middle(own[i + 1]!));
        expect(apart - (own[i]!.h + own[i + 1]!.h) / 2).toBeLessThan(0.3);
      }
    }
  });

  it('moves without standing still between the sections', () => {
    // Everything that turns together, compared with the average: it used to drop to a tenth at every change of section
    const hinges = parts.find((part) => part.fold?.hinges.length === 3)!.fold!.hinges;
    const turned = (t: number) => hinges.reduce((sum, hinge) => sum + Math.abs(hinge.angle) * hingeShare(hinge, t), 0);
    const average = turned(1) / 50;
    for (let i = 4; i < 42; i++) expect(turned((i + 1) / 50) - turned(i / 50), `t ${i / 50}`).toBeGreaterThan(average * 0.3);
  });

  it('does not dip into the floor while it folds', () => {
    for (let i = 0; i <= 40; i++) {
      for (const part of parts.filter((entry) => entry.fold)) {
        const moved = foldPart(part, i / 40);
        const pitch = ((moved.pitch ?? 0) * Math.PI) / 180;
        const reach = (Math.abs(Math.cos(pitch)) * moved.h + Math.abs(Math.sin(pitch)) * moved.d) / 2;
        expect(moved.z + moved.h / 2 - reach, `t ${i / 40}`).toBeGreaterThan(-1.5);
      }
    }
  });

  it('does not make phones draw the shadows of the whole house again and again while it moves', () => {
    const watch = new DoorShadowWatch();
    // A slow movement: the shadows follow once it has stopped
    expect(watch.update(true, true)).toEqual({ sun: false, lamps: false });
    expect(watch.update(true, true)).toEqual({ sun: false, lamps: false });
    expect(watch.update(false)).toEqual({ sun: true, lamps: true });
    expect(watch.update(false)).toBeNull();
    // While one walks on, the sun's shadow waits until the view rests
    watch.update(true, true);
    expect(watch.update(false, false, false)).toEqual({ sun: false, lamps: true });
    expect(watch.update(false, false, false)).toBeNull();
    expect(watch.update(false, false, true)).toEqual({ sun: true, lamps: false });
    expect(watch.update(false, false, true)).toBeNull();
  });

  /** A phone in the visit with an attic ladder; `frame` is one picture of the real loop, a sixtieth of a second later. */
  const visitWithLadder = (fires: THREE.Mesh[] = []) => {
    const scenery = new LiveScenery();
    const { stepDoors, renderFrame, drawParts, holdWithout, holdsPictureOf, ladders } = Viewer3D.prototype as unknown as Record<string, (this: unknown, dt?: number) => void>;
    const post = Object.assign(Object.create(MobilePost.prototype) as MobilePost, { phase: 'still' as const });
    const hold = vi.spyOn(post, 'hold').mockImplementation(() => {});
    const parts = vi.spyOn(post, 'renderParts').mockImplementation(() => {});
    vi.spyOn(post, 'release').mockImplementation(() => {});
    const foldStates = new FoldStates();
    foldStates.sync('ladder', true, LADDER_SECONDS);
    const camera = new THREE.PerspectiveCamera();
    const ladder = new THREE.Group();
    const now = vi.spyOn(performance, 'now');
    let time = 1000;
    const count = { house: 0 };
    const viewer = {
      width: 1, height: 1, paintWait: 0, loading: null, mobileVisit: true, lowMemoryDevice: true, desktopVisit: false,
      viewDirty: false, lightDirty: false, shadowsDirty: false, lampShadowsDirty: false, pictureHeld: false, pendingQuality: null,
      camera, post, foldStates, foldRigs: [{ object: ladder, data: { seconds: LADDER_SECONDS } }],
      doorStates: { step: () => false }, shadeStates: { step: () => false }, lampStates: { version: 0 }, shownLamps: 0, stepRoomLight: () => {}, doorShadows: new DoorShadowWatch(), mobileFrames: new MobileFrames(),
      timer: { update: () => ({ getDelta: () => 1 / 60 }) }, walk: { isActive: true, update: () => {} }, mirrors: { fading: false }, glide: { update: () => {} },
      applyFoldShares: () => {}, followLamps: () => {}, updateBusy: () => {}, applyPendingQuality: () => {}, refreshLampShadows: () => {}, stepDoors, drawParts, holdWithout, holdsPictureOf, ladders,
      heldParts: [], movingScenery: () => fires, scenery,
      requestRender(dirty = true) {
        if (dirty) this.viewDirty = true;
      },
      draw(render?: () => void) {
        count.house++;
        this.shadowsDirty = false;
        if (render) expect(ladder.visible).toBe(!foldStates.moving);
        render?.();
      },
    };
    const frame = () => {
      now.mockReturnValue((time += 1000 / 60));
      renderFrame!.call(viewer);
    };
    return { viewer, frame, foldStates, camera, ladder, hold, parts, count, now };
  };

  it('moves in front of a held, sharp picture on phones: the house itself is drawn once', () => {
    const { viewer, frame, foldStates, ladder, hold, parts, count, now } = visitWithLadder();
    for (let i = 0; i < 20; i++) frame();
    expect(count.house).toBe(1);
    foldStates.toggle('ladder');
    let pictures = 0;
    for (; foldStates.moving; pictures++) frame();
    expect(pictures).toBeGreaterThan(200);
    // The house for the held picture, and with the ladder in its place at the end; its shadow follows
    expect(hold).toHaveBeenCalledTimes(1);
    expect(parts.mock.calls.length).toBeGreaterThan(200);
    expect(ladder.visible).toBe(true);
    for (let i = 0; i < 20; i++) frame();
    expect(count.house).toBeLessThanOrEqual(4);
    expect(viewer.pictureHeld).toBe(false);
    now.mockRestore();
  });

  it('keeps moving on phones while one walks or looks around, also in the short pauses in between', () => {
    const { frame, foldStates, camera, hold, parts, count, now } = visitWithLadder();
    for (let i = 0; i < 20; i++) frame();
    foldStates.toggle('ladder');
    let pictures = 0, stuck = 0;
    for (; foldStates.moving; pictures++) {
      // A quarter of a second on the move, nearly half a second at rest, again and again
      if (pictures % 40 < 14) camera.rotateY(0.01);
      const drawn = count.house + parts.mock.calls.length;
      frame();
      if (count.house + parts.mock.calls.length === drawn) stuck++;
    }
    expect(pictures).toBeGreaterThan(200);
    expect(stuck).toBe(0);
    // Such short stops are not worth a new sharp picture of the whole house
    expect(hold).not.toHaveBeenCalled();
    now.mockRestore();
  });

  it('lets a fire burn on in front of the held picture on phones, without drawing the house again', () => {
    const { frame, foldStates, ladder, hold, parts, count, now } = visitWithLadder([new THREE.Mesh()]);
    for (let i = 0; i < 120; i++) frame();
    expect(count.house).toBe(1);
    expect(hold).toHaveBeenCalledTimes(1);
    // Two seconds: every other picture of the screen
    expect(parts.mock.calls.length).toBeGreaterThan(50);
    expect(parts.mock.calls.length).toBeLessThan(65);
    // A ladder that starts to move must not stay behind in the held picture
    foldStates.toggle('ladder');
    frame();
    expect(hold).toHaveBeenCalledTimes(2);
    expect(parts.mock.calls.at(-1)![0]).toContain(ladder);
    now.mockRestore();
  });

  it('lets a fire burn in the 3D view from outside, too, and rests as soon as none is in sight', () => {
    const fires = [new THREE.Mesh()];
    const { viewer, frame, hold, parts, count, now } = visitWithLadder(fires);
    viewer.walk.isActive = false;
    const requests = vi.spyOn(viewer, 'requestRender');
    for (let i = 0; i < 120; i++) {
      requests.mockClear();
      frame();
      // Nothing but the fire itself asks for the next picture
      expect(requests).toHaveBeenCalled();
    }
    expect(count.house).toBe(1);
    expect(hold).toHaveBeenCalledTimes(1);
    expect(parts.mock.calls.length).toBeGreaterThan(50);
    expect(parts.mock.calls.length).toBeLessThan(65);
    fires.length = 0;
    for (let i = 0; i < 5; i++) frame();
    requests.mockClear();
    frame();
    expect(requests).not.toHaveBeenCalled();
    now.mockRestore();
  });

  it('lets a fire burn at the PC with a resting camera without drawing the house again', () => {
    const fires = [new THREE.Mesh()];
    const { viewer, frame, count, now } = visitWithLadder(fires);
    const post = Object.create(PostProcessing.prototype) as PostProcessing;
    const hold = vi.spyOn(post, 'hold').mockImplementation(() => {});
    const parts = vi.spyOn(post, 'renderParts').mockImplementation(() => {});
    const release = vi.spyOn(post, 'release').mockImplementation(() => {});
    const resolution = { moving: false, exhausted: false, update: () => false };
    Object.assign(viewer, {
      post, resolution, mobileVisit: false, desktopVisit: true, qualityLevel: 'high', desktopFrames: new DesktopWalkFrames(),
      renderer: { shadowMap: {} }, mirrors: { fading: false, pending: false, invalidate: () => {} }, walk: { isActive: false, update: () => {} }, followWithShadows: () => {},
    });
    for (let i = 0; i < 120; i++) frame();
    // The second picture settles the mirrors that reflect each other
    expect(count.house).toBe(2);
    expect(hold).toHaveBeenCalledTimes(2);
    expect(hold).toHaveBeenCalledWith(fires);
    expect(parts.mock.calls.length).toBeGreaterThan(50);
    expect(parts.mock.calls.length).toBeLessThan(65);
    expect(release).not.toHaveBeenCalled();
    // On a walk its light flickers over the room: there the whole picture is drawn
    viewer.walk.isActive = true;
    frame();
    frame();
    expect(viewer.pictureHeld).toBe(false);
    expect(count.house).toBeGreaterThan(2);
    // Out of sight: the memory of the held picture comes back
    fires.length = 0;
    frame();
    expect(release).toHaveBeenCalled();
    now.mockRestore();
  });

  it('goes back to the held picture once the eye really rests', () => {
    const { frame, foldStates, camera, hold, parts, now } = visitWithLadder();
    for (let i = 0; i < 20; i++) frame();
    foldStates.toggle('ladder');
    for (let i = 0; foldStates.moving; i++) {
      if (i < 20) camera.rotateY(0.01);
      frame();
    }
    expect(hold).toHaveBeenCalledTimes(1);
    expect(parts.mock.calls.length).toBeGreaterThan(100);
    now.mockRestore();
  });

  it('has only the lamps that shine on it draw their shadows again, one per picture while a phone is on the move', () => {
    const { refreshLampShadows, lampShadows } = Viewer3D.prototype as unknown as Record<string, (this: unknown, moved?: boolean) => void>;
    const run = (phase: string) => {
      const add = (light: THREE.PointLight | THREE.SpotLight, x: number, y: number) => {
        light.position.set(x, y, 0);
        light.castShadow = true;
        light.shadow.autoUpdate = false;
        light.shadow.needsUpdate = false;
        const holder = new THREE.Group();
        holder.add(light);
        if (light instanceof THREE.SpotLight) {
          light.target.position.set(x, y - 1, 0);
          holder.add(light.target);
        }
        return { holder, light };
      };
      // In the hall below the ladder, in the room next to it, the fire in the garden, a pendant lamp one storey below
      const lamps = {
        hall: add(new THREE.PointLight(0, 1, 8), 1, 4.8), room: add(new THREE.PointLight(0, 1, 8), 5, 4.8),
        fire: add(new THREE.PointLight(0, 1, 8), 12, 0.4), below: add(new THREE.SpotLight(0, 1, 8, 1), 0, 1.7),
      };
      let share = 0;
      const liveShadows = new LiveLampShadows();
      const box = new THREE.Box3(new THREE.Vector3(-0.5, 2.8, -1), new THREE.Vector3(0.5, 5.2, 1));
      liveShadows.collect([{ value: () => share, bounds: (target) => target.copy(box) }], null as never);
      const viewer = {
        mobileFrames: { phase }, liveShadows, lampHolders: new Map(Object.entries(lamps)), lampShadows,
        renderer: { shadowMap: { needsUpdate: false } }, requestRender: () => {},
      };
      const picture = (moved: boolean) => {
        if (moved) share += 0.1;
        refreshLampShadows!.call(viewer, moved);
        const drawn = Object.entries(lamps).filter(([, { light }]) => light.shadow.needsUpdate).map(([name]) => name);
        expect(viewer.renderer.shadowMap.needsUpdate).toBe(drawn.length > 0);
        for (const { light } of Object.values(lamps)) light.shadow.needsUpdate = false;
        viewer.renderer.shadowMap.needsUpdate = false;
        return drawn.join(' ');
      };
      return [true, true, false, false, false, false].map(picture);
    };
    expect(run('moving')).toEqual(['', '', 'hall', 'room', '', '']);
    expect(run('still')).toEqual(['', '', 'hall room', '', '', '']);
  });
});
