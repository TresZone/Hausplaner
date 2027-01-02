import { LADDER_SECONDS } from './walk/folding';
import { catalogBase, designItem, designPart, samples } from '../catalog/design';
import { MarbleBacks, marbleUVs } from './marble';
import { withSplash } from './furnitureOptions';
import { designedModel } from './designModels';
import type { ModelPart } from './seating';
import { C } from '../catalog/parts';
import { beddingCover, pillow, tailoredParts, textileGeometry } from './textiles';
import { indicator, visitParts } from './appliances';
import { hedgeGeometry } from './hedge';
import { foliageMaterial } from './gardenFoliage';
import { foliage, upholstered } from './organic';
import { findSurfaceMaterial } from '../catalog/materials';
import { applyFinishDetail, finishResponse } from './finishDetails';
import { finishMap, slabFinish, surfaceFinishes, type FabricSize } from './interior';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { partFinish } from '../catalog/catalog';
import { type JoinedSurface, kitchenJoins } from '../catalog/kitchenRuns';
import { findCatalogItem } from '../catalog/catalog';
import { hingeShare } from '../catalog/folding';
import { gateLayouts, objectFitSize } from '../catalog/gates';
import { cordPart, mirroredItem, objectItem } from '../catalog/objectItem';
import { localToPlan, objectSize } from '../catalog/placement';
import type { DetailPattern } from '../catalog/texturePixels';
import { ARC_SEGMENTS, CUSHION_ROUNDNESS, hollowRings, prismCorners, rimBevel, roundedOutline, signedPow } from '../catalog/shapes';
import type { CatalogItem, Finish, Part, PartFold } from '../catalog/types';
import { floorDecor } from '../model/decor';
import { shownStair } from '../model/stairs';
import type { Floor, Id, PlacedObject } from '../model/types';
import { degToRad } from '../utils/math';
import { CM } from './meshBuilder';
import { applianceReflection, mirrorPlanes, mirrorFaces } from './mirrors';
import type { RenderMode } from './renderSettings';
import { DOOR_PIVOT, type DoorPivotData } from './doors';
import { emberGeometry, emberMaterial, flameGeometry, flameGlow, flameMaterial, isFlame, solidFlames } from './fire';
import { LIVE } from './liveScenery';
import { roundWater, WATER_WITHIN, waterMaterial } from './water';
import type { TextureCache } from './textureCache';

/** One merged geometry per material of a catalog item, in meters at the item's default size. */
interface TemplatePiece {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.Material;
  readonly castShadow: boolean;
  /** Flames and water move while the view rests, seen from up to this distance (m). */
  readonly live?: number;
  /** What stands in for the piece where our own shading is unknown (exported model, calculated photo). */
  readonly solid?: SolidStandIn;
}

/** A plain shape and material instead of a specially shaded mesh (see TemplatePiece.solid). */
export interface SolidStandIn {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshStandardMaterial;
}
/** Where a mesh carries its stand-in. */
export const SOLID_STAND_IN = 'solidStandIn';
/** Flames are seen to move from this far away (m). */
const FLAMES_WITHIN = 14;

/** Surfaces whose fixed colors can be painted into one mesh, and the start of their material keys. */
const PALETTE: ReadonlySet<Finish> = new Set<Finish>(['plastic', 'paint', 'steel', 'screen']);
const PALETTE_KEY = 'palette|';
const fixedPaint = (part: Part): boolean => part.zone === 'fixed' && !part.glow && (part.opacity ?? 1) >= 1
  && part.color !== C.blackMetal && part.color !== indicator && PALETTE.has(partFinish(part));

/** Key of the material of charred logs and embers. */
const EMBERS = 'embers';

const disposePieces = (pieces: readonly TemplatePiece[]): void => {
  for (const { geometry, solid } of pieces) {
    geometry.dispose();
    solid?.geometry.dispose();
  }
};

/** Marks meshes whose geometry belongs to the library (shared between rebuilds, must not be disposed). */
export const SHARED_GEOMETRY = 'sharedGeometry';
/** userData key on furniture meshes: ids of the placed objects, indexed by instance id. */
export const OBJECT_IDS = 'objectIds';
/** userData key on a joined kitchen worktop or plinth: ids of the units it runs over. */
export const JOINED_OBJECT_IDS = 'joinedObjectIds';

/** userData key on the group of a folding table (see FoldRigData). */
export const FOLD_RIG = 'foldRig';

/** One hinge of a folding table in 3D: the node turns about its x axis and telescopes (innermost hinge only). */
export interface FoldPivot {
  readonly node: THREE.Object3D;
  /** Turn when folded (radians). */
  readonly angle: number;
  /** Part of the folding during which it turns (see FoldHinge.from / to). */
  readonly from?: number;
  readonly to?: number;
  readonly ease?: boolean;
  readonly shrink?: number;
}

/** A folding table in 3D: its object, the stored state and the hinges to move (see applyFold). */
export interface FoldRigData {
  readonly id: Id;
  readonly folded: boolean;
  /** How long folding takes when it is not the usual time (seconds). */
  readonly seconds?: number;
  readonly pivots: readonly FoldPivot[];
}

/** Turns the hinges of a folding table to fold share `t` (0 = open, 1 = folded). */
export function applyFold(rig: FoldRigData, t: number): void {
  for (const pivot of rig.pivots) {
    const share = hingeShare(pivot, t);
    pivot.node.rotation.x = pivot.angle * share;
    if (pivot.shrink !== undefined) pivot.node.scale.y = 1 + (pivot.shrink - 1) * share;
  }
}

/** Rounded top edge of a joined worktop in the detailed look (cm). */
const WORKTOP_BEVEL = 0.4;

const SELECTION_COLOR = '#3a6cf4';

/** Position of a lamp's light in world coordinates (meters, relative to the floor). */
export interface LampPosition {
  readonly objectId: string;
  readonly position: THREE.Vector3;
  readonly intensity: number;
  /** Half-angle of a downward light cone in degrees (shade open only at the bottom); undefined = all around. */
  readonly beam?: number;
  readonly upward?: boolean;
  readonly linear?: boolean;
  readonly fire?: boolean;
}

/** Fine structure for the realistic view: detail texture, its size in meters, and the surface values. */
interface FinishLook {
  readonly roughness: number;
  readonly metalness?: number;
  readonly detail?: DetailPattern;
  readonly detailRepeat?: number;
  readonly clearcoat?: number;
  readonly sheen?: boolean;
  readonly opacity?: number;
  /** Rounded edges: radius in cm and as part of the smallest side. */
  readonly bevel: number;
}

const FINISHES: Record<Finish, FinishLook> = {
  wood: { roughness: 0.55, detail: 'woodGrain', detailRepeat: 0.6, bevel: 0.8 },
  lacquer: { roughness: 0.35, clearcoat: 0.5, bevel: 0.6 },
  fabric: { roughness: 0.95, detail: 'fabric', detailRepeat: 0.1, sheen: true, bevel: 5 },
  leather: { roughness: 0.5, detail: 'leather', detailRepeat: 0.18, clearcoat: 0.15, bevel: 5 },
  metal: { roughness: 0.3, metalness: 1, detail: 'brushed', detailRepeat: 0.3, bevel: 0.4 },
  chrome: { roughness: 0.1, metalness: 1, bevel: 0.3 },
  steel: { roughness: 0.32, metalness: 0.85, bevel: 0.4 },
  mirror: { roughness: 0.02, metalness: 1, bevel: 0 },
  glass: { roughness: 0.02, opacity: 0.25, bevel: 0 },
  ceramic: { roughness: 0.12, clearcoat: 1, bevel: 3 },
  plastic: { roughness: 0.45, bevel: 0.6 },
  paint: { roughness: 0.8, bevel: 0.5 },
  plant: { roughness: 0.65, detail: 'plant', detailRepeat: 0.25, bevel: 0 },
  stone: { roughness: 0.3, clearcoat: 0.3, bevel: 0.5 },
  terracotta: { roughness: 0.9, bevel: 0.5 },
  screen: { roughness: 0.08, metalness: 0.2, bevel: 0.3 },
  water: { roughness: 0.05, opacity: 0.75, clearcoat: 1, bevel: 0 },
};

