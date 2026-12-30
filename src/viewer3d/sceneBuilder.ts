import { bindWindowParts, floorWindows, type WindowLeaf } from './windowMotion';
import { windowProfiles } from './windowProfiles';
import { ceilingInset, mountedLights } from './accentLines';
import { ledMeshes } from './ledMeshes';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { windowPanes } from '../catalog/windows';
import { DEFAULT_MATERIALS } from '../catalog/materials';
import { wallSideRooms } from '../model/surfaces';
import type { Floor, Opening, Room, Wall } from '../model/types';
import { pointInPolygon, subtractConvexAll } from '../utils/geometry';
import { BALCONY_POST, balconyPosts } from '../model/platforms';
import { RAILING_HEIGHT, type StairwellRailing, stairSideRailings } from '../model/stairs';
import { detailedRun, joinRuns } from './railingModels';
import { buildRailings, type RailingRun, railingRuns } from './railings';
import { computeJointCaps, computeWallOutlines } from '../model/wallOutlines';
import { type FurnitureLibrary, type LampPosition, SHARED_GEOMETRY, applyBoxUVs, lampPositions, mergeNearbyLamps } from './furniture';
import { type Vec2, add, normalize, perp, rotate, scale, sub } from '../utils/vec2';
import type { Materials } from './materials';
import type { RenderMode } from './renderSettings';
import type { SurfaceMaterials } from './surfaceMaterials';
import { atticOf, hasFlatCeiling } from '../model/attic';
import { outerSide, roofWall } from '../model/roofWall';
import { atticWalls, cellsForWall, clipFace, clippedPrism, slopedBottoms, slopedTops } from './atticClip';
import { addCeilingSlab, atticCeiling, dormerSills, roomCeilingPieces } from './atticScene';
import { CM, MeshBuilder, toWorld } from './meshBuilder';
import { MIRROR_REFLECTOR } from './mirrors';
import { cornerPartner } from '../model/cornerWindows';
import { stackedPanes } from '../catalog/windows';
import { shadeColor, shadeOf } from '../catalog/shades';
import { type ShadeCurtain, bindCurtains, floorCurtains, shadeModel } from './shades';
import { type WallFace, type WallFaceKind, wallFaces, wallPieces } from './wallPieces';
import { buildDoorLeaf, buildGarageDoor, buildSlidingDoor, doorFrameGeometry, doorSeals, doorUVs } from './doors';
import {
  TERRACE_FRAME_DEPTH,
  TERRACE_FRAME_WIDTH,
  TERRACE_THRESHOLD,
  type FrameColorInfo,
  doorFinishInfo,
  doorLayout,
  doorSides,
  isOuterDoor,
  frameColorInfo,
  frameColorsBySide,
  hasFrameColors,
  isSlidingStyle,
} from '../catalog/doors';

const FRAME_WIDTH = TERRACE_FRAME_WIDTH; // cm, same frame for windows and terrace doors
const FRAME_DEPTH = TERRACE_FRAME_DEPTH; // cm

/** Everything the scene builder needs besides the model: materials and the furniture library. */
export interface SceneContext {
  readonly materials: Materials;
  readonly surfaces: SurfaceMaterials;
  readonly furniture: FurnitureLibrary;
  /** Furniture assembled in slices by the visit, using the same library. */
  readonly preparedFurniture?: THREE.Group;
  readonly mode: RenderMode;
  /** Lamps that give light (realistic view only); 0 = none. */
  readonly maxLamps: number;
  /** Shadow map size of each lamp (walls must block lamp light, otherwise it shines into the next room). */
  readonly lampShadowSize?: number;
  readonly lampsOn: boolean;
}

/** How a floor sits in the house: what is above it and where the stairs cut holes (Phase 7). */
export interface FloorLayout {
  /** Another floor starts at floor.height: the walls reach up to it so the slab edge is closed. */
  readonly floorAbove: boolean;
  /** Stairwells of the stairs coming up from the floor below (plan cm, convex). */
  readonly floorHoles: readonly (readonly Vec2[])[];
  /** Stairwells of this floor's own stairs, cut into its ceiling (plan cm, convex). */
  readonly ceilingHoles: readonly (readonly Vec2[])[];
  /** Railings around the stairwells of this floor (plan cm). */
  readonly railings?: readonly StairwellRailing[];
  /**
   * The floor above is shown, too (whole house, walk). In the cut view it is hidden; then the sides of
   * the stairwell are left out as well, otherwise they would float in the air as a frame.
   */
  readonly aboveShown?: boolean;
  /** The floor's own roof is shown: under a sloped roof the outer walls go on up to it (attic floors). */
  readonly roofShown?: boolean;
}

const SINGLE_FLOOR: FloorLayout = { floorAbove: false, floorHoles: [], ceilingHoles: [] };

/** Groups faces by material: every material gets one group index in the merged wall geometry. */
class MaterialSlots {
  readonly list: THREE.Material[] = [];

  index(material: THREE.Material): number {
    let index = this.list.indexOf(material);
    if (index < 0) index = this.list.push(material) - 1;
    return index;
  }
}

/**
 * Creates the 3D objects of one floor from the model. Called again after every change;
 * the old group is disposed by the viewer. Nothing here writes back to the model.
 */
