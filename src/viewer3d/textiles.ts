import * as THREE from 'three';
import type { CatalogItem, Part } from '../catalog/types';
import { place } from './profiles';
import { C, rbox, cushion } from '../catalog/parts';

const beds = new Set(['boxspring-bed', 'double-bed', 'single-bed', 'bunk-bed']);
const isBedding = (p: Part) => p.shape === 'box' && p.w > 65 && p.h <= 7 && p.color !== C.pillow && p.d >= 30;

/** Visit-only fabric pieces, measured in the original furniture's local cm. */
export function tailoredParts(item: CatalogItem, parts: readonly Part[], furnished: boolean): readonly Part[] {
  const id = item.id.split('|')[0]!;
  if (!beds.has(id)) return parts;
  const result: Part[] = [];
  for (const p of parts) {
    if (id === 'boxspring-bed' && p.h === 120 && p.color === C.velvet) {
      for (let i = 0; i < 9; i++) result.push(rbox((i - 4) * 20, p.y, p.z, 19.96, p.d, p.h, C.velvet, 2.7));
    } else if (p.shape === 'cushion' && p.color === C.pillow) {
      // Raise the pillows against their headboard so the welt and piping are visible.
      result.push({ ...p, z: p.z + 3.3, h: 17, d: 39, pitch: -14, rotation: Math.sign(p.x) * 3.2 });
      if (furnished && id !== 'bunk-bed') {
        result.push(
          cushion(p.x, p.y + 15, p.z + 6, Math.min(p.w - 3, 56), 17, 32, id === 'boxspring-bed' ? C.fabricBlue : C.linen, {
            pitch: 22,
            rotation: -Math.sign(p.x) * 4,
          }),
        );
      }
    } else result.push(p);
  }
  return result;
}

/** A quilt and foot runner share the same displacement function so the two
 * pieces remain in contact. The vertical sides taper to a rolled hem. */
export function quilt(p: Part, cover: Part, detailed: boolean): THREE.BufferGeometry {
  const throwBlanket = p !== cover;
  const w = p.w * 0.01,
    d = p.d * 0.01,
    h = p.h * 0.01;
  const nx = detailed ? 80 : 32,
    nz = throwBlanket ? (detailed ? 16 : 8) : detailed ? 64 : 28;
  const g = new THREE.BoxGeometry(w, h, d, nx, 2, nz);
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i),
      t = pos.getY(i) / h + 0.5;
    const u = x / w,
      v = z / d;
    const along = (z + (p.y - cover.y) * 0.01) / (cover.d * 0.01);
    const across = x / (cover.w * 0.01);
    const rim = Math.max(0, Math.max(Math.abs(u), Math.abs(v)) * 2);
    const middle = 4 * t * (1 - t);
    const folds =
      0.012 * Math.sin(17 * x + 2.2 * Math.sin(5 * along)) +
      0.007 * Math.sin(31 * x - 12 * along) +
      0.008 * Math.cos(21 * along + Math.sin(11 * x)) +
      0.004 * Math.cos(60 * x + 13 * along);
    const roll = 0.024 * Math.exp(-((along + 0.422) ** 2) * 540);
    const tuck = 0.009 * Math.abs(Math.sin(3 * Math.PI * (across + 0.5))) ** 0.35;
    const edge = 0.028 * Math.pow(Math.max(Math.abs(across), Math.abs(along)) * 2, 10);
    // Quilted pockets stitched through both layers. The foot runner rests
    // on the same down filling and follows the rises between the seams.
    const cells = cover.w > 115 ? 6 : 3;
    const seam = Math.min(Math.abs(Math.sin(Math.PI * cells * (across + 0.5))), Math.abs(Math.sin(Math.PI * 5 * (along + 0.5))));
    const pocket = 0.016 * (1 - Math.exp(-seam * 4.4));
    const surface = 0.74 * folds + roll + 0.52 * tuck - 0.61 * edge + pocket;
    const hem = (throwBlanket ? 0.007 : 0.016) * rim ** 14;
    const drape = surface + (cover.z + cover.h - p.z) * 0.01 + 0.002 + 0.002 * Math.cos(46 * x - 15 * z);
    const top = (throwBlanket ? drape : surface) - hem;
    // Keep a minimum thickness even in the deepest fold of a thin bunk duvet.
    const bottom = Math.min((throwBlanket ? drape : 0) + hem, top + h - 0.006);
    const dy = THREE.MathUtils.lerp(bottom, top, t);
    const fx = x * (1 - 0.013 * (1 - middle) * rim ** 8) + 0.004 * Math.sin(19 * z + 8 * x);
    const fz = z * (1 - 0.024 * (1 - middle) * rim ** 9) + 0.009 * Math.sin(13 * x + along);
    // Ease the last few cm down the outer corners. Keep the hem inside
    // the planned footprint and pull the bottom of the quilt under the lip.
    const fall = Math.abs(across * 2) ** 16;
    const foot = Math.max(0, along * 2) ** 16;
    const drop = Math.max(fall * 0.038, foot * 0.031) * (0.8 + 0.2 * Math.cos(21 * x + 7 * z));
    pos.setXYZ(i, fx, (t - 0.5) * h + dy - drop, fz);
    uv.setXY(i, fx + pos.getY(i) * 0.08, fz + pos.getY(i) * 0.32);
  }
  // Thread grooves and shadows under the hem without a second material.
  const tone = new Uint8Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / w + 0.5,
      v = pos.getZ(i) / d + 0.5;
    const seam = throwBlanket
      ? Math.min(Math.abs(v - 0.1), Math.abs(v - 0.9)) * 8
      : Math.min(Math.abs(Math.sin(Math.PI * (p.w > 115 ? 6 : 3) * u)), Math.abs(Math.sin(5 * Math.PI * v)));
    const value = Math.round(255 * (1 - (throwBlanket ? 0.32 : 0.17) * Math.exp(-seam * 10)));
    tone.fill(value, 3 * i, 3 * i + 3);
  }
  g.setAttribute('color', new THREE.Uint8BufferAttribute(tone, 3, true));
  g.computeVertexNormals();
  g.clearGroups();
  g.translate(p.x * 0.01, (p.z + p.h / 2) * 0.01, p.y * 0.01);
  return g;
}

