import { mountedLights } from '../accentLines';
import * as THREE from 'three';
import { objectItem } from '../../catalog/objectItem';
import { objectCorners } from '../../catalog/placement';
import { isCellar } from '../../model/cellar';
import { atticOf, ceilingPieces } from '../../model/attic';
import { roofWall } from '../../model/roofWall';
import { computeJointCaps, computeWallOutlines } from '../../model/wallOutlines';
import type { Floor, Project } from '../../model/types';
import { boundsOf } from '../../utils/geometry';
import type { Vec2 } from '../../utils/vec2';
import { lampPositions } from '../furniture';
import { CM } from '../meshBuilder';
import { wallPieces } from '../wallPieces';
import { partFootprint } from '../walk/physics';

/**
 * Stand-ins for the screen effects that VR cannot use (they work on one flat image, VR draws two):
 *
 * - Ambient occlusion → soft shade "baked" once per floor: a picture of the plan from above in which walls
 *   and furniture standing on the floor are drawn blurred and dark. Laid over the floor (and, for the walls,
 *   under the ceiling) it darkens corners and the floor under and around furniture. It multiplies what is
 *   already drawn, so it never adds a new surface; white parts change nothing.
 * - Bloom → a soft glow (halo) around every lit lamp.
 *
 * Only used while VR runs, and only in the "Realistisch" look; the normal views never see any of it.
 */

/** A blurred dark shape in the plan (cm): `darkness` 0 … 1 at its middle, blurred by `blur` cm. */
export interface ShadeShape {
  readonly polygon: readonly Vec2[];
  readonly darkness: number;
  readonly blur: number;
}

/** Walls: a wide soft shade into the room. Furniture: a tighter contact shadow. */
const WALL_SHADE = { darkness: 0.38, blur: 26 };
const CEILING_SHADE = { darkness: 0.32, blur: 30 };
const OBJECT_SHADE = { darkness: 0.38, blur: 12 };
/** Objects higher above the floor than this (cm) cast no contact shadow (wall cabinets, hanging lamps). */
const STANDING_MAX_ELEVATION = 20;
/** Objects lower than this (cm) are flat (rugs): no shadow. */
const FLAT_HEIGHT = 3;
/** Picture resolution: 1 pixel per 2 cm, at most 2048 pixels on a side. */
const PIXELS_PER_CM = 0.5;
const MAX_PIXELS = 2048;
/** Free border around the walls (cm): room for the blur outside the outer walls. */
const MARGIN = 80;

/** Shapes that shade the floor: wall footprints and everything standing on the floor. */
export function floorShadeShapes(floor: Floor): ShadeShape[] {
  const shapes = wallShapes(floor, WALL_SHADE, 'floor');
  for (const object of floor.objects) {
    const item = objectItem(object);
    if (object.elevation > STANDING_MAX_ELEVATION || item.height * object.scale.z < FLAT_HEIGHT) continue;
    if (item.collision === 'parts') {
      // Carport, tree, parasol: only the posts and trunks stand on the ground
      for (const part of item.parts) {
        if (part.z > 5) continue;
        shapes.push({ polygon: partFootprint(object, part).map((p) => ({ x: p.x * 100, y: p.y * 100 })), ...OBJECT_SHADE });
      }
      continue;
    }
    shapes.push({ polygon: objectCorners(object), ...OBJECT_SHADE });
  }
  return shapes;
}

/** Shapes that shade the ceiling: the walls (the corner between wall and ceiling). */
export function ceilingShadeShapes(floor: Floor): ShadeShape[] {
  return wallShapes(floor, CEILING_SHADE, 'ceiling');
}

/**
 * The solid parts of the walls that touch the floor (`at: 'floor'`: doorways stay open) or the ceiling
 * (`at: 'ceiling'`: lintels over doors and windows count), plus the fillers where walls meet.
 */