export function buildFloor(
  plan: Floor,
  selected: ReadonlySet<string>,
  context: SceneContext,
  layout: FloorLayout = SINGLE_FLOOR,
): THREE.Group {
  const { materials, surfaces, furniture } = context;
  const group = new THREE.Group();
  group.name = `floor:${plan.id}`;
  group.position.y = plan.elevation * CM;
  const ceilingHeight = ceilingHeightOf(plan);
  // With a floor above, full-height walls continue through the ceiling slab up to the next floor
  const attic = atticOf(plan);
  const floor: Floor =
    layout.floorAbove && plan.height > ceilingHeight
      ? { ...plan, walls: plan.walls.map((wall) => (wall.height >= ceilingHeight - 0.5 && !roofWall(wall) ? raisedWall(wall, plan.height) : wall)) }
      : attic
        ? { ...plan, walls: atticWalls(plan, attic, !!layout.roofShown) }
        : plan;

  // Walls: one merged mesh; each wall side gets its own material (paint inside, facade outside)
  const outlines = computeWallOutlines(floor.walls);
  const caps = computeJointCaps(floor.walls);
  const slots = new MaterialSlots();
  const builder = new MeshBuilder();
  const top = slots.index(materials.wallTop);
  for (const wall of floor.walls) {
    const outline = outlines.get(wall.id);
    if (!outline) continue;
    let left: number;
    let right: number;
    let reveal: number;
    if (selected.has(wall.id)) {
      left = right = reveal = slots.index(materials.wallSelected);
    } else {
      const rooms = wallSideRooms(wall, floor.rooms);
      // Outside of a dormer although the room lies around it
      const outer = outerSide(wall);
      const sideMaterial = (side: 'left' | 'right', id: string | undefined) =>
        side === outer ? surfaces.get(id, DEFAULT_MATERIALS.facade, 'outdoor')
          : surfaces.get(id, rooms[side] ? DEFAULT_MATERIALS.wall : DEFAULT_MATERIALS.facade, 'wall');
      left = slots.index(sideMaterial('left', wall.materialLeftId));
      right = slots.index(sideMaterial('right', wall.materialRightId));
      // Reveals (wall ends, sides of doors and windows) take the inside color
      reveal = !rooms.left && rooms.right ? right : left;
    }
    // Fields of tiles, wood or a plinth on this wall
    const panelSlot = (face: WallFace): number | undefined =>
      face.panel && !selected.has(wall.id) ? slots.index(surfaces.get(face.panel.materialId, DEFAULT_MATERIALS.wall, 'wall')) : undefined;
    const groups: Record<WallFaceKind, number> = { left, right, reveal, top, sill: left, bottom: left };
    const cells = attic && cellsForWall(attic, wall, floor.rooms);
    if (cells) {
      // Under a sloped roof every face ends at the slope, which leaves a sloped top
      const from = roofWall(wall)?.above;
      const outer = outerSide(wall);
      for (const face of wallFaces(wall, outline, floor.openings)) {
        // The ends of a dormer's front wall are part of its sides: plaster of the facade, not of the room
        const end = outer && face.kind === 'reveal' && [outline[0], outline[1]].some((p) => p.x === face.corners[0].x && p.y === face.corners[0].y);
        for (const part of clipFace(face.corners, cells, from)) builder.addPolygon(part, face.inside, panelSlot(face) ?? groups[end ? outer : face.kind]);
      }
      for (const piece of wallPieces(wall, outline, floor.openings)) {
        const middle = scale(add(piece.footprint[0], piece.footprint[2]), 0.5);
        for (const part of slopedTops(piece, cells, from)) builder.addPolygon(part, { ...middle, z: piece.bottom - 500 }, layout.roofShown ? reveal : top);
        if (from) for (const part of slopedBottoms(piece, cells, from)) builder.addPolygon(part, { ...middle, z: piece.top + 500 }, slots.index(surfaces.get(undefined, DEFAULT_MATERIALS.ceiling, 'ceiling')));
      }
      for (const cap of caps.get(wall.id) ?? []) {
        for (const { points, inside } of clippedPrism(cap, 0, wall.height, cells)) builder.addPolygon(points, inside, left);
      }
      continue;
    }
    for (const face of wallFaces(wall, outline, floor.openings)) {
      builder.addQuad(
        face.corners.map((corner) => toWorld(corner, corner.z)),
        toWorld(face.inside, face.inside.z),
        panelSlot(face) ?? groups[face.kind],
      );
    }
    // Fill the center of joints with three or more walls (triangle passed as a quad with a repeated corner)
    for (const [a, b, c] of caps.get(wall.id) ?? []) builder.addPrism([a, b, c, c], 0, wall.height, left, top, left);
  }
  if (!builder.isEmpty) {
    const walls = shadowMesh(builder.build(), slots.list, 'walls');
    // Shadows come from the closed shadow hull below, not from the visible walls
    walls.castShadow = false;
    group.add(walls);
  }
  group.add(shadowHull(floor, ceilingHeight, layout));

  // Floors and ceilings from the detected rooms, with holes where stairs pass through
  for (const room of floor.rooms) {
    const floorMaterial = selected.has(room.id)
      ? materials.floorSelected
      : surfaces.get(room.floorMaterialId, DEFAULT_MATERIALS.floor, 'floor');
    for (const piece of roomPieces(room, layout.floorHoles)) group.add(roomFloor(room, piece, floorMaterial));
    if (ceilingHeight > 0) {
      const material = surfaces.get(attic?.loft ? 'oak-light' : room.ceilingMaterialId, DEFAULT_MATERIALS.ceiling, 'ceiling');
      if (attic && !hasFlatCeiling(attic, room)) {
        const sloped = atticCeiling(attic, room, layout.ceilingHoles, material);
        if (sloped) group.add(sloped);
        continue;
      }
      for (const piece of roomPieces(room, layout.ceilingHoles))
        group.add(roomCeiling(room, piece, ceilingHeight, material));
      if (room.cove) {
        const inset = ceilingInset(room);
        const low = ceilingHeight - room.cove.drop;
        if (inset.length >= 3 && low > 0) {
          for (const piece of roomPieces({ ...room, polygon: inset }, layout.ceilingHoles)) {
            const panel = roomCeiling(room, piece, low, material);
            panel.name = 'suspended-ceiling:' + room.id;
            group.add(panel);
            // A slim edge with the upper face open, keeping the plan visible
            // from above. The existing ceiling receives the upward wash.
            const lip = new THREE.ExtrudeGeometry(polygonShape(piece), { depth: 0.024, bevelEnabled: false });
            const side = lip.groups.find((g) => g.materialIndex === 1);
            if (side) {
              const strip = new THREE.BufferGeometry();
              for (const key of ['position', 'normal', 'uv']) {
                const attr = lip.getAttribute(key);
                strip.setAttribute(
                  key,
                  new THREE.BufferAttribute(
                    attr.array.slice(side.start * attr.itemSize, (side.start + side.count) * attr.itemSize),
                    attr.itemSize,
                  ),
                );
              }
              strip.rotateX(-Math.PI / 2).translate(0, low * 0.01, 0);
              const edge = new THREE.Mesh(strip, material);
              edge.name = 'ceiling-lip';
              group.add(edge);
            }
            lip.dispose();
          }
        }
      }
    }
  }
  // Sides of the stairwell between this floor's ceiling and the floor above
  if (layout.floorAbove && layout.aboveShown !== false && layout.ceilingHoles.length > 0 && plan.height > ceilingHeight) {
    const edges = stairwellEdges(layout.ceilingHoles, ceilingHeight, plan.height, [...outlines.values()]);
    if (edges) group.add(shadowMesh(edges, surfaces.get(undefined, DEFAULT_MATERIALS.wall, 'wall'), 'stairwell-edges'));
  }

  // Railings: around stairwells of stairs without a chosen style the plain steel one (as before); the
  // chosen style there and along the free sides of this floor's stairs
  const plainRailings = (layout.railings ?? []).filter((railing) => railing.style === 'none').map((railing) => railing.segment);
  if (plainRailings.length > 0) group.add(railingMesh(plainRailings, materials.railing));
  const edges = railingRuns(stairSideRailings(floor), layout.railings ?? []);
  const runs = surfaces.visiting ? joinRuns(edges) : edges;
  // A wooden railing takes the wood chosen for the treads of its stair; the other styles have none
  const woodOf = (run: RailingRun) => (run.style === 'bars' ? run.wood : undefined);
  for (const wood of new Set(runs.map(woodOf))) {
    const color = wood ?? '#b07f50';
    group.add(
      buildRailings(runs.filter((run) => woodOf(run) === wood), {
        wood: wood || (surfaces.visiting && runs.some(run => run.style === 'bars'))
          ? surfaces.door({id:`handrail${wood ?? ''}`, color, roughness:.49, wood:true}) : materials.railingWood,
        white: materials.railingWhite, steel: materials.railingSteel, dark: materials.railing,
        glass: surfaces.visiting ? materials.visitGlass : materials.railingGlass,
      }, surfaces.visiting ? (run, parts) => detailedRun(run, parts, surfaces.visitingFine) : undefined),
    );
  }

  const posts = balconyPosts(floor);
  if (posts.length > 0) group.add(shadowMesh(postGeometry(posts, floor.elevation), materials.railing, 'balcony-posts'));

  // Windows and doors
  const realistic = context.mode === 'realistic';
  const clearPane = surfaces.visiting ? materials.visitGlass : realistic ? materials.glassRealistic : materials.glass;
  const frostedPane = surfaces.visiting ? materials.visitFrosted : materials.doorGlass;
  const wallById = new Map(floor.walls.map((wall) => [wall.id, wall]));
  // Door linings and casings and window frames, merged per finish or color (one draw call each)
  const doorFrames = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const leaves: WindowLeaf[] = [];
  const windowFrames = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const addTo = (frames: Map<THREE.Material, THREE.BufferGeometry[]>, material: THREE.Material, geometries: readonly THREE.BufferGeometry[]) => {
    if (geometries.length === 0) return;
    const list = frames.get(material) ?? [];
    list.push(...geometries);
    frames.set(material, list);
  };
  const addFrames = (material: THREE.Material, geometries: readonly THREE.BufferGeometry[]) => addTo(doorFrames, material, geometries);
  const addWindowFrames = (material: THREE.Material, geometries: readonly THREE.BufferGeometry[]) => addTo(windowFrames, material, geometries);
  const frameMaterial = (info: FrameColorInfo) => surfaces.door({ ...info, id: `frame-${info.id}` });
  /** A fixed pane below the sashes makes two windows on top of each other, only the lower one with an outer sill. */
  const addWindow = (wall: Wall, opening: Opening, isSelected: boolean) => {
    const parts = stackedPanes(opening);
    for (const part of parts) {
      addColoredFrame(wall, part, isSelected, false, part === parts[0]);
      if (!surfaces.visiting) group.add(windowGlass(wall, part, clearPane));
    }
    // One post for both halves of a corner window
    const partner = cornerPartner(opening, floor.walls, floor.openings);
    if (opening.corner && partner && opening.id < partner.id) {
      const a = axes(wall, opening);
      const along = (opening.corner === 'start' ? -opening.width : opening.width) / 2;
      const post = doorUVs(localBox(a, { along: FRAME_DEPTH, height: opening.height, across: FRAME_DEPTH }, { along, bottom: opening.sillHeight }));
      addWindowFrames(isSelected ? materials.openingSelected : frameMaterial(frameColorInfo(opening.frameOutside)), [post]);
    }
  };
  /** Window-like frame of a window or terrace door, each side of the wall in its own color. */
  const addColoredFrame = (wall: Wall, opening: Opening, isSelected: boolean, door: boolean, sill = true) => {
    if (surfaces.visiting && !door) {
      const sides = doorSides(wall, opening, floor.rooms);
      const outer = isOuterDoor(sides);
      const a = axes(wall, opening);
      const angle = Math.atan2(-a.direction.y, a.direction.x) + (outer && sides.right ? Math.PI : 0);
      const transform = new THREE.Matrix4().makeRotationY(angle)
        .setPosition(toWorld(a.center, opening.sillHeight + opening.height / 2));
      const parts = windowProfiles(opening, wall.thickness, transform, outer && sill, floor.elevation, outer && opening.corner ? cornerSide(opening, sides.right) : 0);
      leaves.push(...parts.leaves);
      const glass = mergedMesh(parts.glass, clearPane, `window-glass:${opening.id}`);
      glass.castShadow = false;
      bindWindowParts(parts.glass, glass.geometry);
      group.add(glass);
      const finish = (material: THREE.Material) => isSelected ? materials.openingSelected : material;
      addWindowFrames(finish(frameMaterial(frameColorInfo(opening.frameInside))), parts.inside);
      addWindowFrames(finish(frameMaterial(frameColorInfo(outer ? opening.frameOutside : opening.frameInside))), parts.outside);
      addWindowFrames(finish(surfaces.door({ id: 'window-seal', color: '#323438', roughness: .8 })), parts.seals);
      addWindowFrames(finish(materials.doorHandle), parts.fittings);
      return;
    }
    const halves = windowFrame(wall, opening, door);
    const layout = door ? doorLayout(wall, opening, floor.rooms) : null;
    if (layout) {
      const { stops, seal } = doorSeals(layout);
      const normal = perp(layout.direction);
      const swingsLeft = normal.x * layout.swing.x + normal.y * layout.swing.y > 0;
      halves[swingsLeft ? 'right' : 'left'].push(...stops);
      halves[swingsLeft ? 'left' : 'right'].push(seal);
    }
    if (isSelected) {
      addWindowFrames(materials.openingSelected, [...halves.left, ...halves.right]);
      return;
    }
    const colors = frameColorsBySide(wall, opening, floor.rooms);
    addWindowFrames(frameMaterial(frameColorInfo(colors.left)), halves.left);
    addWindowFrames(frameMaterial(frameColorInfo(colors.right)), halves.right);
  };
  for (const opening of floor.openings) {
    const wall = wallById.get(opening.wallId);
    if (!wall) continue;
    const isSelected = selected.has(opening.id);
    if (opening.kind === 'window') {
      addWindow(wall, opening, isSelected);
      // Floor-to-ceiling windows have no sill block: without a floor strip the ground (lawn) shows through
      // the wall's thickness below the frame
      if (opening.sillHeight <= FLOOR_LEVEL_SILL) {
        const room = openingFloorRoom(wall, floor.rooms);
        if (room) group.add(doorThreshold(wall, opening, surfaces.get(room.floorMaterialId, DEFAULT_MATERIALS.floor, 'floor')));
      }
    } else {
      const layout = doorLayout(wall, opening, floor.rooms);
      if (layout) {
        const colored = hasFrameColors(layout.style);
        const finish = isSelected
          ? materials.openingSelected
          : colored
            ? frameMaterial(frameColorInfo(opening.frameInside))
            : surfaces.door(doorFinishInfo(layout.finish));
        const outer = isSelected ? finish : colored ? frameMaterial(frameColorInfo(opening.frameOutside)) : finish;
        const frame = doorFrameGeometry(layout, wall.height);
        if (frame) addFrames(finish, [frame]);
        if (layout.style === 'terrace') addColoredFrame(wall, opening, isSelected, true);
        const glass = realistic ? clearPane : materials.doorGlass;
        const doorMaterials = { leaf: finish, outer, glass: colored ? glass : frostedPane, handle: materials.doorHandle };
        group.add(
          layout.style === 'garage'
            ? buildGarageDoor(layout, doorMaterials)
            : isSlidingStyle(layout.style)
              ? buildSlidingDoor(layout, doorMaterials)
              : buildDoorLeaf(layout, doorMaterials),
        );
      }
      // Floor through the doorway (room floors end at the wall surface): use the floor of a neighboring room
      const room = openingFloorRoom(wall, floor.rooms);
      if (room) {
        const material = surfaces.get(room.floorMaterialId, DEFAULT_MATERIALS.floor, 'floor');
        group.add(doorThreshold(wall, opening, material));
      }
    }
  }
  if (leaves.length) floorWindows.set(group, leaves);
  // Roller shutters and blinds, merged per color; the curtains move inside these meshes (see shades.ts)
  const shades = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const curtains = new Map<THREE.BufferGeometry, ShadeCurtain>();
  for (const opening of floor.openings) {
    const wall = wallById.get(opening.wallId);
    if (!wall || !shadeOf(opening)) continue;
    const sides = doorSides(wall, opening, floor.rooms);
    const model = isOuterDoor(sides) ? shadeModel(wall, opening, sides.left ? -1 : 1) : null;
    if (!model) continue;
    curtains.set(model.moving, model.curtain);
    addTo(shades, frameMaterial(frameColorInfo(shadeColor(opening))), [...model.rails, model.moving]);
  }
  let shadeIndex = 0;
  for (const [material, geometries] of shades) {
    const counts = geometries.map((geometry) => geometry.getAttribute('position').count);
    const mesh = mergedMesh(geometries, material, `window-shades:${shadeIndex++}`);
    bindCurtains(geometries, counts, mesh.geometry, curtains);
    group.add(mesh);
  }
  if (curtains.size) floorCurtains.set(group, [...curtains.values()]);
  let windowFrameIndex = 0;
  for (const [material, geometries] of windowFrames) {
    const frames = mergedMesh(geometries, material, windowFrameIndex === 0 ? 'window-frames' : `window-frames:${windowFrameIndex}`);
    bindWindowParts(geometries, frames.geometry);
    group.add(frames);
    windowFrameIndex += 1;
  }
  const sills = attic && dormerSills(floor, attic);
  if (sills) {
    const boards = new THREE.Mesh(sills, materials.frame);
    boards.name = 'dormer-sills';
    boards.receiveShadow = true;
    group.add(boards);
  }
  let frameIndex = 0;
  for (const [material, geometries] of doorFrames) group.add(mergedMesh(geometries, material, `door-frames:${frameIndex++}`));

  // Furniture (instanced per catalog item)
  const mounted = mountedLights(plan);
  if (floor.objects.length > 0) group.add(context.preparedFurniture ?? furniture.build(mounted.objects, selected, plan));
  if (context.mode === 'realistic') {
    for (const mesh of ledMeshes(plan, !!context.lampsOn)) group.add(mesh);
  }

  // Lamps as light sources (realistic view), with shadows so walls, floors and ceilings stop their light.
  // The viewer renders shadows only when the scene changes, not while the camera moves.
  if (context.mode === 'realistic' && context.lampsOn && context.maxLamps > 0) {
    const lamps = mergeNearbyLamps(lampPositions(mounted.objects).filter((lamp) => lamp.intensity > 0));
    lamps.slice(0, context.maxLamps).forEach((lamp, index) => {
      group.add(...lampLights(lamp, context.lampShadowSize ?? 512, index));
    });
  }

  return group;
}

