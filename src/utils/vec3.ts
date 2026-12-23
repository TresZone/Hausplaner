/** Point or direction in space: plan coordinates (x right, y down, cm) with z up. */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export const dot3 = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