function wallShapes(floor: Floor, shade: { darkness: number; blur: number }, at: 'floor' | 'ceiling'): ShadeShape[] {
  const outlines = computeWallOutlines(floor.walls);
  const caps = computeJointCaps(floor.walls);
  const shapes: ShadeShape[] = [];
  for (const wall of floor.walls) {
    const outline = outlines.get(wall.id);
    if (!outline || roofWall(wall)) continue;
    for (const piece of wallPieces(wall, outline, floor.openings)) {
      const touches = at === 'floor' ? piece.bottom < 1 : piece.top > wall.height - 1;
      if (touches) shapes.push({ polygon: piece.footprint, ...shade });
    }
    for (const cap of caps.get(wall.id) ?? []) shapes.push({ polygon: cap, ...shade });
  }
  return shapes;
}

/** Area of the shade picture in the plan (cm) and its size in pixels. */
export interface ShadeArea {
  readonly minX: number;
  readonly minY: number;
  readonly width: number;
  readonly height: number;
  readonly pixelsX: number;
  readonly pixelsY: number;
}

export function shadeArea(floor: Floor): ShadeArea | null {
  const bounds = boundsOf(floor.walls.flatMap((wall) => [wall.start, wall.end]).concat(floor.objects.flatMap((o) => objectCorners(o))));
  if (!bounds) return null;
  const minX = bounds.minX - MARGIN;
  const minY = bounds.minY - MARGIN;
  const width = bounds.maxX - bounds.minX + 2 * MARGIN;
  const height = bounds.maxY - bounds.minY + 2 * MARGIN;
  const scale = Math.min(PIXELS_PER_CM, MAX_PIXELS / Math.max(width, height));
  return { minX, minY, width, height, pixelsX: Math.max(1, Math.round(width * scale)), pixelsY: Math.max(1, Math.round(height * scale)) };
}

/**
 * Draws the shade picture: white (no change) with the blurred shapes in grey. With `clip`, only inside
 * those polygons (the rooms) – so an upper floor's shade does not hang in the air outside the house.
 */
function drawShade(area: ShadeArea, shapes: readonly ShadeShape[], clip: readonly (readonly Vec2[])[] | null): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = area.pixelsX;
  canvas.height = area.pixelsY;
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  const sx = area.pixelsX / area.width;
  const sy = area.pixelsY / area.height;
  const trace = (target: CanvasRenderingContext2D, polygon: readonly Vec2[]) => {
    polygon.forEach((p, i) => {
      const x = (p.x - area.minX) * sx;
      const y = (p.y - area.minY) * sy;
      if (i === 0) target.moveTo(x, y);
      else target.lineTo(x, y);
    });
    target.closePath();
  };
  // All shapes of one kind in one blurred fill (blurring each shape on its own would be slow)
  const shade = document.createElement('canvas');
  shade.width = canvas.width;
  shade.height = canvas.height;
  const shadeContext = shade.getContext('2d');
  if (shadeContext) {
    const groups = new Map<string, ShadeShape[]>();
    for (const shape of shapes) {
      const key = `${shape.darkness}|${shape.blur}`;
      groups.set(key, [...(groups.get(key) ?? []), shape]);
    }
    for (const group of groups.values()) {
      const { darkness, blur } = group[0]!;
      shadeContext.filter = `blur(${Math.max(1, blur * sx)}px)`;
      shadeContext.fillStyle = `rgba(0, 0, 0, ${darkness})`;
      shadeContext.beginPath();
      for (const shape of group) trace(shadeContext, shape.polygon);
      shadeContext.fill('nonzero');
    }
    shadeContext.filter = 'none';
  }
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (clip) {
    context.save();
    context.beginPath();
    for (const polygon of clip) trace(context, polygon);
    context.clip('nonzero');
  }
  context.drawImage(shade, 0, 0);
  if (clip) context.restore();
  return canvas;
}

/** Multiplies the colors behind it by its own (white = unchanged): shade without a surface of its own. */
function shadeMaterial(canvas: HTMLCanvasElement): THREE.MeshBasicMaterial {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.ZeroFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

function shadePlane(area: ShadeArea, canvas: HTMLCanvasElement, height: number, name: string): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(area.width * CM, area.height * CM).rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, shadeMaterial(canvas));
  mesh.name = name;
  mesh.position.set((area.minX + area.width / 2) * CM, height, (area.minY + area.height / 2) * CM);
  mesh.renderOrder = 1;
  return mesh;
}