interface LibraryOptions {
  readonly finishSize?: FabricSize;
  readonly mode: RenderMode;
  readonly textureSize: number;
  /** Rounded edges (realistic view, medium/high quality). */
  readonly detailed: boolean;
  /** Real mirror reflections (realistic 3D view only, not in exported models). */
  readonly reflections?: boolean;
}

/**
 * Builds and caches the 3D models of catalog items and draws placed furniture with instancing:
 * all objects of the same catalog item share one draw call per material, which keeps the frame rate
 * high even with many chairs or plants.
 */
export class FurnitureLibrary {
  private designsSinceTrim = 0;
  private readonly templates = new Map<string, TemplatePiece[]>();
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly selectionMaterial = new THREE.LineBasicMaterial({ color: SELECTION_COLOR });
  private flames: THREE.ShaderMaterial | null = null;
  private water: THREE.MeshStandardMaterial | null = null;
  private options: LibraryOptions = { mode: 'planning', textureSize: 256, detailed: false };
  private glow = 0.55;
  /** Glow of lamps that a light switch turned on or off (see lampGlow.ts). */
  private switched = { on: 1, off: 0.06 };
  /** What the glowing materials were made of. */
  private readonly glowing = new WeakMap<THREE.Material, { readonly key: string; readonly part: Part; readonly power: number }>();

  constructor(private readonly textures?: TextureCache) {}

  /** Switches between the plain and the realistic look (rebuilds models and materials on demand). */
  configure(options: LibraryOptions): void {
    const current = this.options;
    if (
      current.finishSize === options.finishSize &&
      current.mode === options.mode &&
      current.textureSize === options.textureSize &&
      current.detailed === options.detailed &&
      !!current.reflections === !!options.reflections
    ) {
      return;
    }
    this.clear();
    this.options = options;
  }

  /** Brightness of lamp shades (bright when the lamps are on, so they bloom in the realistic view). */
  setGlow(value: number, switched = this.switched): void {
    this.glow = value;
    this.switched = switched;
    for (const material of this.materials.values()) {
      if (material.userData.glow) material.emissiveIntensity = this.glowOf(material.userData.level as number | undefined) * material.userData.power;
    }
    this.applyFireGlow();
  }

  /** Glow of a lamp a switch set to `level` (0 … 1); without: as all lamps. */
  private glowOf(level?: number): number {
    return level === undefined ? this.glow : this.switched.off + (this.switched.on - this.switched.off) * level;
  }

  /** The same surface for lamps that a switch set to `level`, whatever the general setting is. */
  glowVariant(material: THREE.MeshStandardMaterial, level: number): THREE.MeshStandardMaterial {
    const made = this.glowing.get(material);
    if (!made) return material;
    const variant = this.material(`${made.key}|level=${level}`, made.part, made.power);
    variant.userData.level = level;
    variant.emissiveIntensity = this.glowOf(level) * made.power;
    return variant;
  }

  private applyFireGlow(): void {
    const glow = flameGlow(this.glow);
    if (this.flames) this.flames.uniforms.glow!.value = glow;
    const embers = this.materials.get(EMBERS)?.userData.fireGlow as { value: number } | undefined;
    if (embers) embers.value = glow;
  }

  /** All furniture of a floor (relative to the floor's group). */
  build(objects: readonly PlacedObject[], selected: ReadonlySet<string>, floor?: Floor): THREE.Group {
    const pending = this.buildInSlices(objects, selected, floor, Infinity);
    let step = pending.next();
    while (!step.done) step = pending.next();
    return step.value;
  }

  /** Keep instancing across the whole floor, even when building over several frames. */
  *buildInSlices(objects: readonly PlacedObject[], selected: ReadonlySet<string>, floor?: Floor, budgetMs = 7): Generator<number, THREE.Group> {
    const group = new THREE.Group();
    group.name = 'furniture';
    // Objects that look the same (same catalog item or the same variant) share one instanced model
    const byItem = new Map<string, { item: CatalogItem; list: PlacedObject[] }>();
    // Kitchen units side by side share one worktop and plinth (drawn below, left out of the units)
    const joins = kitchenJoins(objects);
    const backs = this.options.finishSize ? new MarbleBacks() : undefined;
    for (const object of objects) {
      // Folding tables get their own model with hinges, so each one can fold on its own
      const catalog = findCatalogItem(object.catalogId);
      // An open void is a hole in the floor, nothing to see
      if (catalog.platform?.kind === 'void') continue;
      if (catalog.foldable && catalog.fit) {
        group.add(this.foldRig(object, designItem(catalog, object.design)));
        continue;
      }
      if (catalog.leaves) group.add(...this.gateLeaves(object, catalog));
      let item = shownStair(withSplash(joins.items.get(object.id) ?? objectItem(object), object, floor, backs), object, floor);
      if (object.indirect?.strip && this.options.mode === 'realistic')
        item = { ...item, id: item.id + '|tunable', parts: item.parts.filter((p) => !p.glow) };
      // What swings open was built above; the posts stay
      if (catalog.leaves) item = { ...item, id: item.id + '|posts', parts: item.parts.filter((part) => part.leaf === undefined) };
      // A stretched cabinet still has real-size grain. Only distinct dimensions
      // need separate UVs. Repeated pieces of the same size stay instanced.
      const {x,y,z} = object.scale;
      let key = this.options.finishSize && (x !== 1 || y !== 1 || z !== 1) ? `${item.id}|${x},${y},${z}` : item.id;
      if (this.options.finishSize && item.light && (object.brightness ?? 1) !== 1) key += '|light=' + object.brightness;
      const entry = byItem.get(key) ?? { item, list: [] };
      entry.list.push(object);
      byItem.set(key, entry);
    }
    // Decoration stands on its furniture at real size and belongs to it (a click on a plate hits the table)
    const decor = floor ? floorDecor(floor) : undefined;
    if (decor?.size) for (const object of objects) {
      const item = decor.get(object.id);
      if (!item) continue;
      const entry = byItem.get(item.id) ?? { item, list: [] };
      entry.list.push({ ...object, scale: { x: 1, y: 1, z: 1 } });
      byItem.set(item.id, entry);
    }

    const matrix = new THREE.Matrix4();
    let deadline = performance.now() + budgetMs;
    let built = 0;
    for (const [catalogId, { item, list }] of byItem) {
      if (built && budgetMs !== Infinity && performance.now() >= deadline) {
        yield built / byItem.size;
        deadline = performance.now() + budgetMs;
      }
      built++;
      const pieces = this.template(item, catalogId, this.options.finishSize ? list[0]?.scale : undefined, this.options.finishSize && item.light ? list[0]?.brightness : undefined);
      for (const piece of pieces) {
        const mesh = new THREE.InstancedMesh(piece.geometry, piece.material, list.length);
        mesh.name = `furniture:${item.id}`;
        list.forEach((object, index) => mesh.setMatrixAt(index, objectMatrix(object, matrix)));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.castShadow = piece.castShadow;
        mesh.receiveShadow = true;
        mesh.userData[SHARED_GEOMETRY] = true;
        mesh.userData[OBJECT_IDS] = list.map((object) => object.id);
        if (piece.live) mesh.userData[LIVE] = piece.live;
        if (piece.solid) {
          mesh.userData[SOLID_STAND_IN] = piece.solid;
          // Behind the glass of a stove: drawn before it
          mesh.renderOrder = -1;
          mesh.receiveShadow = false;
        }
        group.add(mesh);
      }
    }

    if (backs) for (const { geometry, part, ids } of backs.slabs()) {
      const mesh = new THREE.Mesh(geometry, this.material(materialKey(part, true), part));
      mesh.name = 'kitchen-splash';
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData[JOINED_OBJECT_IDS] = ids;
      group.add(mesh);
    }
    for (const surface of joins.surfaces) {
      const mesh = this.joinedSurfaceMesh(surface, backs);
      if (mesh) group.add(mesh);
    }

    for (const object of objects) {
      if (selected.has(object.id)) group.add(this.selectionBox(object));
    }
    if (this.options.reflections) {
      // Real reflections (see mirrors.ts): a reflector in front of every flat mirror surface
      for (const object of objects) {
        const item = objectItem(object);
        const faces = mirrorFaces(item);
        const appliance = this.options.finishSize && this.options.detailed ? applianceReflection(item) : undefined;
        if (!faces.length && !appliance) continue;
        const holder = new THREE.Group();
        holder.name = 'mirrors';
        objectMatrix(object, holder.matrix);
        holder.matrix.decompose(holder.position, holder.quaternion, holder.scale);
        for (const plane of mirrorPlanes(faces)) holder.add(plane);
        if (appliance) holder.add(appliance);
        group.add(holder);
      }
    }
    return group;
  }