/**
 * Light of one lamp, shaped like the real fixture:
 * a shade open only at the bottom (pendant, spots) gives a downward cone of light with a soft edge, so the
 * ceiling above stays dark; fabric shades (floor and table lamp) shine all around.
 *
 * Shadows without stripes: a spot light's shadow map is one flat picture spread over its whole cone. For the
 * 160° ceiling lamp one texel covered about 5 cm of a surface 2.5 m away (a cube map of a point light: 1 cm),
 * and the soft-shadow samples reached 15–20 cm – far more than a door leaf or a drawer front is thick, so
 * those surfaces shadowed themselves in faint stepped bands. So:
 * - very wide shades (ceiling lamps) are point lights; an invisible cap above the light keeps the ceiling dark,
 * - narrower spots get a finer shadow map and a normal bias that matches the size of its texels.
 */
export function lampLights(lamp: LampPosition, shadowSize: number, index: number): THREE.Object3D[] {
  const intensity = lamp.intensity * LAMP_INTENSITY_SCALE;
  if (isSpotLamp(lamp) && lamp.beam !== undefined) {
    const angle = THREE.MathUtils.degToRad(lamp.beam);
    // A spot light's brightness is measured on its axis; scale it so the room gets about as much light
    // as from a bare bulb (the light that would go up is redirected down by the shade)
    const spot = new THREE.SpotLight(LAMP_COLOR, intensity * 1.6, LAMP_RANGE, angle, 0.6, 2);
    spot.position.copy(lamp.position);
    spot.target.position.copy(lamp.position).add(new THREE.Vector3(0, lamp.upward ? 1 : -1, 0));
    spot.name = `lamp:${lamp.objectId}`;
    const size = spotShadowSize(shadowSize);
    configureShadow(spot, size);
    spot.shadow.normalBias = spotShadowNormalBias(lamp.beam, size);
    spot.shadow.camera.near = 0.05;
    spot.shadow.camera.far = LAMP_RANGE;
    return [spot, spot.target];
  }
  // A ceiling lamp sends the light that would go up down into the room
  const light = new THREE.PointLight(lamp.fire ? FIRE_COLOR : LAMP_COLOR, lamp.beam !== undefined ? intensity * CEILING_LAMP_GAIN : intensity, LAMP_RANGE, 2);
  light.position.copy(lamp.position);
  light.name = `lamp:${lamp.objectId}`;
  configureShadow(light, shadowSize);
  light.shadow.camera.near = 0.05;
  light.shadow.camera.far = LAMP_RANGE;
  if (lamp.fire) light.userData.fire = true;
  if (lamp.beam === undefined) return [light];
  const cap = new THREE.Mesh(lampShadeCapGeometry(), LAMP_SHADE_CAP_MATERIAL);
  cap.name = `lamp-shade:${lamp.objectId}`;
  cap.position.copy(lamp.position);
  cap.castShadow = true;
  cap.receiveShadow = false;
  // Only this lamp's shadow camera sees its cap: other lamps and the sun must not cast a shadow of it
  const layer = lampShadeCapLayer(index);
  cap.layers.set(layer);
  light.shadow.camera.layers.enable(layer);
  return [light, cap];
}

