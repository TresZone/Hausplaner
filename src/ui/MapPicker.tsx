import { type PointerEvent, type WheelEvent, useCallback, useEffect, useRef, useState } from 'react';
import { boxKey, loadMapImage, MAX_IMAGE_SIZE, mapLayers, type MapStyle, wmsMapUrl } from '../io/online/aerial';
import { coversView, loadMapOutlines, type MapOutlines, MAX_OUTLINE_RADIUS } from '../io/online/mapOutlines';
import { OnlineError } from '../io/online/onlineFetch';
import {
  type MapView,
  PICK_METERS_PER_PIXEL,
  type ScreenPoint,
  type ScreenSize,
  panBy,
  screenToUtm,
  utmToScreen,
  viewBox,
  zoomAt,
} from '../utils/mapView';
import { ringCentroid } from '../model/parcels';
import type { Utm, UtmBox } from '../utils/utm';
import { Icon } from './icons';

/** The map image on screen and the rectangle it shows (kept while the next one loads). */
interface ShownImage {
  readonly key: string;
  readonly image: ImageBitmap;
  readonly box: UtmBox;
}

/** Wait after the last move before the next map image is requested (ms). */
const LOAD_DELAY_MS = 250;
/** Parcel numbers of the drawn outlines are shown from this zoom on (meters per pixel). */
const NUMBER_METERS_PER_PIXEL = 0.4;
/** A press that moves less than this (px) and is shorter than TAP_MS is a tap. */
const TAP_SLOP = 8;
const TAP_MS = 600;

const REFUSED_TEXT = 'Der Kartenserver gibt deinem Gerät gerade keine Bilder. Such oben Ort oder Straße, dann zeichnet die App die Grundstücke dort.';

export interface MapPickerProps {
  readonly mode: 'offline' | 'online';
  /** Where the map is; the parent changes it to jump to a found place. */
  readonly view: MapView;
  readonly onViewChange: (view: MapView) => void;
  /** A tap close enough to choose a plot (UTM 32N). */
  readonly onPick: (point: Utm) => void;
  /** Outline of the chosen plot (UTM 32N), drawn in the accent color. */
  readonly selection: readonly Utm[] | null;
  /** Neighbouring parcels of the chosen plot, drawn thin. */
  readonly neighbours?: ReadonlyArray<readonly Utm[]>;
}

/**
 * Map of Hessen for choosing the plot: aerial photo with parcel boundaries (or the topographic map) from the
 * official map servers. Drag or one finger moves it, the wheel or two fingers zoom, a tap chooses the plot.
 * The map is one image per view, loaded again a moment after the map stops moving; while it moves, the last
 * image moves along.
 * If the map server refuses the device (403), the app draws the outlines of parcels and houses itself, close up.
 */