  dispose(): void {
    this.clear();
    this.selectionMaterial.dispose();
  }

  // The color picker can produce unbounded variants. Once all visible floors
  // are attached, reclaim unused designs in batches. Materials can still be
  // shared with the original catalogue, another floor or a joined worktop.
  trimDesigns(content: THREE.Object3D): void {
    if (this.designsSinceTrim < 12) return;
    this.designsSinceTrim = 0;
    const liveGeometry = new Set<THREE.BufferGeometry>();
    const liveMaterials = new Set<THREE.Material>();
    content.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      if (node.userData[SHARED_GEOMETRY]) liveGeometry.add(node.geometry);
      if (Array.isArray(node.material)) node.material.forEach(m => liveMaterials.add(m));
      else liveMaterials.add(node.material);
    });
    for (const [key, pieces] of this.templates) {
      if (key.includes('|design=') && !pieces.some(p => liveGeometry.has(p.geometry))) {
        disposePieces(pieces);
        this.templates.delete(key);
      } else {
        for (const p of pieces) liveMaterials.add(p.material).add(p.solid?.material ?? p.material);
      }
    }
    for (const [key, material] of this.materials) {
      if (liveMaterials.has(material)) continue;
      this.textures?.release(material);
      material.dispose();
      this.materials.delete(key);
    }
  }

  private clear(): void {
    this.designsSinceTrim = 0;
    for (const pieces of this.templates.values()) disposePieces(pieces);
    this.flames?.dispose();
    this.water?.dispose();
    this.flames = this.water = null;
    for (const material of this.materials.values()) {
      this.textures?.release(material);
      material.dispose();
    }
    this.templates.clear();
    this.materials.clear();
  }

  /**
   * One continuous worktop or plinth over several kitchen units: their outline extruded, without joints.
   * In the detailed look the worktop gets a small rounded edge all around, like the single units.
   */
  private joinedSurfaceMesh(surface: JoinedSurface, backs?: MarbleBacks): THREE.Mesh | null {
    const height = surface.top - surface.bottom;
    if (height <= 0 || surface.areas.length === 0) return null;
    const bevel = surface.role === 'worktop' && this.options.mode === 'realistic' && this.options.detailed ? Math.min(WORKTOP_BEVEL, height / 4) : 0;
    const toShape = (points: readonly { x: number; y: number }[]) => points.map((p) => new THREE.Vector2(p.x * CM, p.y * CM));
    const geometries = surface.areas.map((area) => {
      const shape = new THREE.Shape(toShape(area.outer));
      shape.holes = area.holes.map((hole) => new THREE.Path(toShape(hole)));
      const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: (height - bevel * 2) * CM,
        bevelEnabled: bevel > 0,
        bevelThickness: bevel * CM,
        bevelSize: bevel * CM,
        bevelOffset: -bevel * CM,
        bevelSegments: 2,
        curveSegments: 1,
      });
      // Shape x/y → plan x/y (world x/z), extruded downwards from the top
      geometry.rotateX(Math.PI / 2);
      geometry.translate(0, (surface.top - bevel) * CM, 0);
      geometry.clearGroups();
      return geometry;
    });
    const merged = geometries.length === 1 ? geometries[0]! : mergeGeometries(geometries);
    if (geometries.length > 1) for (const geometry of geometries) geometry.dispose();
    if (!merged) return null;
    if (backs && surface.role === 'worktop' && (surface.color === C.marble || surface.color === C.stone))
      backs.worktop(merged, surface.objectIds);
    else applyBoxUVs(merged);
    const part: Part = { shape: 'box', x: 0, y: 0, z: 0, w: 1, d: 1, h: 1, color: surface.color, ...(surface.finish ? { finish: surface.finish } : {}) };
    const mesh = new THREE.Mesh(merged, this.material(materialKey(part, this.options.mode === 'realistic'), part));
    mesh.name = `kitchen-${surface.role}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData[JOINED_OBJECT_IDS] = [...surface.objectIds];
    return mesh;
  }

  /**
   * A folding table (CatalogItem.foldable): built at its real size without stretching, the moving parts
   * hung on pivots at their hinges (Part.fold), the innermost hinge deepest. It starts as stored in the plan;
   * the 3D view folds it with applyFold (Viewer3D: animated, walking and in VR too).
   */
  private foldRig(object: PlacedObject, catalog: CatalogItem): THREE.Group {
    const { width, depth, height } = objectSize(object);
    const size = { width: Math.round(width), depth: Math.round(depth), height: Math.round(height) };
    const baseId = `${catalog.id}@${size.width}x${size.depth}x${size.height}~rig`;
    let parts: readonly Part[] = catalog.fit!(size);
    if (object.mirrored) parts = mirroredItem({ ...catalog, id: baseId, parts }).parts;
    // Parts that move alike share one pivot chain
    const moving = new Map<string, { fold: PartFold | undefined; parts: Part[] }>();
    for (const part of parts) {
      const key = part.fold ? JSON.stringify(part.fold) : '';
      const entry = moving.get(key) ?? { fold: part.fold, parts: [] };
      entry.parts.push(part);
      moving.set(key, entry);
    }
    const holder = new THREE.Group();
    holder.name = `furniture-fold:${catalog.id}`;
    holder.position.set(object.position.x * CM, object.elevation * CM, object.position.y * CM);
    holder.rotation.y = -degToRad(object.rotation);
    const pivots: FoldPivot[] = [];
    let index = 0;
    for (const { fold, parts: list } of moving.values()) {
      const pieces = this.template({ ...catalog, id: `${baseId}${object.mirrored ? '|mirrored' : ''}#${index++}`, parts: list });
      let parent: THREE.Object3D = holder;
      let origin = { y: 0, z: 0 };
      const hinges = fold?.hinges ?? [];
      for (let i = hinges.length - 1; i >= 0; i--) {
        const hinge = hinges[i]!;
        const node = new THREE.Group();
        node.position.set(0, (hinge.z - origin.z) * CM, (hinge.y - origin.y) * CM);
        parent.add(node);
        pivots.push({
          node,
          angle: degToRad(hinge.angle),
          ...(hinge.from !== undefined ? { from: hinge.from } : {}),
          ...(hinge.to !== undefined ? { to: hinge.to } : {}),
          ...(hinge.ease ? { ease: true } : {}),
          ...(i === 0 && fold?.shrink !== undefined ? { shrink: fold.shrink } : {}),
        });
        parent = node;
        origin = hinge;
      }
      for (const piece of pieces) {
        const mesh = new THREE.Mesh(piece.geometry, piece.material);
        mesh.name = `furniture:${catalog.id}`;
        mesh.position.set(0, -origin.z * CM, -origin.y * CM);
        mesh.castShadow = piece.castShadow;
        mesh.receiveShadow = true;
        mesh.userData[SHARED_GEOMETRY] = true;
        mesh.userData[OBJECT_IDS] = [object.id];
        parent.add(mesh);
      }
    }
    const rig: FoldRigData = { id: object.id, folded: !!object.folded, pivots, ...(catalog.stair?.hatch ? { seconds: LADDER_SECONDS } : {}) };
    holder.userData[FOLD_RIG] = rig;
    applyFold(rig, rig.folded ? 1 : 0);
    return holder;
  }

  /**
   * The leaves of a gate, each on a pivot at its hinge like the leaf of a door (see DOOR_PIVOT): the 3D view opens
   * both the same way. Built closed, as drawn in the plan.
   */
  private gateLeaves(object: PlacedObject, catalog: CatalogItem): THREE.Group[] {
    const size = objectFitSize(object, catalog);
    const item = designItem(catalog, object.design);
    const model = { ...item, id: `${item.id}@${size.width}x${size.depth}x${size.height}`, parts: catalog.fit!(size) };
    const built = object.mirrored ? mirroredItem(model) : model;
    const mirror = object.mirrored ? -1 : 1;
    const layouts = gateLayouts(object);
    return catalog.leaves!(size).map((leaf, index) => {
      const layout = layouts[index]!;
      const hinge = { x: leaf.hinge * mirror, y: -leaf.thickness / 2 };
      const spindle = { x: leaf.spindle.x * mirror, z: leaf.spindle.z };
      const holder = new THREE.Group();
      holder.name = `gate-leaf:${object.id}`;
      holder.position.set(layout.hinge.x * CM, object.elevation * CM, layout.hinge.y * CM);
      holder.rotation.y = -degToRad(object.rotation);
      const pivot = new THREE.Group();
      const lever = new THREE.Group();
      lever.position.set((spindle.x - hinge.x) * CM, spindle.z * CM, -hinge.y * CM);
      holder.add(pivot);
      pivot.add(lever);
      const add = (parent: THREE.Object3D, kind: 'leaf' | 'lever', origin: { x: number; y: number; z: number }) => {
        const parts = built.parts.filter((part) => part.leaf === index && !!part.lever === (kind === 'lever'));
        for (const piece of this.template({ ...built, id: `${built.id}|${kind}${index}`, parts })) {
          const mesh = new THREE.Mesh(piece.geometry, piece.material);
          mesh.name = `furniture:${catalog.id}`;
          mesh.position.set(-origin.x * CM, -origin.z * CM, -origin.y * CM);
          mesh.castShadow = piece.castShadow;
          mesh.receiveShadow = true;
          mesh.userData[SHARED_GEOMETRY] = true;
          mesh.userData[OBJECT_IDS] = [object.id];
          parent.add(mesh);
        }
      };
      add(pivot, 'leaf', { ...hinge, z: 0 });
      add(lever, 'lever', { x: spindle.x, y: 0, z: spindle.z });
      // Seen from the front, a leaf hinged on the left turns counterclockwise from above, and its handle points left
      const sign = leaf.to * mirror === 1 ? 1 : -1;
      const data: DoorPivotData = {
        id: object.id, sign, startsClosed: true,
        press: (angle) => { lever.rotation.z = sign * angle; },
      };
      pivot.userData[DOOR_PIVOT] = data;
      return holder;
    });
  }

  /** Thin outline box around a selected object. */
  private selectionBox(object: PlacedObject): THREE.LineSegments {
    const { width, depth, height } = objectSize(object);
    const margin = 2;
    const box = new THREE.BoxGeometry((width + margin) * CM, (height + margin) * CM, (depth + margin) * CM);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    const lines = new THREE.LineSegments(edges, this.selectionMaterial);
    lines.position.set(object.position.x * CM, (object.elevation + height / 2) * CM, object.position.y * CM);
    lines.rotation.y = -degToRad(object.rotation);
    lines.name = 'furniture-selection';
    return lines;
  }

  private template(item: CatalogItem, keyId = item.id, scale?: PlacedObject['scale'], power = 1): TemplatePiece[] {
    const cached = this.templates.get(keyId);
    if (cached) return cached;
    const base = catalogBase(item);
    if (this.options.finishSize && scale && (base === 'hedge' || base === 'hedge-low' || base === 'shrub')) {
      const meshes = hedgeGeometry(item, scale, base === 'hedge-low', this.options.detailed);
      const pieces = (['crown', 'spray'] as const).map(kind => {
        return { geometry: meshes[kind], material: this.leafMaterial(kind), castShadow: kind === 'crown' };
      });
      this.templates.set(keyId, pieces);
      return pieces;
    }
    const realistic = this.options.mode === 'realistic';
    const groups = new Map<string, { part: Part; geometries: THREE.BufferGeometry[] }>();
    const parts = this.options.finishSize ? tailoredParts(item,visitParts(item)) : item.parts;
    const cover = this.options.finishSize ? beddingCover(item, parts) : undefined;
    const model: readonly ModelPart[] = designedModel(item, parts, !!this.options.finishSize, this.options.detailed);
    const flames: Part[] = [];
    const embers: THREE.BufferGeometry[] = [];
    const openWater: TemplatePiece[] = [];
    const fixedColors = new Map<Finish, Set<string>>();
    if (this.options.finishSize) for (const part of model) {
      if (!fixedPaint(part)) continue;
      const finish = partFinish(part);
      fixedColors.set(finish, (fixedColors.get(finish) ?? new Set<string>()).add(part.color));
    }
    const greens = { crown: [] as THREE.BufferGeometry[], spray: [] as THREE.BufferGeometry[] };
    for (const raw of model) {
      if (raw.leaves && raw.mesh) {
        greens[raw.leaves].push(raw.mesh());
        continue;
      }
      if (isFlame(raw)) {
        flames.push(raw);
        continue;
      }
      // A pool, not the water in a toilet or a washbasin
      if (raw.color === C.water && raw.w > 100) {
        this.water ??= waterMaterial();
        openWater.push({ geometry: roundWater(raw.x, raw.y, raw.w, raw.z + raw.h), material: this.water, castShadow: false, live: WATER_WITHIN });
        continue;
      }
      if (raw.color === C.ember) {
        embers.push(emberGeometry(raw, (part) => partGeometry(part, realistic && this.options.detailed, false).toNonIndexed()));
        continue;
      }
      // A subpixel cord breaks up when walking. Use a sleeved cable on the
      // compact visit model without changing the mounting point or shade.
      const sleeved = this.options.finishSize === 512 && item.id.split('|')[0] === 'pendant-lamp'
        && raw.shape === 'cylinder' && raw.w < 1.2 && raw.h > 50 ? { ...raw, w: 1.2, d: 1.2 } : raw;
      const source = cordPart(item, sleeved);
      const part = designPart(item, source);
      const drum = this.options.finishSize && part.glow && part.color === C.shade &&
        (part.shape === 'lathe' && part.h >= 20 && !!source.mesh);
      // Keep luminous cloth separate from the much brighter bare bulb,
      // even if a ceiling lamp or a light strip was instantiated first.
      const diffuser = this.options.finishSize && part.glow && item.id.split('|')[0] === 'ceiling-lamp';
      // Small parts that never change their color share one draw call per surface type; the mesh carries the colors
      const shared = realistic && fixedPaint(source) && (fixedColors.get(partFinish(source))?.size ?? 0) > 1;
      const key = shared ? PALETTE_KEY + partFinish(part) : materialKey(part, realistic) + (drum ? '|linen-drum' : diffuser ? '|ceiling-glass' : '');
      const entry = groups.get(key) ?? { part: shared ? { ...part, color: '#ffffff', finish: partFinish(part) } : part, geometries: [] };
      const crown = this.options.finishSize && part.shape === 'sphere' && partFinish(part) === 'plant'
        && part.w > 6 && part.d > part.w * .6 && !part.pitch;
      const chairBack = this.options.finishSize && item.id.split('|')[0] === 'chair' && part.shape === 'box' && part.pitch;
      const geometry = source.mesh ? source.mesh() : crown ? foliage(source, this.options.detailed)
        : textileGeometry(source, cover, this.options.detailed) ??
          partGeometry(source, realistic && this.options.detailed, !!this.options.finishSize, !!chairBack);
      if (this.options.finishSize) {
        const finish = partFinish(part);
        if (shared) paintSolid(geometry, part.color);
        else if (finish === 'fabric' || finish === 'leather' || finish === 'plant') {
          // A darkened piping groove and slight nap variation, baked once into
          // the mesh. Use the same attributes for every piece in a draw call.
          if (!geometry.hasAttribute('color')) paintWhite(geometry);
        }
        if (scale && (scale.x !== 1 || scale.y !== 1 || scale.z !== 1) && !part.slab) correctFinishScale(geometry, part, scale);
      }
      entry.geometries.push(geometry);
      groups.set(key, entry);
    }
    const pieces: TemplatePiece[] = [...openWater];
    for (const [key, { part, geometries }] of groups) {
      // Preserve shared vertices in the curved pieces. Expanding a whole sofa
      // to triangle soup because of one rounded box used several times the RAM.
      if (geometries.some((g) => g.index)) {
        for (const g of geometries) {
          if (g.index) continue;
          const count = g.getAttribute('position').count;
          const index = count > 65535 ? new Uint32Array(count) : new Uint16Array(count);
          for (let i = 0; i < count; i++) index[i] = i;
          g.setIndex(new THREE.BufferAttribute(index,1));
        }
      }
      // Shaded pieces (cushions, leaves) share a material with plain ones: without the same attributes the
      // whole group would be missing
      if (geometries.some((g) => g.hasAttribute('color'))) {
        for (const g of geometries) if (!g.hasAttribute('color')) paintWhite(g);
      }
      const merged = mergeGeometries(geometries);
      for (const geometry of geometries) geometry.dispose();
      if (!merged) continue;
      // Lamps cast no shadows: their own shade would otherwise block the light inside it
      const castShadow = (part.opacity ?? 1) >= 1 && !item.light;
      pieces.push({ geometry: merged, material: this.material(key, part, power), castShadow });
    }
    for (const kind of ['crown', 'spray'] as const) {
      if (!greens[kind].length) continue;
      pieces.push({ geometry: mergeGeometries(greens[kind]), material: this.leafMaterial(kind), castShadow: kind === 'crown' });
      for (const geometry of greens[kind]) geometry.dispose();
    }
    if (embers.length) {
      pieces.push({ geometry: mergeGeometries(embers), material: this.emberMaterial(), castShadow: false, live: FLAMES_WITHIN });
      for (const geometry of embers) geometry.dispose();
    }
    if (flames.length) {
      // Sparks only rise where nothing closes the fire at the top
      const top = Math.max(...flames.map((part) => part.z + part.h));
      const open = !item.parts.some((part) => !isFlame(part) && part.z >= top);
      pieces.push({
        geometry: flameGeometry(flames, open), material: this.flameMaterial(), castShadow: false, live: FLAMES_WITHIN,
        solid: { geometry: solidFlames(flames), material: this.material('solid-flames', { ...flames[0]!, finish: 'paint' }) },
      });
    }
    if (item.design) this.designsSinceTrim++;
    this.templates.set(keyId, pieces);
    return pieces;
  }

  private flameMaterial(): THREE.ShaderMaterial {
    this.flames ??= flameMaterial();
    this.applyFireGlow();
    return this.flames;
  }

  private leafMaterial(kind: 'crown' | 'spray'): THREE.MeshStandardMaterial {
    const key = 'garden-' + kind;
    const material = this.materials.get(key) ?? foliageMaterial(kind);
    this.materials.set(key, material);
    return material;
  }

  private emberMaterial(): THREE.MeshStandardMaterial {
    let material = this.materials.get(EMBERS);
    if (!material) {
      material = emberMaterial();
      this.materials.set(EMBERS, material);
      this.applyFireGlow();
    }
    return material;
  }

  private material(key: string, part: Part, power = 1): THREE.MeshStandardMaterial {
    const plainKey = key;
    if (part.glow && power !== 1) key += '|light=' + power;
    let material = this.materials.get(key);
    if (!material) {
      material = this.options.mode === 'realistic' ? this.realisticMaterial(part) : plainMaterial(part);
      if (part.glow) {
        material.emissive.set(part.color);
        if (this.options.finishSize && part.color === C.shade) {
          if (key.includes('|linen-drum')) {
            material.emissive.setRGB(.31,.177,.074);
            material.onBeforeCompile = shader => {
              shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
                '#include <emissivemap_fragment>\n#ifdef USE_COLOR\n totalEmissiveRadiance *= vColor.rgb;\n#endif');
            };
          } else if (key.includes('|ceiling-glass')) {
            // Lower luminance over the larger diffuser area. Lux at the
            // basin depends on the light source, not its visible glass.
            material.emissive.setRGB(.39,.276,.147);
          } else if (partFinish(part)==='ceramic') material.emissive.setRGB(1.47,1.08,.61);
        }
        material.emissiveIntensity = this.glow * power;
        material.userData.power = power;
        material.userData.glow = true;
        this.glowing.set(material, { key: plainKey, part, power });
      }
      if (key.startsWith(PALETTE_KEY)) material.vertexColors = true;
      this.materials.set(key, material);
    }
    return material;
  }

  private realisticMaterial(part: Part): THREE.MeshStandardMaterial {
    const look = FINISHES[partFinish(part)];
    const opacity = part.opacity ?? look.opacity ?? 1;
    const physical = look.clearcoat !== undefined || look.sheen || opacity < 1 ||
      (this.options.finishSize && ['screen', 'glass', 'wood'].includes(partFinish(part)));
    const material: THREE.MeshStandardMaterial = physical ? new THREE.MeshPhysicalMaterial() : new THREE.MeshStandardMaterial();
    material.color.set(part.color);
    material.roughness = look.roughness;
    material.metalness = look.metalness ?? 0;
    if (material instanceof THREE.MeshPhysicalMaterial) {
      if (look.clearcoat !== undefined) {
        material.clearcoat = look.clearcoat;
        material.clearcoatRoughness = 0.2;
      }
      if (look.sheen) {
        material.sheen = 1;
        material.sheenRoughness = 0.8;
        material.sheenColor.set(part.color).lerp(new THREE.Color('#ffffff'), 0.3);
      }
    }
    if (opacity < 1) {
      material.transparent = true;
      material.opacity = opacity;
      material.depthWrite = false;
      material.side = THREE.DoubleSide;
    }
    const finish = partFinish(part);
    if (finish === 'plant' && this.options.finishSize) material.side = THREE.DoubleSide;
    const photo = finish === 'stone' && (part.color === C.marble || part.color === C.stone) ? surfaceFinishes.marble
      : part.slab && finish === 'wood' ? slabFinish : finishMap(finish, part.color);
    // The coarse brushed normal texture makes flat appliance doors look fluted.
    // Satin steel gets its highlights from the room and the bevelled edges.
    const detail = look.detail;
    if (this.options.finishSize) {
      material.vertexColors = finish === 'fabric' || finish === 'leather' || finish === 'plant';
      if (material instanceof THREE.MeshPhysicalMaterial) finishResponse(material, finish, part.color);
      if (part.color === indicator) material.emissive.set(indicator).multiplyScalar(1.45);
      if (finish === 'chrome') {
        material.roughness = part.color === C.brass ? .28 : .16;
        material.metalness = .94;
      }
      if (this.textures && applyFinishDetail(material, finish, part.color, this.textures)) return material;
    }
    const generated = () => {
      if (!this.textures) return;
      if (photo && finish === 'stone') {
        this.textures.useSurface(findSurfaceMaterial('marble','marble'),256,512,owner,(set,look) => {
          owner.map = set.map;
          owner.normalMap = set.normalMap;
          owner.roughnessMap = set.roughnessMap;
          owner.roughness = look.tint ? look.roughness : 1;
          owner.color.set('#ffffff');
          if (look.tint) owner.color.setRGB(...look.tint);
          for (const map of [set.map, set.normalMap, set.roughnessMap]) map.repeat.setScalar(1 / look.size);
        });
        return;
      }
      if (!detail) return;
      owner.color.set(part.color);
      owner.normalScale.setScalar(1);
      const repeat = 1 / (look.detailRepeat ?? 1);
      this.textures.use(
        { pattern: detail, color: '#ffffff', roughness: look.roughness },
        Math.min(this.options.textureSize, 256),
        owner,
        (set) => {
          owner.map = set.map;
          owner.normalMap = set.normalMap;
          owner.roughnessMap = set.roughnessMap;
          owner.roughness = 1;
          for (const texture of [set.map, set.normalMap, set.roughnessMap]) texture.repeat.set(repeat, repeat);
        },
      );
    };
    const owner = material;
    if (photo && this.options.finishSize && this.textures) {
      this.textures.useFinish(photo, this.options.finishSize, owner, set => {
        owner.map = set.map;
        owner.normalMap = set.normalMap;
        owner.roughnessMap = set.roughnessMap;
        owner.color.set(part.color).multiplyScalar(finish === 'stone' ? 1.58 : 1.74);
        if (photo.name==='oakPlanks') owner.color.setRGB(1.05,1.21,1.36);
        owner.normalScale.setScalar(photo.bump);
        owner.roughness = finish === 'stone' ? 1 : Math.min(1.45, photo.roughness * 1.28);
        owner.needsUpdate = true;
      }, generated);
    } else if (this.options.finishSize && finish === 'stone' && this.textures) {
      if (part.color === C.stone) {
        this.textures.use({pattern:'quartz',color:part.color,accent:'#756450',roughness:.29},this.options.textureSize,owner,set=>{
          for(const map of [set.map,set.normalMap,set.roughnessMap]) map.repeat.setScalar(1/.94);
          owner.color.set('#ffffff');
          owner.map=set.map;
          owner.normalMap=set.normalMap;
          owner.roughnessMap=set.roughnessMap;
          owner.roughness=1;
        });
      } else {
        this.textures.useSurface(findSurfaceMaterial('concrete','concrete'), 256, this.options.finishSize === 512 ? 512 : 1024, owner, (set, surface) => {
          for (const texture of [set.map, set.normalMap,set.roughnessMap]) texture.repeat.setScalar(1 / surface.size);
          owner.map = set.map;
          owner.normalMap = set.normalMap;
          owner.roughnessMap = set.roughnessMap;
          owner.normalScale.setScalar(.68);
          owner.color.set(part.color);
          if (surface.tint) owner.color.multiplyScalar(2.6);
          else if (part.color === samples.basalt.color || part.color === samples.stone.color) owner.color.multiplyScalar(1.6);
          else owner.color.set('#ffffff');
          owner.roughness = 1.04;
          owner.needsUpdate = true;
        });
      }
    } else generated();
    return material;
  }
}

