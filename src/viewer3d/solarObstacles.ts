import { partFinish } from '../catalog/parts';
import { objectItem } from '../catalog/objectItem';
import type { Part } from '../catalog/types';
import { annexParts, annexRoofSite, convexPieces, floorRoofSite, partAt, type RoofSite } from '../model/buildingParts';
import { isHouseObject } from '../model/housePlacement';
import { atticShape, hasAtticRooms } from '../model/attic';
import type { NeighbourRoof } from '../model/neighbourRoof';
import { type Plane, planeAt } from '../model/roofWall';
import { eaveHeight, PARAPET_HEIGHT, PARAPET_WIDTH, ROOF_THICKNESS, roofBase } from '../model/roofShape';
import { detectOutlines } from '../model/rooms';
import { compassAzimuth, compassName, faceAxes, facePoint, roofFaces } from '../model/solar';
import { solidPart, type ShadePart, type ShadeSource } from '../model/solarYield';
import { floorsBottomUp } from '../model/stairs';
import type { Floor, PlacedObject, Project, Roof, Vec2 } from '../model/types';
import { computeWallOutlines } from '../model/wallOutlines';
import { offsetPolygon } from '../utils/geometry';
import { rotate } from '../utils/vec2';
import { dot3, type Vec3 } from '../utils/vec3';
import { areaTop } from './siteBuilder';
import { groundRange, projectOnGround, sceneGround } from './terrainScene';

/**
 * Everything that can throw a shadow on the solar modules, as simple solids at the places where the 3D view shows
 * them: neighbouring houses, trees and other things in the garden, and the parts of the house itself.
 */

/**
 * Share of the sunlight that passes through plants with and without leaves. Horse chestnuts were measured at 3 %
 * with and 47 % without leaves ("Solar permeability of different tree species in Szeged", Geographica Pannonica
 * 20, 2016); rounded here for all trees. Shrubs are a guess, hedges count as dense all year.
 */
const PLANTS: Readonly<Record<string, readonly [leaves: number, bare: number]>> = {
  tree: [0.05, 0.5],
  shrub: [0.1, 0.5],
};
const DENSE_PLANT = [0.05, 0.05] as const;
/** Posts, bars and cables thinner than this (cm) do not matter. */
const THIN = 8;
/** Corners of the prism that stands for something round. */
const ROUND = 8;

const OWN_HOUSE = 'Eigene Hausteile';
const PARAPET = 'Dachrand (Attika)';
const DORMERS = 'Gauben';

/** Upright solid over a convex footprint (plan cm), from `bottom` to `top`. */
export function prismPart(footprint: readonly Vec2[], bottom: number, top: number): ShadePart {
  const corners = footprint.flatMap((p) => [{ ...p, z: bottom }, { ...p, z: top }]);
  return solidPart(corners, [...sidePlanes(footprint), { normal: { x: 0, y: 0, z: 1 }, offset: top }, { normal: { x: 0, y: 0, z: -1 }, offset: -bottom }]);
}

/** The upright sides of a convex footprint, looking outwards. */
function sidePlanes(footprint: readonly Vec2[]): { normal: Vec3; offset: number }[] {
  const middle = {
    x: footprint.reduce((sum, p) => sum + p.x, 0) / footprint.length,
    y: footprint.reduce((sum, p) => sum + p.y, 0) / footprint.length,
  };
  return footprint.flatMap((a, i) => {
    const b = footprint[(i + 1) % footprint.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.01) return [];
    let normal = { x: (b.y - a.y) / length, y: (a.x - b.x) / length, z: 0 };
    if ((middle.x - a.x) * normal.x + (middle.y - a.y) * normal.y > 0) normal = { x: -normal.x, y: -normal.y, z: 0 };
    return [{ normal, offset: normal.x * a.x + normal.y * a.y }];
  });
}

const prisms = (polygon: readonly Vec2[], bottom: number, top: number): ShadePart[] =>
  convexPieces(polygon).map((piece) => prismPart(piece, bottom, top));

