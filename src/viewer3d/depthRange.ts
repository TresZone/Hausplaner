/**
 * Near plane of the orbit camera. The depth buffer stores distances with a fixed number of steps; how fine
 * they are far away depends on the near plane: with 10 cm, two surfaces 100 m away must lie about 6 mm apart
 * to be told apart, and closer ones flicker in stripes (streets on the ground, solar glass on its frame).
 * Looking from farther away moves the near plane out with the distance, which makes the steps out there much
 * finer; nothing is that close to the camera when it orbits far away anyway. Walking and VR keep 10 cm.
 */

/** Near plane (m) for walking, VR and close orbits. */
export const CLOSE_NEAR = 0.1;
/** Near plane as a share of the distance to the point the camera orbits around. */
const NEAR_SHARE = 1 / 60;
/** Upper limit (m), so trees and houses close to a far camera are not cut away. */
const MAX_NEAR = 3;

/** Near plane (m) of the orbit camera `distance` meters from its target. */
export function orbitNear(distance: number): number {
  if (!Number.isFinite(distance)) return CLOSE_NEAR;
  return Math.min(MAX_NEAR, Math.max(CLOSE_NEAR, distance * NEAR_SHARE));
}

/**
 * Smallest distance (m) between two surfaces at `depth` meters that a 24-bit depth buffer still tells apart,
 * with the given near plane (for tests and the reasoning above).
 */
export function depthResolution(depth: number, near: number): number {
  return (depth * depth) / (near * 2 ** 24);
}
