import { windowPanes } from '../catalog/windows';
import { WindowLeaf, sashId } from './windowMotion';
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

/** Common surround with a permanent mullion only between two separate fields.
 * A fixed field is glazed directly into the frame, without a second sash. */
export function windowProfiles(o: Opening, wallDepth: number, toWorld: THREE.Matrix4, external: boolean, elevation: number,
  /** Corner windows: the side (local x) where the outer sill goes on round the corner. */ corner: -1 | 0 | 1 = 0) {
  const inside: Geometry[] = [], outside: Geometry[] = [], seals: Geometry[] = [], fittings: Geometry[] = [];
  const glass: Geometry[] = [], leaves: WindowLeaf[] = [];
  const w = o.width, h = o.height;
  const depth = Math.min(TERRACE_FRAME_DEPTH, wallDepth) / 2;
  const f = Math.min(1, w / 36, h / 36);
  const border = 4.35 * f, gap = .42 * f, face = depth + 1.72 * f;
  const panes = windowPanes(o);
  const post = panes.length === 2 ? 3.6 * f : 0;
  const field = (w - 2 * border - post) / panes.length;
  const place = (g: Geometry, x = 0, y = 0, z = 0) => {
    g.translate(x, y, z).scale(CM, CM, CM);
    return doorUVs(g).applyMatrix4(toWorld);
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const pin = (r: number, length: number) => new THREE.CylinderGeometry(r, r, length, 12);

  for (const outer of [false, true]) {
    const group = outer ? outside : inside;
    group.push(place(profile(w, h, [
      [0, 0], [0, depth - .18], [.18 * f, depth], [border - .24 * f, depth],
      [border, depth - .28], [border, 0],
    ], outer)));
    if (post) group.push(place(box(post, h - 2 * border, depth), 0, 0, (outer ? -1 : 1) * depth / 2));
  }
  for (const { side, opens } of panes) {
    const sign = side === 'right' ? 1 : -1;
    const cx = side === 'single' ? 0 : sign * (post + field) / 2;
    const sw = field - (opens ? gap * 2 : 0), sh = h - 2 * border - (opens ? gap * 2 : 0);
    const sash = (opens ? 6.45 : 1.85) * f;
    const x = cx - sign * (sw / 2 - 2.55 * f);
    const y = THREE.MathUtils.clamp(112 - o.sillHeight - h / 2, Math.max(-h * .14, -sh / 2 + 15 * f), h * .14);
    const leaf = new WindowLeaf(opens ? sashId(o.id, side) : null, side, toWorld, elevation,
      cx, sw, sh, face + .51 * f, x, y);
    leaves.push(leaf);
    glass.push(leaf.part(place(box(sw - 2 * sash, sh - 2 * sash, 1), cx)));
    for (const outer of [false, true]) {
      const group = outer ? outside : inside;
      const lip = outer ? depth * .81 : face;
      const bead = sash - 1.65 * f;
      group.push(leaf.part(place(profile(sw, sh, opens ? [
        [0, 0], [0, lip - .34], [.32 * f, lip], [bead - .16 * f, lip],
        [bead, lip - .18], [bead + .13 * f, lip - .13], [sash, 1.48], [sash, 0],
      ] : [[0, 0], [0, depth - .32], [sash, 1.48], [sash, 0]], outer), cx)));
      seals.push(leaf.part(place(profile(sw, sh, [
        [sash - .05 * f, 1.34], [sash + .31 * f, 1.29], [sash + .58 * f, .86], [sash + .58 * f, .38],
      ], outer), cx)));
    }
    if (!opens) continue;
    // The gasket on the reveal and hinge pins remain on the stationary frame.
    seals.push(place(profile(field, h - 2 * border, [
      [0, depth * .65], [gap, depth * .65], [gap, -depth * .55], [0, -depth * .55],
    ]), cx));
    const hinge = cx + sign * (sw + gap) / 2;
    for (const end of [-1, 1]) {
      const height = end * (sh / 2 - 7 * f);
      inside.push(place(box(1.7 * f, 6.9 * f, 1.8 * f), hinge + sign * .72 * f, height, depth + .81 * f));
      inside.push(place(pin(.77 * f, 7.8 * f), hinge, height, face + .51 * f));
      seals.push(place(pin(.793 * f, .18 * f), hinge, height + end * 1.7 * f, face + .51 * f));
    }
    const rosette = loft([[0, 0, 0], [1.46, 3.33, 0], [1.54, 3.41, .15],
      [1.54, 3.41, .78], [1.38, 3.25, .97], [0, 0, .97]], 24, .45)
      .scale(100 * f, 100 * f, 100 * f).rotateX(Math.PI / 2);
    fittings.push(leaf.part(place(rosette, x, y, face - .02)));
    seals.push(leaf.part(place(pin(1.24 * f, .32 * f).rotateX(Math.PI / 2), x, y, face + 1.07 * f)));
    fittings.push(leaf.part(place(lever().scale(f, f, f), x, y, face), true));
  }
  if (external && o.sillHeight > 10) {
    const length = wallDepth / 2 + 4 - depth;
    const more = corner ? depth + length : 0, mid = corner * more / 2;
    outside.push(place(box(w - .3 + more, .48, length).rotateX(-.045), mid, -h / 2 + .38, -depth - length / 2));
    outside.push(place(box(w - .3 + more, 2, .5), mid, -h / 2 - .53 - length * .0225, -depth - length + .13));
  }
  return { inside, outside, seals, fittings, glass, leaves };
}
