import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorStore } from '../editor2d/editorState';
import { northRotation, utmToPlan } from '../model/parcels';
import { compassAzimuth } from '../model/solar';
import { type SunDate, berlinOffset, dayOfYear, resolveSunDate, sunAt, sunInPlan, sunPlace, sunTimes } from '../model/sun';
import type { GeoReference, Site } from '../model/types';
import { loadViewPreferences, saveViewPreferences } from '../ui/preferences';
import { latLonToUtm32 } from '../utils/utm';
import { daylightAt } from '../viewer3d/daylight';

const FRANKFURT = { lat: 50.11, lon: 8.68, turn: 0 };
const KASSEL = { lat: 51.31, lon: 9.49, turn: 0 };

const date = (year: number, month: number, day: number): SunDate => ({ year, month, day });
const geoAt = (lat: number, lon: number, rotation: number): GeoReference => ({ crs: 'EPSG:25832', ...latLonToUtm32({ lat, lon }), rotation });
const siteAt = (rotation: number, lat = 50.11, lon = 8.68): Site => ({ areas: [], geo: geoAt(lat, lon, rotation) }) as unknown as Site;
const minutes = (hours: number, minute: number) => hours * 60 + minute;

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('sun position', () => {
  // Reference values computed with the astronomy library PyEphem (UTC hour, azimuth, height with refraction)
  it.each([
    ['Frankfurt', FRANKFURT, date(2026, 3, 20), 8, 119.93, 22.54],
    ['Frankfurt', FRANKFURT, date(2026, 6, 21), 6, 80.36, 22.96],
    ['Frankfurt', FRANKFURT, date(2026, 6, 21), 12, 196.55, 62.57],
    ['Frankfurt', FRANKFURT, date(2026, 6, 21), 17, 280.69, 22.04],
    ['Frankfurt', FRANKFURT, date(2026, 12, 21), 8, 134.54, 4.01],
    ['Frankfurt', FRANKFURT, date(2026, 12, 21), 15, 228.09, 2.52],
    ['Kassel', KASSEL, date(2026, 9, 23), 6, 98.98, 7.12],
    ['Kassel', KASSEL, date(2027, 2, 10), 12, 186.31, 24.19],
  ] as const)('%s matches the reference (%#)', (_name, place, day, utc, azimuth, elevation) => {
    const sun = sunAt(day, utc + berlinOffset(day, 12), place);
    expect(Math.abs(sun.azimuth - azimuth)).toBeLessThan(0.05);
    expect(Math.abs(sun.elevation - elevation)).toBeLessThan(0.05);
  });

  // PyEphem, middle of the sun 0.833° below the horizon
  it.each([
    [date(2026, 3, 20), minutes(6, 28), minutes(18, 38)],
    [date(2026, 6, 21), minutes(5, 15), minutes(21, 39)],
    [date(2026, 9, 23), minutes(7, 13), minutes(19, 21)],
    [date(2026, 12, 21), minutes(8, 22), minutes(16, 25)],
  ])('rises and sets at the right local time in Frankfurt (%#)', (day, sunrise, sunset) => {
    const times = sunTimes(day, FRANKFURT);
    expect(Math.abs(times.sunrise * 60 - sunrise)).toBeLessThan(1);
    expect(Math.abs(times.sunset * 60 - sunset)).toBeLessThan(1);
  });

  it('knows summer time', () => {
    expect(berlinOffset(date(2026, 3, 28), 12)).toBe(1);
    expect(berlinOffset(date(2026, 3, 29), 1)).toBe(1);
    expect(berlinOffset(date(2026, 3, 29), 12)).toBe(2);
    expect(berlinOffset(date(2026, 10, 24), 12)).toBe(2);
    expect(berlinOffset(date(2026, 10, 25), 12)).toBe(1);
  });
});

describe('sun and the north of the plot', () => {
  const summer = dayOfYear(date(2026, 6, 21));
  const noon = sunTimes(date(2026, 6, 21), FRANKFURT).noon;

  it.each([0, 30, 90, 180, 200, 337])('stands over the plot to the south at noon when the plan is turned by %i°', (rotation) => {
    const site = siteAt(rotation);
    const { bearing, elevation } = sunInPlan(site, noon, summer);
    const { direction } = daylightAt(bearing, elevation);
    // Plan x is world x, plan y is world z
    const towardsSun = { x: direction.x, y: direction.z };
    // A point 100 m to the south on the map lies in the direction of the sun
    const origin = site.geo!;
    const south = utmToPlan(origin, { easting: origin.easting, northing: origin.northing - 100 });
    const along = (towardsSun.x * south.x + towardsSun.y * south.y) / (Math.hypot(towardsSun.x, towardsSun.y) * Math.hypot(south.x, south.y));
    expect(along).toBeGreaterThan(0.999);
    // … and the solar panels call that direction south, too
    expect(Math.abs(compassAzimuth(towardsSun, northRotation(site)!) - 180)).toBeLessThan(1);
  });

  it.each([0, 45, 250])('rises in the east and sets in the west of a plan turned by %i°', (rotation) => {
    const site = siteAt(rotation);
    const azimuthAt = (hours: number) => {
      const { bearing, elevation } = sunInPlan(site, hours, dayOfYear(date(2026, 3, 20)));
      const { direction } = daylightAt(bearing, elevation);
      return compassAzimuth({ x: direction.x, y: direction.z }, rotation);
    };
    expect(Math.abs(azimuthAt(6.5) - 90)).toBeLessThan(4);
    expect(Math.abs(azimuthAt(18.6) - 270)).toBeLessThan(4);
  });

  it('takes the place from the plot and corrects the map grid (true north against grid north)', () => {
    const place = sunPlace(siteAt(10, 51.3, 10));
    expect(place.lat).toBeCloseTo(51.3, 5);
    expect(place.lon).toBeCloseTo(10, 5);
    // 1° east of the central meridian the grid is turned by about sin(51.3°) = 0.78°
    expect(place.turn).toBeCloseTo(10 - 0.78, 2);
  });

  it('uses the middle of Hessen with north up when no plot is loaded', () => {
    const place = sunPlace({ areas: [] } as unknown as Site);
    expect(place).toMatchObject({ turn: 0 });
    expect(place.lat).toBeGreaterThan(50);
    expect(place.lat).toBeLessThan(51.5);
  });
});

describe('date of the sun', () => {
  it('follows today until a day is chosen', () => {
    expect(resolveSunDate(null, new Date(2026, 11, 23, 23, 30))).toEqual(date(2026, 12, 23));
    expect(resolveSunDate(172, new Date(2026, 11, 23))).toEqual(date(2026, 6, 21));
    // Leap years: the slider has 365 days, 29 February counts as the 28th
    expect(resolveSunDate(172, new Date(2028, 1, 1))).toEqual(date(2028, 6, 21));
    expect(dayOfYear(date(2028, 2, 29))).toBe(59);
    expect(dayOfYear(date(2028, 12, 31))).toBe(365);
  });

  it('is remembered for the next start; broken values are ignored', () => {
    const memory = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) });
    const editor = new EditorStore('eg');
    expect(editor.get().sunDay).toBeNull();
    editor.set({ sunDay: 172 });
    saveViewPreferences(editor.viewPreferences);
    expect(new EditorStore('eg', loadViewPreferences()).get().sunDay).toBe(172);
    for (const sunDay of [0, 366, 12.5, 'x']) {
      memory.set('hausplaner.view3d', JSON.stringify({ sunDay }));
      expect(loadViewPreferences().sunDay).toBeUndefined();
    }
  });
});