function plainMaterial(part: Part): THREE.MeshStandardMaterial {
  const opacity = part.opacity ?? 1;
  return new THREE.MeshStandardMaterial({
    color: part.color,
    roughness: opacity < 1 ? 0.1 : 0.78,
    metalness: 0,
    transparent: opacity < 1,
    opacity,
    depthWrite: opacity >= 1,
    side: opacity < 1 ? THREE.DoubleSide : THREE.FrontSide,
  });
}

const materialKey = (part: Part, realistic: boolean) =>
  `${part.color}|${part.opacity ?? 1}|${part.glow ? 1 : 0}|${realistic ? partFinish(part) : ''}${realistic && part.slab ? '|slab' : ''}`;

/** Placement of one object: plan position and rotation, scale per axis (plan y → world z). */
function objectMatrix(object: PlacedObject, target: THREE.Matrix4): THREE.Matrix4 {
  const position = new THREE.Vector3(object.position.x * CM, object.elevation * CM, object.position.y * CM);
  // Plan rotation is clockwise seen from above, which is a negative turn around the world's up axis
  const rotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -degToRad(object.rotation));
  const scale = new THREE.Vector3(object.scale.x, object.scale.z, object.scale.y);
  return target.compose(position, rotation, scale);
}

/** Lamps that give light, with the light position in floor coordinates (meters). */
export function lampPositions(objects: readonly PlacedObject[], distribute = false): LampPosition[] {
  const result: LampPosition[] = [];
  for (const object of objects) {
    if (object.indirect?.strip) continue;
    const light = objectItem(object).light;
    if (!light) continue;
    const span = distribute ? (light.span ?? 0) : 0;
    const count = Math.max(1, Math.min(24, Math.ceil(span * object.scale.x / 30)));
    for (let i = 0; i < count; i++) {
      const x = light.x + span * ((i + 0.5) / count - 0.5);
      const plan = localToPlan(object, { x, y: light.y });
      result.push({
        objectId: object.id,
        position: new THREE.Vector3(plan.x * CM, (object.elevation + light.z * object.scale.z) * CM, plan.y * CM),
        intensity: light.intensity * (object.brightness ?? 1) / count,
        ...(light.beam !== undefined ? { beam: light.beam } : {}),
        ...(light.span ? {linear:true}:{}),
        ...(light.upward ? { upward: true } : {}),
        ...(light.fire ? { fire: true } : {}),
      });
    }
  }
  return result;
}

