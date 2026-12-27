import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { contentSecurityPolicy } from '../../securityPolicyPlugin';
import { aerialDownloadUrl, aerialPlanImage, openAerialFile, startAerialLoader, wantedAerialBox } from '../editor2d/aerialLoader';
import type { EditorServices } from '../editor2d/actions';
import { EditorStore } from '../editor2d/editorState';
import { applyPlot } from '../editor2d/plotActions';
import { drawPlanImage } from '../editor2d/renderer';
import { worldToScreen } from '../editor2d/viewport';
import {
  AERIAL_RADIUS,
  AERIAL_WMS,
  aerialBox,
  aerialCutoutUrl,
  aerialImageSize,
  aerialUrl,
  boxKey,
  MAPS_WMS,
  mapLayers,
  scaleDenominator,
  wmsMapUrl,
} from '../io/online/aerial';
import { ALLOWED_ORIGINS, type Fetcher, OnlineError, onlineFetchImage, ONLINE_SERVERS } from '../io/online/onlineFetch';
import { createEmptyProject } from '../model/factory';
import { boxCorners, type ParcelData, utmToPlan } from '../model/parcels';
import { ProjectStore } from '../model/projectStore';
import type { GeoReference, Project } from '../model/types';
import {
  clampView,
  fitBox,
  HESSEN_BOX,
  MAX_METERS_PER_PIXEL,
  MIN_METERS_PER_PIXEL,
  panBy,
  screenToUtm,
  utmToScreen,
  viewBox,
  zoomAt,
} from '../utils/mapView';
import { AERIAL_LEVEL, AerialGround, aerialGeometry } from '../viewer3d/aerialGround';
import { CM } from '../viewer3d/meshBuilder';

const E0 = 477000;
const N0 = 5603000;
const rect = (e: number, n: number, w: number, h: number) => [
  { easting: e, northing: n },
  { easting: e + w, northing: n },
  { easting: e + w, northing: n + h },
  { easting: e, northing: n + h },
];
const MAIN: ParcelData = { label: 'Flurstück 12/3', number: '12/3', officialArea: 600, ring: rect(E0, N0, 20, 30) };

const servicesFor = (project: Project): EditorServices => ({ project: new ProjectStore(project), editor: new EditorStore(project.floors[0]!.id) });

/** An online project with a plot loaded from the registry. */
function plotServices(mode: Project['mode'] = 'online'): EditorServices {
  const services = servicesFor(createEmptyProject('Test', mode));
  applyPlot(services, MAIN, []);
  return services;
}