export function beddingCover(item: CatalogItem, parts: readonly Part[]) {
  if (!beds.has(item.id.split('|')[0]!)) return undefined;
  return parts.find((p) => isBedding(p) && p.d > 80);
}

export function textileGeometry(p: Part, cover: Part | undefined, detailed: boolean) {
  if (!cover || !isBedding(p)) return undefined;
  return quilt(p, p.d > 80 ? p : cover, detailed);
}

/** Closed cushion shell with a pressed border and a few individual creases.
 * Mapping on the two broad faces follows the fabric before it is tilted. */
export function pillow(w: number, h: number, d: number, upright: boolean, seed: number, detailed: boolean) {
  const depth = upright ? d : h,
    length = upright ? h : d;
  const n = detailed ? 32 : 16;
  const g = new THREE.BoxGeometry(w, depth, length, n, 2, n);
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const x = (pos.getX(i) * 2) / w,
      z = (pos.getZ(i) * 2) / length,
      y = (pos.getY(i) * 2) / depth;
    const ax = Math.abs(x),
      az = Math.abs(z);
    const profile = Math.pow(Math.max(0, (1 - x * x) * (1 - z * z)), 0.52);
    const tuck = 0.1 * Math.cos(z * 16 + seed + 4 * x) * ax ** 3 + 0.07 * Math.sin(17 * x - 5 * z + seed) * az ** 3;
    const pinch = Math.exp(-((Math.max(ax, az) - 0.93) ** 2) * 1100);
    const lift = 0.12 * Math.sin(seed + 6 * x + z * 2) * az ** 3 + 0.14 * Math.cos(seed + 4 * z) * ax ** 4;
    const py = depth * 0.5 * (lift + y * (0.062 + 0.98 * profile * (1 + tuck) - 0.065 * pinch));
    const px = x * w * 0.5 * (0.972 + 0.023 * az ** 6 - 0.022 * y * y);
    const pz = z * length * 0.5 * (0.968 + 0.029 * ax ** 6 - 0.027 * y * y);
    pos.setXYZ(i, px, py, pz);
    uv.setXY(i, px, pz);
  }
  g.clearGroups();
  g.computeVertexNormals();
  if (upright) g.rotateX(-Math.PI / 2);
  return g;
}

// A hanging garment is narrow along the rail, broad at its shoulders.
// The same folds work for both runs of an L-shaped fitted wardrobe.
export function hangingCloth(p: Part, fine: boolean, towel: boolean) {
  const sideways = p.w < p.d;
  const w = Math.max(p.w, p.d),
    thickness = Math.min(p.w, p.d);
  const g = new THREE.BoxGeometry(w * 0.01, p.h * 0.01, thickness * 0.01, fine ? 22 : 10, fine ? 10 : 5, 1);
  const pos = g.getAttribute('position'),
    uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) * 200) / w,
      t = (pos.getY(i) * 100) / p.h + 0.5;
    const wave = Math.sin(11 * u + 1.6 * t + p.x) * 0.5 + 0.32 * Math.sin(18 * u - t * 2 + p.y);
    const fold = wave * (1 - t * 0.54);
    const shoulder = towel ? 0 : Math.min(0.22, 12 / p.h) * t ** 5 * Math.abs(u) ** 1.35;
    const x = pos.getX(i) * (towel ? 0.97 : 1 - 0.12 * Math.sin(Math.PI * t) - 0.05 * t);
    const y = pos.getY(i) - shoulder * p.h * 0.01 + 0.009 * (1 - t) * (1 + fold);
    const z = pos.getZ(i) * (0.69 - 0.19 * Math.abs(u) ** 10) + fold * (towel ? 0.009 : 0.0022 * thickness);
    pos.setXYZ(i, x, y, z);
    uv.setXY(i, Math.abs(g.getAttribute('normal').getX(i)) > 0.5 ? z : x, y);
  }
  g.clearGroups();
  g.computeVertexNormals();
  if (sideways) g.rotateY(Math.PI / 2);
  return place(g, p);
}

// A continuous pleated panel under a curtain rail. Both faces are needed
// when looking in from the patio or standing between the window and curtain.
export function curtain(fine: boolean) {
  const g = new THREE.BoxGeometry(1.48, 2.43, 0.004, fine ? 160 : 72, fine ? 22 : 9, 1);
  const pos = g.getAttribute('position'),
    uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      y = pos.getY(i),
      t = y / 2.43 + 0.5;
    const wave = (x / 1.48 + 0.5) * Math.PI * 18 + 0.29 * Math.sin(7 * x + y * 1.6) + 0.13 * Math.sin(15 * x - y * 3);
    const roll = Math.cos(wave) * 0.038 + 0.006 * Math.sin(2 * wave + 0.2);
    const rise = (1 - t) ** 10 * (0.01 + 0.009 * Math.sin(12 * x) + roll * 0.21);
    const z = pos.getZ(i) + roll - 0.007 * t + 0.006 * Math.cos(21 * x - 2 * y) * (1 - t);
    pos.setXYZ(i, x, y + rise + 1.235, z);
    uv.setXY(i, x * 1.38, y);
  }
  g.clearGroups();
  g.computeVertexNormals();
  return g;
}
