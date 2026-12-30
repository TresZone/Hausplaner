import * as THREE from 'three';
import type { CatalogItem, Part } from '../catalog/types';
import type { ModelPart } from './seating';
import { CM } from './meshBuilder';

/**
 * Numerals of a house number, drawn as strokes: every character is one or more lines through points in a box of
 * width 1 and height 1.6 (x to the right, y up), given a round profile. No font file is needed.
 */

type Point = readonly [number, number];

/** Arc around (cx, cy) from angle a to b in degrees (0 = right, 90 = up). */
function arc(cx: number, cy: number, rx: number, ry: number, a: number, b: number): Point[] {
  const steps = Math.max(4, Math.ceil(Math.abs(b - a) / 15));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = ((a + ((b - a) * i) / steps) * Math.PI) / 180;
    return [cx + rx * Math.cos(angle), cy + ry * Math.sin(angle)] as const;
  });
}

const GLYPHS: Readonly<Record<string, readonly (readonly Point[])[]>> = {
  '0': [arc(0.5, 0.8, 0.5, 0.8, 90, 450)],
  '1': [[[0.12, 1.25], [0.55, 1.6], [0.55, 0]]],
  '2': [[...arc(0.5, 1.12, 0.48, 0.48, 165, -30), [0, 0], [1, 0]]],
  '3': [[...arc(0.48, 1.2, 0.42, 0.4, 150, -90), ...arc(0.48, 0.42, 0.5, 0.42, 80, -150)]],
  '4': [[[0.74, 0], [0.74, 1.6], [0, 0.45], [1, 0.45]]],
  '5': [[[0.9, 1.6], [0.2, 1.6], [0.1, 0.86], ...arc(0.48, 0.5, 0.5, 0.5, 125, -145)]],
  '6': [[[0.78, 1.6], ...arc(0.5, 0.5, 0.5, 0.5, 165, 180), ...arc(0.5, 0.5, 0.5, 0.5, 180, 525)]],
  '7': [[[0, 1.6], [1, 1.6], [0.35, 0]]],
  '8': [arc(0.5, 1.2, 0.4, 0.4, 90, 450), arc(0.5, 0.41, 0.49, 0.41, 90, 450)],
  '9': [[[0.22, 0], ...arc(0.5, 1.1, 0.5, 0.5, -15, 0), ...arc(0.5, 1.1, 0.5, 0.5, 0, 345)]],
  a: [arc(0.45, 0.47, 0.43, 0.47, 90, 450), [[0.88, 0.97], [0.88, 0]]],
  b: [[[0.1, 1.6], [0.1, 0]], arc(0.53, 0.47, 0.43, 0.47, 90, 450)],
  c: [arc(0.5, 0.47, 0.45, 0.47, 45, 315)],
  d: [arc(0.45, 0.47, 0.43, 0.47, 90, 450), [[0.88, 1.6], [0.88, 0]]],
  e: [[[0.07, 0.5], [0.93, 0.5], ...arc(0.5, 0.47, 0.43, 0.47, 5, 315)]],
  f: [[...arc(0.62, 1.28, 0.3, 0.32, 70, 180), [0.32, 0]], [[0.05, 0.95], [0.72, 0.95]]],
  '-': [[[0.15, 0.7], [0.85, 0.7]]],
  '/': [[[0.1, 0], [0.9, 1.6]]],
};

/** Radius of the strokes (cm). */
const STROKE = 1.15;

function strokes(part: Part, character: string): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const index: number[] = [];
  // Round profile, flattened towards the wall
  const around = 10;
  const width = part.w - 2 * STROKE;
  const height = part.h - 2 * STROKE;
  for (const line of GLYPHS[character] ?? GLYPHS['0']!) {
    const points = line.map(([x, y]) => ({ x: -width / 2 + x * width, z: STROKE + (y / 1.6) * height }))
      .filter((p, i, all) => i === 0 || Math.hypot(p.x - all[i - 1]!.x, p.z - all[i - 1]!.z) > 0.02);
    // Every straight piece is a tube of its own with round ends: sharp corners as in "4" and "7" stay clean
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!, b = points[i]!;
      const length = Math.hypot(b.x - a.x, b.z - a.z);
      const tx = (b.x - a.x) / length, tz = (b.z - a.z) / length;
      const rings = [[-0.9, 0.44], [-0.6, 0.8], [0, 1], [length, 1], [length + 0.6 * STROKE, 0.8], [length + 0.9 * STROKE, 0.44]] as const;
      const first = positions.length / 3;
      for (const [k, [along, size]] of rings.entries()) {
        const u = k < 2 ? along * STROKE : along;
        for (let j = 0; j < around; j++) {
          const angle = (j / around) * Math.PI * 2;
          const side = Math.cos(angle), out = Math.sin(angle);
          positions.push(
            (part.x + a.x + tx * u - tz * side * size * STROKE) * CM,
            (part.z + a.z + tz * u + tx * side * size * STROKE) * CM,
            (part.y + (out * size * part.d) / 2) * CM,
          );
          normals.push(-tz * side, tx * side, out);
        }
      }
      for (let k = 0; k + 1 < rings.length; k++) {
        for (let j = 0; j < around; j++) {
          const p = first + k * around + j, q = first + k * around + ((j + 1) % around);
          index.push(p, q, p + around, q, q + around, p + around);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  geometry.setIndex(index);
  return geometry;
}

/** The numerals of a house number (item from objectItem, its id names the text). */
export function numeralModels(item: CatalogItem): ModelPart[] {
  const text = /\|no=([^|+@]+)/.exec(item.id)?.[1] ?? '1';
  return item.parts.map((part, i) => ({ ...part, mesh: () => strokes(part, text[i] ?? '1') }));
}
