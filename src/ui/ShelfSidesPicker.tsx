import { Heading } from './Info';
import { type EditorServices, setOpenSides } from '../editor2d/actions';
import type { OpenSides, PlacedObject } from '../model/types';

type SidesChoice = OpenSides | 'none';

const OPTIONS: readonly { value: SidesChoice; name: string; description: string }[] = [
  { value: 'none', name: 'Beide', description: 'Seitenwände links und rechts' },
  { value: 'left', name: 'Links offen', description: 'Ohne linke Seitenwand: die Böden gehen ins Regal oder Eckteil links daneben über' },
  { value: 'right', name: 'Rechts offen', description: 'Ohne rechte Seitenwand: die Böden gehen ins Regal oder Eckteil rechts daneben über' },
  { value: 'both', name: 'Beide offen', description: 'Ohne Seitenwände, für ein Regal zwischen zwei anderen' },
];

/** Front view of a shelf with or without its side panels (drawn here, no image files). */
function SidesPreview({ value }: { value: SidesChoice }) {
  const left = value === 'left' || value === 'both';
  const right = value === 'right' || value === 'both';
  const stroke = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round' as const };
  const x0 = left ? 3 : 10;
  const x1 = right ? 45 : 38;
  return (
    <svg viewBox="0 0 48 44" width="34" height="31" aria-hidden="true">
      {[6, 17, 28, 39].map((y) => (
        <path key={y} d={`M${x0} ${y}H${x1}`} {...stroke} strokeWidth={1.6} />
      ))}
      {!left && <path d="M8 4V41" {...stroke} strokeWidth={3} />}
      {!right && <path d="M40 4V41" {...stroke} strokeWidth={3} />}
      {left && <path d="M2 4V41" {...stroke} strokeWidth={0.8} strokeDasharray="2 2.5" opacity={0.5} />}
      {right && <path d="M46 4V41" {...stroke} strokeWidth={0.8} strokeDasharray="2 2.5" opacity={0.5} />}
    </svg>
  );
}

/**
 * Side panels of open shelves and wardrobes: leaving one out lets the boards join the next shelf or a
 * corner unit without a double wall in between.
 */
export function ShelfSidesPicker({ services, objects }: { services: EditorServices; objects: readonly PlacedObject[] }) {
  const ids = objects.map((object) => object.id);
  const values = new Set(objects.map((object): SidesChoice => object.openSides ?? 'none'));
  const current = values.size === 1 ? [...values][0] : undefined;
  return (
    <>
      <Heading title="Seitenwände" info="Links und rechts von vorne gesehen. So verbinden sich Regale in einer Ecke mit dem Eckregal ohne Wand dazwischen." />
      <div className="door-styles railing-styles shelf-sides" role="radiogroup" aria-label="Seitenwände des Regals">
        {OPTIONS.map((option) => {
          const active = current === option.value;
          return (
            <button
              key={option.value}
              role="radio"
              aria-checked={active}
              className={`door-style${active ? ' active' : ''}`}
              onClick={() => setOpenSides(services, ids, option.value === 'none' ? null : option.value)}
              title={option.description}
            >
              <SidesPreview value={option.value} />
              <span>{option.name}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