/** Shades at least this wide (beam in degrees from straight down) light like a point light below the ceiling. */
export const WIDE_SHADE_BEAM = 75;

/** A lamp with a narrow shade becomes a spot light (the others point lights). */
export function isSpotLamp(lamp: LampPosition): boolean {
  return lamp.beam !== undefined && lamp.beam < WIDE_SHADE_BEAM;
}
/** Ceiling lamps get this much more light downwards (the light that would go up). */
const CEILING_LAMP_GAIN = 1.3;

/** Shadow map size of a spot lamp: one picture instead of six, so it can be finer than a lamp's cube map. */
export function spotShadowSize(lampShadowSize: number): number {
  return Math.min(lampShadowSize * 2, 2048);
}

/**
 * Normal bias (m) of a spot lamp's shadow map: its texels grow with the width of the cone (tan of the
 * beam angle), so the bias does too – enough that a door leaf or a drawer front never shadows itself.
 */
export function spotShadowNormalBias(beam: number, size: number): number {
  const spread = 2 * Math.tan(THREE.MathUtils.degToRad(Math.min(beam, 85)));
  const texel = (spread * LAMP_TYPICAL_DISTANCE) / Math.max(size, 1);
  const reach = (LAMP_SHADOW_RADIUS + 1) * texel;
  return Math.min(SPOT_MAX_NORMAL_BIAS, Math.max(0.015, reach * 1.5));
}
/** Upper limit of a spot lamp's normal bias, so shadows stay attached to the things that cast them. */
export const SPOT_MAX_NORMAL_BIAS = 0.1;

