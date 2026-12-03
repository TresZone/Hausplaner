import * as THREE from 'three';
import { SPECIAL_MATERIALS } from '../catalog/materials';
import type { Site, SiteArea, SiteAreaKind } from '../model/types';
import { CM } from './meshBuilder';
import { polygonShape } from './sceneBuilder';
import type { SurfaceMaterials } from './surfaceMaterials';

/** Surface material of each kind of garden area (see catalog/materials.ts). */
export const SITE_MATERIAL: Record<Exclude<SiteAreaKind, 'water'>, string> = {
  lawn: SPECIAL_MATERIALS.grass.id,
  terrace: 'garden-decking',
  paving: 'garden-paving',
  gravel: 'garden-gravel',
  bed: 'garden-soil',
};

/** Top of a terrace above the ground (cm); the other areas lie flat on the ground. */
export const TERRACE_HEIGHT = 6;
/** Height of flat areas (cm): between the ground plane (-3) and the room floors (0). */
const FLAT_LEVEL = -2;

/**
 * Garden areas as flat surfaces on the ground; terraces are low wooden decks.
 * Later areas lie a tiny bit higher than earlier ones, so overlapping areas do not flicker.
 */
export function buildSite(site: Site, surfaces: SurfaceMaterials, water: THREE.Material, selected: ReadonlySet<string>, highlight: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  group.name = 'site';
  site.areas.forEach((area, index) => {
    const mesh = areaMesh(area, index, area.kind === 'water' ? water : surfaces.get(SITE_MATERIAL[area.kind], SPECIAL_MATERIALS.grass.id, 'floor'));
    if (mesh) group.add(mesh);
    if (mesh && selected.has(area.id)) group.add(outline(area, highlight));
  });
  return group;
}

function areaMesh(area: SiteArea, index: number, material: THREE.Material): THREE.Mesh | null {
  if (area.polygon.length < 3) return null;
  const shape = polygonShape(area.polygon);
  const offset = index * 0.05; // cm
  let geometry: THREE.BufferGeometry;
  if (area.kind === 'terrace') {
    geometry = new THREE.ExtrudeGeometry(shape, { depth: (TERRACE_HEIGHT - FLAT_LEVEL) * CM, bevelEnabled: false });
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, (FLAT_LEVEL + offset) * CM, 0);
    planarUVs(geometry);
  } else {
    geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(0, (FLAT_LEVEL + (area.kind === 'water' ? -0.5 : 0) + offset) * CM, 0);
  }
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `site:${area.id}`;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** Texture coordinates in meters from above (x/z), so the decking boards keep their size. */
function planarUVs(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = position.getX(i);
    uv[i * 2 + 1] = -position.getZ(i) + position.getY(i);
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function outline(area: SiteArea, material: THREE.Material): THREE.Line {
  const height = (area.kind === 'terrace' ? TERRACE_HEIGHT : FLAT_LEVEL) + 1;
  const points = [...area.polygon, area.polygon[0]!].map((p) => new THREE.Vector3(p.x * CM, height * CM, p.y * CM));
  const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material);
  line.name = `site-outline:${area.id}`;
  return line;
}
