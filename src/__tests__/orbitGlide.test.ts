import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { describe, expect, it } from 'vitest';
import { MobileFrames } from '../viewer3d/mobileView';
import { GLIDE_SHARE, glideShare, OrbitGlide } from '../viewer3d/orbitGlide';

const HEIGHT = 762;

/** Lets go of a fast swipe: how long until the phone draws its sharp picture, and where the camera ends. */
function release(ms: number, glide: boolean) {
  const camera = new THREE.PerspectiveCamera(50, 430 / HEIGHT, 0.1, 1000);
  camera.position.set(8, 12, 18);
  const controls = new OrbitControls(camera);
  const smooth = new OrbitGlide(controls, camera);
  const frames = new MobileFrames();
  let time = 0;
  const step = () => {
    if (glide) smooth.update(ms, HEIGHT);
    else controls.update();
    frames.update(camera, (time += ms), false);
  };
  for (let i = 0; i < 20; i++) step();
  time = 0;
  (controls as unknown as { _sphericalDelta: THREE.Spherical })._sphericalDelta.theta = 0.6;
  const steps: number[] = [];
  do {
    const before = camera.position.clone();
    step();
    steps.push(before.distanceTo(camera.position) / camera.position.length());
  } while (frames.phase !== 'still' && time < 20_000);
  return { time, steps, angle: controls.getAzimuthalAngle() };
}

describe('gliding of the orbit camera', () => {
  it('gets the sharp picture as soon as nobody can see the camera move any more', () => {
    for (const ms of [16.7, 33.4, 45]) {
      const before = release(ms, false), now = release(ms, true);
      expect(before.time, `${ms} ms, as it was`).toBeGreaterThan(2000);
      expect(now.time, `${ms} ms`).toBeLessThan(1300);
      // The same view in the end, and no jump on the way there
      expect(now.angle).toBeCloseTo(before.angle, 4);
      const visible = now.steps.filter((size) => size > 0);
      expect(visible.every((size, i) => i === 0 || size < visible[i - 1]! + 0.0007)).toBe(true);
    }
  });

  it('glides as before at 60 pictures a second, and for the same time on slower devices', () => {
    expect(glideShare(1000 / 60)).toBeCloseTo(GLIDE_SHARE, 6);
    expect(glideShare(8)).toBeCloseTo(GLIDE_SHARE, 6);
    expect(1 - glideShare(2000 / 60)).toBeCloseTo((1 - GLIDE_SHARE) ** 2, 6);
    expect(glideShare(60_000)).toBeLessThan(0.45); // no leap after a pause
  });

  it('starts the next swipe from outside with the usual picture, however slow the phone was before', () => {
    const frames = new MobileFrames(), camera = new THREE.PerspectiveCamera();
    let time = 0;
    const swipe = (count: number, ms: number) => {
      for (let i = 0; i < count; i++) {
        camera.position.z += 0.1;
        frames.update(camera, (time += ms), false);
      }
      return frames.phase;
    };
    expect(swipe(15, 50)).toBe('limited');
    frames.strain();
    frames.forgive(); // in the middle of a swipe nothing changes
    expect(swipe(1, 50)).toBe('strained');
    frames.update(camera, (time += 500), false);
    frames.forgive();
    expect(swipe(2, 30)).toBe('moving');
  });
});
