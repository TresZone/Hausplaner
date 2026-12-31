import { BoxGeometry, Mesh, MeshStandardMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, createOpening, createWall } from '../model/factory';
import { createSampleProject } from '../model/sampleProject';
import { bakeLight, RoomLight } from '../viewer3d/roomLight';

type Field = ReturnType<typeof bakeLight>;

// Reproduce the four texels that contribute to a linear-filtered GPU lookup.
function sample(field: Field, x: number, z: number, channel = 3) {
  const size = Math.sqrt(field.pixels.length / 4);
  const u = (x / 100 - field.area.x) * field.area.z * size - .5;
  const v = (z / 100 - field.area.y) * field.area.w * size - .5;
  const i = Math.floor(u), j = Math.floor(v);
  const at = (col: number, row: number) => field.pixels[4 * (row * size + col) + channel]!;
  const line = (row: number) => at(i, row) * (1 - (u - i)) + at(i + 1, row) * (u - i);
  return line(j) * (1 - (v - j)) + line(j + 1) * (v - j);
}

describe('filtered room light at floor, wall and ceiling junctions', () => {
  it.each([96, 128, 192])('keeps the sample landing and its thresholds indoors at grid size %i', size => {
    const floor = createSampleProject().floors.at(-1)!;
    const field = bakeLight(floor, size);
    const hall = floor.rooms.find(room => room.name === 'Flur')!;
    let coverage = Infinity;
    for (const [j, a] of hall.polygon.entries()) {
      const b = hall.polygon[(j + 1) % hall.polygon.length]!;
      for (let k = 0; k <= 120; k++) {
        coverage = Math.min(coverage, sample(field, a.x + (b.x - a.x) * k / 120, a.y + (b.y - a.y) * k / 120));
      }
    }
    // The alpha treated as fully indoors in the shader starts at .47.
    expect(coverage).toBeGreaterThan(255 * .47);
    expect(sample(field, 500, 420)).toBeGreaterThan(255 * .47); // bathroom
    expect(sample(field, 1100, 535)).toBeGreaterThan(255 * .47); // child's bedroom
    expect(sample(field, 380, 900)).toBeGreaterThan(255 * .47); // study
    expect(sample(field, 500, 1010)).toBeLessThan(255 * .08); // outside the facade
  });

  it.each([0, .61])('bridges only a real doorway in a thick partition at angle %f', angle => {
    const point = (x: number, y: number) => ({
      x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle),
    });
    const room = (id: string, a: number, b: number) => ({
      id, name: id, polygon: [point(a, 0), point(b, 0), point(b, 400), point(a, 400)],
    });
    const wall = createWall(point(0, 0), point(0, 400), { thickness: 48 });
    const windowWall = createWall(point(-380, 0), point(-380, 400));
    const floor = {
      ...createEmptyProject().floors[0]!, rooms: [room('day', -380, -24), room('dark', 24, 380)],
      walls: [wall, windowWall], openings: [createOpening('door', wall.id, 200), createOpening('window', windowWall.id, 200)],
    };
    const field = bakeLight(floor, 96);
    const at = (x: number, y: number, channel = 3) => {
      const p = point(x, y);
      return sample(field, p.x, p.y, channel);
    };
    for (let x = -24; x <= 24; x++) expect(at(x, 200)).toBeGreaterThan(255 * .47);
    expect(at(0, 70)).toBe(0);
    expect(at(-35, 200, 0)).toBeGreaterThan(at(0, 200, 0));
    expect(at(0, 200, 0)).toBeGreaterThan(0);
    expect(at(35, 200, 0)).toBe(0);
  });

  // Where the shader reads the field for a wall (hpInFront in roomLight.ts)
  const reach = (field: Field, nx: number, nz: number) => {
    const size = Math.sqrt(field.pixels.length / 4);
    const cells = Math.abs(nx) / (field.area.z * size) + Math.abs(nz) / (field.area.w * size);
    return 100 * Math.min(.5, Math.max(.105, cells / Math.hypot(nx, nz)));
  };

  it.each([96, 128, 192])('keeps the light of the rooms behind out of the living room wall at grid size %i', size => {
    const floor = createSampleProject().floors.find(entry => entry.rooms.some(room => room.name === 'Diele'))!;
    const field = bakeLight(floor, size);
    // Living room side of the wall to pantry, guest WC and hallway: 17.5 cm thick, its middle at x = 700
    const face = 708.75;
    const daylight = (z: number, ahead: number) => sample(field, face + ahead, z, 0);
    let step = 0;
    for (let z = 190; z < 640; z += 2) {
      const lit = daylight(z, reach(field, 1, 0));
      step = Math.max(step, Math.abs(lit - daylight(z + 2, reach(field, 1, 0))));
      // As bright as the room in front of it, not mixed with the dark one behind
      expect(lit, `z = ${z}`).toBeGreaterThan(.8 * daylight(z, 60));
    }
    expect(step).toBeLessThan(5);
  });

  it('lets the shader read the field at least one texel in front of a wall', () => {
    const light = new RoomLight();
    light.prepare(createSampleProject().floors.slice(0, 1), 32);
    const material = new MeshStandardMaterial();
    light.attach(new Mesh(new BoxGeometry(), material));
    const shader = { uniforms: {}, vertexShader: '', fragmentShader: '#include <aomap_fragment>' };
    material.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain('vec2 cells = abs(norm.xz)/(region.zw*grid);');
    expect(shader.fragmentShader).toContain('clamp((cells.x+cells.y)/max(length(norm.xz),.001),.105,.5)');
    expect(shader.fragmentShader).toContain('vec2 coord = hpInFront(hpWorld,hpNormal,region,hpGrid);');
    light.dispose();
  });
});
