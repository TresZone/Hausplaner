import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../model/types';
import { offsetPolygon, polygonArea, signedArea } from '../utils/geometry';
import { noiseCode } from './fire';
import { CM } from './meshBuilder';
import { waterGeometry } from './water';

/**
 * A drawn water area as it would be built: a natural outline becomes a garden pond with a rounded shore,
 * a gravel bank, boulders, reeds and water lilies; an outline with right angles only becomes a pool with a
 * stone edge. The water itself lies level, also in a sloping garden: there the bank rises on the lower side.
 */

/** Above this difference of the ground along the shore (cm) the water follows the slope: no bank is that high. */
const MOST_BANK = 60;
/** Where the bank is highest, inwards from the outline (cm), and how far it reaches under the water. */
const CREST = 7;
const BANK_INNER = 27;
/** Width of the stone edge of a pool (cm). */
const POOL_EDGE = 26;
/** Smallest pond with reeds and water lilies (m²). */
const PLANTED_FROM = 3;

/** Repeatable "random" numbers from 0 to 1: a pond looks the same each time it is built. */
function dice(seed: number): () => number {
  let state = Math.floor(Math.abs(seed)) % 2147483647 || 1;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

/** Only right angles (also turned in the plan): somebody drew a pool, not a pond. */
export function isPool(polygon: readonly Vec2[]): boolean {
  return polygon.every((b, i) => {
    const a = polygon[(i + polygon.length - 1) % polygon.length]!, c = polygon[(i + 1) % polygon.length]!;
    const u = { x: b.x - a.x, y: b.y - a.y }, v = { x: c.x - b.x, y: c.y - b.y };
    const size = Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y);
    if (size < 1) return true;
    const straight = Math.abs(u.x * v.y - u.y * v.x) / size, square = Math.abs(u.x * v.x + u.y * v.y) / size;
    return straight < 0.05 || square < 0.05;
  });
}

/** Rounds the corners off (they are cut again and again), so the shore stays inside the drawn outline. */
export function softShore(polygon: readonly Vec2[]): Vec2[] {
  let ring = [...polygon];
  for (let round = 0; round < 3 && ring.length < 400; round++) {
    ring = ring.flatMap((a, i) => {
      const b = ring[(i + 1) % ring.length]!;
      const cut = round === 0 ? 0.28 : 0.25;
      return [
        { x: a.x + (b.x - a.x) * cut, y: a.y + (b.y - a.y) * cut },
        { x: b.x + (a.x - b.x) * cut, y: b.y + (a.y - b.y) * cut },
      ];
    });
  }
  return ring;
}

/** Points along the closed outline in even steps, with the direction out of the area. */
function along(ring: readonly Vec2[], step: number): { p: Vec2; out: Vec2 }[] {
  const result: { p: Vec2; out: Vec2 }[] = [];
  const turn = signedArea(ring) > 0 ? 1 : -1;
  let left = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 1e-6) return;
    const u = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    for (; left < length; left += step) result.push({ p: { x: a.x + u.x * left, y: a.y + u.y * left }, out: { x: u.y * turn, y: -u.x * turn } });
    left -= length;
  });
  return result;
}

export interface Pond {
  readonly water: THREE.BufferGeometry;
  /** Gravel, boulders, plants: all of the shore in one mesh with its colours in the corners. */
  readonly shore: THREE.BufferGeometry;
}

class Shore {
  private readonly pieces: THREE.BufferGeometry[] = [];
  private readonly tint = new THREE.Color();

  /** `gravel`: loose pebbles instead of one smooth piece. */
  add(source: THREE.BufferGeometry, color: (x: number, y: number, z: number) => string | THREE.Color, gravel = 0): void {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) source.dispose();
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal') geometry.deleteAttribute(name);
    const position = geometry.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) this.tint.set(color(position.getX(i), position.getY(i), position.getZ(i))).toArray(colors, i * 3);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('gravel', new THREE.BufferAttribute(new Float32Array(position.count).fill(gravel), 1));
    this.pieces.push(geometry);
  }

  merge(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.pieces);
    for (const piece of this.pieces) piece.dispose();
    return merged;
  }
}