/** Layer of the shade cap of the lamp with this index (layers 2–31; 0 = view, 1 = shadow hull). */
export function lampShadeCapLayer(index: number): number {
  return 2 + (index % 30);
}

/** Radius (m) of the invisible shade cap around the light: beyond the shadow camera's near plane (5 cm). */
export const LAMP_SHADE_CAP_RADIUS = 0.1;

/**
 * Invisible half sphere above the light of a ceiling lamp: the lamp's shadow map treats every direction
 * above the horizon as blocked, like the real lamp housing does, so the ceiling stays dark.
 */
export function lampShadeCapGeometry(): THREE.SphereGeometry {
  // three.js measures the sphere's polar angle from straight up; the upper half
  return new THREE.SphereGeometry(LAMP_SHADE_CAP_RADIUS, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2);
}

/** Seen only by its lamp's shadow camera; both sides, because the light sits inside it. */
const LAMP_SHADE_CAP_MATERIAL = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });

function configureShadow(light: THREE.PointLight | THREE.SpotLight, size: number): void {
  light.castShadow = true;
  // Lamp shadows only change with the house, not with the time of day: the viewer asks for an update
  // after the model changed (see Viewer3D.draw). The first update happens right away.
  light.shadow.autoUpdate = false;
  light.shadow.needsUpdate = true;
  light.shadow.mapSize.set(size, size);
  light.shadow.radius = LAMP_SHADOW_RADIUS;
  // Lamp shadow maps store non-linear depth, where a depth bias moves the shadow by centimeters (the middle
  // of a shadow disappears), so the depth bias stays 0. But the soft-shadow samples compare neighbouring
  // directions with the fragment's own distance: on a flat surface that the light grazes (a door leaf,
  // drawer fronts, a headboard) that gave stepped, wavy stripes. The normal bias lifts the comparison point
  // off the surface by about the size of the sample pattern instead, which removes them.
  light.shadow.bias = 0;
  light.shadow.normalBias = lampShadowNormalBias(size);
  light.shadow.camera.layers.enable(SHADOW_HULL_LAYER);
}

/** Softness of lamp shadows in shadow-map texels. */
export const LAMP_SHADOW_RADIUS = 3;

/**
 * Normal bias (m) of a lamp shadow map with `size` texels per side: the width of the soft-shadow sample
 * pattern at a typical lamp distance (2.5 m), so a lit surface never shadows itself. Smaller maps have
 * larger texels and need more.
 */
export function lampShadowNormalBias(size: number): number {
  // three.js spreads the samples by radius / size (in units of the light distance)
  const pattern = (LAMP_TYPICAL_DISTANCE * LAMP_SHADOW_RADIUS) / Math.max(size, 1);
  return Math.min(0.05, Math.max(0.015, pattern * 1.5));
}

/** Distance (m) from a lamp to the surfaces it lights, used to size the shadow bias. */
const LAMP_TYPICAL_DISTANCE = 2.5;

/** Layer of the invisible shadow hull: seen only by shadow cameras, not by the view or the AO pass. */
export const SHADOW_HULL_LAYER = 1;
/** How far the hull reaches below the floor and above the ceiling (cm). */
const HULL_SLAB = 30;
/**
 * How far the hull reaches above the top of a wall and of the ceiling (cm). It must overlap the ceiling slab
 * (which starts 0.2 cm above the ceiling) and stay below the sun's normal bias (2 cm), so it never shades
 * the visible top of a wall.
 */
