import type { Utm, UtmBox } from './utm';

/**
 * A north-up map window on UTM 32N coordinates (used by the plot map): where its middle lies and how many meters
 * one screen pixel covers. Screen y points down, northing points up.
 */
export interface MapView {
  readonly center: Utm;
  readonly metersPerPixel: number;
}

export interface ScreenSize {
  readonly width: number;
  readonly height: number;
}

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** Closest zoom: 10 cm per pixel (the aerial photos have 20 cm). */
export const MIN_METERS_PER_PIXEL = 0.1;
/** Farthest zoom: all of Hessen on a phone screen. */
export const MAX_METERS_PER_PIXEL = 600;
/** A plot can be chosen from this zoom on (meters per pixel); farther out a tap zooms in first. */
export const PICK_METERS_PER_PIXEL = 1.5;

/** Hessen in UTM 32N (m), as the aerial photos cover it. */
export const HESSEN_BOX: UtmBox = { west: 410_000, south: 5_470_000, east: 588_000, north: 5_724_000 };

/** First view of the map without a plot: all of Hessen. */
export const HESSEN_VIEW: MapView = {
  center: { easting: (HESSEN_BOX.west + HESSEN_BOX.east) / 2, northing: (HESSEN_BOX.south + HESSEN_BOX.north) / 2 },
  metersPerPixel: 450,
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Keeps the map near Hessen and within the zoom limits. */
export function clampView(view: MapView): MapView {
  return {
    center: {
      easting: clamp(view.center.easting, HESSEN_BOX.west, HESSEN_BOX.east),
      northing: clamp(view.center.northing, HESSEN_BOX.south, HESSEN_BOX.north),
    },
    metersPerPixel: clamp(view.metersPerPixel, MIN_METERS_PER_PIXEL, MAX_METERS_PER_PIXEL),
  };
}

export function screenToUtm(view: MapView, size: ScreenSize, point: ScreenPoint): Utm {
  return {
    easting: view.center.easting + (point.x - size.width / 2) * view.metersPerPixel,
    northing: view.center.northing - (point.y - size.height / 2) * view.metersPerPixel,
  };
}

export function utmToScreen(view: MapView, size: ScreenSize, point: Utm): ScreenPoint {
  return {
    x: size.width / 2 + (point.easting - view.center.easting) / view.metersPerPixel,
    y: size.height / 2 - (point.northing - view.center.northing) / view.metersPerPixel,
  };
}

/** The map rectangle the window shows. */
export function viewBox(view: MapView, size: ScreenSize): UtmBox {
  const halfWidth = (size.width / 2) * view.metersPerPixel;
  const halfHeight = (size.height / 2) * view.metersPerPixel;
  return {
    west: view.center.easting - halfWidth,
    south: view.center.northing - halfHeight,
    east: view.center.easting + halfWidth,
    north: view.center.northing + halfHeight,
  };
}

/** Moves the map with a finger or the mouse by (dx, dy) screen pixels. */
export function panBy(view: MapView, dx: number, dy: number): MapView {
  return clampView({
    center: { easting: view.center.easting - dx * view.metersPerPixel, northing: view.center.northing + dy * view.metersPerPixel },
    metersPerPixel: view.metersPerPixel,
  });
}

/** Zooms in (factor > 1) or out around a screen point, which stays where it is. */
export function zoomAt(view: MapView, size: ScreenSize, factor: number, point: ScreenPoint): MapView {
  const anchor = screenToUtm(view, size, point);
  const metersPerPixel = clamp(view.metersPerPixel / factor, MIN_METERS_PER_PIXEL, MAX_METERS_PER_PIXEL);
  return clampView({
    center: {
      easting: anchor.easting - (point.x - size.width / 2) * metersPerPixel,
      northing: anchor.northing + (point.y - size.height / 2) * metersPerPixel,
    },
    metersPerPixel,
  });
}

/** Zoom that shows a rectangle whole (with a margin in screen pixels). */
export function fitBox(box: UtmBox, size: ScreenSize, margin = 24): MapView {
  const width = Math.max(1, size.width - 2 * margin);
  const height = Math.max(1, size.height - 2 * margin);
  return clampView({
    center: { easting: (box.west + box.east) / 2, northing: (box.south + box.north) / 2 },
    metersPerPixel: Math.max((box.east - box.west) / width, (box.north - box.south) / height),
  });
}