/** Closed bands between rings of points (metres), smooth from ring to ring. */
function bands(rings: readonly (readonly THREE.Vector3[])[]): THREE.BufferGeometry {
  const count = rings[0]!.length;
  const position = rings.flatMap((ring) => ring.flatMap((p) => p.toArray()));
  const index: number[] = [];
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count, a = r * count + i, b = r * count + j, c = a + count, d = b + count;
      index.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Whichever way the outline was drawn: the bank faces up
  const normal = geometry.getAttribute('normal');
  let up = 0;
  for (let i = 0; i < normal.count; i++) up += normal.getY(i);
  if (up < 0) {
    geometry.setIndex(index.map((_, i) => index[i - (i % 3) + (2 - (i % 3))]!));
    geometry.computeVertexNormals();
  }
  return geometry;
}

/** `ground`: height of the ground at a plan point (cm); `lift`: how far above it the water may lie at least (cm). */
export function buildPond(polygon: readonly Vec2[], ground: (p: Vec2) => number, lift: number): Pond {
  const pool = isPool(polygon);
  const outline = pool ? [...polygon] : softShore(polygon);
  const heights = outline.map(ground);
  const highest = Math.max(...heights), lowest = Math.min(...heights);
  const level = highest - lowest <= MOST_BANK ? () => highest + lift : (p: Vec2) => ground(p) + lift;
  return pool ? buildPool(outline, ground, level) : buildGardenPond(outline, ground, level);
}

const at = (p: Vec2, height: number) => new THREE.Vector3(p.x * CM, height * CM, p.y * CM);
const move = (p: Vec2, out: Vec2, by: number): Vec2 => ({ x: p.x + out.x * by, y: p.y + out.y * by });

function buildPool(outline: readonly Vec2[], ground: (p: Vec2) => number, level: (p: Vec2) => number): Pond {
  const inner = offsetPolygon(outline, -POOL_EDGE);
  const shore = new Shore();
  const top = 4.5;
  shore.add(bands([
    outline.map((p) => at(p, Math.min(ground(p), level(p)) - 4)),
    outline.map((p) => at(p, level(p) + top)),
  ]).toNonIndexed(), () => '#b9b3a6');
  shore.add(bands([outline.map((p) => at(p, level(p) + top)), inner.map((p) => at(p, level(p) + top))]), () => '#cfc9bc');
  shore.add(bands([inner.map((p) => at(p, level(p) + top)), inner.map((p) => at(p, level(p) - 1))]), () => '#a9c3c9');
  return { water: waterGeometry(inner, true, level), shore: shore.merge() };
}