const HULL_CAP = 0.4;

/** A wall that goes on through the ceiling slab; what reached its top reaches the new top. */
const raisedWall = (wall: Wall, height: number): Wall => ({
  ...wall,
  height,
  ...(wall.panels ? { panels: wall.panels.map((panel) => (panel.top >= wall.height - 0.5 ? { ...panel, top: height } : panel)) } : {}),
});

function ceilingHeightOf(floor: Floor): number {
  const attic = atticOf(floor);
  if (attic) return attic.open ? attic.ridge : attic.ceiling;
  return floor.walls.reduce((max, wall) => Math.max(max, wall.height), 0);
}

/**
 * Invisible, closed shell that casts all shadows of walls, floors and ceilings.
 * The visible walls meet at mitered joints and the floors are thin sheets; light can slip
 * through such seams in a shadow map. In the hull every wall block is a plain box that runs
 * past the wall's ends into its neighbors, past the floor downwards and just past the ceiling upwards,
 * and every room has a floor and ceiling slab – so there are no gaps, only the real openings of
 * doors and windows.
 */
function shadowHull(floor: Floor, ceilingHeight: number, layout: FloorLayout): THREE.Mesh {
  const builder = new MeshBuilder();
  const attic = atticOf(floor);
  for (const wall of floor.walls) {
    const outline = computeWallOutlines([wall]).get(wall.id);
    if (!outline) continue;
    const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);
    if (length < 1e-6) continue;
    const ux = (wall.end.x - wall.start.x) / length;
    const uy = (wall.end.y - wall.start.y) / length;
    const half = wall.thickness / 2;
    const overlap = half + 2;
    const at = (u: number, side: number) => ({
      x: wall.start.x + ux * u - uy * side,
      y: wall.start.y + uy * u + ux * side,
    });
    for (const piece of wallPieces(wall, outline, floor.openings)) {
      const from = piece.from <= 1e-6 ? -overlap : piece.from;
      const to = piece.to >= length - 1e-6 ? length + overlap : piece.to;
      const bottom = piece.bottom <= 1e-6 ? -HULL_SLAB : piece.bottom;
      // Only a hair above the wall top: enough to overlap the ceiling slab, but nothing that sticks out of
      // the visible top of the wall (in the cut view the sun would draw its shadow there as dark stripes)
      const top = piece.top >= wall.height - 1e-6 ? wall.height + HULL_CAP : piece.top;
      if (attic) {
        // The walls of dormers keep their length, nothing may stand out of the dormer; the cheeks (without a
        // window) only run into the front wall
        const slope = roofWall(wall)?.above;
        const front = floor.openings.some((opening) => opening.wallId === wall.id);
        const [start, end] = slope ? [piece.from - (front ? 0 : overlap), piece.to] : [from, to];
        const footprint = [at(start, half), at(end, half), at(end, -half), at(start, -half)];
        const cells = cellsForWall(attic, wall, floor.rooms);
        for (const { points, inside } of clippedPrism(footprint, bottom, top, cells, slope)) builder.addPolygon(points, inside);
        // The core in both directions, as below
        const [a, b] = [at(start, 0), at(end, 0)];
        for (const core of clipFace([{ ...a, z: bottom }, { ...b, z: bottom }, { ...b, z: top }, { ...a, z: top }], cells, slope)) {
          for (const side of [half, -half]) builder.addPolygon(core, { ...at(start, side), z: bottom });
        }
        continue;
      }
      builder.addPrism([at(from, half), at(to, half), at(to, -half), at(from, -half)], bottom, top);
      // A shadow map records the back face at the plaster. Near the
      // skirting, the PCF footprint can then reach in front of this face
      // and admit sun through a solid wall. Seal the core in both directions
      // without changing the wall silhouette, its openings or the bias.
      const a = at(from, 0), b = at(to, 0);
      const core = [toWorld(a, bottom), toWorld(b, bottom), toWorld(b, top), toWorld(a, top)];
      builder.addQuad(core, toWorld(at(from, half), bottom));
      builder.addQuad(core, toWorld(at(from, -half), bottom));
    }
  }
  const parts: THREE.BufferGeometry[] = [];
  if (!builder.isEmpty) {
    const walls = builder.build();
    walls.deleteAttribute('uv');
    parts.push(walls);
  }
  for (const room of floor.rooms) {
    // Floor slab just below the visible floor, ceiling slab just above the visible ceiling (stairwells stay open)
    for (const piece of roomPieces(room, layout.floorHoles)) parts.push(roomSlab(piece, -HULL_SLAB, 0.2));
    if (attic) {
      // Above the sloped ceiling up to the covering when the roof is on; thin when the house is cut open
      const slabs = new MeshBuilder();
      for (const piece of roomCeilingPieces(attic, room, layout.ceilingHoles)) addCeilingSlab(slabs, piece, 0.2, layout.roofShown || layout.floorAbove ? 14 : 0.6);
      if (!slabs.isEmpty) {
        const sloped = slabs.build();
        sloped.deleteAttribute('uv');
        parts.push(sloped);
      }
    } else if (ceilingHeight > 0) {
      // Thin when the ceiling is the top of the cut view (its sides would shade the tops of the walls);
      // with a floor above, it fills the space up to that floor
      const slabTop = layout.floorAbove ? Math.max(ceilingHeight + HULL_CAP, Math.min(ceilingHeight + HULL_SLAB, floor.height)) : ceilingHeight + HULL_CAP;
      for (const piece of roomPieces(room, layout.ceilingHoles)) parts.push(roomSlab(piece, ceilingHeight + 0.2, slabTop));
    }
  }
  const geometry = parts.length > 0 ? (mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part))) ?? new THREE.BufferGeometry()) : new THREE.BufferGeometry();
  const mesh = new THREE.Mesh(geometry, SHADOW_HULL_MATERIAL);
  mesh.name = 'shadow-hull';
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.layers.set(SHADOW_HULL_LAYER);
  return mesh;
}

/** Only used for shadows; never drawn in the view (the mesh is on its own layer). */
const SHADOW_HULL_MATERIAL = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

