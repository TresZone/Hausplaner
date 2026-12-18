import * as THREE from 'three';
import type { CatalogItem } from '../catalog/types';
import type { PlacedObject } from '../model/types';
import { CELLS, gardenRandom } from './gardenFoliage';
import { CM } from './meshBuilder';

const V = THREE.Vector3;
const up = new V(0, 1, 0);
const { min, max, sin, cos } = Math;

/**
 * Clipped privet and boxwood. Grow in physical metres, then undo the instance
 * scale so a long garden boundary gets extra shoots, never metre-long leaves.
 * The dark inner canopy casts a stable shadow. Bent twigs break up its outline.
 */
export function hedgeGeometry(item: CatalogItem, scale: PlacedObject['scale'], boxwood: boolean, fine: boolean) {
  const w = item.width * scale.x * CM, h = item.height * scale.z * CM, d = item.depth * scale.y * CM;
  const shrub = item.id.split(/[|+@]/)[0] === 'shrub';
  const size = min(boxwood ? .65 : 1, w * 4, h * 4, d * 4);
  const half = new V(w / 2, h / 2, d / 2);
  const radius = min((shrub ? .58 : .12) * size, (shrub ? .98 : .65) * min(half.x, half.y, half.z));
  const inner = half.clone().addScalar(-radius);
  const lower = inner.clone().negate();
  const random = gardenRandom(Math.round(723 * w + 459 * h + 329 * d));
  const normal = new V(), anchor = new V();

  // Sample the same rounded, uneven surface for the bark-side leaf layer
  // and for the base of every branch, including at the four corners.
  function sample(p: THREE.Vector3) {
    anchor.copy(p).clamp(lower, inner);
    normal.subVectors(p, anchor).normalize();
    const u = (p.x + p.z) / size, v = p.y / size;
    const growth = sin(12 * u + 2.4 * cos(6 * v)) * cos(v * 12 + p.z * 11)
      + .48 * sin(33 * u - 23 * v) + .64 * cos(5 * u + sin(v * 6));
    anchor.addScaledVector(normal, radius + size * ((shrub ? .059 : .017) * growth - .045));
    // Leafy margins meet across touching segments, even when the
    // rounded, darker interiors are slightly recessed.
    if (!shrub) anchor.x += .048 * size * (p.x / half.x) ** 9;
    anchor.y += half.y;
    // The stems meet the soil even on the slightly recessed default ground.
    if (p.y <= -half.y + 1e-5 && (!shrub || normal.y < -.90)) anchor.y = -.032;
    return .61 + .33 * (anchor.y / h) + growth * .08;
  }

  const divisions = (length: number) => min(128, Math.max(2, Math.ceil(length / .115)));
  const crown = new THREE.BoxGeometry(w, h, d, divisions(w), divisions(h), divisions(d));
  crown.clearGroups();
  const pos = crown.getAttribute('position'), normals = crown.getAttribute('normal'), tex = crown.getAttribute('uv');
  const tones = new THREE.Uint8BufferAttribute(new Uint8Array(pos.count * 3), 3, true);
  const p = new V();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const tone = sample(p) * (.78 + .22 * random());
    pos.setXYZ(i, anchor.x, anchor.y, anchor.z);
    const u = normals.getX(i) ? p.z : p.x, v = normals.getY(i) ? p.z : p.y;
    tex.setXY(i, u / size, v / size);
    normal.y += .25;
    normal.normalize();
    normals.setXYZ(i, normal.x, normal.y, normal.z);
    tones.setXYZ(i, tone, tone, tone);
  }
  crown.setAttribute('color', tones);
  crown.scale(1 / scale.x, 1 / scale.z, 1 / scale.y);

  const points: number[] = [], uv: number[] = [], directions: number[] = [], colors: number[] = [], indices: number[] = [];
  const tangent = new V(), across = new V(), growth = new V(), q = new V(), axis = new V(), n = new V();
  const area = 2 * h * (w + d) + w * d;
  // Bound the total mesh even for the longest stretches of boundary.
  const spacing = max((fine ? .087 : .104) * size, Math.sqrt(area / (fine ? 8800 : 4900)));
  // Soft limit: hard clamping flattens the ends of the leaves.
  const tuck = (v: number, limit: number) => {
    const over = Math.abs(v) - limit;
    return over <= 0 ? v : Math.sign(v) * (limit + over / (1 + over / (.064 * size)));
  };
  const face = (center: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3) => {
    const cols = min(2048, Math.ceil(x.length() / spacing)), rows = min(512, Math.ceil(y.length() / spacing));
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      p.copy(center).addScaledVector(x, (i + random()) / cols - .5).addScaledVector(y, (j + random()) / rows - .5);
      const tone = sample(p) * (.78 + .52 * random());
      const cell = Math.floor(random() * CELLS * CELLS);
      const u = cell % CELLS, v = Math.floor(cell / CELLS);
      const k = points.length / 3;
      const angle = random() * Math.PI * 2;
      tangent.crossVectors(Math.abs(normal.y) > .95 ? axis.set(0, 0, 1) : up, normal).normalize();
      across.crossVectors(normal, tangent);
      growth.copy(tangent).multiplyScalar(sin(angle)).addScaledVector(across, cos(angle));
      growth.addScaledVector(up, .57).addScaledVector(normal, .3 + random() * .8).normalize();
      axis.crossVectors(growth, normal);
      if (axis.lengthSq() < 1e-5) axis.copy(tangent);
      axis.normalize().applyAxisAngle(growth, (random() - .5) * 1.7);
      const length = (.17 + random() * .105) * size, width = (.18 + random() * .085) * size;
      const out = (.065 + random() * .057) * size;
      // Two sections change pitch along the stem. The shaded base starts a
      // little inside the canopy; the youngest leaves bend towards the sun.
      for (let step = 0; step <= 2; step++) {
        const t = step * .5, light = tone * (.42 + .83 * t);
        for (const side of [-.5, .5]) {
          q.copy(anchor).addScaledVector(growth, length * (t - .19)).addScaledVector(axis, width * side);
          q.addScaledVector(normal, out * t * (1.1 - t) - .01 * size);
          q.y += size * (.014 - .052 * t * t);
          points.push(tuck(q.x, half.x), max(-.025, tuck(q.y, h)), tuck(q.z, half.z));
          n.copy(normal).addScaledVector(up, .35).addScaledVector(axis, .72 * side).addScaledVector(growth, t - .5).normalize();
          directions.push(n.x, n.y, n.z);
          colors.push(min(255, 253 * light), min(255, 255 * light), min(255, 241 * light));
          uv.push((u + .5 + side * .99) / CELLS, (v + .006 + t * .988) / CELLS);
        }
      }
      indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3, k + 2, k + 3, k + 4, k + 4, k + 3, k + 5);
    }
  };
  const X = new V(w, 0, 0), Y = new V(0, h, 0), Z = new V(0, 0, d);
  for (const sign of [-.5, .5]) {
    face(Z.clone().multiplyScalar(sign), X, Y);
    face(X.clone().multiplyScalar(sign), Z, Y);
  }
  face(Y.clone().multiplyScalar(.5), X, Z);
  if (shrub) face(Y.clone().multiplyScalar(-.5), X, Z);
  const spray = new THREE.BufferGeometry();
  spray.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  spray.setAttribute('normal', new THREE.Float32BufferAttribute(directions, 3));
  spray.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  spray.setAttribute('color', new THREE.Uint8BufferAttribute(colors, 3, true));
  spray.setIndex(indices);
  spray.scale(1 / scale.x, 1 / scale.z, 1 / scale.y);
  return { crown, spray };
}
