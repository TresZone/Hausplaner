import * as THREE from 'three';
import { floorRoofSite, type RoofSite } from '../model/buildingParts';
import { MODULE_LIFT, RACK_FOOT, faceAxes, faceHeight, facePoint, solarLayout } from '../model/solar';
import type { Floor, Roof } from '../model/types';
import { rotate } from '../utils/vec2';
import { CM } from './meshBuilder';

/** Materials of the solar modules: dark glass on top, a silver frame around. */
export interface SolarMaterials {
  readonly glass: THREE.Material;
  readonly frame: THREE.Material;
}

/** Thickness of a module (cm) and width of its frame seen from above. */
const MODULE_THICKNESS = 4;
const FRAME = 2;
/**
 * How far (cm) the glass stands above the frame. The frame is one box under the glass; with only a few
 * millimeters between their tops the graphics chip could not tell them apart from afar and the frame
 * flickered through the glass in stripes.
 */
export const GLASS_ABOVE_FRAME = 1;

/** Cross-section of a rack post (cm). */
const POST = 4;

/**
 * Solar modules on the roof (format 10), relative to the floor's group: one instanced mesh for the glass and
 * one for the frames, so even 60 modules cost only two draw calls. Modules on racks (flat roofs, format 14)
 * also get two posts under their raised edge and one foot rail under the low edge, in the frame material.
 */
export function buildSolarModules(
  floor: Floor,
  roof: Roof,
  materials: SolarMaterials,
  north = 0,
  /** What the roof covers: the whole floor by default, a part for Floor.annexRoofs. */
  site: RoofSite | null = floorRoofSite(floor, roof),
): THREE.Group | null {
  const layout = solarLayout(floor, roof, north, site);
  if (layout.count === 0) return null;
  const glass = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.glass, layout.count);
  const frame = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.frame, layout.count);
  const racked = layout.faces.reduce((sum, face) => sum + (face.rack ? face.modules.length : 0), 0);
  const posts = racked > 0 ? new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.frame, racked * 3) : null;
  const matrix = new THREE.Matrix4();
  const inner = new THREE.Matrix4();
  let index = 0;
  let postIndex = 0;
  const frameThickness = MODULE_THICKNESS - GLASS_ABOVE_FRAME;
  const place = (basisAlong: THREE.Vector3, normal: THREE.Vector3, up: THREE.Vector3, center: THREE.Vector3, sizeA: number, sizeU: number) => {
    // Box axes: x along the module's row, y out of the module, z up its slope
    matrix.makeBasis(basisAlong, normal, up).setPosition(center);
    // Frame: from the bottom of the module up to just below the glass top
    inner.makeTranslation(0, (-GLASS_ABOVE_FRAME / 2) * CM, 0).scale(new THREE.Vector3(sizeA * CM, frameThickness * CM, sizeU * CM));
    frame.setMatrixAt(index, matrix.clone().multiply(inner));
    inner.makeScale((sizeA - 2 * FRAME) * CM, MODULE_THICKNESS * CM, (sizeU - 2 * FRAME) * CM);
    glass.setMatrixAt(index, matrix.clone().multiply(inner));
    index++;
  };
  const addPost = (x: number, z: number, bottom: number, top: number, width: number, depth: number, turn: number) => {
    if (!posts) return;
    const height = Math.max(top - bottom, 1);
    matrix
      .makeRotationY(-turn)
      .setPosition(x * CM, ((bottom + top) / 2) * CM, z * CM)
      .multiply(inner.makeScale(width * CM, height * CM, depth * CM));
    posts.setMatrixAt(postIndex++, matrix.clone());
  };

  for (const faceLayout of layout.faces) {
    const { face, sizeAlong, sizeUp, rack } = faceLayout;
    if (rack) {
      // Flat roof with racks: each module slopes towards the side it faces, its raised edge on two posts
      const axes = faceAxes(face);
      const t = (rack.tilt * Math.PI) / 180;
      const depth = rack.axis === 'up' ? sizeUp : sizeAlong;
      const rowSize = rack.axis === 'up' ? sizeAlong : sizeUp;
      const footprint = depth * Math.cos(t);
      const raised = depth * Math.sin(t);
      const roofTop = faceHeight(face, 0);
      for (const module of faceLayout.modules) {
        const dir = axes[rack.axis];
        const facing = { x: dir.x * (module.facing ?? 1), y: dir.y * (module.facing ?? 1) };
        const row = { x: -facing.y, y: facing.x };
        const p = facePoint(face, module.along, module.up);
        // Up the module: away from the side it faces, rising by the rack tilt
        const up = new THREE.Vector3(-facing.x * Math.cos(t), Math.sin(t), -facing.y * Math.cos(t));
        let along = new THREE.Vector3(row.x, 0, row.y);
        let normal = new THREE.Vector3().crossVectors(up, along);
        if (normal.y < 0) {
          normal = normal.negate();
          along = along.negate();
        }
        const middle = roofTop + RACK_FOOT + raised / 2;
        const center = new THREE.Vector3(p.x * CM, middle * CM, p.y * CM).addScaledVector(normal, (MODULE_THICKNESS / 2) * CM);
        place(along, normal, up, center, rowSize, depth);
        // Posts at the two corners of the raised edge, a foot rail under the low edge
        const turn = Math.atan2(row.y, row.x);
        const high = { x: p.x - (facing.x * footprint) / 2, y: p.y - (facing.y * footprint) / 2 };
        const low = { x: p.x + (facing.x * footprint) / 2, y: p.y + (facing.y * footprint) / 2 };
        for (const side of [-1, 1]) {
          const offset = (side * (rowSize / 2 - 8)) as number;
          addPost(high.x + row.x * offset, high.y + row.y * offset, roofTop, roofTop + RACK_FOOT + raised, POST, POST, turn);
        }
        addPost(low.x, low.y, roofTop, roofTop + RACK_FOOT, rowSize - 10, POST, turn);
      }
      continue;
    }
    const tilt = (face.tilt * Math.PI) / 180;
    const alongPlan = rotate(face.alongX ? { x: 1, y: 0 } : { x: 0, y: 1 }, face.turn);
    const along = new THREE.Vector3(alongPlan.x, 0, alongPlan.y);
    const up = new THREE.Vector3(-face.downslope.x * Math.cos(tilt), Math.sin(tilt), -face.downslope.y * Math.cos(tilt));
    const normal = new THREE.Vector3().crossVectors(up, along);
    // Keep the axes right-handed (x × y = z), so the boxes are not mirrored inside out
    if (normal.y < 0) {
      normal.negate();
      along.negate();
    }
    for (const module of faceLayout.modules) {
      const p = facePoint(face, module.along, module.up);
      const lift = MODULE_LIFT + MODULE_THICKNESS / 2;
      const center = new THREE.Vector3(p.x * CM, faceHeight(face, module.up) * CM, p.y * CM).addScaledVector(normal, lift * CM);
      place(along, normal, up, center, sizeAlong, sizeUp);
    }
  }
  const group = new THREE.Group();
  group.name = 'solar';
  const meshes: Array<[THREE.InstancedMesh, string]> = [
    [glass, 'solar-glass'],
    [frame, 'solar-frames'],
  ];
  if (posts) meshes.push([posts, 'solar-racks']);
  for (const [mesh, name] of meshes) {
    mesh.name = name;
    // On top of the roof, not in the rooms below its slopes (RoomLight.attach)
    mesh.userData.outdoor = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}