function buildGardenPond(outline: readonly Vec2[], ground: (p: Vec2) => number, level: (p: Vec2) => number): Pond {
  const first = outline[0]!;
  const random = dice(first.x * 31 + first.y * 17 + outline.length * 101);
  const shore = new Shore();
  const steps = along(outline, 14);
  const wave = steps.map((_, i) => {
    const a = (i / steps.length) * 2 * Math.PI;
    return 0.5 + 0.28 * Math.sin(a * 5 + 1.3) + 0.22 * Math.sin(a * 11 + 0.4);
  });

  // The bank: from the lawn over its crest and down under the water, wider here and narrower there
  const ring = (point: (step: { p: Vec2; out: Vec2 }, i: number) => THREE.Vector3) => steps.map(point);
  const crest = (i: number) => 2 + 1.8 * wave[i]!;
  const bank = bands([
    ring(({ p, out }) => {
      const rise = Math.max(0, level(p) - ground(p));
      const foot = move(p, out, 1 + rise * 1.5);
      return at(foot, ground(foot) - 3);
    }),
    ring(({ p, out }, i) => at(move(p, out, -3), level(p) + crest(i) * 0.7)),
    ring(({ p, out }, i) => at(move(p, out, -CREST), level(p) + crest(i))),
    ring(({ p, out }, i) => at(move(p, out, -CREST - (BANK_INNER - CREST) * (0.35 + 0.35 * wave[i]!)), level(p) + 0.5)),
    ring(({ p, out }, i) => at(move(p, out, -CREST - (BANK_INNER - CREST) * (0.65 + 0.6 * wave[i]!)), level(p) - 4)),
  ]);
  const dry = new THREE.Color('#a39c8f'), wet = new THREE.Color('#5a5347'), mixed = new THREE.Color();
  shore.add(bank, (x, y, z) => {
    const above = y / CM - level({ x: x / CM, y: z / CM });
    return mixed.copy(wet).lerp(dry, THREE.MathUtils.smoothstep(above, 0.2, 2.6));
  }, 1);

  boulders(shore, steps, level, random);
  if (polygonArea(outline) / 10_000 >= PLANTED_FROM) {
    reeds(shore, steps, level, random);
    lilies(shore, outline, level, random);
  }
  return { water: waterGeometry(offsetPolygon(outline, -CREST), false, level), shore: shore.merge() };
}

function boulders(shore: Shore, steps: readonly { p: Vec2; out: Vec2 }[], level: (p: Vec2) => number, random: () => number): void {
  const greys = ['#8b8880', '#77746c', '#9a958a', '#6d6d6a', '#8f8474'];
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), euler = new THREE.Euler();
  for (let i = 0; i < steps.length; ) {
    const { p, out } = steps[i]!;
    // Mostly pebbles, now and then a boulder
    const pick = random();
    const size = pick > 0.86 ? 15 + 9 * random() : pick > 0.45 ? 8 + 5 * random() : 4 + 3 * random();
    const place = move(p, out, -CREST - 3 + (random() - 0.5) * 18);
    const stone = new THREE.IcosahedronGeometry(1, size > 8 ? 2 : 1);
    const position = stone.getAttribute('position');
    const a = random() * 6, b = random() * 6;
    for (let k = 0; k < position.count; k++) {
      const x = position.getX(k), y = position.getY(k), z = position.getZ(k);
      const bump = 1 + 0.15 * Math.sin(x * 2.7 + a) * Math.cos(z * 3.1 + b) + 0.11 * Math.sin(y * 4.3 + a + x * 2) + 0.05 * Math.sin(x * 9 + z * 7 + b);
      position.setXYZ(k, x * bump, y * bump, z * bump);
    }
    euler.set((random() - 0.5) * 0.5, random() * 6.3, (random() - 0.5) * 0.5);
    matrix.compose(at(place, level(place) + size * 0.16), turn.setFromEuler(euler), new THREE.Vector3(size, size * 0.62, size * (0.7 + 0.25 * random())).multiplyScalar(CM));
    stone.applyMatrix4(matrix);
    // Between the round shape and its single faces: worn, but still broken stone
    stone.computeVertexNormals();
    const smooth = stone.getAttribute('normal');
    const middle = at(place, level(place) + size * 0.16), n = new THREE.Vector3(), face = new THREE.Vector3();
    for (let k = 0; k < position.count; k++) {
      n.fromBufferAttribute(position, k).sub(middle).normalize().add(face.fromBufferAttribute(smooth, k).multiplyScalar(1.1)).normalize().toArray(smooth.array, k * 3);
    }
    const color = greys[Math.floor(random() * greys.length)]!;
    const damp = new THREE.Color(color).multiplyScalar(0.5), tint = new THREE.Color();
    const waterline = level(place);
    shore.add(stone, (_x, y) => tint.copy(damp).lerp(new THREE.Color(color), THREE.MathUtils.smoothstep(y / CM - waterline, 0.6, 3)));
    i += Math.round((size * (0.7 + 0.8 * random())) / 14 + (random() > 0.88 ? 2 : 0)) || (random() > 0.45 ? 1 : 0);
  }
}

