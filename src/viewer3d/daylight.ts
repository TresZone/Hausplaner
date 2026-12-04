import * as THREE from 'three';

/**
 * Simple sun model for the time of day (no exact astronomy): sunrise at 6:00, sunset at 20:00,
 * highest at 13:00 in the south. North points up in the plan (towards −y), so east is +x and south is +y.
 */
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

export const SUNRISE = 6;
export const SUNSET = 20;
const MAX_ELEVATION = 58;
/** Sun brightness at noon (the realistic view scales it to its own look). */
export const MAX_SUN_INTENSITY = 3.4;

const HORIZON_COLOR = new THREE.Color('#ffa565');
const NOON_COLOR = new THREE.Color('#fff4e2');

export function daylightAt(hours: number): Daylight {
  const t = (hours - SUNRISE) / (SUNSET - SUNRISE);
  const day = t > 0 && t < 1;
  // Below the horizon the sun keeps sinking a little so dusk fades out smoothly
  const elevation = day ? MAX_ELEVATION * Math.sin(Math.PI * t) : -12 * Math.min(1, Math.abs(t < 0 ? t : t - 1) * 6);
  const azimuth = THREE.MathUtils.degToRad(90 + 180 * Math.min(1, Math.max(0, t)));
  const elevationRad = THREE.MathUtils.degToRad(elevation);
  const direction = new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevationRad),
    Math.sin(elevationRad),
    -Math.cos(azimuth) * Math.cos(elevationRad),
  ).normalize();
  const height = Math.max(0, Math.sin(elevationRad));
  const daylight = THREE.MathUtils.clamp(height * 3 + 0.05 * Math.max(0, 1 + elevation / 12), 0, 1);
  return {
    direction,
    elevation,
    sunColor: HORIZON_COLOR.clone().lerp(NOON_COLOR, THREE.MathUtils.clamp(elevation / 30, 0, 1)),
    sunIntensity: MAX_SUN_INTENSITY * THREE.MathUtils.clamp(height * 2.5, 0, 1),
    daylight,
    dark: elevation < 7,
  };
}

/** "14:30" for the time slider. */
export function formatTime(hours: number): string {
  const total = Math.round(hours * 60);
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
