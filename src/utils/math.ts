export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Rounds to the nearest multiple of `step`. */
export const roundToStep = (value: number, step: number): number =>
  step > 0 ? Math.round(value / step) * step : value;

/** Removes floating point noise such as 6.1e-17 -> 0 (precision: 1/1000 cm). */
export const cleanNumber = (value: number): number => {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
};

export const degToRad = (deg: number): number => (deg * Math.PI) / 180;
export const radToDeg = (rad: number): number => (rad * 180) / Math.PI;
