import { FRAME_COLORS } from '../catalog/doors';
import { type EditorServices, setOpeningProperties } from '../editor2d/actions';
import type { FrameColor, Opening } from '../model/types';

/** One row of color buttons (inside or outside). */
function FrameColorRow({
  label,
  value,
  onChoose,
}: {
  label: string;
  value: FrameColor | undefined;
  onChoose: (color: FrameColor) => void;
}) {
  return (
    <>
      <h3>{label}</h3>
      <div className="site-kinds door-finishes" role="radiogroup" aria-label={label}>
        {FRAME_COLORS.map((option) => (
          <button
            key={option.id}
            role="radio"
            aria-checked={value === option.id}
            className={`site-kind${value === option.id ? ' on' : ''}`}
            onClick={() => onChoose(option.id)}
          >
            <span className="swatch" style={{ background: option.color }} aria-hidden="true" />
            {option.name}
          </button>
        ))}
      </div>
    </>
  );
}

/**
 * Frame colors of the selected windows or glass doors, inside and outside. Which side is outside follows the
 * rooms: the side of the wall without a room. Between two rooms both sides get the inside color.
 */
export function FrameColorPicker({ services, openings }: { services: EditorServices; openings: readonly Opening[] }) {
  const ids = openings.map((opening) => opening.id);
  const shared = (pick: (opening: Opening) => FrameColor) => {
    const values = new Set(openings.map(pick));
    return values.size === 1 ? [...values][0] : undefined;
  };
  const inside = shared((opening) => opening.frameInside ?? 'white');
  const outside = shared((opening) => opening.frameOutside ?? 'white');
  return (
    <>
      <FrameColorRow label="Rahmen innen" value={inside} onChoose={(frameInside) => setOpeningProperties(services, ids, { frameInside })} />
      <FrameColorRow label="Rahmen außen" value={outside} onChoose={(frameOutside) => setOpeningProperties(services, ids, { frameOutside })} />
      <p className="note">Zu sehen in der 3D-Ansicht. Außen ist die Seite ohne Raum; zwischen zwei Räumen gilt innen auf beiden Seiten.</p>
    </>
  );
}
