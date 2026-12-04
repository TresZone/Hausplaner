import type { CSSProperties } from 'react';
import { GUIDE_LINES, HOUSE_SKETCH, PLAN_SKETCH, type Sketch } from './sketchBackdrop';

const delayStyle = (delay: number): CSSProperties => ({ ['--delay' as string]: `${delay}s` });

function SketchDrawing({ sketch, className }: { sketch: Sketch; className: string }) {
  return (
    <svg className={`welcome-art-sketch ${className}`} viewBox={sketch.viewBox}>
      <g className="welcome-art-helpers">
        {sketch.helpers.map((helper, index) => (
          <path key={index} d={helper.d} style={delayStyle(helper.delay)} />
        ))}
      </g>
      <g className="welcome-art-strokes">
        {sketch.strokes.map((stroke, index) => (
          <path
            key={index}
            d={stroke.d}
            style={{
              // Dash as long as the stroke, then a gap; the animation slides the dash in (pen drawing)
              strokeDasharray: `${stroke.length} ${stroke.length + 6}`,
              ['--len' as string]: stroke.length + 3,
              ['--dur' as string]: `${stroke.duration}s`,
              ...delayStyle(stroke.delay),
            }}
          />
        ))}
      </g>
    </svg>
  );
}

/**
 * Faint sketch lines behind the whole welcome screen: construction lines that cross at the corners,
 * a house front (top left) and a floor plan (top right). They draw themselves once at the start;
 * with "Bewegung reduzieren" they are simply there. Purely decorative (hidden from screen readers).
 */
export function SketchBackdrop() {
  return (
    <div className="welcome-art" aria-hidden="true">
      {GUIDE_LINES.map((line, index) => (
        <span
          key={index}
          className={`welcome-art-line ${line.direction}${line.dashed ? ' dashed' : ''}`}
          style={{ ['--pos' as string]: `${line.position}%`, ...delayStyle(line.delay) }}
        />
      ))}
      <SketchDrawing sketch={HOUSE_SKETCH} className="house" />
      <SketchDrawing sketch={PLAN_SKETCH} className="plan" />
    </div>
  );
}