export function MapPicker({ mode, view, onViewChange, onPick, selection, neighbours }: MapPickerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState<ScreenSize>({ width: 0, height: 0 });
  const [style, setStyle] = useState<MapStyle>('photo');
  const [shown, setShown] = useState<ShownImage | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // The map server refuses this device: no more images until the map is opened again
  const [refused, setRefused] = useState(false);
  const [outlines, setOutlines] = useState<MapOutlines | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const pointers = useRef(new Map<number, ScreenPoint>());
  const gesture = useRef<{ start: ScreenPoint; time: number; moved: boolean } | null>(null);

  // Size of the canvas (CSS px) follows its box
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => setSize({ width: canvas.clientWidth, height: canvas.clientHeight }));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  // Load the map image for the current view a moment after it stops changing
  useEffect(() => {
    if (refused || size.width === 0 || size.height === 0) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const shrink = Math.min(1, MAX_IMAGE_SIZE / (Math.max(size.width, size.height) * ratio));
    const width = Math.round(size.width * ratio * shrink);
    const height = Math.round(size.height * ratio * shrink);
    const box = viewBox(view, size);
    const key = `${style}|${boxKey(box)}|${width}x${height}`;
    if (shown?.key === key) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const layers = mapLayers(style, (box.east - box.west) / width);
      setLoading(true);
      loadMapImage(mode, wmsMapUrl(layers.service, layers.layers, box, width, height, layers.format), { signal: controller.signal })
        .then((blob) => createImageBitmap(blob))
        .then((image) => {
          if (controller.signal.aborted) return;
          setShown({ key, image, box });
          setFailed(null);
          setLoading(false);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted || (error instanceof OnlineError && error.kind === 'aborted')) return;
          setLoading(false);
          if (error instanceof OnlineError && error.status === 403) setRefused(true);
          else setFailed(error instanceof Error ? error.message : 'Die Karte konnte nicht geladen werden.');
        });
    }, LOAD_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // `shown` is only compared: a new image must not start another request
  }, [view, size, style, mode, refused]);

  // Without map images: outlines around the middle of the map, once it is close enough to choose a plot
  useEffect(() => {
    if (!refused || size.width === 0) return;
    const visible = Math.min(MAX_OUTLINE_RADIUS, (Math.max(size.width, size.height) / 2) * view.metersPerPixel);
    if (view.metersPerPixel > PICK_METERS_PER_PIXEL || (outlines && coversView(outlines, view.center, visible))) {
      // A request that moving the map has stopped is not waited for anymore
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      // A little more than visible, so small moves need no new request
      loadMapOutlines(mode, view.center, Math.min(MAX_OUTLINE_RADIUS, Math.max(60, visible * 1.4)), { signal: controller.signal })
        .then((loaded) => {
          if (controller.signal.aborted) return;
          setOutlines(loaded);
          setFailed(null);
          setLoading(false);
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted || (error instanceof OnlineError && error.kind === 'aborted')) return;
          setFailed(error instanceof Error ? error.message : 'Die Grundstücke konnten nicht geladen werden.');
          setLoading(false);
        });
    }, LOAD_DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // `outlines` is only compared: loaded outlines must not start another request
  }, [view, size, mode, refused]);

  // Draw: the last image where its rectangle lies now, the chosen plot on top
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || size.width === 0) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.width * ratio);
    canvas.height = Math.round(size.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = '#dcdcd6';
    ctx.fillRect(0, 0, size.width, size.height);
    if (shown) {
      const nw = utmToScreen(view, size, { easting: shown.box.west, northing: shown.box.north });
      const se = utmToScreen(view, size, { easting: shown.box.east, northing: shown.box.south });
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(shown.image, nw.x, nw.y, se.x - nw.x, se.y - nw.y);
    }
    const trace = (ring: readonly Utm[]) => {
      ctx.beginPath();
      ring.forEach((point, index) => {
        const p = utmToScreen(view, size, point);
        if (index === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
    };
    if (refused && outlines && view.metersPerPixel <= PICK_METERS_PER_PIXEL * 2) {
      ctx.fillStyle = '#f7f6f1';
      for (const parcel of outlines.parcels) {
        trace(parcel.ring);
        ctx.fill();
      }
      ctx.fillStyle = '#c9b8a4';
      ctx.strokeStyle = '#8a7763';
      ctx.lineWidth = 1;
      for (const house of outlines.houses) {
        trace(house);
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = '#6b6f76';
      for (const parcel of outlines.parcels) {
        trace(parcel.ring);
        ctx.stroke();
      }
      if (view.metersPerPixel <= NUMBER_METERS_PER_PIXEL) {
        ctx.fillStyle = '#4a4e55';
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const parcel of outlines.parcels) {
          const p = utmToScreen(view, size, ringCentroid(parcel.ring));
          if (parcel.number) ctx.fillText(parcel.number, p.x, p.y);
        }
      }
    }
    for (const ring of neighbours ?? []) {
      trace(ring);
      ctx.strokeStyle = refused ? '#6b6f76' : 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (selection && selection.length > 2) {
      trace(selection);
      ctx.fillStyle = 'rgba(47, 111, 224, 0.28)';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = '#2f6fe0';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }, [view, size, shown, selection, neighbours, refused, outlines]);

  const pointOf = (event: PointerEvent | WheelEvent): ScreenPoint => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const zoom = useCallback(
    (factor: number, point?: ScreenPoint) => {
      onViewChange(zoomAt(viewRef.current, size, factor, point ?? { x: size.width / 2, y: size.height / 2 }));
    },
    [onViewChange, size],
  );

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const point = pointOf(event);
    pointers.current.set(event.pointerId, point);
    gesture.current = pointers.current.size === 1 ? { start: point, time: performance.now(), moved: false } : null;
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const point = pointOf(event);
    const all = pointers.current;
    if (all.size === 1) {
      if (gesture.current && Math.hypot(point.x - gesture.current.start.x, point.y - gesture.current.start.y) > TAP_SLOP) {
        gesture.current.moved = true;
      }
      if (!gesture.current || gesture.current.moved) onViewChange(panBy(viewRef.current, point.x - before.x, point.y - before.y));
      all.set(event.pointerId, point);
      return;
    }
    if (all.size === 2) {
      // Two fingers: zoom with the distance and move with the middle
      const [a, b] = [...all.entries()];
      const other = a![0] === event.pointerId ? b![1] : a![1];
      const oldDistance = Math.hypot(before.x - other.x, before.y - other.y);
      const newDistance = Math.hypot(point.x - other.x, point.y - other.y);
      const oldMiddle = { x: (before.x + other.x) / 2, y: (before.y + other.y) / 2 };
      const newMiddle = { x: (point.x + other.x) / 2, y: (point.y + other.y) / 2 };
      let next = panBy(viewRef.current, newMiddle.x - oldMiddle.x, newMiddle.y - oldMiddle.y);
      if (oldDistance > 0 && newDistance > 0) next = zoomAt(next, size, newDistance / oldDistance, newMiddle);
      onViewChange(next);
      all.set(event.pointerId, point);
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const tap = gesture.current;
    const point = pointOf(event);
    pointers.current.delete(event.pointerId);
    gesture.current = null;
    if (!tap || tap.moved || event.type === 'pointercancel' || performance.now() - tap.time > TAP_MS) return;
    // Too far out to see plots: the tap zooms in there first
    if (viewRef.current.metersPerPixel > PICK_METERS_PER_PIXEL) {
      const factor = Math.min(8, viewRef.current.metersPerPixel / (PICK_METERS_PER_PIXEL * 0.6));
      onViewChange(zoomAt(viewRef.current, size, factor, point));
      setHint('Näher herangezoomt – tippe jetzt auf dein Grundstück.');
      return;
    }
    setHint(null);
    onPick(screenToUtm(viewRef.current, size, point));
  };

  const onWheel = (event: WheelEvent<HTMLCanvasElement>) => {
    const factor = Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : 0.0015));
    zoom(factor, pointOf(event));
  };

  // React's wheel handler is passive: stop the dialog from scrolling while the map zooms
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const stop = (event: globalThis.WheelEvent) => event.preventDefault();
    canvas.addEventListener('wheel', stop, { passive: false });
    return () => canvas.removeEventListener('wheel', stop);
  }, []);

  const close = view.metersPerPixel <= PICK_METERS_PER_PIXEL;
  return (
    <div className="map-picker">
      <canvas
        ref={canvasRef}
        className="map-canvas"
        role="application"
        aria-label="Karte: ziehen zum Verschieben, zoomen mit Mausrad oder zwei Fingern, tippen wählt das Grundstück"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      />
      <div className="map-controls">
        <button className="icon-button" onClick={() => zoom(2)} aria-label="Hineinzoomen" title="Hineinzoomen">
          <Icon name="plus" />
        </button>
        <button className="icon-button" onClick={() => zoom(0.5)} aria-label="Herauszoomen" title="Herauszoomen">
          <Icon name="minus" />
        </button>
      </div>
      {!refused && (
        <div className="segmented map-style" role="group" aria-label="Kartenart">
          <button className={style === 'photo' ? 'active' : undefined} aria-pressed={style === 'photo'} onClick={() => setStyle('photo')}>
            Luftbild
          </button>
          <button className={style === 'map' ? 'active' : undefined} aria-pressed={style === 'map'} onClick={() => setStyle('map')}>
            Karte
          </button>
        </div>
      )}
      <p className="map-status" role="status">
        {failed ?? hint ?? (loading ? 'Karte wird geladen …' : close ? 'Tippe auf dein Grundstück.' : refused ? REFUSED_TEXT : 'Zoome zu deinem Grundstück (oder suche oben den Ort).')}
      </p>
      <span className="map-credit">© HVBG, dl-de/zero-2-0</span>
    </div>
  );
}
