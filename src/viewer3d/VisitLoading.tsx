import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import type { ViewMode } from '../editor2d/editorState';
import { Icon } from '../ui/icons';
import './visitLoading.css';

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const SKETCH_MS = 1420;
const EXIT_MS = 440;

/** Panes of the drawing. Their dark ground, their light and their outline share these points, so they always coincide. */
const PANES = {
  gable: 'M141 231V119L186 76L235 121V248Z',
  door: 'M306 254V203L364 198V243Z',
  upper: 'M301 153L325 152V180L301 182ZM345 151L368 150V177L345 179Z',
  side: 'M386 195V150L414 148V192ZM433 190V147L462 145V187Z',
  bay: 'M407 207V242L505 224V198ZM386 203V240L402 246V208Z',
};
const GLAZING = Object.values(PANES).join('');

const HouseDrawing = memo(function HouseDrawing({ onDrawn }: { onDrawn: () => void }) {
  const drawing = useRef<SVGSVGElement>(null);

  useLayoutEffect(() => {
    const svg = drawing.current;
    if (!svg || reducedMotion()) {
      onDrawn();
      return;
    }
    const ink = Array.from(svg.querySelectorAll<SVGPathElement>('.visit-ink path'));
    const tip = svg.querySelector<SVGGElement>('.visit-pen')!;
    const surface = svg.querySelector<SVGGElement>('.visit-surface')!;
    const details = svg.querySelector<SVGGElement>('.visit-detail')!;
    const light = svg.querySelector<SVGGElement>('.visit-lit')!;
    const strokes = ink.map((path, i) => {
      const length = path.getTotalLength();
      const start = i === 0 ? 0 : i === 1 ? 145 : i === 2 ? 365 : 380 + (i - 3) * 55;
      const duration = i === 0 ? 1170 : i === 1 ? 540 : 320;
      path.style.strokeDasharray = String(length);
      path.style.strokeDashoffset = String(length);
      return { path, start, duration, length };
    });
    let time = 0;
    let previous = performance.now();
    let frame: number;
    const phase = (start: number, duration: number) => Math.min(1, Math.max(0, (time - start) / duration));
    function paint(now: number) {
      // A long frame building meshes or compiling a shader must not skip the
      // drawing. Resume from the last stroke with at most 1/30 s of movement.
      time += Math.max(0, Math.min(1000 / 30, now - previous));
      previous = now;
      for (const { path, start, duration, length } of strokes) {
        if (time < start || !path.style.strokeDasharray) continue;
        const t = phase(start, duration);
        if (t < 1) path.style.strokeDashoffset = String(length * (1 - t));
        else {
          path.style.strokeDasharray = '';
          path.style.strokeDashoffset = '';
        }
      }
      const roof = strokes[0]!;
      const point = roof.path.getPointAtLength(roof.length * phase(0, roof.duration));
      tip.setAttribute('transform', 'translate(' + point.x + ' ' + point.y + ')');
      tip.style.opacity = String(1 - phase(roof.duration - 50, 100));
      surface.style.opacity = String(phase(310, 490));
      details.style.opacity = String(phase(895, 380));
      light.style.opacity = String(phase(1030, SKETCH_MS - 1030));
      if (time < SKETCH_MS) frame = requestAnimationFrame(paint);
      else onDrawn();
    }
    paint(previous);
    return () => cancelAnimationFrame(frame);
  }, [onDrawn]);

  return (
    <div className="visit-sketch" aria-hidden="true">
      <svg ref={drawing} viewBox="0 0 600 340" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <defs>
          <linearGradient id="visit-glass" x2="0" y2="1">
            <stop stopColor="#ffba69" stopOpacity=".09" />
            <stop offset="1" stopColor="#ffce88" stopOpacity=".52" />
          </linearGradient>
          <linearGradient id="visit-roof" x2=".18" y2="1">
            <stop stopColor="#9ccdf9" stopOpacity=".15" />
            <stop offset="1" stopColor="#9ccdf9" stopOpacity=".03" />
          </linearGradient>
          <radialGradient id="visit-light">
            <stop stopColor="#ffe4ae" stopOpacity=".45" />
            <stop offset="1" stopColor="#ffb553" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Construction lines and a light pencil outline stay visible on the first frame. */}
        <g stroke="#92cef6" strokeWidth="1">
          <path
            opacity=".23"
            d="M37 110L544 137M59 37L467 55M108 76V266M186 13V140M277 90V310M483 75V266M36 217L353 278M535 219L204 277M62 155L205 20M165 20L336 171M365 29L528 143"
          />
          <path
            opacity=".32"
            strokeDasharray="3 7"
            d="M277 264V30M64 160L275 180L532 161M108 232L317 197L483 228M186 38V246"
          />
          <path
            opacity=".34"
            d="M108 232V121L86 141V132L186 38L296 135L505 127L395 51L186 38M108 232L277 264L483 228V136M277 264V127M86 141L186 47L296 144L505 136V127"
          />
          <path
            opacity=".52"
            d="M68 79h10m-5-5v10M421 51h10m-5-5v10M518 204h10m-5-5v10M133 267h10m-5-5v10M270 304h14m-7-7v14"
          />
        </g>

        {/* A recessed glazed gable, timber siding and standing-seam roof. */}
        <g className="visit-surface">
          <path fill="#d2ebff" opacity=".07" d="M108 232V121L186 47L277 127V264Z" />
          <path fill="#071729" opacity=".5" d="M277 127L296 144L483 136V228L277 264Z" />
          <path fill="url(#visit-roof)" d="M186 38L395 51L505 127L296 135Z" />
          <path
            stroke="#b3def7"
            opacity=".54"
            d="M206 40L316 134M229 41L339 133M251 42L362 132M272 44L384 131M293 45L404 131M314 46L425 130M335 47L445 129M355 49L465 128M375 50L485 128"
          />
          <path
            stroke="#8ebada"
            opacity=".57"
            d="M117 129V229M122 124V230M127 119V230M132 114V230M245 110V249M250 115V250M255 120V251M260 125V252M265 130V253"
          />
          <path
            fill="#0b1c2d"
            d={GLAZING}
          />
        </g>

        {/* Light comes on behind the glass, then breathes gently on longer loads. */}
        <g className="visit-lit">
          <path
            fill="url(#visit-glass)"
            d={GLAZING}
          />
          <ellipse cx="187" cy="210" rx="72" ry="65" fill="url(#visit-light)" />
          <ellipse cx="452" cy="219" rx="70" ry="40" fill="url(#visit-light)" opacity=".68" />
          <path
            stroke="#ffc678"
            strokeWidth="1.5"
            d="M168 167V197m-6 4q6-10 12 0zM207 171V190m-5 4q5-8 10 0zM324 222v9M349 222v8"
          />
          <path fill="#fff0bd" d="M162 201h12q-6 7-12 0M202 194h10q-5 6-10 0" />
        </g>
        <g className="visit-ink" stroke="#e6f4ff" strokeWidth="2">
          <path strokeWidth="2.8" d="M108 232V121L86 141V132L186 38L296 135L505 127L395 51L186 38" />
          <path strokeWidth="2.8" d="M108 232L277 264L402 242M483 185V136" />
          <path strokeWidth="2.8" d="M277 264V127" />
          <path d="M86 132V141L186 47L296 144V135" />
          <path d="M296 144L505 136V127" />
          <path d="M108 226L277 258L402 237" />
          <path d="M136 237V116L186 68L240 118V257" />
          <path d={PANES.gable} />
          <path d="M141 160L235 170M141 166L235 176M186 77V239M164 98V162M210 99V167M163 169V235M211 174V244" />
          <path d="M300 259V198L370 192V247M306 254V203L364 198V243M336 201V248" />
          <path d="M301 153L325 152V180L301 182ZM345 151L368 150V177L345 179Z" />
          <path d="M382 195L491 185L511 190V197L402 208L382 202Z M402 208V201L382 195M402 201L511 190" />
          <path d="M402 208V248L511 227V197M407 207V242L505 224V198" />
          <path d="M386 195V150L414 148V192M433 190V147L462 145V187M386 203V240M419 208V238M446 205V233M474 201V228" />
          <path d="M107 232L88 238L258 271L277 264M88 238V243L258 277L277 270V264M258 271V277M300 259L317 264L386 252L370 247" />
        </g>
        <g className="visit-detail" stroke="#a2cde7" strokeWidth="1.2">
          <path d="M301 179l21-2v-25M345 176l20-2v-24M386 191l25-2v-41M433 187l26-2v-40M288 144V256M381 240l20 7M508 228l-20-6" />
          <path d="M146 153l12-12M146 144l7-7M190 117l14-14M190 109l9-9M216 205l13-13M216 211l8-8M351 164l8-7M437 175l10-10M437 180l6-6" />
          <path d="M174 255l19-7M217 263l18-7M132 246l19-7M318 264v5l68-12v-5M317 269l-17-5v-5" />
          <path d="M306 260l59-10m-51 12 58-10M398 239l9-1M413 220l13-12M447 221l12-11M452 224l7-6" />
          <path
            opacity=".67"
            d="M98 246l162 33 23-8M261 283l25-9M69 238l19-5M342 270l160-31M327 277l100-19M464 250l74-16"
          />
          {/* Dimension ticks and a few fine garden lines. */}
          <path
            d="M98 255l-13 13M277 278v22M482 235l13 17M91 262l186 36 212-52M85 265l11-7M271 302l12-9M485 251l8-10"
            opacity=".7"
          />
          <path d="M34 238l56-10m-44 12 25-4m441-13 50 7m-46-2 23 4M50 233l-4-10m4 10 3-13m-3 13 9-9m465 0-5-9m5 9 2-13m-2 13 9-7" />
          <path d="M69 229V131m0 73-10-19m10 3 12-20m-12 4-6-15m6 60 11-13M63 212C39 204 60 109 69 102C78 109 96 205 74 212" />
          <path d="M543 225v-88m0 57 9-14m-9-2-9-15m9 44-7-11m2 13c-17-4-3-88 5-94 7 6 22 89 5 94" />
        </g>
        <g className="visit-pen" opacity="0">
          <circle r="16" fill="url(#visit-light)" />
          <circle r="5" fill="#ffc178" />
          <circle r="3" fill="#fff8da" />
        </g>
      </svg>
    </div>
  );
});

