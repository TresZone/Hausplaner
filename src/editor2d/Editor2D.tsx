import { type PointerEvent as ReactPointerEvent, useEffect, useRef } from 'react';
import { useServices } from '../ui/AppContext';
import { useStore } from '../utils/store';
import { DrawBar } from '../ui/DrawBar';
import { FloorBar } from '../ui/FloorBar';
import { Icon } from '../ui/icons';
import { SnapMenu } from '../ui/ToolOptions';
import { fitView, setViewRotation, zoomBy } from './actions';
import { angleDelta, snapViewRotation } from './viewport';
import { EditorController } from './EditorController';

/** React wrapper around the plan canvas. All drawing and input handling lives in EditorController. */
export function Editor2D() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const services = useServices();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const controller = new EditorController(canvas, services);
    return () => controller.dispose();
  }, [services]);

  return (
    <div className="editor2d" data-tour="plan">
      <canvas ref={canvasRef} tabIndex={0} aria-label="Grundriss-Editor" />
      <div className="zoom-controls">
        <SnapMenu />
        <ViewCompass />
        <button className="icon-button zoom-step" onClick={() => zoomBy(services, 1.25)} title="Vergrößern (Mausrad)" aria-label="Vergrößern">
          <Icon name="zoomIn" />
        </button>
        <button className="icon-button zoom-step" onClick={() => zoomBy(services, 1 / 1.25)} title="Verkleinern (Mausrad)" aria-label="Verkleinern">
          <Icon name="zoomOut" />
        </button>
        <button className="icon-button" onClick={() => fitView(services)} title="Ganzen Plan zeigen (F)" aria-label="Ganzen Plan zeigen">
          <Icon name="fit" />
        </button>
      </div>
      <FloorBar />
      <DrawBar />
    </div>
  );
}

/** Pointer movement (px) below which a press on the compass counts as a click (straighten the view). */
const COMPASS_CLICK = 4;

/**
 * Compass on the zoom controls: shows how the plan is turned (the needle points to the plan's top),
 * dragging around it turns the view like in the 3D view, a click puts the plan straight again.
 * Two fingers turn the view too (twist), and Shift + right mouse button.
 */
function ViewCompass() {
  const services = useServices();
  const rotation = useStore(services.editor, (s) => s.view.rotation ?? 0);
  const drag = useRef<{ center: { x: number; y: number }; start: { x: number; y: number }; startAngle: number; base: number; moved: boolean } | null>(null);
  const dragged = useRef(false);

  const angleOf = (center: { x: number; y: number }, event: ReactPointerEvent) =>
    (Math.atan2(event.clientY - center.y, event.clientX - center.x) * 180) / Math.PI;

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    drag.current = { center, start: { x: event.clientX, y: event.clientY }, startAngle: angleOf(center, event), base: rotation, moved: false };
    dragged.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const current = drag.current;
    if (!current) return;
    if (!current.moved && Math.hypot(event.clientX - current.start.x, event.clientY - current.start.y) < COMPASS_CLICK) return;
    current.moved = true;
    // Close to the middle the angle jumps around: wait until the pointer is a little away from it
    if (Math.hypot(event.clientX - current.center.x, event.clientY - current.center.y) < 10) return;
    setViewRotation(services, snapViewRotation(current.base + angleDelta(current.startAngle, angleOf(current.center, event))));
  };
  const onPointerUp = () => {
    dragged.current = drag.current?.moved ?? false;
    drag.current = null;
  };

  return (
    <button
      className="icon-button compass-button"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={() => {
        if (!dragged.current) setViewRotation(services, 0);
        dragged.current = false;
      }}
      title={rotation === 0 ? 'Ansicht drehen: um den Kompass ziehen (oder zwei Finger drehen, Shift + rechte Maustaste)' : `Ansicht um ${Math.round(rotation)}° gedreht · Klick stellt sie wieder gerade, Ziehen dreht weiter`}
      aria-label={rotation === 0 ? 'Ansicht drehen' : 'Ansicht wieder gerade stellen'}
    >
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style={{ transform: `rotate(${rotation}deg)` }}>
        <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.45" />
        <path d="M12 3.5 15 12h-6z" fill="#d9534f" />
        <path d="M12 20.5 9 12h6z" fill="currentColor" opacity="0.7" />
      </svg>
    </button>
  );
}
