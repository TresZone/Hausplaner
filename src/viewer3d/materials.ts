import { gutterMaterials } from './gutters';
import * as THREE from 'three';
import { shoreMaterial } from './pond';
import { waterMaterial } from './water';
import { grazingGlass } from './finishDetails';

/** Marks what is only used outside: the light of the rooms does not reach it (RoomLight.attach). */
function outdoor<T extends THREE.Material>(material: T): T {
  material.userData['outdoor'] = true;
  return material;
}

/**
 * Fixed materials (created once per viewer, disposed with it). Walls, floors and ceilings get their
 * materials from SurfaceMaterials (chosen per surface), furniture from the FurnitureLibrary.
 */
export function createMaterials() {
  return {
    /** Cut face on top of the walls (dark, like the walls in the plan). */
    wallTop: new THREE.MeshStandardMaterial({ color: '#56544f', roughness: 0.9 }),
    wallSelected: new THREE.MeshStandardMaterial({ color: '#7ea6ef', roughness: 0.8 }),
    floorSelected: new THREE.MeshStandardMaterial({ color: '#9fbcf3', roughness: 0.75 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: '#bcd7ee',
      roughness: 0.05,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
    /** Realistic glass: almost clear, reflects the sky through the environment map. */
    glassRealistic: new THREE.MeshPhysicalMaterial({
      color: '#e4f0f4',
      roughness: 0.02,
      metalness: 0,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 2.2,
      specularIntensity: 1,
    }),
    visitGlass: grazingGlass(new THREE.MeshPhysicalMaterial({
      color: '#e4eff0', transparent: true, depthWrite: false, side: THREE.DoubleSide,
      opacity: .09, roughness: .045,
    })),
    visitFrosted: grazingGlass(new THREE.MeshPhysicalMaterial({
      color: '#d8e6e5', transparent: true, depthWrite: false, side: THREE.DoubleSide,
      opacity: .55, roughness: .56,
    })),
    frame: new THREE.MeshStandardMaterial({ color: '#fafafa', roughness: 0.4 }),
    /** Door handles and hinges (brushed stainless steel). */
    doorHandle: new THREE.MeshStandardMaterial({ color: '#c7cacd', roughness: 0.28, metalness: 0.9 }),
    /** Frosted glass of glass doors: lets light through, but you cannot see through it. */
    doorGlass: new THREE.MeshPhysicalMaterial({
      color: '#e3ecee',
      roughness: 0.3,
      metalness: 0,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    openingSelected: new THREE.MeshStandardMaterial({ color: '#2f6fe0', roughness: 0.5 }),
    ground: groundSurface(new THREE.MeshStandardMaterial({ color: '#9fb38a', roughness: 1 })),
    /** Pond or pool in the garden, and what grows and lies along its shore (see water.ts and pond.ts). */
    water: waterMaterial(),
    shore: shoreMaterial(),
    /** Solar modules: dark blue glass with a faint sheen, and their aluminium frames. */
    solarGlass: new THREE.MeshPhysicalMaterial({ color: '#1b2536', roughness: 0.18, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 }),
    solarFrame: new THREE.MeshStandardMaterial({ color: '#b9bec4', roughness: 0.35, metalness: 0.8 }),
    /** Edges and underside of the roof (painted wood). */
    fascia: outdoor(new THREE.MeshStandardMaterial({ color: '#ebe7df', roughness: 0.8 })),
    /** Gutters and downpipes by color (see gutters.ts). */
    ...gutterMaterials(),
    /** Stair railings (dark steel). */
    railing: new THREE.MeshStandardMaterial({ color: '#4d5257', roughness: 0.45, metalness: 0.6 }),
    /** Railing styles of stairs (see railings.ts): oiled oak handrail and posts … */
    railingWood: new THREE.MeshStandardMaterial({ color: '#b07f50', roughness: 0.55 }),
    /** … white lacquered bars … */
    railingWhite: new THREE.MeshStandardMaterial({ color: '#f1efe9', roughness: 0.45 }),
    /** … brushed stainless steel … */
    railingSteel: new THREE.MeshStandardMaterial({ color: '#c9ccd0', roughness: 0.3, metalness: 0.9 }),
    /** … and clear glass panels. */
    railingGlass: new THREE.MeshPhysicalMaterial({
      color: '#dfeef0',
      roughness: 0.04,
      metalness: 0,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 1.8,
    }),
    /** Outline of selected garden areas. */
    siteSelected: new THREE.LineBasicMaterial({ color: '#2f6fe0' }),
    /** Boundary of the own plot (format 6): a bright band on the ground … */
    plotBoundary: new THREE.MeshStandardMaterial({ color: '#d9722b', roughness: 0.7 }),
    /** … with boundary stones (granite) at the corners … */
    boundaryStone: new THREE.MeshStandardMaterial({ color: '#cfccc4', roughness: 0.85 }),
    /** … and the neighbours' boundaries as thin grey lines. */
    neighbourBoundary: new THREE.MeshStandardMaterial({ color: '#8b8a84', roughness: 0.9 }),
  };
}

export type Materials = ReturnType<typeof createMaterials>;

export function disposeMaterials(materials: Materials): void {
  for (const material of Object.values(materials)) material.dispose();
}

/**
 * The ground lies only a few millimeters below streets, lawns and paths. Its depth is pushed back a little
 * (polygon offset), so these flat areas always win over it, also seen from far away at a flat angle.
 */
export function groundSurface<T extends THREE.Material>(material: T): T {
  material.polygonOffset = true;
  material.polygonOffsetFactor = 1;
  material.polygonOffsetUnits = 4;
  return material;
}

/**
 * The soft corner shadows (ambient occlusion) are worked out from the depth of the picture. Clear glass
 * normally leaves no depth, so the shade between the blades of grass outside was painted on top of the
 * reflection in the window: a pattern of dark dots. With its own depth the glass counts as a smooth surface.
 */
export function keepShadeBehindGlass(materials: Pick<ReturnType<typeof createMaterials>, 'visitGlass' | 'visitFrosted'>, on: boolean): void {
  materials.visitGlass.depthWrite = materials.visitFrosted.depthWrite = on;
}