interface VisitLoadingProps {
  percent: number;
  label: string;
  origin: Exclude<ViewMode, '3d'>;
  onBack: () => void;
  onClosed: () => void;
}

// Ease only towards progress the renderer has reported. Screen readers always get
// the actual value, and no animation updates cause the house to be redrawn.
function VisitPercent({ percent }: { percent: number }) {
  const [shown, setShown] = useState(percent);
  const current = useRef(percent);
  useEffect(() => {
    const from = current.current;
    if (from === percent) return;
    if (reducedMotion() || percent < from) {
      current.current = percent;
      setShown(percent);
      return;
    }
    const start = performance.now();
    const duration = Math.min(290, 65 + (percent - from) * 7);
    function tick(now: number) {
      const t = Math.max(0, Math.min(1, (now - start) / duration));
      current.current = Math.round(from + (percent - from) * (1 - (1 - t) ** 2));
      setShown(current.current);
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    let frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [percent]);
  return (
    <b role="progressbar" aria-label="Dein Haus wird gezeichnet" aria-valuenow={percent}>
      {shown} %
    </b>
  );
}

export function VisitLoading({ percent, label, origin, onBack, onClosed }: VisitLoadingProps) {
  const [drawn, setDrawn] = useState(false);
  const onDrawn = useCallback(() => setDrawn(true), []);
  const ready = percent === 100 && drawn;
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!ready) return;
    if (reducedMotion()) {
      onClosed();
      return;
    }
    // Both the sketch and the first rendered frame are complete.
    const timer = window.setTimeout(() => setLeaving(true), 140);
    return () => window.clearTimeout(timer);
  }, [ready, onClosed]);
  useEffect(() => {
    if (!leaving) return;
    // Also remove the overlay if animations are cancelled mid-fade.
    const timer = window.setTimeout(onClosed, EXIT_MS + 120);
    return () => window.clearTimeout(timer);
  }, [leaving, onClosed]);

  return (
    <div
      className={leaving ? 'visit-loading is-leaving' : drawn ? 'visit-loading is-drawn' : 'visit-loading'}
      style={{ '--exit-time': EXIT_MS + 'ms' } as CSSProperties}
      onAnimationEnd={(event) => {
        if (leaving && event.target === event.currentTarget) onClosed();
      }}
    >
      <div className="visit-progress">
        <HouseDrawing onDrawn={onDrawn} />
        <div className="visit-copy">
          <h2>{percent === 100 ? 'Dein Haus ist bereit' : 'Dein Haus wird gezeichnet'}</h2>
          <div className="visit-stage">
            <span role="status">{label}</span>
            <span aria-hidden="true">·</span>
            <VisitPercent percent={percent} />
          </div>
          <button type="button" onClick={onBack}>
            <Icon name="chevronLeft" size={16} />
            {origin === '2d' ? 'Zurück zum Plan' : 'Zurück zu Beides'}
          </button>
        </div>
      </div>
    </div>
  );
}