/** Lamps closer together than this (m) share one light source, e.g. pendants over a dining table. */
export const LAMP_MERGE_DISTANCE = 1;

/**
 * Combines lamps of the same kind that hang close together into one light at their (brightness-weighted)
 * center with their added brightness. Every light is computed for every pixel on screen, so two lights
 * cost twice as much – but side by side they look almost the same as one.
 */
export function mergeNearbyLamps(lamps: readonly LampPosition[], distance = LAMP_MERGE_DISTANCE): LampPosition[] {
  const groups: LampPosition[][] = [];
  const sameKind = (a: LampPosition, b: LampPosition) =>
    !a.linear && !b.linear && a.fire === b.fire && a.upward === b.upward && (a.beam === undefined ? b.beam === undefined : b.beam !== undefined && Math.abs(a.beam - b.beam) <= 15);
  for (const lamp of lamps) {
    const group = groups.find(
      (candidate) => sameKind(candidate[0]!, lamp) && candidate.every((other) => other.position.distanceTo(lamp.position) <= distance),
    );
    if (group) group.push(lamp);
    else groups.push([lamp]);
  }
  return groups.map((group) => {
    if (group.length === 1) return group[0]!;
    const intensity = group.reduce((sum, lamp) => sum + lamp.intensity, 0);
    const position = new THREE.Vector3();
    for (const lamp of group) position.addScaledVector(lamp.position, intensity > 0 ? lamp.intensity / intensity : 1 / group.length);
    const beams = group.map((lamp) => lamp.beam).filter((beam): beam is number => beam !== undefined);
    return {
      objectId: group[0]!.objectId,
      position,
      intensity,
      ...(group[0]!.upward ? { upward: true } : {}),
      ...(beams.length > 0 ? { beam: Math.max(...beams) } : {}),
    };
  });
}