function roomSlab(polygon: readonly Vec2[], bottom: number, top: number): THREE.BufferGeometry {
  const geometry = new THREE.ExtrudeGeometry(polygonShape(polygon), { depth: (top - bottom) * CM, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2); // extrusion now points up
  geometry.translate(0, bottom * CM, 0);
  geometry.deleteAttribute('uv');
  return geometry;
}

/**
 * Reach of lamp light in meters. Beyond about a room's size the light is too weak to see anyway;
 * pixels farther away skip the lamp completely, which saves time on large houses.
 */
export const LAMP_RANGE = 8;

/** Warm white (about 2700 K), like a classic light bulb. */
const LAMP_COLOR = '#ffc98a';
/** Light of burning wood. */
export const FIRE_COLOR = '#ff8a3c';
/** Catalog brightness (candela) to scene units; tuned so lamps and the sun look balanced. */
export const LAMP_INTENSITY_SCALE = 0.06;

function shadowMesh(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], name: string): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function mergedMesh(geometries: THREE.BufferGeometry[], material: THREE.Material, name: string): THREE.Mesh {
  const merged = mergeGeometries(geometries) ?? new THREE.BufferGeometry();
  for (const geometry of geometries) geometry.dispose();
  return shadowMesh(merged, material, name);
}

// ---------------------------------------------------------------- rooms

/** Shape in the XY plane with y negated, so that rotating it flat maps plan y to world z. */
export function polygonShape(polygon: readonly Vec2[]): THREE.Shape {
  return new THREE.Shape(polygon.map((p) => new THREE.Vector2(p.x * CM, -p.y * CM)));
}

/** The room's polygon split into pieces around the stairwells (the room itself when there are none). */
function roomPieces(room: Room, holes: readonly (readonly Vec2[])[]): Vec2[][] {
  if (holes.length === 0) return [[...room.polygon]];
  return subtractConvexAll(room.polygon, holes);
}

/**
 * Vertical faces around stairwell holes (from the ceiling up to the next floor). Edges shared by two
 * pieces of the same stairwell (an L-shaped hole is two convex pieces) lie inside the hole and are skipped.
 */
function stairwellEdges(
  holes: readonly (readonly Vec2[])[],
  bottom: number,
  top: number,
  wallOutlines: readonly (readonly Vec2[])[],
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const insideOther = (p: Vec2, own: number) =>
    holes.some((hole, index) => index !== own && pointInConvex(p, hole));
  holes.forEach((hole, index) => {
    for (let i = 0; i < hole.length; i++) {
      const a = hole[i]!;
      const b = hole[(i + 1) % hole.length]!;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const edge = normalize(sub(b, a));
      // Probe both sides of the edge: if one side is inside another piece, the edge is internal
      const probe = 0.5;
      const side1 = add(mid, scale(perp(edge), probe));
      const side2 = add(mid, scale(perp(edge), -probe));
      if (insideOther(side1, index) || insideOther(side2, index)) continue;
      // Along a wall the wall itself closes the side; a second face there would flicker against it
      const nearWall = [6, -6].some((offset) => {
        const probePoint = add(mid, scale(perp(edge), offset));
        return wallOutlines.some((outline) => pointInPolygon(probePoint, outline));
      });
      if (nearWall) continue;
      // Both windings: the faces are seen from inside the hole, whichever way the polygon runs
      const quad = [
        [a.x, bottom, a.y], [b.x, bottom, b.y], [b.x, top, b.y],
        [a.x, bottom, a.y], [b.x, top, b.y], [a.x, top, a.y],
        [a.x, bottom, a.y], [b.x, top, b.y], [b.x, bottom, b.y],
        [a.x, bottom, a.y], [a.x, top, a.y], [b.x, top, b.y],
      ];
      for (const [x, y, z] of quad) positions.push(x! * CM, y! * CM, z! * CM);
    }
  });
  if (positions.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  applyBoxUVs(geometry);
  return geometry;
}

/** Posts under balconies, down to the ground (and a little into it, for sloping gardens). */
function postGeometry(posts: ReturnType<typeof balconyPosts>, elevation: number): THREE.BufferGeometry {
  const builder = new MeshBuilder();
  const half = BALCONY_POST / 2;
  for (const { center, rotation, top } of posts) {
    const angle = THREE.MathUtils.degToRad(rotation);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => add(center, rotate({ x: x! * half, y: y! * half }, angle)));
    builder.addPrism(corners, -elevation - 60, top);
  }
  return builder.build();
}

