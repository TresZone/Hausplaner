import { lightWells } from '../model/cellar';
import type * as THREE from 'three';
import type { Project, SiteAreaKind, Vec2 } from '../model/types';
import { computeWallOutlines } from '../model/wallOutlines';
import { boundsOf, pointInPolygon, type Bounds } from '../utils/geometry';
import type { AerialCorners } from './aerialGround';
import { GROUND_OFFSET } from './terrainScene';
import { CM } from './meshBuilder';

type Cover = 'lawn' | 'gravel' | 'bed';
type Height = (x: number, z: number) => number;
interface Layer extends Bounds {
  polygon: readonly Vec2[];
  kind: Cover | 'block' | 'boundary';
  height?: Height;
  edge: number;
}

/** The terrain and garden areas are triangulated at different resolutions.
 * Sample the actual triangles, including their height offset, to avoid floating
 * stones on slopes. Only terrain meshes need a spatial index. Metres in/out. */
export function surfaceHeight(geometry: THREE.BufferGeometry): Height {
  const pos = geometry.getAttribute('position'), index = geometry.getIndex();
  const vertex = (i: number) => index ? index.getX(i) : i;
  const bins = new Map<number, number[]>();
  const large: number[] = [];
  const key = (x: number, z: number) => x + z * 65536;
  let ready = false;
  function build() {
    ready = true;
    const count = index?.count ?? pos.count;
    for (let i = 0; i < count; i += 3) {
      const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
      const x0 = Math.floor(Math.min(pos.getX(a), pos.getX(b), pos.getX(c)));
      const z0 = Math.floor(Math.min(pos.getZ(a), pos.getZ(b), pos.getZ(c)));
      const x1 = Math.floor(Math.max(pos.getX(a), pos.getX(b), pos.getX(c)));
      const z1 = Math.floor(Math.max(pos.getZ(a), pos.getZ(b), pos.getZ(c)));
      if ((x1 - x0 + 1) * (z1 - z0 + 1) > 1024) { large.push(i); continue; }
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
        const k = key(x, z), bin = bins.get(k);
        if (bin) bin.push(i);
        else bins.set(k, [i]);
      }
    }
  }
  function hit(list: number[], x: number, z: number) {
    for (const i of list) {
      const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
      const ax = pos.getX(a), az = pos.getZ(a), bx = pos.getX(b) - ax, bz = pos.getZ(b) - az;
      const cx = pos.getX(c) - ax, cz = pos.getZ(c) - az;
      const det = bx * cz - cx * bz;
      if (Math.abs(det) < 1e-12) continue;
      const u = ((x - ax) * cz - (z - az) * cx) / det;
      const v = ((z - az) * bx - (x - ax) * bz) / det;
      if (u >= -1e-5 && v >= -1e-5 && u + v <= 1.00001)
        return pos.getY(a) * (1 - u - v) + pos.getY(b) * u + pos.getY(c) * v;
    }
  }
  return (x, z) => {
    if (!ready) build();
    const bin = bins.get(key(Math.floor(x), Math.floor(z)));
    return (bin && hit(bin, x, z)) ?? hit(large, x, z) ?? NaN;
  };
}

function nearEdge(p: Vec2, layer: Layer, margin: number) {
  const ring = layer.polygon;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!, b = ring[j]!;
    const dx = b.x - a.x, dz = b.y - a.y;
    const px = p.x - a.x, pz = p.y - a.y;
    const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / (dx * dx + dz * dz || 1)));
    if ((px - dx * t) ** 2 + (pz - dz * t) ** 2 < margin * margin) return true;
  }
  return false;
}

const priority = (kind: SiteAreaKind) => {
  switch (kind) {
    case 'neighbour': case 'sidewalk': case 'terrace': return 3;
    case 'road': return 0;
    case 'water': return 1;
    default: return 2;
  }
};

/** Build the masking layers once per project, then narrow them to each patch.
 * Plan polygons are in centimetres, placement and height are in world metres. */
export function gardenSurface(project: Project, site: THREE.Group, terrain?: THREE.BufferGeometry, aerial?: AerialCorners | null) {
  const layers: Layer[] = [];
  const add = (polygon: readonly Vec2[], kind: Layer['kind'], edge = 0, height?: Height) => {
    if (polygon.length >= 3) layers.push({ ...boundsOf(polygon)!, polygon, kind, height, edge });
  };
  for (const f of project.floors) if (f.elevation <= 0) {
    for (const room of f.rooms) add(room.polygon, 'block', 4);
    for (const wall of computeWallOutlines(f.walls).values()) add(wall, 'block', 4);
  }
  for (const well of lightWells(project)) add(well.polygon, 'block', 3);
  for (const parcel of project.site.parcels ?? []) add(parcel.polygon, 'boundary', parcel.main ? 5 : 2);
  const meshes = new Map(site.children.filter((m): m is THREE.Mesh => 'geometry' in m).map(m => [m.name, m.geometry]));
  const areas = [...project.site.areas].reverse().sort((a, b) => priority(b.kind) - priority(a.kind));
  for (const { id, kind, polygon } of areas) {
    const geometry = meshes.get('site:' + id);
    if (geometry && (kind === 'lawn' || kind === 'gravel' || kind === 'bed')) {
      const level = geometry.getAttribute('position').getY(0);
      add(polygon, kind, 0, terrain ? surfaceHeight(geometry) : () => level);
    } else add(polygon, 'block');
  }
  if (aerial) add([aerial.nw, aerial.ne, aerial.se, aerial.sw], 'block');
  const base = terrain ? surfaceHeight(terrain) : () => GROUND_OFFSET * CM;

  return (x: number, z: number, span: number) => {
    const local = layers.filter(a => a.minX <= (x + span) * 100 + 15 && a.maxX >= x * 100 - 15
      && a.minY <= (z + span) * 100 + 15 && a.maxY >= z * 100 - 15);
    const p = { x: 0, y: 0 };
    return (px: number, pz: number, margin: number, grass: boolean) => {
      p.x = px * 100; p.y = pz * 100;
      for (const layer of local) {
        const r = margin + layer.edge;
        if (p.x < layer.minX - r || p.x > layer.maxX + r || p.y < layer.minY - r || p.y > layer.maxY + r) continue;
        if (!(grass && layer.kind === 'lawn') && nearEdge(p, layer, r)) return;
        if (layer.kind === 'boundary' || !pointInPolygon(p, layer.polygon)) continue;
        if (!layer.height || grass !== (layer.kind === 'lawn')) return;
        return { y: layer.height(px, pz), bed: layer.kind === 'bed' };
      }
      if (grass) return { y: base(px, pz), bed: false };
    };
  };
}
