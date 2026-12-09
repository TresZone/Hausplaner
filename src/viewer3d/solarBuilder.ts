import * as THREE from 'three';
import { MODULE_LIFT, faceHeight, facePoint, solarLayout } from '../model/solar';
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

/**
 * Solar modules on the roof (format 10), relative to the floor's group: one instanced mesh for the glass and
 * one for the frames, so even 60 modules cost only two draw calls.
 */
export function buildSolarModules(floor: Floor, roof: Roof, materials: SolarMaterials): THREE.Group | null {
  const layout = solarLayout(floor, roof);
  if (layout.count === 0) return null;
  const glass = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.glass, layout.count);
  const frame = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), materials.frame, layout.count);
  const matrix = new THREE.Matrix4();
  const inner = new THREE.Matrix4();
  let index = 0;
  for (const faceLayout of layout.faces) {
    const { face, sizeAlong, sizeUp } = faceLayout;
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
      // Box axes: x along the ridge, y out of the roof, z up the slope
      matrix.makeBasis(along, normal, up).setPosition(center);
      // Frame: from the bottom of the module up to just below the glass top
      const frameThickness = MODULE_THICKNESS - GLASS_ABOVE_FRAME;
      inner.makeTranslation(0, (-GLASS_ABOVE_FRAME / 2) * CM, 0).scale(new THREE.Vector3(sizeAlong * CM, frameThickness * CM, sizeUp * CM));
      frame.setMatrixAt(index, matrix.clone().multiply(inner));
      inner.makeScale((sizeAlong - 2 * FRAME) * CM, MODULE_THICKNESS * CM, (sizeUp - 2 * FRAME) * CM);
      glass.setMatrixAt(index, matrix.clone().multiply(inner));
      index++;
    }
  }
  const group = new THREE.Group();
  group.name = 'solar';
  for (const [mesh, name] of [[glass, 'solar-glass'], [frame, 'solar-frames']] as const) {
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}
