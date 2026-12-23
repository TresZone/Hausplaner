import * as THREE from 'three';

/** Light and colors for a position of the sun (see model/sun.ts for where it stands). */
export interface Daylight {
  /** Unit vector from the scene towards the sun (world coordinates). */
  readonly direction: THREE.Vector3;
  /** Sun height above the horizon in degrees (negative at night). */
  readonly elevation: number;
  readonly sunColor: THREE.Color;
  readonly sunIntensity: number;
  /** 0 at night … 1 at full daylight; scales sky light and environment. */
  readonly daylight: number;
  /** Lamps switch on automatically below this light level ("auto"). */
  readonly dark: boolean;
}

/** The sky does not get any darker once the sun is this far below the horizon (degrees). */
const DEEPEST_ELEVATION = -12;
/** People switch the lamps on when the sun is lower than this (degrees). */
const LAMPS_ON_ELEVATION = 3;
/** Sun brightness at noon (the realistic view scales it to its own look). */
export const MAX_SUN_INTENSITY = 3.4;

const HORIZON_COLOR = new THREE.Color('#ffa565');
const NOON_COLOR = new THREE.Color('#fff4e2');

/** `bearing`: direction of the sun in degrees clockwise from "up" in the plan (plan x = world x, plan y = world z). */
export function daylightAt(bearing: number, trueElevation: number): Daylight {
  const elevation = Math.max(trueElevation, DEEPEST_ELEVATION);
  const azimuth = THREE.MathUtils.degToRad(bearing);
  const elevationRad = THREE.MathUtils.degToRad(elevation);
  const direction = new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevationRad),
    Math.sin(elevationRad),
    -Math.cos(azimuth) * Math.cos(elevationRad),
  ).normalize();
  const height = Math.max(0, Math.sin(elevationRad));
  // It gets light before sunrise, and a low winter sun already makes a bright day
  const daylight = THREE.MathUtils.smoothstep(elevation, -8, 18);
  return {
    direction,
    elevation,
    sunColor: HORIZON_COLOR.clone().lerp(NOON_COLOR, THREE.MathUtils.clamp(elevation / 30, 0, 1)),
    sunIntensity: MAX_SUN_INTENSITY * THREE.MathUtils.clamp(height * 2.5, 0, 1),
    daylight,
    dark: elevation < LAMPS_ON_ELEVATION,
  };
}

/** "14:30" for the time slider. */
export function formatTime(hours: number): string {
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
