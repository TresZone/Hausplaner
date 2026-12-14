import * as THREE from 'three';
import type { Part } from '../catalog/types';

/** One deterministic crown, merged into the instanced plant template. Pointed
 * leaves have a central vein and two folded faces. No alpha sorting or textures
 * with transparent borders in stereo. */
export function foliage(p: Part, detailed: boolean): THREE.BufferGeometry {
  const count = p.w > 90 ? (detailed ? 1050 : 290) : detailed ? 135 : 56;
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  let seed = Math.floor(p.z * 731 + p.x * 157 + p.y * 123) >>> 0;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < count; i++) {
    const t = i * 2.399963,
      v = 2 * rand() - 1,
      r = Math.sqrt(1 - v * v),
      rad = 0.28 + 0.64 * Math.cbrt(rand());
    const x = (p.x + Math.cos(t) * r * p.w * 0.46 * rad) * 0.01;
    const y = (p.z + p.h * (0.5 + 0.46 * v * rad)) * 0.01;
    const z = (p.y + Math.sin(t) * r * p.d * 0.46 * rad) * 0.01;
    const l = p.w * 0.01 * (0.08 + rand() * 0.07) * (p.w > 90 ? 1 : 1.65) * (detailed ? 1 : 1.55);
    const a = t + rand() - 0.5,
      c = Math.cos(a) * l,
      s = Math.sin(a) * l,
      tip = l * (rand() - 0.36);
    const k = positions.length / 3;
    positions.push(
      x - c * 0.55,
      y - tip * 0.55,
      z - s * 0.55,
      x - s * 0.4,
      y,
      z + c * 0.4,
      x,
      y + l * 0.23,
      z,
      x + s * 0.4,
      y,
      z - c * 0.4,
      x + c * 0.81,
      y + tip * 0.81,
      z + s * 0.81,
    );
    uv.push(0, 0.1, 0.08, 0, 0.08, 0.1, 0.08, 0.2, 0.18, 0.1);
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3, k + 2, k + 1, k + 4, k + 2, k + 4, k + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Tailored cushions: continuous rounded section with a shallow welt and
 * small fabric folds along the edges. Dimensions are in metres. */
export function upholstered(w: number, h: number, d: number, back: boolean, seed: number): THREE.BufferGeometry {
  const rows = 28,
    cols = 64;
  const geo = new THREE.SphereGeometry(0.5, cols, rows);
  const pos = geo.getAttribute('position');
  const tint = new Uint8Array(pos.count * 3);
  const pow = (n: number, e: number) => Math.sign(n) * Math.abs(n) ** e;
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const theta = ((i % cols) * 2 * Math.PI) / cols;
      const phi = (j * Math.PI) / rows;
      const a = Math.sin(phi),
        b = Math.cos(phi);
      const fromSeam = Math.abs(j - rows / 2);
      const seam = fromSeam === 0 ? 0.025 : fromSeam === 1 ? -0.012 : 0;
      const radius = (j === rows ? 0 : pow(a, 0.44)) * (0.973 + seam);
      const x = -pow(Math.cos(theta), 0.27) * radius;
      const y = pow(Math.sin(theta), 0.27) * radius;
      const load = Math.exp(-4.2 * (x * x + y * y));
      const crease = 0.069 * Math.sin(13 * theta + seed + b * 2) - 0.053 * Math.cos(21 * theta + b * 3);
      const top = pow(b, 0.67) * (1 + crease * a ** 3 - (back || b < 0 ? 0 : 0.19) * load);
      const contact = 1 - 0.18 * (1 - Math.min(1, Math.abs(b) * 2.5)) - (b < 0 && !back ? 0.13 : 0);
      const yarn = 0.95 + 0.045 * Math.sin(seed + x * 5 + 0.52 * Math.cos(8 * y));
      const groove = fromSeam === 1 ? 0.67 : 1;
      const value = Math.round(255 * contact * yarn * groove);
      tint.fill(value, 3 * (j * (cols + 1) + i), 3 * (j * (cols + 1) + i) + 3);
      pos.setXYZ(j * (cols + 1) + i, w * x * 0.5, h * (back ? y : top) * 0.5, d * (back ? -top : y) * 0.5);
    }
  geo.setAttribute('color', new THREE.Uint8BufferAttribute(tint, 3, true));
  geo.computeVertexNormals();
  return geo;
}

// A broad, split leaf curved down at the tip. Construct it from its stem
// outwards to keep both the stem and the leaf attached when mirrored.
export function splitLeaf(p: Part, fine: boolean) {
  const rows = fine ? 36 : 18,
    cols = fine ? 10 : 4;
  const g = new THREE.PlaneGeometry(1, 1, cols, rows);
  const pos = g.getAttribute('position'),
    uv = g.getAttribute('uv');
  const a = Math.atan2(p.y, p.x),
    c = Math.cos(a),
    s = Math.sin(a);
  const base = Math.hypot(p.x, p.y) * 0.005;
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    for (let i = 0; i <= cols; i++) {
      const idx = j * (cols + 1) + i;
      const u = (2 * i) / cols - 1;
      const width = 0.147 * Math.sin(t * Math.PI) ** 0.62 * (1.16 - 0.37 * t);
      const slit = t > 0.15 && t < 0.84 && (j + (u > 0 ? 1 : 0)) % (fine ? 6 : 3) === 0;
      const across = width * u * (slit ? 0.42 : 1);
      const r = base + 0.314 * t + 0.023 * Math.abs(u) * Math.sin(2 * Math.PI * t);
      const y = (p.z + 12) * 0.01 + 0.095 * Math.sin(Math.PI * t) + 0.06 * t - 0.042 * Math.abs(u) + 0.016 * u * Math.sin(9 * t + a);
      pos.setXYZ(idx, c * r - s * across, y, s * r + c * across);
      uv.setXY(idx, across, t * 0.35);
    }
  }
  g.computeVertexNormals();
  return g;
}
