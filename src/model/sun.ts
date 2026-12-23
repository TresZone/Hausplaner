import { utm32ToLatLon } from '../utils/utm';
import type { Site } from './types';

/**
 * Real position of the sun for a place, a date and a time of day (formulas of Jean Meeus / NOAA, good to a few
 * hundredths of a degree). Place and north come from the loaded plot, the same north the solar panels use.
 * Mountains, trees and houses on the horizon are not known here.
 */

const toRad = (degrees: number) => (degrees * Math.PI) / 180;
const toDeg = (radians: number) => (radians * 180) / Math.PI;
const normalize = (degrees: number) => ((degrees % 360) + 360) % 360;

export interface SunPlace {
  /** Degrees north and east. */
  readonly lat: number;
  readonly lon: number;
  /** Direction of true north in the plan: degrees clockwise from "up". */
  readonly turn: number;
}

export interface SunDate {
  readonly year: number;
  /** 1 … 12 */
  readonly month: number;
  /** 1 … 31 */
  readonly day: number;
}

export interface SunPosition {
  /** Compass direction in degrees clockwise from true north. */
  readonly azimuth: number;
  /** Height above the horizon in degrees as seen by the eye (with refraction); negative at night. */
  readonly elevation: number;
}

/** Without a loaded plot: the middle of Hessen, north is up in the plan. */
const DEFAULT_PLACE: SunPlace = { lat: 50.6, lon: 9, turn: 0 };
/** Central meridian of UTM zone 32 (degrees east). */
const GRID_MERIDIAN = 9;

/** Place and true north of the plan. The map grid of the plot is turned a little (below 1°) against true north. */
export function sunPlace(site: Site): SunPlace {
  if (!site.geo) return DEFAULT_PLACE;
  const { lat, lon } = utm32ToLatLon(site.geo);
  const convergence = toDeg(Math.atan(Math.tan(toRad(lon - GRID_MERIDIAN)) * Math.sin(toRad(lat))));
  return { lat, lon, turn: site.geo.rotation - convergence };
}

/** Days before each month in a year without 29 February. */
const MONTH_STARTS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
export const DAYS_PER_YEAR = 365;

export const isDayOfYear = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= DAYS_PER_YEAR;

/** 1 (1 January) … 365 (31 December); 29 February counts as the 28th. */
export function dayOfYear({ month, day }: SunDate): number {
  return MONTH_STARTS[month - 1]! + (month === 2 ? Math.min(day, 28) : day);
}

/** The chosen day in the current year; null follows today. */
export function resolveSunDate(sunDay: number | null, now = new Date()): SunDate {
  const year = now.getFullYear();
  if (sunDay === null) return { year, month: now.getMonth() + 1, day: now.getDate() };
  const month = MONTH_STARTS.filter((start) => start < sunDay).length;
  return { year, month, day: sunDay - MONTH_STARTS[month - 1]! };
}

const lastSunday = (year: number, month: number): number => {
  const last = new Date(Date.UTC(year, month, 0));
  return last.getUTCDate() - last.getUTCDay();
};

/** Hours the clock in Germany is ahead of UTC (summer time from the last Sunday in March to the last in October). */
export function berlinOffset({ year, month, day }: SunDate, hours: number): 1 | 2 {
  if (month < 3 || month > 10) return 1;
  if (month > 3 && month < 10) return 2;
  const change = lastSunday(year, month);
  const after = day > change || (day === change && hours >= (month === 3 ? 2 : 3));
  return after === (month === 3) ? 2 : 1;
}

/** Direction and height of the sun's middle without the atmosphere. */
function geometricSun(date: SunDate, hours: number, { lat, lon }: SunPlace): SunPosition {
  const utcHours = hours - berlinOffset(date, hours);
  // Days since 1 January 2000, 12:00 UTC
  const days = (Date.UTC(date.year, date.month - 1, date.day) + utcHours * 3_600_000 - Date.UTC(2000, 0, 1, 12)) / 86_400_000;
  const t = days / 36525;
  const meanLongitude = 280.46646 + 36000.76983 * t;
  const anomaly = toRad(357.52911 + 35999.05029 * t);
  const center = (1.914602 - 0.004817 * t) * Math.sin(anomaly) + 0.019993 * Math.sin(2 * anomaly) + 0.000289 * Math.sin(3 * anomaly);
  const node = toRad(125.04 - 1934.136 * t);
  const longitude = toRad(meanLongitude + center - 0.00569 - 0.00478 * Math.sin(node));
  const obliquity = toRad(23.439291 - 0.0130042 * t + 0.00256 * Math.cos(node));
  const rightAscension = toDeg(Math.atan2(Math.cos(obliquity) * Math.sin(longitude), Math.cos(longitude)));
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(longitude));
  const siderealTime = 280.46061837 + 360.98564736629 * days;
  const hourAngle = toRad(siderealTime + lon - rightAscension);
  const phi = toRad(lat);
  const height = Math.asin(Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle));
  const fromSouth = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(declination) * Math.cos(phi));
  return { azimuth: normalize(toDeg(fromSouth) + 180), elevation: toDeg(height) };
}

/** The atmosphere lifts the sun a little, at the horizon by about half a degree (Sæmundsson's formula). */
function refraction(elevation: number): number {
  const lift = (h: number) => 1.02 / Math.tan(toRad(h + 10.3 / (h + 5.11))) / 60;
  // Below the horizon it fades out
  return elevation >= -1 ? Math.max(0, lift(elevation)) : (lift(-1) * Math.tan(toRad(1))) / Math.tan(toRad(-elevation));
}

/** Where the sun stands at `hours` local time (6.5 = 6:30 on the clock in Germany). */
export function sunAt(date: SunDate, hours: number, place: SunPlace): SunPosition {
  const { azimuth, elevation } = geometricSun(date, hours, place);
  return { azimuth, elevation: elevation + refraction(elevation) };
}

/** At sunrise and sunset the sun's upper edge touches the horizon (refraction included). */
const HORIZON = -0.833;

/** Sunrise, highest position and sunset in local hours. */
export function sunTimes(date: SunDate, place: SunPlace): { readonly sunrise: number; readonly noon: number; readonly sunset: number } {
  // The sun passes the south when its azimuth crosses 180°
  const cross = (from: number, to: number, before: (sun: SunPosition) => boolean): number => {
    let [low, high] = [from, to];
    for (let i = 0; i < 24; i++) {
      const middle = (low + high) / 2;
      if (before(geometricSun(date, middle, place))) low = middle;
      else high = middle;
    }
    return (low + high) / 2;
  };
  const noon = cross(9, 16, (sun) => sun.azimuth < 180);
  return {
    sunrise: cross(noon - 12, noon, (sun) => sun.elevation < HORIZON),
    noon,
    sunset: cross(noon, noon + 12, (sun) => sun.elevation > HORIZON),
  };
}

/** The sun over the plan: `bearing` is its direction in degrees clockwise from "up" in the plan. */
export function sunInPlan(site: Site, hours: number, sunDay: number | null): { readonly bearing: number; readonly elevation: number } {
  const place = sunPlace(site);
  const { azimuth, elevation } = sunAt(resolveSunDate(sunDay), hours, place);
  return { bearing: normalize(azimuth + place.turn), elevation };
}