const jpeg = (bytes = 64) => new Response(new Uint8Array(bytes), { status: 200, headers: { 'content-type': 'image/jpeg' } });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('aerial photos and maps of Hessen (WMS)', () => {
  it('asks the map server for exactly one rectangle in UTM 32N', () => {
    const url = new URL(wmsMapUrl(AERIAL_WMS, 'he_dop20_rgb', { west: 1000.123, south: 2000, east: 1100, north: 2100 }, 800.4, 5000));
    expect(url.origin).toBe('https://www.gds-srv.hessen.de');
    expect(url.searchParams.get('REQUEST')).toBe('GetMap');
    expect(url.searchParams.get('VERSION')).toBe('1.3.0');
    expect(url.searchParams.get('CRS')).toBe('EPSG:25832');
    // EPSG:25832 in WMS 1.3.0: easting first
    expect(url.searchParams.get('BBOX')).toBe('1000.12,2000,1100,2100');
    expect(url.searchParams.get('WIDTH')).toBe('800');
    // The servers take at most 3000 pixels per side
    expect(url.searchParams.get('HEIGHT')).toBe('3000');
    expect(url.searchParams.get('FORMAT')).toBe('image/jpeg');
  });

  it('shows parcel lines on the photo only where they can be read, and the cadastral map up close', () => {
    expect(scaleDenominator(0.28)).toBeCloseTo(1000);
    expect(mapLayers('photo', 0.3).layers).toBe('he_dop_alk_t');
    expect(mapLayers('photo', 100).layers).toBe('he_dop_rgb');
    expect(mapLayers('photo', 0.3).service).toBe(AERIAL_WMS);
    expect(mapLayers('map', 1)).toEqual({ service: MAPS_WMS, layers: 'he_alk', format: 'image/png' });
    expect(mapLayers('map', 10).layers).toBe('he_dtk');
    expect(mapLayers('map', 300).layers).toBe('he_uek');
  });

  it('covers the plot and its surroundings at the resolution of the official photos', () => {
    const box = aerialBox({ easting: 477012.4, northing: 5603016 });
    // The middle snaps to a 10 m grid, so moving the plot a little does not load the photo again
    expect(box).toEqual({ west: 477010 - AERIAL_RADIUS, south: 5603020 - AERIAL_RADIUS, east: 477010 + AERIAL_RADIUS, north: 5603020 + AERIAL_RADIUS });
    expect(aerialImageSize(box)).toEqual({ width: 900, height: 900 });
    expect(aerialImageSize({ west: 0, south: 0, east: 1000, north: 500 })).toEqual({ width: 2048, height: 1024 });
    const url = new URL(aerialUrl(box));
    expect(url.searchParams.get('LAYERS')).toBe('he_dop20_rgb');
    expect(url.searchParams.get('WIDTH')).toBe('900');
  });

  it('only talks to the allowed servers, and the browser blocks every other one', () => {
    expect(ONLINE_SERVERS.map((server) => server.origin)).toContain('https://www.gds-srv.hessen.de');
    const connect = contentSecurityPolicy(false).split('; ').find((part) => part.startsWith('connect-src'))!;
    expect(connect).toContain('https://www.gds-srv.hessen.de');
    expect(connect.split(' ').filter((source) => source.startsWith('http'))).toEqual([...ALLOWED_ORIGINS]);
  });

  it('loads images only in online projects and only real images', async () => {
    const url = aerialUrl(aerialBox({ easting: E0, northing: N0 }));
    const fetcher = vi.fn<Fetcher>(async () => jpeg(100));
    await expect(onlineFetchImage({ mode: 'offline', url }, fetcher)).rejects.toMatchObject({ kind: 'blocked' });
    expect(fetcher).not.toHaveBeenCalled();
    const blob = await onlineFetchImage({ mode: 'online', url }, fetcher);
    expect(blob.type).toBe('image/jpeg');
    expect(blob.size).toBe(100);
    expect(fetcher.mock.calls[0]![1]).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error' });
    // A WMS error comes as XML with status 200: refused
    const error = new Response('<ServiceExceptionReport/>', { status: 200, headers: { 'content-type': 'text/xml' } });
    await expect(onlineFetchImage({ mode: 'online', url }, async () => error)).rejects.toBeInstanceOf(OnlineError);
    await expect(onlineFetchImage({ mode: 'online', url, maxBytes: 50 }, async () => jpeg(100))).rejects.toThrow('zu groß');
    await expect(onlineFetchImage({ mode: 'online', url: 'https://example.com/a.jpg' }, fetcher)).rejects.toMatchObject({ kind: 'blocked' });
  });
});