/** Clumps of reeds in the shallow water, with a few cattails. */
function reeds(shore: Shore, steps: readonly { p: Vec2; out: Vec2 }[], level: (p: Vec2) => number, random: () => number): void {
  const clumps = Math.min(7, 3 + Math.floor(steps.length / 40));
  const greens = ['#5d7a35', '#6f8a3d', '#4c6a2f', '#87924a'];
  for (let c = 0; c < clumps; c++) {
    // Close together on one side, as they grow
    const { p, out } = steps[Math.floor(((0.05 + 0.44 * (c / clumps) + 0.05 * random()) % 1) * steps.length)]!;
    const root = move(p, out, -24 - 10 * random());
    const blades = 15 + Math.floor(random() * 8);
    for (let i = 0; i < blades; i++) {
      const away = random() * 14, a = random() * 6.3, lean = random() * 6.3;
      const foot = { x: root.x + Math.cos(a) * away, y: root.y + Math.sin(a) * away };
      const tall = 55 + 60 * random(), bend = 6 + 24 * random(), half = 0.55 + 0.4 * random();
      const across = { x: -Math.sin(lean), y: Math.cos(lean) };
      const points: number[] = [];
      const base = level(foot) - 3;
      const rows = 4;
      const corner = (row: number, side: number) => {
        const t = row / rows, w = half * (1 - t ** 2.2) * side;
        return at({ x: foot.x + Math.cos(lean) * bend * t * t + across.x * w, y: foot.y + Math.sin(lean) * bend * t * t + across.y * w }, base + tall * t).toArray();
      };
      for (let row = 0; row < rows; row++) {
        const [l0, r0, l1, r1] = [corner(row, -1), corner(row, 1), corner(row + 1, -1), corner(row + 1, 1)];
        points.push(...l0, ...r0, ...r1);
        if (row < rows - 1) points.push(...l0, ...r1, ...l1);
      }
      const blade = new THREE.BufferGeometry();
      blade.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      // Lit like the lawn from above: thin blades with their own directions would sparkle
      const normal = new Float32Array(points.length);
      for (let k = 0; k < normal.length; k += 3) normal.set([Math.cos(lean) * 0.5, 0.86, Math.sin(lean) * 0.5], k);
      blade.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      const color = new THREE.Color(greens[Math.floor(random() * greens.length)]!), tint = new THREE.Color();
      shore.add(blade, (_x, y) => tint.copy(color).multiplyScalar(0.45 + 0.75 * THREE.MathUtils.clamp((y / CM - base) / tall, 0, 1)));
    }
    for (let i = 0; i < 2; i++) {
      const foot = { x: root.x + (random() - 0.5) * 14, y: root.y + (random() - 0.5) * 14 }, tall = 85 + 30 * random();
      const stalk = new THREE.CylinderGeometry(0.35 * CM, 0.45 * CM, tall * CM, 5, 1, true).translate(foot.x * CM, (level(foot) + tall / 2 - 3) * CM, foot.y * CM);
      shore.add(stalk, () => '#6f7d3c');
      const head = new THREE.CapsuleGeometry(1.25 * CM, 9 * CM, 3, 8).translate(foot.x * CM, (level(foot) + tall - 2) * CM, foot.y * CM);
      shore.add(head, () => '#5a3a22');
    }
  }
}

