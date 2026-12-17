import { memo, type CSSProperties } from 'react';
import { Icon } from '../ui/icons';
import './visitLoading.css';

// The roof and the outside walls use the same coordinates as the SVG below.
// Each segment grows from one end using only transforms, so the browser can
// keep the pen moving while the main thread builds meshes and compiles shaders.
type Point = readonly [number, number];
function trace(points: readonly Point[], start: number, pen = false) {
  let delay = start;
  return points.slice(1).map(([x, y], i) => {
    const [left, top] = points[i]!;
    const length = Math.hypot(x - left, y - top);
    const duration = length * 1.35;
    const style = {
      left: left / 6 + '%',
      top: top / 3.4 + '%',
      width: length / 6 + '%',
      transform: 'rotate(' + Math.atan2(y - top, x - left) + 'rad)',
      '--start': delay + 'ms',
      '--time': duration + 'ms',
    } as CSSProperties;
    delay += duration;
    return <span key={i} className={pen ? 'visit-line with-pen' : 'visit-line'} style={style} />;
  });
}

const HouseDrawing = memo(function HouseDrawing() {
  return (
    <div className="visit-sketch" aria-hidden="true">
      <svg viewBox="0 0 600 340" fill="none" strokeLinecap="round" strokeLinejoin="round">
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
            d="M140 230V117L186 74L236 120V248Z M304 252V201L366 196V242Z M385 163L480 157V228L385 244Z"
          />
        </g>

        {/* Light comes on behind the glass, then breathes gently on longer loads. */}
        <g className="visit-lit">
          <path
            fill="url(#visit-glass)"
            d="M141 230V119L186 76L235 121V247Z M309 250V204L362 200V241Z M383 184L461 176V225L383 236Z"
          />
          <ellipse cx="187" cy="210" rx="72" ry="65" fill="url(#visit-light)" />
          <ellipse cx="415" cy="203" rx="66" ry="44" fill="url(#visit-light)" opacity=".68" />
          <path
            stroke="#ffc678"
            strokeWidth="1.5"
            d="M168 167V197m-6 4q6-10 12 0zM207 171V190m-5 4q5-8 10 0zM324 222v9M349 222v8"
          />
          <path fill="#fff0bd" d="M162 201h12q-6 7-12 0M202 194h10q-5 6-10 0" />
        </g>
        <g className="visit-ink" stroke="#e6f4ff" strokeWidth="2">
          <path pathLength="1" d="M86 132V141L186 47L296 144V135" />
          <path pathLength="1" d="M296 144L505 136V127" />
          <path pathLength="1" d="M108 226L277 258L483 223" />
          <path pathLength="1" d="M136 237V116L186 68L240 118V257" />
          <path pathLength="1" d="M141 231V119L186 76L235 121V248Z" />
          <path
            pathLength="1"
            d="M141 160L235 170M141 166L235 176M186 77V239M164 98V162M210 99V167M163 169V235M211 174V244"
          />
          <path pathLength="1" d="M300 259V198L370 192V247M306 254V203L364 198V243M336 201V248" />
          <path pathLength="1" d="M301 153L325 152V180L301 182ZM345 151L368 150V177L345 179Z" />
          <path pathLength="1" d="M382 195L491 185L511 190V197L402 208L382 202Z M402 208V201L382 195M402 201L511 190" />
          <path pathLength="1" d="M402 208V248L511 227V197M407 207V242L505 224V198" />
          <path
            pathLength="1"
            d="M386 195V150L414 148V192M433 190V147L462 145V187M386 203V240M419 208V238M446 205V233M474 201V228"
          />
          <path
            pathLength="1"
            d="M107 232L88 238L258 271L277 264M88 238V243L258 277L277 270V264M258 271V277M300 259L317 264L386 252L370 247"
          />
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
      </svg>
      {trace(
        [
          [108, 232],
          [108, 121],
          [86, 141],
          [86, 132],
          [186, 38],
          [296, 135],
          [505, 127],
          [395, 51],
          [186, 38],
        ],
        0,
        true,
      )}
      {trace(
        [
          [108, 232],
          [277, 264],
          [483, 228],
          [483, 136],
        ],
        180,
      )}
      {trace(
        [
          [277, 264],
          [277, 127],
        ],
        435,
      )}
    </div>
  );
});

interface VisitLoadingProps {
  percent: number;
  label: string;
  onBack: () => void;
}

export function VisitLoading({ percent, label, onBack }: VisitLoadingProps) {
  return (
    <div className="visit-loading">
      <div className="visit-progress">
        <HouseDrawing />
        <div className="visit-copy">
          <h2>Dein Haus wird gezeichnet</h2>
          <div className="visit-stage">
            <span role="status">{label}</span>
            <span aria-hidden="true">·</span>
            <b role="progressbar" aria-label="Dein Haus wird gezeichnet" aria-valuenow={percent}>
              {percent} %
            </b>
          </div>
          <button type="button" onClick={onBack}>
            <Icon name="chevronLeft" size={16} />
            Zurück zu Beides
          </button>
        </div>
      </div>
    </div>
  );
}
