import * as THREE from 'three';
import { TERRACE_FRAME_DEPTH } from '../catalog/doors';
import type { Opening } from '../model/types';
import { doorUVs } from './doors';
import { CM } from './meshBuilder';
import { loft } from './profiles';

type Section = readonly [inset: number, depth: number];
type Geometry = THREE.BufferGeometry;

/** Sweep the section around the opening with mitred corners. Separate
 * vertices per face keep the highlights sharp on the bevels. Local +Z
 * points into the room, dimensions in cm until the final placement. */
function profile(w: number, h: number, section: Section[], outside = false) {
  const pos: number[] = [], idx: number[] = [];
  const corner = (i: number, [inset, depth]: Section) => {
    pos.push((i === 0 || i === 3 ? -1 : 1) * (w / 2 - inset), (i < 2 ? -1 : 1) * (h / 2 - inset), depth);
  };
  for (let k = 1; k < section.length; k++) {
    for (let i = 0; i < 4; i++) {
      const start = pos.length / 3, j = (i + 1) % 4;
      corner(i, section[k - 1]!);
      corner(j, section[k - 1]!);
      corner(j, section[k]!);
      corner(i, section[k]!);
      idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return outside ? geo.rotateY(Math.PI) : geo;
}

// Downward lever with a rounded end, a slight palm swell and a radiused
// elbow returning into the spindle. Loft works in cm and returns metres.
function lever() {
  // vertical centre, projection, half-width, half-thickness, bend in degrees
  const spine = [
    [-12.7, 5.7, 0, 0, 0], [-12.63, 5.7, .69, .62, 0], [-12.37, 5.7, .94, .82, 0],
    [-11.7, 5.68, 1, .87, 0], [-7.2, 5.51, 1.04, .94, 0], [-3, 5.45, .92, .95, 0],
    [-1.8, 5.45, .97, .98, 0], [-1.11, 5.31, 1, 1, 22.5], [-.53, 4.92, 1, 1, 45],
    [-.14, 4.34, 1, 1, 67.5], [0, 3.65, 1, 1, 90], [0, 2.6, .99, .99, 90],
    [0, 1.18, 1.12, 1.12, 90], [0, 1.18, 0, 0, 90],
  ] as const;
  return loft(spine.map(([y, , w, d]) => [w, d, y]), 16, .83, (x, y, z, k) => {
    const row = spine[k]!, angle = row[4] * Math.PI / 180;
    return [x, y + z * Math.sin(angle), row[1] + z * Math.cos(angle)];
  }).scale(100, 100, 100);
}

/** Closed tilt-and-turn casements. The right leaf of a double window
 * carries the handle. The passive leaf has its own seals and hinge covers. */
export function windowProfiles(o: Opening, wallDepth: number, toWorld: THREE.Matrix4, external: boolean) {
  const inside: Geometry[] = [], outside: Geometry[] = [], seals: Geometry[] = [], fittings: Geometry[] = [];
  const w = o.width, h = o.height;
  const depth = Math.min(TERRACE_FRAME_DEPTH, wallDepth) / 2;
  const f = Math.min(1, w / 36, h / 36);
  const border = 4.35 * f, sash = 6.45 * f, gap = .42 * f, face = depth + 1.72 * f;
  const count = w > 110 ? 2 : 1;
  const sw = (w - 2 * border - gap * (count + 1)) / count, sh = h - 2 * (border + gap);
  const place = (g: Geometry, x = 0, y = 0, z = 0) => {
    g.translate(x, y, z).scale(CM, CM, CM);
    return doorUVs(g).applyMatrix4(toWorld);
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const pin = (r: number, length: number) => new THREE.CylinderGeometry(r, r, length, 12);

  for (const outer of [false, true]) {
    const group = outer ? outside : inside;
    const lip = outer ? depth * .81 : face;
    group.push(place(profile(w, h, [
      [0, 0], [0, depth - .18], [.18 * f, depth], [border - .24 * f, depth],
      [border, depth - .28], [border, 0],
    ], outer)));
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * (sw + gap);
      // Sloped glazing bead, a narrow rebate and a bevel on the sash.
      const bead = sash - 1.65 * f;
      group.push(place(profile(sw, sh, [
        [0, 0], [0, lip - .34], [.32 * f, lip], [bead - .16 * f, lip],
        [bead, lip - .18], [bead + .13 * f, lip - .13], [sash, 1.48], [sash, 0],
      ], outer), x));
      seals.push(place(profile(sw, sh, [
        [sash - .05 * f, 1.34], [sash + .31 * f, 1.29], [sash + .58 * f, .86], [sash + .58 * f, .38],
      ], outer), x));
    }
  }

  // Gaps between moving leaves and frame have a recessed rubber backing.
  const rebate = border - .10 * f;
  seals.push(place(profile(w - 2 * rebate, h - 2 * rebate, [
    [0, depth * .65], [gap + .2 * f, depth * .65], [gap + .2 * f, -depth * .55], [0, -depth * .55],
  ])));
  if (count === 2) seals.push(place(box(gap + .16, sh + gap * 2, depth * 1.34)));

  if (h >= 37 && w >= 28) {
    for (let i = 0; i < count; i++) {
      const x = (i === 0 ? -1 : 1) * (w / 2 - border - gap / 2);
      for (const end of [-1, 1]) {
        const y = end * (sh / 2 - 7);
        inside.push(place(box(2.2, 6.9, 1.8), x, y, depth + .81));
        inside.push(place(pin(.77, 7.8), x, y, face + .51));
        seals.push(place(pin(.793, .18), x, y + end * 1.7, face + .51));
      }
    }
    const x = count === 1 ? sw / 2 - 2.55 * f : gap / 2 + 2.55 * f;
    const y = THREE.MathUtils.clamp(112 - o.sillHeight - h / 2, Math.max(-h * .14, -sh / 2 + 15), h * .14);
    const rosette = loft([[0, 0, 0], [1.46, 3.33, 0], [1.54, 3.41, .15],
      [1.54, 3.41, .78], [1.38, 3.25, .97], [0, 0, .97]], 24, .45)
      .scale(100, 100, 100).rotateX(Math.PI / 2);
    fittings.push(place(rosette, x, y, face - .02));
    seals.push(place(pin(1.24, .32).rotateX(Math.PI / 2), x, y, face + 1.07));
    fittings.push(place(lever(), x, y, face));
  }
  if (external && o.sillHeight > 10) {
    const length = wallDepth / 2 + 4 - depth;
    outside.push(place(box(w - .3, .48, length).rotateX(-.045), 0, -h / 2 + .38, -depth - length / 2));
    outside.push(place(box(w - .3, 2, .5), 0, -h / 2 - .53 - length * .0225, -depth - length + .13));
  }
  return { inside, outside, seals, fittings };
}