/** Railing: posts, a handrail and a knee rail along each segment (steel). */
function railingMesh(segments: ReadonlyArray<readonly [Vec2, Vec2]>, material: THREE.Material): THREE.Mesh {
  const builder = new MeshBuilder();
  const bar = 4; // cm
  const box = (a: Vec2, b: Vec2, bottom: number, top: number, width: number) => {
    const direction = normalize(sub(b, a));
    const side = scale(perp(direction), width / 2);
    builder.addPrism([add(a, side), add(b, side), sub(b, side), sub(a, side)], bottom, top);
  };
  for (const [a, b] of segments) {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1) continue;
    const direction = normalize(sub(b, a));
    box(a, b, RAILING_HEIGHT - bar, RAILING_HEIGHT, bar + 1);
    box(a, b, RAILING_HEIGHT / 2 - 1.5, RAILING_HEIGHT / 2 + 1.5, 2);
    const posts = Math.max(1, Math.ceil(length / 110));
    for (let i = 0; i <= posts; i++) {
      const center = add(a, scale(direction, (length * i) / posts));
      box(sub(center, scale(direction, bar / 2)), add(center, scale(direction, bar / 2)), 0, RAILING_HEIGHT - bar, bar);
    }
  }
  const mesh = new THREE.Mesh(builder.build(), material);
  mesh.name = 'stair-railing';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function pointInConvex(p: Vec2, polygon: readonly Vec2[]): boolean {
  let sign = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const c = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (Math.abs(c) < 1e-9) continue;
    const s = Math.sign(c);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

function roomFloor(room: Room, polygon: readonly Vec2[], material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.ShapeGeometry(polygonShape(polygon));
  geometry.rotateX(-Math.PI / 2); // normal now points up
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `room-floor:${room.id}`;
  mesh.position.y = 0.005; // just above the ground plane
  mesh.receiveShadow = true;
  return mesh;
}

/** Windows whose lower edge is at most this high (cm) count as floor-to-ceiling and get a floor strip. */
export const FLOOR_LEVEL_SILL = 2;

/** Room whose floor continues through an opening (either side of the wall). */
function openingFloorRoom(wall: Wall, rooms: readonly Room[]): Room | null {
  const sides = wallSideRooms(wall, rooms);
  return sides.left ?? sides.right;
}

/** Floor strip under a door opening (or a floor-to-ceiling window), across the full wall thickness. */
function doorThreshold(wall: Wall, opening: Opening, material: THREE.Material): THREE.Mesh {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const cx = wall.start.x + ux * opening.offset;
  const cy = wall.start.y + uy * opening.offset;
  const along = opening.width / 2;
  const across = wall.thickness / 2 + 1; // a little under the room floors on both sides
  const corner = (a: number, b: number) => new THREE.Vector2((cx + ux * a - uy * b) * CM, -(cy + uy * a + ux * b) * CM);
  const shape = new THREE.Shape([corner(-along, -across), corner(along, -across), corner(along, across), corner(-along, across)]);
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `door-threshold:${opening.id}`;
  mesh.position.y = 0.004; // just below the room floors, so they win where both overlap
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Ceiling: same shape as the floor, drawn with a back-side material (see materials.ts), so it is
 * visible from inside the room but see-through when looking from above (doll's house view).
 */
function roomCeiling(room: Room, polygon: readonly Vec2[], height: number, material: THREE.Material): THREE.Mesh {
  const geometry = new THREE.ShapeGeometry(polygonShape(polygon));
  geometry.rotateX(-Math.PI / 2);
  faceDown(geometry);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `room-ceiling:${room.id}`;
  mesh.position.y = height * CM;
  return mesh;
}

/**
 * Turns an up-facing flat geometry into a down-facing one. Ceilings are real
 * front faces seen from below, so every render pass (including ambient
 * occlusion) treats them as solid, while they stay invisible from above.
 */
function faceDown(geometry: THREE.BufferGeometry): void {
  const index = geometry.getIndex();
  if (index) {
    const array = index.array;
    for (let i = 0; i + 2 < array.length; i += 3) {
      const swap = array[i + 1]!;
      array[i + 1] = array[i + 2]!;
      array[i + 2] = swap;
    }
    index.needsUpdate = true;
  }
  const normals = geometry.getAttribute('normal');
  if (normals) {
    for (let i = 0; i < normals.count; i += 1) {
      normals.setXYZ(i, -normals.getX(i), -normals.getY(i), -normals.getZ(i));
    }
    normals.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- openings

interface OpeningAxes {
  readonly center: Vec2;
  readonly direction: Vec2;
  readonly normal: Vec2;
}

function axes(wall: Wall, opening: Opening): OpeningAxes {
  const direction = normalize(sub(wall.end, wall.start));
  return { center: add(wall.start, scale(direction, opening.offset)), direction, normal: perp(direction) };
}

/**
 * Box placed in the opening's local frame: `along` = position along the wall, `across` = towards the wall's left side,
 * sizes in cm. Returns a geometry already moved into place.
 */
function localBox(
  a: OpeningAxes,
  size: { along: number; height: number; across: number },
  position: { along: number; bottom: number; across?: number },
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(size.along * CM, size.height * CM, size.across * CM);
  const angle = Math.atan2(-a.direction.y, a.direction.x); // rotates local x onto the wall direction
  geometry.rotateY(angle);
  const p = add(add(a.center, scale(a.direction, position.along)), scale(a.normal, position.across ?? 0));
  geometry.translate(p.x * CM, (position.bottom + size.height / 2) * CM, p.y * CM);
  return geometry;
}

/**
 * Frame of a window (or the fixed frame of a terrace door, `door`: low threshold, no mullion), split in two
 * halves across the wall: `left` on the wall's left side (+normal), `right` on the other, so each side can
 * have its own color. Texture coordinates in meters, so wood grain has the right size.
 */
function windowFrame(wall: Wall, opening: Opening, door = false): { left: THREE.BufferGeometry[]; right: THREE.BufferGeometry[] } {
  const a = axes(wall, opening);
  const w = opening.width;
  const h = opening.height;
  const s = opening.sillHeight;
  const f = FRAME_WIDTH;
  const bottom = door ? DOOR_THRESHOLD : f;
  const depth = Math.min(FRAME_DEPTH, wall.thickness);
  const boxes: Array<{ along: number; height: number; at: number; bottom: number }> = [
    { along: w, height: bottom, at: 0, bottom: s },
    { along: w, height: f, at: 0, bottom: s + h - f },
    { along: f, height: h - bottom - f, at: -w / 2 + f / 2, bottom: s + bottom },
    { along: f, height: h - bottom - f, at: w / 2 - f / 2, bottom: s + bottom },
  ];
  // Middle mullion for wide windows
  if (!door && windowPanes(opening).length === 2) boxes.push({ along: f, height: h - 2 * f, at: 0, bottom: s + f });
  const half = (side: 1 | -1) =>
    boxes.map((piece) =>
      doorUVs(localBox(a, { along: piece.along, height: piece.height, across: depth / 2 }, { along: piece.at, bottom: piece.bottom, across: (side * depth) / 4 })),
    );
  return { left: half(1), right: half(-1) };
}
/** On which side of a window seen from inside its corner lies: −1 left, 1 right (local x of windowProfiles). */
const cornerSide = (opening: Opening, turned: boolean): -1 | 1 => ((opening.corner === 'end') !== turned ? 1 : -1);

/** Threshold of a terrace door's frame (cm): low, so one can step over it. */
const DOOR_THRESHOLD = TERRACE_THRESHOLD;

function windowGlass(wall: Wall, opening: Opening, material: THREE.Material): THREE.Mesh {
  const a = axes(wall, opening);
  const geometry = localBox(
    a,
    { along: opening.width - 2 * FRAME_WIDTH, height: opening.height - 2 * FRAME_WIDTH, across: 1 },
    { along: 0, bottom: opening.sillHeight + FRAME_WIDTH },
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `window-glass:${opening.id}`;
  // Receives shadows so lamps behind a wall do not leave highlights on the glass
  mesh.receiveShadow = true;
  return mesh;
}

/** Disposes all geometries inside a group (materials are shared and disposed separately). */
export function disposeGroup(group: THREE.Object3D): void {
  group.traverse((object) => {
    if (object instanceof THREE.Mesh && object.material instanceof THREE.Material && object.material.userData.ownedLed) {
      object.material.dispose();
    }
    if (object instanceof THREE.InstancedMesh) object.dispose(); // frees the instance buffers
    if ((object instanceof THREE.Mesh || object instanceof THREE.Line) && !object.userData[SHARED_GEOMETRY]) {
      object.geometry.dispose();
    }
    // Mirrors: the reflection texture and its material belong to the reflector alone
    if (object.userData[MIRROR_REFLECTOR]) (object as Reflector).dispose();
  });
}
