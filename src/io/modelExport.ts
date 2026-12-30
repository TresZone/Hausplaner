import * as THREE from 'three';
import { buildLightWells } from '../viewer3d/groundHoles';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { floorAbove, floorBelow, floorsBottomUp } from '../model/stairs';
import { isBuried, lightWells } from '../model/cellar';
import { ceilingHoles, floorHoles, floorRailings } from '../model/platforms';
import type { Project } from '../model/types';
import { FurnitureLibrary, SOLID_STAND_IN, type SolidStandIn } from '../viewer3d/furniture';
import { createMaterials, disposeMaterials } from '../viewer3d/materials';
import { buildingProject } from '../model/building';
import { buildGutters } from '../viewer3d/gutters';
import { buildFloorRoof } from '../viewer3d/roofBuilder';
import { buildFloor, disposeGroup } from '../viewer3d/sceneBuilder';
import { buildSite } from '../viewer3d/siteBuilder';
import { SurfaceMaterials } from '../viewer3d/surfaceMaterials';
import { TextureCache } from '../viewer3d/textureCache';
import { type ExportFile, safeFileName } from './download';

export interface ModelExportOptions {
  /** Materials with textures (realistic look, bigger file) or plain colors. */
  readonly textures: boolean;
  readonly roof: boolean;
  readonly garden: boolean;
}

/** Texture size in the exported file: small enough for e-mail, sharp enough for a quick look. */
const EXPORT_TEXTURE_SIZE = 256;
const NO_SELECTION: ReadonlySet<string> = new Set();

/**
 * Builds the whole house (all floors, roof, garden) as a scene for the export, independent of the 3D view.
 * Lights, lines and helpers are left out; furniture instances become separate meshes (supported everywhere).
 */
export function buildExportScene(stored: Project, options: ModelExportOptions): { scene: THREE.Scene; dispose: () => void } {
  // Roof windows, dormers and the loft are built in, as in the 3D view
  const project = buildingProject(stored);
  const textures = new TextureCache();
  const surfaces = new SurfaceMaterials(textures);
  const furniture = new FurnitureLibrary(textures);
  const materials = createMaterials();
  const mode = options.textures ? 'realistic' : 'planning';
  surfaces.configure(mode, EXPORT_TEXTURE_SIZE);
  furniture.configure({ mode, textureSize: EXPORT_TEXTURE_SIZE, detailed: options.textures });
  furniture.setGlow(0.55);

  const house = new THREE.Group();
  house.name = project.name || 'Haus';
  for (const floor of floorsBottomUp(project)) {
    const below = floorBelow(project, floor);
    const group = buildFloor(
      floor,
      NO_SELECTION,
      { materials, surfaces, furniture, mode, maxLamps: 0, lampsOn: false },
      {
        floorAbove: floorAbove(project, floor) !== undefined,
        floorHoles: floorHoles(below, floor),
        ceilingHoles: ceilingHoles(floor, floorAbove(project, floor)),
        railings: floorRailings(below, floor),
        roofShown: options.roof && floorAbove(project, floor) === undefined,
      },
    );
    group.name = floor.name;
    if (options.roof) {
      const roof = isBuried(project, floor) ? null : buildFloorRoof(floor, floorAbove(project, floor), surfaces, materials.fascia, undefined, 0, materials.glass);
      if (roof) {
        roof.name = 'Dach';
        group.add(roof);
      }
      const gutters = buildGutters(floor, floorAbove(project, floor), project.floors.filter((other) => other.elevation < floor.elevation), materials);
      if (gutters) group.add(gutters);
    }
    house.add(group);
  }
  const wells = buildLightWells(lightWells(project), surfaces.get('concrete', 'concrete', 'wall'), materials.railing);
  if (wells.children.length > 0) {
    wells.name = 'Lichtschächte';
    house.add(wells);
  }
  if (options.garden && project.site.areas.length > 0) {
    const site = buildSite(project.site, surfaces, materials, NO_SELECTION, materials.siteSelected);
    site.name = 'Garten';
    house.add(site);
  }
  // Generate all textures now (normally they are made in the background)
  textures.flush();

  const scene = new THREE.Scene();
  scene.name = house.name;
  scene.add(house);
  prepareForExport(house);
  return {
    scene,
    dispose: () => {
      disposeGroup(house);
      furniture.dispose();
      surfaces.dispose();
      textures.dispose();
      disposeMaterials(materials);
    },
  };
}

