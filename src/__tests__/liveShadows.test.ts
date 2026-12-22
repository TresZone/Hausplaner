import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { liveLampBudget, LiveLampShadows, type LampShadow, type Mover } from '../viewer3d/liveShadows';
import { Sightlines } from '../viewer3d/sightlines';

const lamp = (x: number, z = 0, reach = 8): LampShadow => ({
  light: new THREE.PointLight(), position: new THREE.Vector3(x, 2.4, z), reach,
});
/** A door at the origin that can be opened by setting `angle`. */
function door(): Mover & { angle: number } {
  const mover = {
    angle: 0,
    value: () => mover.angle,
    bounds: (box: THREE.Box3) => box.set(new THREE.Vector3(-0.5, 0, -0.1), new THREE.Vector3(0.5, 2, 0.1)),
  };
  return mover;
}
const house = (...walls: [size: [number, number, number], at: [number, number, number]][]) => {
  const root = new THREE.Group();
  for (const [size, at] of walls) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial());
    wall.name = 'walls';
    wall.position.set(...at);
    root.add(wall);
  }
  const sight = new Sightlines();
  sight.collect(root);
  sight.refresh();
  return sight;
};

describe('lamp shadows follow moving doors', () => {
  it('redraws the lamp at the door in every picture while it moves', () => {
    const shadows = new LiveLampShadows(), mover = door(), near = lamp(2), far = lamp(20);
    shadows.collect([mover], house());
    expect(shadows.step(false, [near, far], 2)).toEqual([]);
    for (let i = 0; i < 5; i++) {
      mover.angle += 0.1;
      expect(shadows.step(true, [near, far], 2)).toEqual([near.light]);
    }
    expect(shadows.pending).toBe(false);
  });

  it('takes turns when more lamps shine on the door than fit into one picture, and ends with all up to date', () => {
    const shadows = new LiveLampShadows(), mover = door(), lamps = [lamp(1), lamp(2), lamp(3)];
    shadows.collect([mover], house());
    const drawn = Array.from({ length: 6 }, () => {
      mover.angle += 0.1;
      return shadows.step(true, lamps, 1)[0];
    });
    for (const { light } of lamps) expect(drawn.filter((other) => other === light)).toHaveLength(2);
    // The last picture of the movement was drawn for one lamp only
    expect(shadows.pending).toBe(true);
    const rest = [...shadows.step(false, lamps, 1), ...shadows.step(false, lamps, 1)];
    expect(new Set([...rest, drawn.at(-1)]).size).toBe(3);
    expect(shadows.pending).toBe(false);
    expect(shadows.step(false, lamps, 1)).toEqual([]);
  });

  it('leaves lamps behind a wall until the door has stopped', () => {
    const shadows = new LiveLampShadows(), mover = door(), here = lamp(0, 2), nextRoom = lamp(0, -6);
    shadows.collect([mover], house([[20, 6, 0.2], [0, 1, -3]]));
    for (let i = 0; i < 12; i++) {
      mover.angle += 0.1;
      expect(shadows.step(true, [here, nextRoom], 4)).toEqual([here.light]);
    }
    expect(shadows.step(false, [here, nextRoom], 4)).toEqual([nextRoom.light]);
  });

  it('ignores doors that stand still while another one moves', () => {
    const shadows = new LiveLampShadows(), still = door(), moving = door();
    moving.bounds = (box) => box.set(new THREE.Vector3(29, 0, 0), new THREE.Vector3(30, 2, 0));
    shadows.collect([still, moving], house());
    moving.angle = 0.5;
    const near = lamp(0), other = lamp(28);
    expect(shadows.step(true, [near, other], 4)).toEqual([other.light]);
  });

  it('spends less when pictures take too long', () => {
    expect(liveLampBudget(3, 1 / 60, 0)).toBe(3);
    expect(liveLampBudget(3, 1 / 40, 0)).toBe(1);
    // Very slow: only every third picture
    expect([0, 1, 2, 3].map((picture) => liveLampBudget(3, 1 / 15, picture))).toEqual([1, 0, 0, 1]);
  });
});