type ComponentArray = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

function turnGrain(p: Part, normal: ComponentArray, i: number): boolean {
  const horizontal = Math.abs(normal.getY(i)) > .7;
  const alongWidth = horizontal ? p.w >= p.d : (Math.abs(normal.getX(i)) > Math.abs(normal.getZ(i)) ? p.d : p.w) > p.h;
  // Unlike oak, the original walnut and maple scans run across the image.
  return alongWidth !== (p.color === C.walnut || p.color === C.lightWood);
}

/** UV distances are measured in metres before the object matrix is applied.
 * Box faces use their two in-plane axes, curved sides use a perimeter estimate. */
export function correctFinishScale(g: THREE.BufferGeometry, p: Part, scale: PlacedObject['scale']) {
  const uv = g.getAttribute('uv'), n = g.getAttribute('normal');
  const radius = Math.hypot(scale.x * p.w,scale.y * p.d) / Math.max(.001,Math.hypot(p.w,p.d));
  for (let i=0; i<uv.count; i++) {
    const nx=Math.abs(n.getX(i)),ny=Math.abs(n.getY(i)),nz=Math.abs(n.getZ(i));
    const top=ny>=nx && ny>=nz;
    let u=scale.x, v=scale.z;
    if (p.shape === 'cushion') {
      v=p.d<p.h ? scale.z : scale.y;
    } else if (p.shape==='box' || p.shape==='prism') {
      if (top) v=scale.y;
      else if (nx>=nz) u=scale.y;
      if (partFinish(p)==='wood' && turnGrain(p,n,i)) [u,v]=[v,u];
    } else if(ny>.999) v=scale.y;
    else u=radius;
    uv.setXY(i,uv.getX(i)*u,uv.getY(i)*v);
  }
}