/**
 * Makes the scene portable: removes lights, lines and shadow-only meshes, replaces instanced furniture by plain meshes and
 * turns one-sided back faces into double-sided ones (glTF knows only front or both sides).
 */
export function prepareForExport(root: THREE.Object3D): void {
  const canvasCopies = new Map<THREE.Texture, THREE.Texture>();
  const remove: THREE.Object3D[] = [];
  const replace: Array<[THREE.InstancedMesh, THREE.Group]> = [];
  root.traverse((object) => {
    const helper =
      object instanceof THREE.Light || object instanceof THREE.Line || object instanceof THREE.Points || object instanceof THREE.Sprite;
    // Meshes outside the normal layer only cast shadows in the view (e.g. the shadow hull of the walls)
    const hidden = object instanceof THREE.Mesh && !object.layers.isEnabled(0);
    if (helper || hidden) {
      remove.push(object);
    } else if (object instanceof THREE.InstancedMesh) {
      const group = new THREE.Group();
      group.name = object.name;
      group.position.copy(object.position);
      group.quaternion.copy(object.quaternion);
      group.scale.copy(object.scale);
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, matrix);
        const solid = object.userData[SOLID_STAND_IN] as SolidStandIn | undefined;
        const mesh = new THREE.Mesh(solid?.geometry ?? object.geometry, solid?.material ?? object.material);
        mesh.name = object.name;
        matrix.decompose(mesh.position, mesh.quaternion, mesh.scale);
        group.add(mesh);
      }
      replace.push([object, group]);
    }
    if (object instanceof THREE.Mesh) {
      const list = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of list) {
        if (material.side === THREE.BackSide) material.side = THREE.DoubleSide;
        replaceDataTextures(material, canvasCopies);
      }
    }
  });
  for (const object of remove) object.removeFromParent();
  for (const [instanced, group] of replace) {
    const parent = instanced.parent;
    if (!parent) continue;
    parent.add(group);
    instanced.removeFromParent();
    instanced.dispose();
  }
}

const TEXTURE_SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'] as const;

/**
 * The generated textures are raw pixel data; the exporter needs images it can draw (e.g. to merge roughness
 * and metalness into one texture). Copies them into canvases (browser only) with the same orientation.
 */
function replaceDataTextures(material: THREE.Material, copies: Map<THREE.Texture, THREE.Texture>): void {
  if (typeof document === 'undefined') return;
  const slots = material as unknown as Record<string, THREE.Texture | null | undefined>;
  for (const slot of TEXTURE_SLOTS) {
    const texture = slots[slot];
    if (!(texture instanceof THREE.DataTexture)) continue;
    let copy = copies.get(texture);
    if (!copy) {
      const { data, width, height } = texture.image as { data: Uint8Array; width: number; height: number };
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
      const created = new THREE.CanvasTexture(canvas);
      created.flipY = false; // rows in the same order as the pixel data
      created.colorSpace = texture.colorSpace;
      created.wrapS = texture.wrapS;
      created.wrapT = texture.wrapT;
      created.repeat.copy(texture.repeat);
      created.offset.copy(texture.offset);
      created.name = texture.name;
      // Color textures as JPEG keep the file small; normal maps stay lossless (PNG)
      if (slot === 'map') created.userData.mimeType = 'image/jpeg';
      copy = created;
      copies.set(texture, created);
    }
    slots[slot] = copy;
  }
}

/** Exports the house as a binary glTF file (.glb), readable by Blender, Windows 3D Viewer, online viewers etc. */
export async function exportModelGlb(project: Project, options: ModelExportOptions): Promise<ExportFile> {
  const { scene, dispose } = buildExportScene(project, options);
  try {
    const result = await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true });
    if (!(result instanceof ArrayBuffer)) throw new Error('Unexpected glTF result');
    return { blob: new Blob([result], { type: 'model/gltf-binary' }), name: `${safeFileName(project.name)}.glb` };
  } finally {
    dispose();
  }
}
