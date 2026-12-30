import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { Opening, Wall, WindowShade } from '../model/types';
import { shadeModel } from '../viewer3d/shades';

const wall = (dx: number, dy: number): Wall => ({ id: 'w', start: { x: 0, y: 0 }, end: { x: dx, y: dy }, thickness: 36, height: 260 }) as Wall;
const window = (kind: WindowShade['kind'], more: Partial<Opening> = {}): Opening =>
  ({ id: 'o', wallId: 'w', kind: 'window', offset: 150, width: 200, height: 138, sillHeight: 90, shade: { kind, closed: 100 }, ...more }) as Opening;

/** Triangles that turn their back to the side their surface faces. */
function insideOut(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const index = geometry.getIndex()!;
  const [a, b, c, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let count = 0;
  for (let i = 0; i < index.count; i += 3) {
    a.fromBufferAttribute(position, index.getX(i));
    b.fromBufferAttribute(position, index.getX(i + 1)).sub(a);
    c.fromBufferAttribute(position, index.getX(i + 2)).sub(a);
    n.fromBufferAttribute(normal, index.getX(i));
    if (b.cross(c).dot(n) < 0) count += 1;
  }
  return count;
}

describe('roller shutters and blinds in 3D', () => {
  // Built inside out, the back of a guide rail lay in the plane of the plaster beside it: both flickered through each other
  it.each([['shutter', 1], ['shutter', -1], ['raffstore', 1], ['raffstore', -1]] as const)('%s, outside %i: every surface faces outwards', (kind, outside) => {
    for (const w of [wall(300, 0), wall(-300, 0), wall(0, 300), wall(0, -300), wall(200, 200)]) {
      const model = shadeModel(w, window(kind), outside)!;
      for (const rail of model.rails) expect(insideOut(rail)).toBe(0);
      for (const closed of [100, 40, 0]) {
        model.curtain.apply(closed);
        expect(insideOut(model.moving)).toBe(0);
      }
    }
  });

  it('reaches past the corner of the house at a corner window, on the side of the corner', () => {
    for (const outside of [1, -1] as const) for (const corner of ['start', 'end'] as const) {
      const box = shadeModel(wall(300, 0), window('raffstore', { corner }), outside)!.curtain.bounds(new THREE.Box3());
      const rails = shadeModel(wall(300, 0), window('raffstore', { corner }), outside)!.rails.map((rail) => new THREE.Box3().setFromBufferAttribute(rail.getAttribute('position') as THREE.BufferAttribute));
      const all = rails[0]!.union(rails[1]!);
      expect(all.min.x < 0.5 - 0.01).toBe(corner === 'start');
      expect(all.max.x > 2.5 + 0.01).toBe(corner === 'end');
      expect(box.isEmpty()).toBe(false);
    }
  });
});