/** Bent plywood back. Arch the top edge and pull in the waist where it meets the seat. */
function bentWoodBack(w: number, h: number, d: number, detailed: boolean) {
  const g = new THREE.BoxGeometry(w, h, d, detailed ? 24 : 12, detailed ? 12 : 6, 1);
  const position = g.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const u = 2 * x / w, t = y / h + .5;
    const width = .76 + .24 * Math.sin(t * Math.PI * .56) - .08 * t ** 15;
    position.setXYZ(i, x * width, y - .025 * u ** 4 * t - .026 * (1 - t), z * .68 + .053 * u ** 2 * (.32 + .68 * t));
  }
  g.computeVertexNormals();
  g.clearGroups();
  return g;
}

/** Geometry of one part in meters: plan x → world x, plan y → world z, part z → world y. */
function partGeometry(part: Part, detailed: boolean, visit: boolean, chairBack = false): THREE.BufferGeometry {
  const w = Math.max(part.w, 0.1) * CM;
  const d = Math.max(part.d, 0.1) * CM;
  const h = Math.max(part.h, 0.1) * CM;
  const soft = visit && (part.shape==='cushion' || (part.shape==='box' && partFinish(part)==='fabric'
    && part.pitch!==undefined && part.w<=48 && part.d<20 && part.h>26 && (part.radius??0)>=6));
  if (soft){
    const piece = pillow(w,h,d,d<h,part.x*.017+part.y*.03,detailed);
    if(part.pitch)piece.rotateX(-degToRad(part.pitch));
    if(part.rotation)piece.rotateY(-degToRad(part.rotation));
    return piece.translate(part.x*CM,(part.z+part.h/2)*CM,part.y*CM);
  }
  let geometry: THREE.BufferGeometry;
  switch (part.shape) {
    case 'box': {
      if (chairBack) {
        geometry = bentWoodBack(w, h, d, detailed);
        break;
      }
      if (visit && detailed && (part.radius ?? 0) >= 4 && ['fabric','leather'].includes(partFinish(part))
        && w>.35 && ((h<.19 && d>.34) || (d<.19 && h>.24))) {
        geometry = upholstered(w,h,d,d<h,part.x);
        break;
      }
      const minSide = Math.min(part.w, part.d, part.h);
      if (part.radius && part.radius > 0) {
        const radius = Math.min(part.radius, minSide / 2 - 0.01);
        const steps = visit && radius <= 1 ? (detailed ? 2 : 1) : detailed ? 4 : 2;
        geometry = new RoundedBoxGeometry(w, h, d, steps, Math.max(radius, 0.01) * CM);
        break;
      }
      const bevel = Math.min(FINISHES[partFinish(part)].bevel, minSide * 0.3);
      geometry =
        detailed && bevel >= 0.3 && !part.sharp
          ? new RoundedBoxGeometry(w, h, d, bevel >= 3 ? 3 : 2, bevel * CM)
          : new THREE.BoxGeometry(w, h, d);
      break;
    }
    case 'cylinder': {
      // A 1 cm rail does not need as many segments as a tabletop in a headset.
      const segments = visit && Math.max(w, d) <= .075 ? (detailed ? 16 : 9) : detailed ? 32 : 24;
      geometry = new THREE.CylinderGeometry(0.5, 0.5, 1, segments).scale(w, h, d);
      break;
    }
    case 'cone':
      geometry = new THREE.ConeGeometry(0.5, 1, detailed ? 32 : 24).scale(w, h, d);
      break;
    case 'sphere':
      geometry = new THREE.SphereGeometry(0.5, detailed ? 28 : 20, detailed ? 18 : 14).scale(w, h, d);
      break;
    case 'prism':
      geometry = prismGeometry(part, detailed);
      break;
    case 'cushion':
      geometry = cushionGeometry(detailed ? 40 : 24, detailed ? 20 : 12).scale(w, h, d);
      break;
    case 'lathe': {
      const profile = part.profile ?? [[0.5, 0], [0.5, 1]];
      const points = profile.map(([r, t]) => new THREE.Vector2(Math.max(r, 1e-4), t - 0.5));
      geometry = new THREE.LatheGeometry(points, detailed ? 40 : 28).scale(w, h, d);
      break;
    }
  }
  if (part.pitch) geometry.rotateX(-degToRad(part.pitch)); // positive pitch leans the top towards the back (−y)
  // Curved parts keep their own wrap-around texture coordinates (scaled to meters);
  // box mapping would switch direction within a triangle and show stripes
  if (part.rotation) geometry.rotateY(-degToRad(part.rotation)); // clockwise in the plan, like objects
  // Cushions too: their sides are almost flat, so box mapping fits (the sphere's own mapping shows patches)
  if (part.shape === 'box' || part.shape === 'prism' || part.shape === 'cushion') {
    geometry.translate(part.x * CM, (part.z + part.h / 2) * CM, part.y * CM);
    if (visit && (part.color === C.marble || (part.role === 'worktop' && part.color === C.stone)) && partFinish(part) === 'stone') marbleUVs(geometry);
    else applyBoxUVs(geometry);
    // Veneer grain follows the longest side of the board.
    if (visit && partFinish(part) === 'wood') {
      const uv = geometry.getAttribute('uv');
      const normal = geometry.getAttribute('normal');
      // Individual boards start on different sections of the same veneer.
      const offset = Math.sin(part.z*.731 + part.x*1.76 + part.y*.3)*.65;
      for (let i=0;i<uv.count;i++) {
        const turn = turnGrain(part, normal, i);
        const u=uv.getX(i),v=uv.getY(i);
        uv.setXY(i,(turn?v:u)+offset, (turn?-u:v)+.37*offset);
      }
    }
  }
  else {
    scaleCurvedUVs(geometry, w, h, d);
    geometry.translate(part.x * CM, (part.z + part.h / 2) * CM, part.y * CM);
  }
  return geometry;
}

/**
 * Pillow of size 1 × 1 × 1 around the origin: a sphere reshaped into a superellipsoid (see CUSHION_ROUNDNESS).
 * The normals come from the exact formula, so the surface stays smooth, and the sphere's texture coordinates stay.
 */
