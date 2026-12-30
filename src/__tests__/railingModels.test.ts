import * as THREE from 'three';
import { GTAOShader } from 'three/examples/jsm/shaders/GTAOShader.js';
import { describe, expect, it } from 'vitest';
import { createPlacedObject } from '../catalog/placement';
import { findCatalogItem } from '../catalog/catalog';
import { createEmptyProject } from '../model/factory';
import { HANDRAIL_HEIGHT, stairSideRailings } from '../model/stairs';
import type { StairRailingStyle } from '../model/types';
import { createMaterials } from '../viewer3d/materials';
import { limitOccluders } from '../viewer3d/postProcessing';
import { detailedRun, joinRuns, shortened } from '../viewer3d/railingModels';
import { buildRailings, type RailingMaterials, type RailingRun, railingRuns } from '../viewer3d/railings';

const all = createMaterials();
const materials: RailingMaterials = { wood: all.railingWood, white: all.railingWhite, steel: all.railingSteel, dark: all.railing, glass: all.railingGlass };
const STYLES = ['bars', 'steel', 'rods', 'glass'] as const satisfies readonly StairRailingStyle[];
const STAIRS = ['stair-straight', 'stair-l-left', 'stair-l-right', 'stair-spiral'];

const runsOf = (id: string, style: (typeof STYLES)[number]): RailingRun[] => {
  const floor = createEmptyProject().floors[0]!;
  return railingRuns(stairSideRailings({ ...floor, objects: [{ ...createPlacedObject(findCatalogItem(id), { x: 0, y: 0 }), railing: style }] }), []);
};
const build = (runs: readonly RailingRun[], fine = true) => buildRailings(runs, materials, (run, parts) => detailedRun(run, parts, fine));
const meshes = (group: THREE.Group) => group.children as THREE.Mesh[];
const triangles = (group: THREE.Group) => meshes(group).reduce((sum, mesh) => sum + mesh.geometry.getAttribute('position').count / 3, 0);
const mesh = (group: THREE.Group, material: string) => group.getObjectByName(`stair-railing-${material}`) as THREE.Mesh;

describe('railings of the visit', () => {
  it.each(STYLES)('builds %s where the plain railing is, with the same materials', (style) => {
    for (const id of STAIRS) {
      const runs = runsOf(id, style);
      const plain = buildRailings(runs, materials), detailed = build(runs);
      expect(meshes(detailed).map((m) => m.name).sort(), id).toEqual(meshes(plain).map((m) => m.name).sort());
      const a = new THREE.Box3().setFromObject(plain), b = new THREE.Box3().setFromObject(detailed);
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(Math.abs(a.min[axis] - b.min[axis]), `${id} ${axis}`).toBeLessThan(0.06);
        expect(Math.abs(a.max[axis] - b.max[axis]), `${id} ${axis}`).toBeLessThan(0.06);
      }
    }
  });

  it('has sound geometry: numbers everywhere, unit normals, faces turned to their normals', () => {
    for (const style of STYLES) for (const id of STAIRS) for (const { geometry, name } of meshes(build(runsOf(id, style)))) {
      const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal');
      const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], n = new THREE.Vector3(), face = new THREE.Vector3();
      let wrong = 0, broken = 0;
      for (let i = 0; i < position.count; i += 3) {
        p.forEach((v, k) => v.fromBufferAttribute(position, i + k));
        new THREE.Triangle(p[0], p[1], p[2]).getNormal(face);
        let facing = 0;
        for (let k = 0; k < 3; k++) {
          n.fromBufferAttribute(normal, i + k);
          if (!(Math.abs(n.length() - 1) < 1e-3)) broken++;
          facing += n.dot(face);
        }
        if (!(facing >= -1e-6)) wrong++;
      }
      expect([style, id, name, wrong, broken]).toEqual([style, id, name, 0, 0]);
    }
  });

  it('keeps the handrail at its height above the steps', () => {
    const line = [{ x: 0, y: 0, z: 20 }, { x: 0, y: 300, z: 20 }];
    const box = new THREE.Box3().setFromObject(mesh(build([{ style: 'rods', kind: 'railing', points: line }]), 'steel'));
    expect(box.max.y * 100).toBeCloseTo(20 + HANDRAIL_HEIGHT, 1);
  });

  it('stands the first and last post on the stair, not half in front of it', () => {
    const [first, last] = shortened([{ x: 0, y: 0, z: 0 }, { x: 0, y: 100, z: 50 }], 5);
    expect([first, last]).toEqual([{ x: 0, y: 5, z: 2.5 }, { x: 0, y: 95, z: 47.5 }]);
  });

  it('fixes the brackets of a wall handrail to the wall, away from the steps', () => {
    for (const side of [-1, 1]) {
      const steps = [{ polygon: [{ x: 0, y: 0 }, { x: side * 100, y: 0 }, { x: side * 100, y: 300 }, { x: 0, y: 300 }], top: 20 }];
      const box = new THREE.Box3().setFromObject(build([{ style: 'glass', kind: 'wall', points: [{ x: side * 4, y: 0, z: 0 }, { x: side * 4, y: 300, z: 0 }], steps }]));
      const wall = side > 0 ? -box.min.x : box.max.x;
      expect(wall * 100).toBeGreaterThan(8);
      expect((side > 0 ? box.max.x : -box.min.x) * 100).toBeLessThan(8);
    }
    // At the top step the line ends right at the edge of the steps (stair with a wall on its right)
    const [run] = runsOf('stair-straight', 'glass');
    const top = run!.points[run!.points.length - 1]!;
    const beside = { ...run!, kind: 'wall' as const, points: run!.points.slice(-2) };
    const box = new THREE.Box3().setFromObject(build([beside]));
    const outside = Math.sign(top.x);
    expect((outside > 0 ? box.max.x : -box.min.x) * 100 - Math.abs(top.x)).toBeGreaterThan(8);
    expect(Math.abs(top.x) - (outside > 0 ? box.min.x : -box.max.x) * 100).toBeLessThan(4);
  });

  it('joins the edges around an opening, so a corner has one post', () => {
    const corners = [[0, 0], [200, 0], [200, 200], [0, 200]].map(([x, y]) => ({ x: x!, y: y!, z: 0 }));
    const edge = (a: number, b: number): RailingRun => ({ style: 'bars', kind: 'railing', points: [corners[a]!, corners[b]!], height: 95 });
    const joined = joinRuns([edge(0, 1), edge(2, 3), edge(2, 1)]);
    expect(joined).toHaveLength(1);
    expect(joined[0]!.points).toHaveLength(4);
    // Other styles and the sides of stairs stay apart
    expect(joinRuns([edge(0, 1), { ...edge(1, 2), style: 'glass' }])).toHaveLength(2);
    const stair = runsOf('stair-l-left', 'bars');
    expect(joinRuns(stair)).toEqual(stair);
  });

  it('stays light, more so on phones', () => {
    for (const style of STYLES) for (const id of STAIRS) {
      const runs = runsOf(id, style);
      expect(triangles(build(runs, true)), `${style} ${id}`).toBeLessThan(9000);
      expect(triangles(build(runs, false)), `${style} ${id}`).toBeLessThan(5000);
    }
  });
});

describe('ambient occlusion', () => {
  it('only counts what is close, so bars do not darken the wall far behind them', () => {
    const limited = limitOccluders(GTAOShader.fragmentShader);
    // Both directions of a sample; three.js could rename them in an update
    expect(limited.match(/smoothstep\(0\.50 \* radiusToUse, 1\.25 \* radiusToUse, length\(viewDelta\)\)/g)).toHaveLength(2);
  });
});