/** The real roof of a neighbouring house down to its ground at height `base`: a solid under each piece of its faces. */
function roofedParts(roof: NeighbourRoof, base: number): ShadePart[] {
  return roof.flatMap((face) => convexPieces(face)).flatMap((piece) => {
    const [a, b, c] = piece.map((p) => ({ ...p, z: p.z + base })) as [Vec3, Vec3, Vec3];
    const [u, v] = [b, c].map((p) => ({ x: p.x - a.x, y: p.y - a.y, z: p.z - a.z })) as [Vec3, Vec3];
    const cross = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
    if (Math.abs(cross.z) < 1) return [];
    const length = Math.hypot(cross.x, cross.y, cross.z) * Math.sign(cross.z);
    const normal = { x: cross.x / length, y: cross.y / length, z: cross.z / length };
    const corners = [a, b, c].flatMap((p) => [p, { ...p, z: base }]);
    return [solidPart(corners, [...sidePlanes([a, b, c]), { normal, offset: dot3(normal, a) }, { normal: { x: 0, y: 0, z: -1 }, offset: -base }])];
  });
}

// ------------------------------------------------------------ the house itself

/** A roof as solids: the body under its faces and the parapet of a flat roof. `bottom`: height of the floor. */
function roofParts(floor: Floor, roof: Roof, site: RoofSite): { body: ShadePart[]; parapet: ShadePart[] } {
  const faces = roofFaces(floor, roof, site);
  const first = faces[0];
  if (!first) return { body: [], parapet: [] };
  const base = floor.elevation + site.base;
  if (roof.kind === 'flat') {
    const top = floor.elevation + first.hLow;
    const outlines = first.outlines ?? [rectangle(first.l0, first.cLow, first.l1, first.cHigh, first)];
    const overhang = first.outlines ? Math.max(roof.overhang, 0) : 0;
    const body = outlines.flatMap((outline) => prisms(overhang > 0 ? offsetPolygon(outline, overhang) : outline, base, top));
    if (first.border === 0) return { body, parapet: [] };
    const parapet = outlines.flatMap((outline) => {
      const inner = offsetPolygon(outline, -PARAPET_WIDTH);
      if (inner.length !== outline.length) return [];
      return outline.map((a, i) => {
        const j = (i + 1) % outline.length;
        return prismPart([a, outline[j]!, inner[j]!, inner[i]!], top, top + PARAPET_HEIGHT);
      });
    });
    return { body, parapet };
  }
  // Pitched roof: under all of its faces, between its outer edges
  const across = faces.flatMap((face) => [face.cLow, face.cHigh]);
  const footprint = rectangle(first.l0, Math.min(...across), first.l1, Math.max(...across), first);
  const bottom = Math.min(base, ...faces.map((face) => floor.elevation + face.hLow));
  const tops = faces.flatMap((face) => {
    const high = face.hLow + face.slopeLength * Math.sin((face.tilt * Math.PI) / 180);
    // The ridge of a hip roof is shorter than its eaves
    const inset = roof.kind === 'hip' ? Math.abs(face.cHigh - face.cLow) : 0;
    return [
      { ...facePoint(face, face.l0, 0), z: floor.elevation + face.hLow },
      { ...facePoint(face, face.l0 + inset, face.slopeLength), z: floor.elevation + high },
      { ...facePoint(face, face.l1 - inset, face.slopeLength), z: floor.elevation + high },
    ];
  });
  const planes = faces.map((face) => {
    const tilt = (face.tilt * Math.PI) / 180;
    const normal = { x: face.downslope.x * Math.sin(tilt), y: face.downslope.y * Math.sin(tilt), z: Math.cos(tilt) };
    const low = facePoint(face, face.l0, 0);
    return { normal, offset: normal.x * low.x + normal.y * low.y + normal.z * (floor.elevation + face.hLow) };
  });
  if (roof.kind === 'hip') {
    // The two faces at the ends, as steep as the long ones
    const tilt = (first.tilt * Math.PI) / 180;
    const { along } = faceAxes(first);
    for (const [sign, at] of [[-1, first.l0], [1, first.l1]] as const) {
      const normal = { x: sign * along.x * Math.sin(tilt), y: sign * along.y * Math.sin(tilt), z: Math.cos(tilt) };
      const low = facePoint(first, at, 0);
      planes.push({ normal, offset: normal.x * low.x + normal.y * low.y + normal.z * (floor.elevation + first.hLow) });
    }
  }
  const corners = [...footprint.map((p) => ({ ...p, z: bottom })), ...tops];
  return { body: [solidPart(corners, [...planes, ...sidePlanes(footprint), { normal: { x: 0, y: 0, z: -1 }, offset: -bottom }])], parapet: [] };
}

