import { type CSSProperties, useMemo } from 'react';
import { type SketchDash, wordmarkLayout } from './sketchLettering';

/** Delay of one dash or stroke, as a CSS variable (styles.css uses it as animation-delay). */
const delayStyle = (delay: number): CSSProperties => ({ ['--delay' as string]: `${delay}s` });

function Dashes({ dashes, className }: { dashes: readonly SketchDash[]; className: string }) {
  return (
    <g className={className}>
      {dashes.map((dash, index) => (
        <path key={index} d={dash.d} style={delayStyle(dash.delay)} />
      ))}
    </g>
  );
}

/**
 * The "Hausplaner" lettering on the welcome screen. It draws itself like a sketch:
 * dashed guide lines, then dashed letters, then the ink traces over them (styles.css: "wordmark").
 * With "Bewegung reduzieren" on the device it simply stands there, finished.
 */
export function SketchWordmark({ text = 'Hausplaner' }: { text?: string }) {
  const layout = useMemo(() => wordmarkLayout(text), [text]);
  return (
    <svg className="wordmark" viewBox={layout.viewBox} role="img" aria-label={text}>
      <Dashes className="wordmark-guides" dashes={layout.guides} />
      <Dashes className="wordmark-sketch" dashes={layout.sketch} />
      <g className="wordmark-ink">
        {layout.ink.map((stroke, index) => (
          <path
            key={index}
            d={stroke.d}
            style={{
              // A dash as long as the stroke, then a gap; the animation slides the dash in
              strokeDasharray: `${stroke.length} ${stroke.length + 8}`,
              ['--len' as string]: stroke.length + 4,
              ['--dur' as string]: `${stroke.duration}s`,
              ...delayStyle(stroke.delay),
            }}
          />
        ))}
      </g>
    </svg>
  );
}
