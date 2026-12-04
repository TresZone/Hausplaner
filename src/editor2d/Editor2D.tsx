import { useEffect, useRef } from 'react';
import { useServices } from '../ui/AppContext';
import { DrawBar } from '../ui/DrawBar';
import { FloorBar } from '../ui/FloorBar';
import { Icon } from '../ui/icons';
import { fitView, zoomBy } from './actions';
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