/** Rectangle in the directions of a roof face as plan points. */
function rectangle(l0: number, c0: number, l1: number, c1: number, face: { readonly alongX: boolean; readonly turn: number }): Vec2[] {
  return [[l0, c0], [l1, c0], [l1, c1], [l0, c1]].map(([along, across]) =>
    rotate(face.alongX ? { x: along!, y: across! } : { x: across!, y: along! }, face.turn),
  );
}

/** The dormers of a floor as solids: from the slope they stand on up to the top of their own roof. */
function dormerParts(floor: Floor): ShadePart[] {
  const attic = hasAtticRooms(floor) ? atticShape(floor) : null;
  if (!attic) return [];
  return attic.dormers.flatMap((dormer) => dormer.cover.map((cell) => {
    const lift = floor.elevation + ROOF_THICKNESS;
    const plane = ({ a, b, c }: Plane, up: 1 | -1) => {
      const length = Math.hypot(a, b, 1);
      return { normal: { x: (-a * up) / length, y: (-b * up) / length, z: up / length }, offset: ((c + lift) * up) / length };
    };
    const corners = cell.polygon.flatMap((p) => [dormer.slope, cell.plane].map((face) => ({ ...p, z: planeAt(face, p) + lift })));
    return solidPart(corners, [...sidePlanes(cell.polygon), plane(cell.plane, 1), plane(dormer.slope, -1)]);
  }));
}

function houseSources(project: Project): ShadeSource[] {
  const body: ShadePart[] = [];
  const parapets: ShadePart[] = [];
  const dormers: ShadePart[] = [];
  const floors = floorsBottomUp(project);
  floors.forEach((floor, index) => {
    const above = floors[index + 1];
    // Under a roof that comes down into the rooms the walls count up to where it begins
    const height = above ? Math.max(floor.height, roofBase(floor)) : floor.roof ? eaveHeight(floor, floor.roof) : roofBase(floor);
    const outlines = detectOutlines(floor.walls);
    // Walls that do not close to a house (a garden wall, a house being drawn) stand for themselves
    const walls = outlines.length > 0 ? outlines : [...computeWallOutlines(floor.walls).values()];
    if (height > 0) for (const outline of walls) body.push(...prisms(outline, floor.elevation, floor.elevation + height));
    const add = (roof: Roof, site: RoofSite | null) => {
      if (!site) return;
      const parts = roofParts(floor, roof, site);
      body.push(...parts.body);
      parapets.push(...parts.parapet);
    };
    if (above) {
      const parts = floor.annexRoofs?.length ? annexParts(floor, above) : [];
      for (const annex of floor.annexRoofs ?? []) {
        const part = partAt(parts, annex.at);
        if (part) add(annex, annexRoofSite(floor, above, part, annex));
      }
    } else if (floor.roof) {
      add(floor.roof, floorRoofSite(floor, floor.roof));
      dormers.push(...dormerParts(floor));
    }
  });
  return [
    { name: OWN_HOUSE, throughLeaves: 0, throughBare: 0, parts: body },
    { name: PARAPET, throughLeaves: 0, throughBare: 0, parts: parapets },
    { name: DORMERS, throughLeaves: 0, throughBare: 0, parts: dormers },
  ];
}

// ------------------------------------------------------------ neighbours and garden