/** Glow around a lamp: position (m, world) and size (m). */
export interface LampHalo {
  readonly position: THREE.Vector3;
  readonly size: number;
  readonly strength: number;
  /** What a light switch calls the lamp (see model/switches.ts); a fire: undefined. */
  readonly ref?: string;
}

/** Halos of all lamps with a brightness above 0, on all floors. */
export function lampHalos(project: Project): LampHalo[] {
  const halos: LampHalo[] = [];
  for (const floor of project.floors) {
    for (const lamp of lampPositions(mountedLights(floor).objects)) {
      if (lamp.intensity <= 0) continue;
      // A 60 W bulb (70 cd) gets a glow of about 55 cm; brighter lamps a little more
      const relative = Math.sqrt(lamp.intensity / 70);
      halos.push({
        position: lamp.position.clone().setY(lamp.position.y + floor.elevation * CM),
        size: Math.min(1.4, 0.3 + 0.25 * relative),
        strength: Math.min(1, 0.35 + 0.25 * relative),
        ...(lamp.fire ? {} : { ref: lamp.objectId }),
      });
    }
  }
  return halos;
}

function haloTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (context) {
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, 'rgba(255, 236, 200, 1)');
    gradient.addColorStop(0.25, 'rgba(255, 214, 160, 0.55)');
    gradient.addColorStop(0.6, 'rgba(255, 196, 130, 0.15)');
    gradient.addColorStop(1, 'rgba(255, 190, 120, 0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Everything VR draws in place of ambient occlusion and bloom (see the top of this file). */
export function buildVRShading(project: Project): THREE.Group {
  const group = new THREE.Group();
  group.name = 'vr-shading';
  for (const floor of project.floors) {
    const area = shadeArea(floor);
    if (!area) continue;
    const base = floor.elevation * CM;
    const rooms = floor.rooms.map((room) => room.polygon);
    // The ground floor also shades the garden next to the house; upper floors only inside their rooms
    const floorClip = floor.elevation > 0 || isCellar(floor) ? rooms : null;
    group.add(shadePlane(area, drawShade(area, floorShadeShapes(floor), floorClip), base + 0.008, `vr-floor-shade:${floor.id}`));
    const attic = atticOf(floor);
    const ceiling = attic ? attic.ceiling : floor.walls.reduce((max, wall) => Math.max(max, wall.height), 0);
    // Under a sloped roof only the flat part of the ceiling
    const flat = attic ? (attic.open ? [] : rooms.flatMap((room) => ceilingPieces(attic, room).filter((piece) => piece.flat).map((piece) => [...piece.polygon]))) : rooms;
    if (ceiling > 0 && flat.length > 0) {
      group.add(shadePlane(area, drawShade(area, ceilingShadeShapes(floor), flat), base + ceiling * CM - 0.004, `vr-ceiling-shade:${floor.id}`));
    }
  }
  const texture = haloTexture();
  for (const halo of lampHalos(project)) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        opacity: halo.strength,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    sprite.name = 'vr-lamp-halo';
    sprite.userData.halo = halo;
    sprite.position.copy(halo.position);
    sprite.scale.setScalar(halo.size);
    sprite.renderOrder = 2;
    group.add(sprite);
  }
  return group;
}

/** Shows the glow only around lamps that shine: `level` says how bright each is (0 = off, 1 = as planned). */
export function showHalos(group: THREE.Group, level: (ref: string) => number, fires: boolean): void {
  for (const sprite of group.children) {
    const halo = sprite.userData.halo as LampHalo | undefined;
    if (!(sprite instanceof THREE.Sprite) || !halo) continue;
    const share = halo.ref === undefined ? (fires ? 1 : 0) : level(halo.ref);
    sprite.visible = share > 0;
    sprite.material.opacity = halo.strength * share;
  }
}

/** Frees the textures, materials and geometries of a group made by buildVRShading. */
export function disposeVRShading(group: THREE.Group): void {
  const textures = new Set<THREE.Texture>();
  group.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Sprite) {
      const material = object.material as THREE.MeshBasicMaterial | THREE.SpriteMaterial;
      if (material.map) textures.add(material.map);
      material.dispose();
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    }
  });
  for (const texture of textures) texture.dispose();
}
