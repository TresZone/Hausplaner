import { Vector3, type PerspectiveCamera } from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/** Share of the remaining way that the orbit camera glides per picture, at 60 pictures a second. */
export const GLIDE_SHARE = 0.12;
const PICTURE_MS = 1000 / 60;
/** After a pause the time since the last picture says nothing about the speed of the device. */
const LONGEST_MS = 4 * PICTURE_MS;
/** The rest of a glide that nobody sees (pixels of the page). */
const UNSEEN_PX = 0.5;

/** OrbitControls glides per picture, so a slow phone would glide for longer: this share takes the same time everywhere. */
export function glideShare(ms: number): number {
  const pictures = Math.min(LONGEST_MS, Math.max(PICTURE_MS, ms)) / PICTURE_MS;
  return 1 - (1 - GLIDE_SHARE) ** pictures;
}

/**
 * Moves the orbit camera for the next picture. A glide only ever gets slower: its last seconds move the picture by
 * a fraction of a pixel, and the sharp picture at rest would wait for them. So the camera goes the rest at once.
 */
export class OrbitGlide {
  private readonly eye = new Vector3();
  private readonly target = new Vector3();

  constructor(private readonly controls: OrbitControls, private readonly camera: PerspectiveCamera) {
    controls.enableDamping = true;
    controls.dampingFactor = GLIDE_SHARE;
  }

  update(ms: number, height: number): void {
    const { controls, camera, eye, target } = this;
    const share = (controls.dampingFactor = glideShare(ms));
    eye.copy(camera.position);
    target.copy(controls.target);
    controls.update();
    const distance = Math.max(0.001, camera.position.distanceTo(controls.target));
    const step = Math.max(eye.distanceTo(camera.position), target.distanceTo(controls.target)) / distance;
    if (step === 0) return;
    const pixel = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, height);
    if ((step * (1 - share)) / share > UNSEEN_PX * pixel) return;
    // Without damping the controls apply what is left and forget it
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
  }
}