/** Solid of one part of an object, standing in the plan at height `base`. */
function objectPart(object: PlacedObject, part: Part, base: number): ShadePart | null {
  const { scale } = object;
  const [w, d, h] = [part.w * scale.x, part.d * scale.y, part.h * scale.z];
  if ([w, d, h].filter((size) => size < THIN).length >= 2) return null;
  const angle = (object.rotation * Math.PI) / 180;
  const place = (x: number, y: number): Vec2 => {
    const turned = rotate({ x: x * scale.x, y: y * scale.y }, angle);
    return { x: object.position.x + turned.x, y: object.position.y + turned.y };
  };
  const bottom = base + part.z * scale.z;
  const center = place(part.x, part.y);
  if (part.shape === 'sphere') {
    const size = { rx: w / 2, ry: d / 2, rz: h / 2, angle };
    return { center: { ...center, z: bottom + h / 2 }, radius: Math.max(w, d, h) / 2, ellipsoid: size };
  }
  const round = part.shape === 'cylinder' || part.shape === 'cone' || part.shape === 'lathe';
  const local: Vec2[] = round
    ? Array.from({ length: ROUND }, (_, i) => ({ x: (part.w / 2) * Math.cos((i * 2 * Math.PI) / ROUND), y: (part.d / 2) * Math.sin((i * 2 * Math.PI) / ROUND) }))
    : [{ x: -part.w / 2, y: -part.d / 2 }, { x: part.w / 2, y: -part.d / 2 }, { x: part.w / 2, y: part.d / 2 }, { x: -part.w / 2, y: part.d / 2 }];
  const turn = ((part.rotation ?? 0) * Math.PI) / 180;
  const footprint = local.map((p) => {
    const turned = rotate(p, turn);
    return place(part.x + turned.x, part.y + turned.y);
  });
  return prismPart(footprint, bottom, bottom + h);
}

/** Direction from the roof to something around it, e.g. "im Südwesten". */
const inDirection = (from: Vec2, to: Vec2, north: number): string => {
  const name = compassName(compassAzimuth({ x: to.x - from.x, y: to.y - from.y }, north));
  return `im ${name}en`;
};

const middleOf = (points: readonly Vec2[]): Vec2 => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});

/**
 * All sources of shade for a roof. `from`: middle of the roof (names say in which direction something stands),
 * `lowest`: height of the lowest module (cm above ±0); what stays below it is left out.
 */
export function shadeSources(project: Project, from: Vec2, lowest: number, north: number): ShadeSource[] {
  const sources = houseSources(project);
  const ground = sceneGround(project);
  for (const area of project.site.areas) {
    if (area.kind !== 'neighbour' || area.polygon.length < 3) continue;
    const range = ground ? groundRange(area.polygon, ground.heightAt) : { min: 0, middle: 0 };
    const parts = area.roof ? roofedParts(area.roof, range.min) : prisms(area.polygon, range.min, range.middle + areaTop(area));
    sources.push({ name: `Nachbarhaus ${inDirection(from, middleOf(area.polygon), north)}`, throughLeaves: 0, throughBare: 0, parts });
  }
  for (const floor of projectOnGround(project).floors) {
    for (const object of floor.objects) {
      if (isHouseObject(floor, object)) continue;
      const item = objectItem(object);
      const base = floor.elevation + object.elevation;
      const parts = item.parts
        .filter((part) => (part.opacity ?? 1) > 0.5 && base + (part.z + part.h) * object.scale.z > lowest)
        .map((part) => objectPart(object, part, base))
        .filter((part): part is ShadePart => part !== null);
      const plant = PLANTS[object.catalogId] ?? (item.parts.some((part) => partFinish(part) === 'plant') ? DENSE_PLANT : [0, 0]);
      sources.push({ name: `${item.name} ${inDirection(from, object.position, north)}`, throughLeaves: plant[0], throughBare: plant[1], parts });
    }
  }
  const high = sources
    .map((source) => ({ ...source, parts: source.parts.filter((part) => part.center.z + part.radius > lowest) }))
    .filter((source) => source.parts.length > 0);
  // Solid things first: a tree in front of a house that hides the sun anyway costs nothing
  return [...high.filter((source) => source.throughBare === 0), ...high.filter((source) => source.throughBare > 0)];
}