/** Two groups of lily pads on the water, one of them in flower. */
function lilies(shore: Shore, outline: readonly Vec2[], level: (p: Vec2) => number, random: () => number): void {
  const inner = along(offsetPolygon(outline, -62), 20);
  if (inner.length < 8) return;
  for (const share of [0.62, 0.86]) {
    const { p } = inner[Math.floor(share * inner.length) % inner.length]!;
    const placed: { p: Vec2; r: number }[] = [];
    for (let tries = 0; tries < 40 && placed.length < 7; tries++) {
      const r = 7 + 6 * random(), a = random() * 6.3, away = random() * 42;
      const middle = { x: p.x + Math.cos(a) * away, y: p.y + Math.sin(a) * away };
      if (placed.some((other) => Math.hypot(other.p.x - middle.x, other.p.y - middle.y) < (other.r + r) * 0.95)) continue;
      placed.push({ p: middle, r });
      const pad = new THREE.CircleGeometry(r * CM, 20, 0.2, Math.PI * 2 - 0.45).rotateX(-Math.PI / 2).rotateY(random() * 6.3);
      pad.translate(middle.x * CM, (level(middle) + 0.7) * CM, middle.y * CM);
      const green = new THREE.Color(['#4f7a34', '#5e8a3a', '#6b7f35'][Math.floor(random() * 3)]!), tint = new THREE.Color();
      shore.add(pad, (x, _y, z) => tint.copy(green).multiplyScalar(0.72 + 0.4 * Math.min(1, Math.hypot(x / CM - middle.x, z / CM - middle.y) / r)));
    }
    const host = placed[1];
    if (!host || share < 0.8) continue;
    // A flower: three rings of petals, each a little steeper
    for (let ring = 0; ring < 3; ring++) {
      for (let i = 0; i < 8; i++) {
        const petal = new THREE.SphereGeometry(1, 6, 5).scale(1.1 * CM, 0.35 * CM, 3.1 * CM).translate(0, 0, 2.6 * CM);
        petal.rotateX(-(0.35 + ring * 0.42)).rotateY((i / 8) * 2 * Math.PI + ring * 0.4);
        petal.translate(host.p.x * CM, (level(host.p) + 1.4) * CM, host.p.y * CM);
        shore.add(petal, () => (ring === 2 ? '#f3c9d4' : '#f7eef0'));
      }
    }
    shore.add(new THREE.SphereGeometry(1.3 * CM, 8, 6).translate(host.p.x * CM, (level(host.p) + 3) * CM, host.p.y * CM), () => '#e8b63a');
  }
}

/** Round pebbles of slightly different colours with dark gaps between them. */
const pebbleCode = /* glsl */ `
vec3 pebbles(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  float near_ = 9., next = 9., pick = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(float(x), float(y));
    float h = hash21(cell + o);
    vec2 d = o + vec2(h, fract(h * 57.3)) * .8 + .1 - f;
    float r = dot(d, d);
    if (r < near_) { next = near_; near_ = r; pick = fract(h * 91.7); }
    else next = min(next, r);
  }
  float gap = smoothstep(.02, .3, sqrt(next) - sqrt(near_));
  return mix(vec3(.38), mix(vec3(.8, .78, .76), vec3(1.3, 1.24, 1.14), pick), gap) * (1.12 - .35 * near_);
}
`;

/** Gravel, stones and leaves: plain colours from the mesh with a fine natural grain. */
export function shoreMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.88, vertexColors: true, side: THREE.DoubleSide });
  material.name = 'shore';
  material.userData.outdoor = true;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float gravel;\nvarying float shoreGravel;\nvarying vec3 shoreAt;\n' + shader.vertexShader.replace(
      '#include <project_vertex>', '#include <project_vertex>\nshoreAt = (modelMatrix * vec4(transformed, 1.)).xyz;\nshoreGravel = gravel;');
    shader.fragmentShader = `varying vec3 shoreAt;\nvarying float shoreGravel;\n${noiseCode}\n${pebbleCode}` + shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec2 grainAt = shoreAt.xz + shoreAt.y * vec2(.71, -.53);
      float grit = noise2(grainAt * 62.), patchy = noise2(grainAt * 17.);
      diffuseColor.rgb *= .62 + .45 * grit + .3 * patchy;
      if (shoreGravel > .5) diffuseColor.rgb *= pebbles(shoreAt.xz * 44.);`);
  };
  material.customProgramCacheKey = () => 'shore';
  return material;
}