export function cushionGeometry(widthSegments: number, heightSegments: number): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(0.5, widthSegments, heightSegments);
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const { footprint: e2, profile: e1 } = CUSHION_ROUNDNESS;
  for (let i = 0; i < position.count; i++) {
    // Direction on the unit sphere → latitude (sin = y) and longitude (x, z)
    const y = position.getY(i) * 2;
    const ring = Math.hypot(position.getX(i), position.getZ(i)) * 2;
    const cosV = ring > 1e-6 ? (position.getX(i) * 2) / ring : 1;
    const sinV = ring > 1e-6 ? (position.getZ(i) * 2) / ring : 0;
    const cosU = Math.min(1, ring);
    position.setXYZ(
      i,
      0.5 * signedPow(cosU, e1) * signedPow(cosV, e2),
      0.5 * signedPow(y, e1),
      0.5 * signedPow(cosU, e1) * signedPow(sinV, e2),
    );
    const nx = signedPow(cosU, 2 - e1) * signedPow(cosV, 2 - e2);
    const ny = signedPow(y, 2 - e1);
    const nz = signedPow(cosU, 2 - e1) * signedPow(sinV, 2 - e2);
    const length = Math.hypot(nx, ny, nz) || 1;
    normal.setXYZ(i, nx / length, ny / length, nz / length);
  }
  position.needsUpdate = true;
  normal.needsUpdate = true;
  geometry.computeBoundingSphere();
  return geometry;
}

/**
 * Rounded prism, centered like the other shapes (meters): outer wall, a small bevel at the top edge and
 * either a flat top or a hollow (bathtub, basin) whose walls lean in and round off towards the bottom.
 */
export function prismGeometry(part: Part, detailed: boolean): THREE.BufferGeometry {
  const corners = prismCorners(part);
  const segments = detailed ? ARC_SEGMENTS : 3;
  const maxInset = Math.max(0, Math.min(part.w, part.d) / 2 - 0.5);
  const rings: { inset: number; z: number }[] = [{ inset: 0, z: 0 }];
  if (part.hollow) {
    const bevel = rimBevel(part.hollow.rim);
    rings.push({ inset: 0, z: part.h - bevel }, { inset: bevel, z: part.h });
    rings.push({ inset: Math.max(bevel, part.hollow.rim - bevel), z: part.h });
    rings.push(...hollowRings(part));
  } else {
    const bevel = Math.min(1, part.h / 4, maxInset);
    if (bevel > 0.05) rings.push({ inset: 0, z: part.h - bevel }, { inset: bevel, z: part.h });
    else rings.push({ inset: 0, z: part.h });
  }
  const hollowStart = part.hollow ? 3 : rings.length;
  const minRadius = part.hollow?.radius ?? 0;
  const outlines = rings.map((ring, k) =>
    roundedOutline(corners, part.w, part.d, Math.min(ring.inset, maxInset), segments, k >= hollowStart ? minRadius : 0),
  );
  const count = outlines[0]!.length;
  const positions: number[] = [];
  outlines.forEach((outline, k) => {
    for (const p of outline) positions.push(p.x * CM, (rings[k]!.z - part.h / 2) * CM, p.y * CM);
  });
  const indices: number[] = [];
  const through = part.hollow?.through === true;
  // A ring closes on itself: the last ring (inner bottom edge) joins the first (outer bottom edge)
  const strips = through ? outlines.length : outlines.length - 1;
  for (let k = 0; k < strips; k++) {
    const next = (k + 1) % outlines.length;
    for (let j = 0; j < count; j++) {
      const a = k * count + j;
      const b = k * count + ((j + 1) % count);
      const c = next * count + ((j + 1) % count);
      const d = next * count + j;
      indices.push(a, b, c, a, c, d);
    }
  }
  let orientation = 0;
  if (!through) {
    // Lid on the last ring (flat top or bottom of the hollow) and a separate bottom (sharp lower edge)
    const lid = outlines[outlines.length - 1]!;
    const lidCenter = positions.length / 3;
    const lidZ = rings[rings.length - 1]!.z;
    const centroid = lid.reduce((sum, p) => ({ x: sum.x + p.x / count, y: sum.y + p.y / count }), { x: 0, y: 0 });
    positions.push(centroid.x * CM, (lidZ - part.h / 2) * CM, centroid.y * CM);
    const lidStart = (outlines.length - 1) * count;
    const lidFrom = indices.length;
    for (let j = 0; j < count; j++) indices.push(lidCenter, lidStart + j, lidStart + ((j + 1) % count));
    for (let i = lidFrom; i < indices.length; i += 3) orientation += triangleNormalY(positions, indices.slice(i, i + 3));
    const bottomStart = positions.length / 3;
    for (const p of outlines[0]!) positions.push(p.x * CM, (-part.h / 2) * CM, p.y * CM);
    const bottomCenter = positions.length / 3;
    positions.push(centroid.x * CM, (-part.h / 2) * CM, centroid.y * CM);
    for (let j = 0; j < count; j++) indices.push(bottomCenter, bottomStart + ((j + 1) % count), bottomStart + j);
  } else {
    // The top of the ring (between outer and inner rim) faces up
    const topStrip = 2 * count * 6;
    for (let i = topStrip; i < topStrip + count * 6; i += 3) orientation += triangleNormalY(positions, indices.slice(i, i + 3));
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  // The winding depends on the direction of the outline: make the lid (or a ring's top) face up
  if (orientation < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const t = indices[i + 1]!;
      indices[i + 1] = indices[i + 2]!;
      indices[i + 2] = t;
    }
    geometry.setIndex(indices);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function triangleNormalY(positions: readonly number[], triangle: readonly number[]): number {
  const p = triangle.map((i) => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!] as const);
  const u = [p[1]![0] - p[0]![0], p[1]![1] - p[0]![1], p[1]![2] - p[0]![2]];
  const v = [p[2]![0] - p[0]![0], p[2]![1] - p[0]![1], p[2]![2] - p[0]![2]];
  return u[2]! * v[0]! - u[0]! * v[2]!;
}

/**
 * Scales the built-in texture coordinates of cylinders, cones and spheres to meters:
 * around = circumference, up = height; flat caps are mapped from above.
 */
function scaleCurvedUVs(geometry: THREE.BufferGeometry, w: number, h: number, d: number): void {
  const uv = geometry.getAttribute('uv');
  const normal = geometry.getAttribute('normal');
  const position = geometry.getAttribute('position');
  if (!uv || !normal || !position) return;
  const around = Math.PI * (w + d) * 0.5;
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(normal.getY(i)) > 0.999) uv.setXY(i, position.getX(i), position.getZ(i));
    else uv.setXY(i, uv.getX(i) * around, uv.getY(i) * h);
  }
  uv.needsUpdate = true;
}

/**
 * Texture coordinates in meters, projected along the dominant axis of each vertex normal ("box mapping"),
 * so wood grain and fabric weave keep the same size on every part.
 */
export function applyBoxUVs(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!position || !normal) return;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    if (ny >= nx && ny >= nz) {
      uv[i * 2] = position.getX(i);
      uv[i * 2 + 1] = position.getZ(i);
    } else if (nx >= nz) {
      uv[i * 2] = position.getZ(i);
      uv[i * 2 + 1] = position.getY(i);
    } else {
      uv[i * 2] = position.getX(i);
      uv[i * 2 + 1] = position.getY(i);
    }
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** One color for the whole mesh, fine enough for the dark tones (linear values). */
function paintSolid(geometry: THREE.BufferGeometry, color: string): void {
  const { r, g, b } = new THREE.Color(color);
  const count = geometry.getAttribute('position').count, values = new Uint16Array(count * 3);
  const tone = [r, g, b].map((v) => Math.round(v * 65535));
  for (let i = 0; i < values.length; i++) values[i] = tone[i % 3]!;
  geometry.setAttribute('color', new THREE.Uint16BufferAttribute(values, 3, true));
}

/** Vertex colours that change nothing, for pieces that are drawn together with shaded ones. */
function paintWhite(geometry: THREE.BufferGeometry): void {
  const white = new Uint8Array(geometry.getAttribute('position').count * 3).fill(255);
  geometry.setAttribute('color', new THREE.Uint8BufferAttribute(white, 3, true));
}