describe('aerial photo under the plan and in 3D', () => {
  const geo: GeoReference = { crs: 'EPSG:25832', easting: E0, northing: N0, rotation: 0 };
  const box = { west: E0 - 10, south: N0 - 20, east: E0 + 30, north: N0 + 40 };

  it('lies exactly where the map rectangle is, also when the plan is turned against north', () => {
    const corners = boxCorners(geo, box);
    expect(corners.nw).toEqual({ x: -1000, y: -4000 });
    expect(corners.se).toEqual({ x: 3000, y: 2000 });
    const turned = { ...geo, rotation: 30 };
    const turnedCorners = boxCorners(turned, box);
    expect(turnedCorners.ne.x).toBeCloseTo(utmToPlan(turned, { easting: box.east, northing: box.north }).x, 9);
    // The photo's top edge points to north, which the turned plan shows 30° clockwise from up
    const top = { x: turnedCorners.ne.x - turnedCorners.nw.x, y: turnedCorners.ne.y - turnedCorners.nw.y };
    expect((Math.atan2(top.y, top.x) * 180) / Math.PI).toBeCloseTo(30, 6);
  });

  it('draws the image so that its corners land on the plan corners on screen', () => {
    const calls: number[][] = [];
    const ctx = {
      save: vi.fn(),
      restore: vi.fn(),
      transform: (...args: number[]) => calls.push(args),
      drawImage: vi.fn(),
      globalAlpha: 1,
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
    } as unknown as CanvasRenderingContext2D;
    const view = { scale: 0.5, offsetX: 100, offsetY: 50, rotation: 20 };
    const corners = boxCorners(geo, box);
    drawPlanImage(ctx, view, { image: {} as CanvasImageSource, width: 200, height: 300, ...corners }, 0.9);
    const [a, b, c, d, e, f] = calls[0]!;
    const toScreen = (x: number, y: number) => ({ x: a! * x + c! * y + e!, y: b! * x + d! * y + f! });
    for (const [pixel, corner] of [
      [toScreen(0, 0), corners.nw],
      [toScreen(200, 0), corners.ne],
      [toScreen(200, 300), corners.se],
    ] as const) {
      const expected = worldToScreen(view, corner);
      expect(pixel.x).toBeCloseTo(expected.x, 6);
      expect(pixel.y).toBeCloseTo(expected.y, 6);
    }
  });

  it('faces up on the 3D ground between the lawn and the garden areas, whichever way the plan is turned', () => {
    for (const rotation of [0, 37, 180, 290]) {
      const geometry = aerialGeometry(boxCorners({ ...geo, rotation }, box));
      const position = geometry.getAttribute('position');
      const index = geometry.getIndex()!;
      for (let i = 0; i < index.count; i += 3) {
        const [p, q, r] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, index.getX(i + k)));
        const normal = new THREE.Vector3().subVectors(q!, p!).cross(new THREE.Vector3().subVectors(r!, p!));
        expect(normal.y).toBeGreaterThan(0);
      }
      for (let i = 0; i < position.count; i++) expect(position.getY(i)).toBeCloseTo(AERIAL_LEVEL * CM, 6);
    }
    // Above the ground plane (−3 cm), below streets (−2.4 cm) and garden areas (−2 cm)
    expect(AERIAL_LEVEL).toBeGreaterThan(-3);
    expect(AERIAL_LEVEL).toBeLessThan(-2.4);
  });

  it('shows the photo on the 3D ground and hides it when it is gone', () => {
    const ground = new AerialGround();
    const makeTexture = vi.fn(() => new THREE.Texture());
    const photo = { key: 'a', image: {} as CanvasImageSource, width: 10, height: 10 };
    ground.update(photo, boxCorners(geo, box), 4, makeTexture);
    expect(ground.mesh.visible).toBe(true);
    expect(ground.mesh.material.map).toBeInstanceOf(THREE.Texture);
    // The same photo after turning the plan: new position, no new texture
    ground.update(photo, boxCorners({ ...geo, rotation: 10 }, box), 4, makeTexture);
    expect(makeTexture).toHaveBeenCalledTimes(1);
    ground.update(null, null, 4, makeTexture);
    expect(ground.mesh.visible).toBe(false);
    ground.dispose();
  });
});

describe('loading the aerial photo in the background', () => {
  const decode = async () => ({ width: 900, height: 900 }) as unknown as CanvasImageSource & { width: number; height: number };

  it('loads the photo once for an online plot and keeps it in the editor, not in the project', async () => {
    const services = plotServices();
    const fetcher = vi.fn<Fetcher>(async () => jpeg());
    const stop = startAerialLoader(services, { fetcher, decode });
    expect(services.editor.get().aerialStatus).toBe('loading');
    await flush();
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]![0]).toContain('he_dop20_rgb');
    const { aerial, aerialStatus } = services.editor.get();
    expect(aerialStatus).toBe('ready');
    expect(aerial?.box).toEqual(wantedAerialBox(services.project.project, true));
    expect(JSON.stringify(services.project.project)).not.toContain('he_dop');
    // The plan knows where to draw it
    expect(aerialPlanImage(services.project.project, aerial)).not.toBeNull();
    // Other changes do not load it again
    services.editor.set({ showDimensions: false });
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    stop();
  });

  it('asks no server in offline projects, without a plot or with the switch off', async () => {
    const fetcher = vi.fn<Fetcher>(async () => jpeg());
    const offline = plotServices('offline');
    const stopOffline = startAerialLoader(offline, { fetcher, decode });
    const empty = servicesFor(createEmptyProject('Leer', 'online'));
    const stopEmpty = startAerialLoader(empty, { fetcher, decode });
    const off = plotServices();
    off.editor.set({ showAerial: false });
    const stopOff = startAerialLoader(off, { fetcher, decode });
    await flush();
    expect(fetcher).not.toHaveBeenCalled();
    expect(aerialPlanImage(offline.project.project, null)).toBeNull();
    stopOffline();
    stopEmpty();
    stopOff();
  });

  it('forgets the photo when it is switched off and tries again after a failure only when asked', async () => {
    const services = plotServices();
    let fail = true;
    const fetcher = vi.fn<Fetcher>(async () => (fail ? new Response('nope', { status: 503 }) : jpeg()));
    const stop = startAerialLoader(services, { fetcher, decode });
    await flush();
    await flush();
    expect(services.editor.get().aerialStatus).toBe('failed');
    expect(services.editor.get().toast?.kind).toBe('error');
    services.editor.set({ showDimensions: false });
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(1);
    fail = false;
    services.editor.set({ showAerial: false });
    expect(services.editor.get().aerialStatus).toBe('idle');
    services.editor.set({ showAerial: true });
    await flush();
    await flush();
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(services.editor.get().aerialStatus).toBe('ready');
    services.editor.set({ showAerial: false });
    expect(services.editor.get().aerial).toBeNull();
    stop();
  });
});

describe('aerial photo as a downloaded file', () => {
  const decodeAs = (width: number, height: number) => async () =>
    ({ width, height }) as unknown as CanvasImageSource & { width: number; height: number };
  const file = new Blob(['photo'], { type: 'image/jpeg' });

  it('links to the same rectangle and size as the photo from the map server', () => {
    const url = new URL(aerialCutoutUrl(aerialBox({ easting: E0, northing: N0 })));
    expect(url.origin).toBe('https://inspire-hessen.de');
    expect(url.searchParams.getAll('SUBSET')).toEqual([`E(${E0 - 90},${E0 + 90})`, `N(${N0 - 90},${N0 + 90})`]);
    // Without this the picture has infrared as a fourth channel and wrong colors
    expect(url.searchParams.get('RANGESUBSET')).toBe('Red,Green,Blue');
    expect(aerialDownloadUrl(servicesFor(createEmptyProject('Leer', 'online')))).toBeNull();
  });

  it('shows the opened photo although the map server refuses, and keeps it on the device', async () => {
    const services = plotServices();
    const kept = new Map<string, Blob>();
    const fetcher = vi.fn<Fetcher>(async () => new Response('no', { status: 403 }));
    const options = { fetcher, decode: decodeAs(900, 900), stored: async (key: string) => kept.get(key) ?? null };
    const stop = startAerialLoader(services, options);
    await vi.waitFor(() => expect(services.editor.get().aerialStatus).toBe('failed'));
    expect(services.editor.get().toast?.text).toBe('Luftbild nicht geladen: Der Kartenserver Hessen lehnt Anfragen von diesem Browser gerade ab. Als Datei geht es unter „Umgebung und Luftbild“.');
    const store = async (key: string, photo: Blob) => void kept.set(key, photo);
    expect(await openAerialFile(services, file, { decode: decodeAs(900, 900), store })).toBe(true);
    await flush();
    const box = wantedAerialBox(services.project.project, true)!;
    expect(services.editor.get()).toMatchObject({ aerialStatus: 'ready', aerial: { key: boxKey(box), box } });
    stop();

    // After a restart: from the device, without asking the server again
    const later = servicesFor(services.project.project);
    const calls = fetcher.mock.calls.length;
    const stopLater = startAerialLoader(later, options);
    await vi.waitFor(() => expect(later.editor.get().aerialStatus).toBe('ready'));
    expect(fetcher).toHaveBeenCalledTimes(calls);
    stopLater();
  });

  it('refuses other pictures', async () => {
    const services = plotServices();
    const store = vi.fn(async () => undefined);
    expect(await openAerialFile(services, file, { decode: decodeAs(4032, 3024), store })).toBe(false);
    expect(await openAerialFile(services, file, { decode: () => Promise.reject(new Error('no picture')), store })).toBe(false);
    expect(services.editor.get().aerial).toBeNull();
    expect(services.editor.get().toast?.kind).toBe('error');
    expect(store).not.toHaveBeenCalled();
  });
});

describe('plot map', () => {
  const size = { width: 400, height: 300 };
  const view = { center: { easting: 500000, northing: 5600000 }, metersPerPixel: 0.5 };

  it('turns screen points into map coordinates and back', () => {
    const point = { x: 123, y: 45 };
    const utm = screenToUtm(view, size, point);
    expect(utm.easting).toBeCloseTo(500000 + (123 - 200) * 0.5);
    expect(utm.northing).toBeCloseTo(5600000 + (150 - 45) * 0.5);
    const back = utmToScreen(view, size, utm);
    expect(back.x).toBeCloseTo(123);
    expect(back.y).toBeCloseTo(45);
    expect(viewBox(view, size)).toEqual({ west: 499900, south: 5599925, east: 500100, north: 5600075 });
  });

  it('moves with the finger and zooms around the fingers', () => {
    const moved = panBy(view, 10, -20);
    // Dragging right shows what lies west; dragging up shows what lies south
    expect(moved.center.easting).toBeCloseTo(499995);
    expect(moved.center.northing).toBeCloseTo(5599990);
    const point = { x: 300, y: 100 };
    const anchor = screenToUtm(view, size, point);
    const zoomed = zoomAt(view, size, 2, point);
    expect(zoomed.metersPerPixel).toBeCloseTo(0.25);
    const after = screenToUtm(zoomed, size, point);
    expect(after.easting).toBeCloseTo(anchor.easting, 6);
    expect(after.northing).toBeCloseTo(anchor.northing, 6);
  });

  it('stays near Hessen and within the zoom limits', () => {
    expect(zoomAt(view, size, 1000, { x: 0, y: 0 }).metersPerPixel).toBe(MIN_METERS_PER_PIXEL);
    expect(zoomAt(view, size, 1e-6, { x: 0, y: 0 }).metersPerPixel).toBe(MAX_METERS_PER_PIXEL);
    const far = clampView({ center: { easting: 0, northing: 9e6 }, metersPerPixel: 1 });
    expect(far.center).toEqual({ easting: HESSEN_BOX.west, northing: HESSEN_BOX.north });
    const fitted = fitBox({ west: 500000, south: 5600000, east: 500352, north: 5600100 }, size, 24);
    expect(fitted.metersPerPixel).toBeCloseTo(1);
  });
});
